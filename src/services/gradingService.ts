import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errors';
import type {
  AnswerKeyValue,
  ExamConfig,
  ExamResult,
  ExamSecret,
  ExamSession,
  QuestionBreakdownItem,
  StudentAnswerEntry,
} from '../types';

const MANUAL_QUESTION_TYPES = new Set(['essay', 'short_essay']);

function normalizeTextAnswer(val: string, caseSensitive = false): string {
  const trimmed = val.trim().replace(/\s+/g, ' ');
  return caseSensitive ? trimmed : trimmed.toLowerCase();
}

export function evaluateQuestionResponse(
  questionId: string,
  secret: ExamSecret['keys'][string],
  studentValue: AnswerKeyValue | null
): QuestionBreakdownItem {
  const weight = Number(secret.weight ?? 1);
  const promptPreview = (secret.prompt || questionId).slice(0, 140);
  const correctKey = secret.answerKey?.value;

  if (studentValue === null || studentValue === undefined || studentValue === '') {
    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: null,
      correctAnswer: correctKey,
      earnedScore: 0,
      maxScore: weight,
      isCorrect: false,
      needsManualGrading: MANUAL_QUESTION_TYPES.has(secret.type),
    };
  }

  if (MANUAL_QUESTION_TYPES.has(secret.type)) {
    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: studentValue,
      correctAnswer: correctKey,
      earnedScore: 0,
      maxScore: weight,
      isCorrect: false,
      needsManualGrading: true,
    };
  }

  // 1. Complex Multiple Choice
  if (secret.type === 'complex_multiple_choice') {
    const expected = Array.isArray(correctKey) ? correctKey.map(String) : [];
    const actual = Array.isArray(studentValue) ? studentValue.map(String) : [];
    const mode = secret.scoringConfig?.complexMode ?? 'partial';
    const penalty = Number(secret.scoringConfig?.penaltyPerWrong ?? 0.25);

    const expectedSet = new Set(expected);
    const actualSet = new Set(actual);

    let correctSelected = 0;
    let wrongSelected = 0;
    actualSet.forEach((item) => {
      if (expectedSet.has(item)) correctSelected++;
      else wrongSelected++;
    });

    const isExact =
      expectedSet.size > 0 &&
      correctSelected === expectedSet.size &&
      wrongSelected === 0;

    let earned = 0;
    if (mode === 'exact') {
      earned = isExact ? weight : 0;
    } else if (mode === 'partial') {
      if (expectedSet.size > 0) {
        const ratio = Math.max(0, (correctSelected - wrongSelected * 0.5) / expectedSet.size);
        earned = Number((weight * Math.min(1, ratio)).toFixed(2));
      }
    } else if (mode === 'penalty') {
      if (expectedSet.size > 0) {
        const rawRatio = correctSelected / expectedSet.size - wrongSelected * penalty;
        earned = Number((weight * Math.max(0, Math.min(1, rawRatio))).toFixed(2));
      }
    }

    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: actual,
      correctAnswer: expected,
      earnedScore: earned,
      maxScore: weight,
      isCorrect: isExact,
      needsManualGrading: false,
    };
  }

  // 2. True / False
  if (secret.type === 'true_false') {
    const expectedBool =
      typeof correctKey === 'boolean'
        ? correctKey
        : String(correctKey).toLowerCase() === 'true' || String(correctKey).toLowerCase() === 'benar';
    const actualBool =
      typeof studentValue === 'boolean'
        ? studentValue
        : String(studentValue).toLowerCase() === 'true' || String(studentValue).toLowerCase() === 'benar';
    const ok = expectedBool === actualBool;
    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: actualBool,
      correctAnswer: expectedBool,
      earnedScore: ok ? weight : 0,
      maxScore: weight,
      isCorrect: ok,
      needsManualGrading: false,
    };
  }

  // 3. Matching
  if (secret.type === 'matching') {
    const expectedMap =
      typeof correctKey === 'object' && correctKey !== null && !Array.isArray(correctKey)
        ? (correctKey as Record<string, string>)
        : {};
    const actualMap =
      typeof studentValue === 'object' && studentValue !== null && !Array.isArray(studentValue)
        ? (studentValue as Record<string, string>)
        : {};
    const keys = Object.keys(expectedMap);
    let matches = 0;
    keys.forEach((k) => {
      if (
        actualMap[k] &&
        normalizeTextAnswer(actualMap[k]) === normalizeTextAnswer(expectedMap[k])
      ) {
        matches++;
      }
    });
    const ratio = keys.length > 0 ? matches / keys.length : 0;
    const earned = Number((weight * ratio).toFixed(2));
    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: actualMap,
      correctAnswer: expectedMap,
      earnedScore: earned,
      maxScore: weight,
      isCorrect: keys.length > 0 && matches === keys.length,
      needsManualGrading: false,
    };
  }

  // 4. Short Answer (supports pipe-separated or array accepted answers)
  if (secret.type === 'short_answer') {
    const caseSensitive = Boolean(secret.scoringConfig?.caseSensitive);
    const acceptedList = Array.isArray(correctKey)
      ? correctKey.map((x) => normalizeTextAnswer(String(x), caseSensitive))
      : String(correctKey ?? '')
          .split('|')
          .map((x) => normalizeTextAnswer(x, caseSensitive))
          .filter(Boolean);
    const studentNorm = normalizeTextAnswer(String(studentValue), caseSensitive);
    const ok = acceptedList.includes(studentNorm);
    return {
      questionId,
      type: secret.type,
      promptPreview,
      studentAnswer: String(studentValue),
      correctAnswer: correctKey,
      earnedScore: ok ? weight : 0,
      maxScore: weight,
      isCorrect: ok,
      needsManualGrading: false,
    };
  }

  // 5. Default Single Choice (multiple_choice, image_based, table_based, audio_based, video_based, stimulus_based, math_formula, mixed_media)
  const expectedStr = String(correctKey ?? '').trim().toUpperCase();
  const actualStr = String(studentValue).trim().toUpperCase();
  const ok = expectedStr.length > 0 && expectedStr === actualStr;
  return {
    questionId,
    type: secret.type,
    promptPreview,
    studentAnswer: String(studentValue),
    correctAnswer: expectedStr,
    earnedScore: ok ? weight : 0,
    maxScore: weight,
    isCorrect: ok,
    needsManualGrading: false,
  };
}

export async function runAutoGradingForExam(
  exam: ExamConfig,
  graderUid: string
): Promise<{ processed: number; pendingEssays: number }> {
  try {
    const secretSnap = await getDoc(doc(db, 'exam_secrets', exam.id));
    if (!secretSnap.exists()) {
      throw new Error('Kunci jawaban ujian tidak ditemukan pada exam_secrets.');
    }
    const secret = secretSnap.data() as ExamSecret;
    const keyIds = Object.keys(secret.keys || {});

    const sessionsSnap = await getDocs(
      query(
        collection(db, 'exam_sessions'),
        where('examId', '==', exam.id),
        limit(200)
      )
    );

    const submittedSessions = sessionsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ExamSession, 'id'>) }))
      .filter((s) => s.status === 'submitted' || s.status === 'graded');

    let processed = 0;
    let pendingEssays = 0;

    for (const session of submittedSessions) {
      const existingResultSnap = await getDoc(doc(db, 'exam_results', session.id));
      const existingResult = existingResultSnap.exists()
        ? (existingResultSnap.data() as ExamResult)
        : null;

      const ansSnap = await getDoc(doc(db, 'exam_answers', session.id));
      const answersMap: Record<string, StudentAnswerEntry> = ansSnap.exists()
        ? ((ansSnap.data().answers as Record<string, StudentAnswerEntry>) || {})
        : {};

      const breakdown: QuestionBreakdownItem[] = [];
      let rawObjective = 0;
      let rawEssay = 0;
      let maxRawScore = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let unansweredCount = 0;
      let hasPendingEssay = false;

      for (const qId of keyIds) {
        const qSecret = secret.keys[qId];
        const ansEntry = answersMap[qId];
        const studentVal = ansEntry ? ansEntry.value : null;
        const item = evaluateQuestionResponse(qId, qSecret, studentVal);

        // Preserve any existing teacher manual grade for essay questions
        if (item.needsManualGrading && existingResult?.questionBreakdown) {
          const prevItem = existingResult.questionBreakdown.find((b) => b.questionId === qId);
          if (prevItem && !prevItem.needsManualGrading) {
            item.earnedScore = prevItem.earnedScore;
            item.teacherNote = prevItem.teacherNote;
            item.isCorrect = prevItem.earnedScore >= item.maxScore * 0.5;
            item.needsManualGrading = false;
          }
        }

        if (item.needsManualGrading) {
          hasPendingEssay = true;
        }

        if (studentVal === null || studentVal === undefined || studentVal === '') {
          unansweredCount++;
        } else if (item.isCorrect) {
          correctCount++;
        } else if (!item.needsManualGrading) {
          wrongCount++;
        }

        if (MANUAL_QUESTION_TYPES.has(qSecret.type)) {
          rawEssay += item.earnedScore;
        } else {
          rawObjective += item.earnedScore;
        }
        maxRawScore += item.maxScore;
        breakdown.push(item);
      }

      const rawTotal = rawObjective + rawEssay;
      const scaledScore =
        maxRawScore > 0 ? Number(((rawTotal / maxRawScore) * 100).toFixed(2)) : 0;
      const objectiveScaled =
        maxRawScore > 0 ? Number(((rawObjective / maxRawScore) * 100).toFixed(2)) : 0;
      const essayScaled =
        maxRawScore > 0 ? Number(((rawEssay / maxRawScore) * 100).toFixed(2)) : 0;

      const gradingStatus: ExamResult['gradingStatus'] = hasPendingEssay
        ? 'pending_essay'
        : 'graded';
      if (hasPendingEssay) pendingEssays++;

      const kkm = Number(exam.passingScore ?? 75);
      const passed = scaledScore >= kkm;
      const shouldPublish = Boolean(exam.publishResults) && !hasPendingEssay;

      const resultPayload = {
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName || '',
        userId: session.userId,
        userName: session.userName,
        nisNisn: session.nisNisn || '',
        classId: session.classId || '',
        className: session.className || '',
        sessionId: session.id,
        attemptNumber: session.attemptNumber,
        objectiveScore: objectiveScaled,
        essayScore: essayScaled,
        totalScore: scaledScore,
        rawScore: Number(rawTotal.toFixed(2)),
        maxRawScore: Number(maxRawScore.toFixed(2)),
        correctCount,
        wrongCount,
        unansweredCount,
        kkm,
        passed,
        gradingStatus,
        published: existingResult ? existingResult.published : shouldPublish,
        questionBreakdown: breakdown.slice(0, 300),
        auditLog: existingResult?.auditLog ?? [],
        gradedBy: graderUid,
        updatedAt: serverTimestamp(),
      };

      if (existingResultSnap.exists()) {
        await updateDoc(doc(db, 'exam_results', session.id), resultPayload);
      } else {
        await setDoc(doc(db, 'exam_results', session.id), {
          ...resultPayload,
          createdAt: serverTimestamp(),
        });
      }

      if (!hasPendingEssay && session.status === 'submitted') {
        await updateDoc(doc(db, 'exam_sessions', session.id), {
          status: 'graded',
          updatedAt: serverTimestamp(),
        });
      }

      processed++;
    }

    await refreshExamLeaderboard(exam, graderUid);

    return { processed, pendingEssays };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `exam_results/${exam.id}`);
  }
}

export async function refreshExamLeaderboard(
  exam: ExamConfig,
  uid: string
): Promise<void> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'exam_results'),
        where('examId', '==', exam.id),
        limit(200)
      )
    );
    const results = snap.docs
      .map((d) => d.data() as ExamResult)
      .sort((a, b) => b.totalScore - a.totalScore);

    const scores = results.map((r) => r.totalScore);
    const highest = scores.length ? Math.max(...scores) : 0;
    const lowest = scores.length ? Math.min(...scores) : 0;
    const average = scores.length
      ? Number((scores.reduce((acc, s) => acc + s, 0) / scores.length).toFixed(2))
      : 0;
    const sortedAsc = [...scores].sort((a, b) => a - b);
    const mid = Math.floor(sortedAsc.length / 2);
    const median =
      sortedAsc.length === 0
        ? 0
        : sortedAsc.length % 2 !== 0
          ? sortedAsc[mid]
          : Number(((sortedAsc[mid - 1] + sortedAsc[mid]) / 2).toFixed(2));
    const passedCount = results.filter((r) => r.passed).length;
    const passRate = results.length
      ? Number(((passedCount / results.length) * 100).toFixed(1))
      : 0;

    await setDoc(doc(db, 'exam_leaderboard', exam.id), {
      examId: exam.id,
      examTitle: exam.title,
      entries: results.slice(0, 100).map((r, i) => ({
        rank: i + 1,
        userId: r.userId,
        userName: r.userName,
        className: r.className || '-',
        totalScore: r.totalScore,
        passed: r.passed,
      })),
      stats: {
        highest,
        lowest,
        average,
        median,
        passRate,
        totalParticipants: results.length,
      },
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    console.warn('Leaderboard update skipped:', error);
  }
}
