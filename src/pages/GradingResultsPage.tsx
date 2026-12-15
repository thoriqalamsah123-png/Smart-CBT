import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import {
  createNotificationBroadcast,
  logActivity,
  subscribeExamResults,
  subscribeExams,
} from '../services/firestoreService';
import { refreshExamLeaderboard, runAutoGradingForExam } from '../services/gradingService';
import {
  exportResultsToExcel,
  exportResultsToPdf,
  exportTryOutCertificatePdf,
} from '../services/exportService';
import type { ExamConfig, ExamResult, QuestionBreakdownItem } from '../types';

export function GradingResultsPage() {
  const { profile, authReady } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [selectedExamId, setSelectedExamId] = useState(searchParams.get('examId') || '');
  const [results, setResults] = useState<ExamResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [gradingRunning, setGradingRunning] = useState(false);

  // Manual essay inspection modal
  const [inspectResult, setInspectResult] = useState<ExamResult | null>(null);
  const [essayScores, setEssayScores] = useState<Record<string, number>>({});
  const [essayNotes, setEssayNotes] = useState<Record<string, string>>({});
  const [revisionReason, setRevisionReason] = useState('Penilaian / koreksi uraian oleh guru');
  const [savingReview, setSavingReview] = useState(false);

  // Practice discussion (only post-submit!)
  const [solutions, setSolutions] = useState<
    Record<string, { answerKey: unknown; explanation: string }>
  >({});

  const isTeacherOrAdmin = profile
    ? ['super_admin', 'admin', 'guru'].includes(profile.role)
    : false;

  useEffect(() => {
    if (!authReady || !profile) return;
    return subscribeExams(
      isTeacherOrAdmin,
      (eList) => {
        setExams(eList);
        setSelectedExamId((prev) =>
          prev && eList.some((e) => e.id === prev) ? prev : eList[0]?.id || ''
        );
      },
      (msg) => showToast('Gagal memuat daftar ujian', 'error', msg)
    );
  }, [authReady, profile, isTeacherOrAdmin]);

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);

    const unsubResults = subscribeExamResults(
      isTeacherOrAdmin
        ? selectedExamId
          ? { examId: selectedExamId }
          : {}
        : { userId: profile.uid, publishedOnly: true },
      (resList) => {
        setResults(resList);
        setLoading(false);
      },
      (msg) => {
        showToast('Gagal memuat hasil ujian', 'error', msg);
        setLoading(false);
      }
    );

    if (!isTeacherOrAdmin && selectedExamId) {
      getDoc(doc(db, 'practice_solutions', selectedExamId))
        .then((solSnap) => {
          setSolutions(solSnap.exists() ? solSnap.data().solutions || {} : {});
        })
        .catch(() => setSolutions({}));
    } else {
      setSolutions({});
    }

    return () => {
      unsubResults();
    };
  }, [authReady, profile, selectedExamId, isTeacherOrAdmin]);

  const selectedExam = exams.find((e) => e.id === selectedExamId);

  const handleRunAutoGrading = async () => {
    if (!selectedExam || !profile) return;
    setGradingRunning(true);
    try {
      const res = await runAutoGradingForExam(selectedExam, profile.uid);
      showToast(
        `Penilaian otomatis selesai (${res.processed} peserta diproses, ${res.pendingEssays} menunggu koreksi uraian)`,
        'success'
      );
    } catch (err) {
      showToast('Gagal menjalankan penilaian', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setGradingRunning(false);
    }
  };

  const openInspector = (res: ExamResult) => {
    setInspectResult(res);
    const sMap: Record<string, number> = {};
    const nMap: Record<string, string> = {};
    (res.questionBreakdown || []).forEach((b) => {
      sMap[b.questionId] = b.earnedScore;
      nMap[b.questionId] = b.teacherNote || '';
    });
    setEssayScores(sMap);
    setEssayNotes(nMap);
  };

  const handleSaveManualReview = async () => {
    if (!inspectResult || !profile) return;
    setSavingReview(true);
    try {
      const updatedBreakdown: QuestionBreakdownItem[] = (
        inspectResult.questionBreakdown || []
      ).map((item) => {
        const score = Number(essayScores[item.questionId] ?? item.earnedScore);
        const clamped = Math.min(item.maxScore, Math.max(0, score));
        return {
          ...item,
          earnedScore: clamped,
          teacherNote: essayNotes[item.questionId] || '',
          isCorrect: clamped >= item.maxScore * 0.5,
          needsManualGrading: false,
        };
      });

      const rawTotal = updatedBreakdown.reduce((a, b) => a + b.earnedScore, 0);
      const maxRaw = updatedBreakdown.reduce((a, b) => a + b.maxScore, 0);
      const newTotalScore = maxRaw > 0 ? Number(((rawTotal / maxRaw) * 100).toFixed(2)) : 0;
      const kkm = inspectResult.kkm ?? 75;
      const passed = newTotalScore >= kkm;

      const auditEntry = {
        editedBy: profile.uid,
        editedByName: profile.displayName,
        previousScore: inspectResult.totalScore,
        newScore: newTotalScore,
        reason: revisionReason,
        timestampIso: new Date().toISOString(),
      };

      await updateDoc(doc(db, 'exam_results', inspectResult.id), {
        totalScore: newTotalScore,
        rawScore: Number(rawTotal.toFixed(2)),
        passed,
        gradingStatus: 'graded',
        questionBreakdown: updatedBreakdown,
        auditLog: [...(inspectResult.auditLog || []).slice(-20), auditEntry],
        gradedBy: profile.uid,
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'exam_sessions', inspectResult.sessionId), {
        status: 'graded',
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      if (selectedExam) {
        await refreshExamLeaderboard(selectedExam, profile.uid);
      }

      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Menilai / merevisi hasil ujian',
        category: 'exam',
        examId: inspectResult.examId,
        details: `${inspectResult.userName}: ${inspectResult.totalScore} -> ${newTotalScore}`,
      });

      showToast('Koreksi & nilai akhir berhasil disimpan', 'success');
      setInspectResult(null);
    } catch (err) {
      showToast('Gagal menyimpan koreksi', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setSavingReview(false);
    }
  };

  const handlePublishAll = async () => {
    if (!selectedExam || !profile) return;
    const readyResults = results.filter((r) => r.gradingStatus === 'graded' && !r.published);
    if (!readyResults.length) {
      showToast('Tidak ada hasil siap publikasi (pastikan seluruh uraian sudah dikoreksi)', 'info');
      return;
    }
    for (const r of readyResults) {
      await updateDoc(doc(db, 'exam_results', r.id), {
        published: true,
        updatedAt: serverTimestamp(),
      });
    }
    await createNotificationBroadcast({
      recipientId: 'all',
      targetRole: 'peserta',
      type: 'result_published',
      title: `Hasil Ujian Terbit: ${selectedExam.title}`,
      message: 'Nilai dan ringkasan hasil ujian telah dipublikasikan.',
      examId: selectedExam.id,
      createdBy: profile.uid,
    });
    showToast(`${readyResults.length} hasil ujian dipublikasikan`, 'success');
  };

  // Statistics & Item Difficulty Analysis
  const scores = results.map((r) => r.totalScore);
  const highest = scores.length ? Math.max(...scores) : 0;
  const lowest = scores.length ? Math.min(...scores) : 0;
  const avg = scores.length
    ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1))
    : 0;
  const passRate = results.length
    ? Math.round((results.filter((r) => r.passed).length / results.length) * 100)
    : 0;

  // Most missed questions analysis
  const itemStatsMap = new Map<string, { prompt: string; total: number; wrong: number }>();
  results.forEach((r) => {
    (r.questionBreakdown || []).forEach((b) => {
      const prev = itemStatsMap.get(b.questionId) || {
        prompt: b.promptPreview,
        total: 0,
        wrong: 0,
      };
      prev.total += 1;
      if (!b.isCorrect) prev.wrong += 1;
      itemStatsMap.set(b.questionId, prev);
    });
  });
  const hardestQuestions = Array.from(itemStatsMap.values())
    .map((v) => ({
      ...v,
      errorRate: v.total > 0 ? Math.round((v.wrong / v.total) * 100) : 0,
    }))
    .sort((a, b) => b.errorRate - a.errorRate)
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {isTeacherOrAdmin ? 'Hasil Ujian, Koreksi & Analisis' : 'Riwayat & Hasil Ujian'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isTeacherOrAdmin
              ? 'Jalankan penilaian otomatis, koreksi uraian manual, analisis butir soal, dan publikasi nilai.'
              : 'Lihat nilai yang telah dipublikasikan beserta sertifikat evaluasi.'}
          </p>
        </div>

        {isTeacherOrAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            >
              {exams.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRunAutoGrading}
              disabled={gradingRunning || !selectedExam}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {gradingRunning ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              Proses Nilai Otomatis
            </button>
            <button
              type="button"
              onClick={handlePublishAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-400 text-xs font-semibold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Publikasikan
            </button>
          </div>
        )}
      </div>

      {/* Stats Strip */}
      {isTeacherOrAdmin && results.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Nilai Rata-Rata</p>
            <p className="font-mono-num text-2xl font-bold mt-1">{avg}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Nilai Tertinggi / Terendah</p>
            <p className="font-mono-num text-2xl font-bold mt-1">
              {highest.toFixed(1)} / {lowest.toFixed(1)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs text-slate-500">Persentase Ketuntasan</p>
            <p className="font-mono-num text-2xl font-bold mt-1 text-emerald-600">{passRate}%</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-2 no-print">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  exportResultsToPdf(results, settings, selectedExam?.title || 'Laporan Hasil')
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  exportResultsToExcel(results, selectedExam?.title || 'Hasil_Ujian', 'xlsx')
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Results Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat hasil ujian...</div>
        ) : results.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            <Award className="w-8 h-8 mx-auto mb-2 text-slate-400" />
            {isTeacherOrAdmin
              ? 'Belum ada hasil dinilai pada ujian ini. Klik "Proses Nilai Otomatis" untuk memproses jawaban peserta yang sudah selesai.'
              : 'Belum ada hasil ujian yang dipublikasikan untuk Anda.'}
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <tr>
                <th className="py-3 px-4 font-semibold">Peringkat</th>
                <th className="py-3 px-4 font-semibold">Peserta</th>
                <th className="py-3 px-4 font-semibold">Ujian</th>
                <th className="py-3 px-4 font-semibold">B / S / K</th>
                <th className="py-3 px-4 font-semibold">Nilai Akhir</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 text-right font-semibold no-print">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((r, idx) => (
                <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono-num font-bold">#{idx + 1}</td>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{r.userName}</p>
                    <p className="text-slate-500">
                      {r.className || '-'} · {r.nisNisn || '-'}
                    </p>
                  </td>
                  <td className="py-3 px-4">{r.examTitle}</td>
                  <td className="py-3 px-4 font-mono-num">
                    {r.correctCount ?? 0} / {r.wrongCount ?? 0} / {r.unansweredCount ?? 0}
                  </td>
                  <td className="py-3 px-4 font-mono-num text-base font-bold">
                    {r.gradingStatus === 'pending_essay' ? 'Menunggu Uraian' : r.totalScore.toFixed(1)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold ${
                        r.passed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {r.passed ? 'Lulus' : 'Belum Tuntas'}
                    </span>
                    {isTeacherOrAdmin && (
                      <span className="block text-[11px] text-slate-400">
                        {r.published ? 'Terbit' : 'Draft Nilai'}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap no-print">
                    {isTeacherOrAdmin ? (
                      <button
                        type="button"
                        onClick={() => openInspector(r)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                      >
                        Koreksi / Rincian
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => exportTryOutCertificatePdf(r, settings)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        <Award className="w-3.5 h-3.5" /> Sertifikat PDF
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Item Analysis for Teachers */}
      {isTeacherOrAdmin && hardestQuestions.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold">Analisis Soal Paling Banyak Salah</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {hardestQuestions.map((hq, idx) => (
              <div key={idx} className="py-2.5 flex items-center justify-between gap-4">
                <p className="truncate text-slate-700 dark:text-slate-300">{hq.prompt}</p>
                <span className="font-mono-num font-semibold text-rose-600 shrink-0">
                  {hq.errorRate}% Salah ({hq.wrong}/{hq.total})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Post-Submit Practice Solutions (Students only when unlocked) */}
      {!isTeacherOrAdmin && Object.keys(solutions).length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold">Pembahasan Soal</h2>
          <div className="space-y-3 text-xs">
            {Object.entries(solutions).map(([qId, sol], idx) => (
              <div key={qId} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="font-semibold">
                  Soal #{idx + 1} · Kunci: {String(sol.answerKey)}
                </p>
                {sol.explanation && <p className="mt-1 text-slate-600 dark:text-slate-400">{sol.explanation}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Essay Grading & Revision Modal */}
      {inspectResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold">
                  Koreksi Jawaban: {inspectResult.userName}
                </h3>
                <p className="text-xs text-slate-500">{inspectResult.examTitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectResult(null)}
                className="text-xs text-slate-500"
              >
                Tutup
              </button>
            </div>

            <div className="space-y-3">
              {(inspectResult.questionBreakdown || []).map((item, idx) => (
                <div
                  key={item.questionId}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      #{idx + 1} ({item.type}) — {item.promptPreview}
                    </span>
                    <span className="font-mono-num text-slate-500">
                      Maks: {item.maxScore}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg">
                    Jawaban Peserta:{' '}
                    {item.studentAnswer !== null
                      ? typeof item.studentAnswer === 'object'
                        ? JSON.stringify(item.studentAnswer)
                        : String(item.studentAnswer)
                      : '(Kosong)'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Skor Diberikan</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={item.maxScore}
                        value={essayScores[item.questionId] ?? item.earnedScore}
                        onChange={(e) =>
                          setEssayScores((prev) => ({
                            ...prev,
                            [item.questionId]: Number(e.target.value),
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-slate-500 mb-1">Catatan Korektor</label>
                      <input
                        type="text"
                        value={essayNotes[item.questionId] || ''}
                        onChange={(e) =>
                          setEssayNotes((prev) => ({
                            ...prev,
                            [item.questionId]: e.target.value,
                          }))
                        }
                        placeholder="Catatan untuk peserta..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Catatan Audit Revisi Nilai</label>
              <input
                type="text"
                value={revisionReason}
                onChange={(e) => setRevisionReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setInspectResult(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingReview}
                onClick={handleSaveManualReview}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {savingReview ? 'Menyimpan...' : 'Simpan Koreksi & Audit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
