import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  Flag,
  Send,
  Wifi,
} from 'lucide-react';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import { logActivity } from '../services/firestoreService';
import type {
  AnswerKeyValue,
  ExamConfig,
  ExamSession,
  SanitizedExamQuestion,
  StudentAnswerEntry,
} from '../types';
import { generateSafeId, isSafeUrl, timestampToMs } from '../utils/crypto';
import { RichQuestionText } from '../components/MathRenderer';
import { ConfirmModal } from '../components/ConfirmModal';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'offline_queued' | 'error';

export function ExamRoomPage() {
  const { examId } = useParams<{ examId: string }>();
  const [searchParams] = useSearchParams();
  const attemptNumber = Math.max(1, Number(searchParams.get('attempt') || 1));
  const tokenHashAttempt = searchParams.get('t') || undefined;

  const { profile } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [exam, setExam] = useState<ExamConfig | null>(null);
  const [questions, setQuestions] = useState<SanitizedExamQuestion[]>([]);
  const [session, setSession] = useState<ExamSession | null>(null);
  const [answers, setAnswers] = useState<Record<string, StudentAnswerEntry>>({});
  const [loading, setLoading] = useState(true);
  const [started, setStarted] = useState(false);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [conflictWarning, setConflictWarning] = useState(false);

  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const deviceSessionId = useMemo(() => {
    const k = `cbt_dev_${examId}_${attemptNumber}`;
    let existing = window.sessionStorage.getItem(k);
    if (!existing) {
      existing = generateSafeId('dev');
      window.sessionStorage.setItem(k, existing);
    }
    return existing;
  }, [examId, attemptNumber]);

  const sessionDocId = profile && examId ? `${examId}_${profile.uid}_a${attemptNumber}` : '';
  const localCacheKey = sessionDocId ? `smart_cbt_draft_${sessionDocId}` : '';

  const debounceRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);
  const serverOffsetMsRef = useRef(0);

  // Sync server clock offset using /api/time when available, fallback to Firestore serverTimestamp delta
  useEffect(() => {
    const clientBefore = Date.now();
    fetch('/api/time')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.serverTimeMs === 'number') {
          const clientAfter = Date.now();
          const rttHalf = (clientAfter - clientBefore) / 2;
          serverOffsetMsRef.current = data.serverTimeMs + rttHalf - clientAfter;
        }
      })
      .catch(() => {
        // fallback 0ms offset
      });
  }, []);

  // Load Exam & Sanitized Paper & Existing Session
  useEffect(() => {
    if (!examId || !profile || !sessionDocId) return;

    let sessionUnsub: (() => void) | undefined;

    const loadExamRoom = async () => {
      setLoading(true);
      try {
        const [examSnap, paperSnap, existingSessSnap] = await Promise.all([
          getDoc(doc(db, 'exams', examId)),
          getDoc(doc(db, 'exam_papers', examId)),
          getDoc(doc(db, 'exam_sessions', sessionDocId)),
        ]);

        if (!examSnap.exists() || !paperSnap.exists()) {
          showToast('Data ujian tidak ditemukan', 'error');
          navigate('/exams');
          return;
        }

        const examData = { id: examSnap.id, ...(examSnap.data() as Omit<ExamConfig, 'id'>) };
        const rawQuestions = (paperSnap.data().questions || []) as SanitizedExamQuestion[];

        setExam(examData);

        if (existingSessSnap.exists()) {
          const sessData = {
            id: existingSessSnap.id,
            ...(existingSessSnap.data() as Omit<ExamSession, 'id'>),
          };
          if (sessData.status === 'submitted' || sessData.status === 'graded') {
            showToast('Sesi ujian ini sudah diselesaikan', 'info');
            navigate('/grading');
            return;
          }

          // Reorder questions according to saved questionOrder
          const orderIds = sessData.questionOrder || [];
          const qMap = new Map(rawQuestions.map((q) => [q.id, q]));
          const ordered = orderIds.length
            ? orderIds.map((id) => qMap.get(id)).filter((q): q is SanitizedExamQuestion => Boolean(q))
            : rawQuestions;

          setQuestions(ordered.length ? ordered : rawQuestions);
          setSession(sessData);
          setTabSwitchCount(sessData.tabSwitchCount || 0);
          setStarted(true);

          // Load answers from Firestore & merge newer local cache
          const ansSnap = await getDoc(doc(db, 'exam_answers', sessionDocId));
          const serverAns: Record<string, StudentAnswerEntry> = ansSnap.exists()
            ? ((ansSnap.data().answers as Record<string, StudentAnswerEntry>) || {})
            : {};

          let merged = { ...serverAns };
          const cachedRaw = localCacheKey ? window.localStorage.getItem(localCacheKey) : null;
          if (cachedRaw) {
            try {
              const cached = JSON.parse(cachedRaw) as Record<string, StudentAnswerEntry>;
              Object.entries(cached).forEach(([qId, entry]) => {
                if (!merged[qId] || entry.updatedAtMs > merged[qId].updatedAtMs) {
                  merged[qId] = entry;
                }
              });
            } catch {
              // ignore malformed cache
            }
          }
          setAnswers(merged);

          // Log refresh event
          const nextRefresh = (sessData.refreshCount || 0) + 1;
          await updateDoc(doc(db, 'exam_sessions', sessionDocId), {
            refreshCount: nextRefresh,
            deviceSessionId,
            connectionStatus: 'online',
            lastHeartbeatAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          // Prepare question order (shuffled if configured)
          let prepared = [...rawQuestions];
          if (examData.shuffleQuestions) {
            prepared.sort(() => Math.random() - 0.5);
          }
          if (examData.shuffleOptions) {
            prepared = prepared.map((q) =>
              q.options?.length
                ? { ...q, options: [...q.options].sort(() => Math.random() - 0.5) }
                : q
            );
          }
          setQuestions(prepared);
        }

        // Realtime listener on session to catch extra time granted by Proctor or device conflict
        sessionUnsub = onSnapshot(
          doc(db, 'exam_sessions', sessionDocId),
          (snap) => {
            if (!snap.exists()) return;
            const live = { id: snap.id, ...(snap.data() as Omit<ExamSession, 'id'>) };
            setSession(live);
            if (live.deviceSessionId && live.deviceSessionId !== deviceSessionId) {
              setConflictWarning(true);
            }
            if (live.status === 'terminated') {
              showToast('Sesi ujian dihentikan oleh pengawas', 'error');
              navigate('/exams');
            }
          },
          (err) => console.warn('Session listener:', err.message)
        );
      } catch (err) {
        showToast('Gagal membuka ruang ujian', 'error', formatFirestoreErrorMessage(err));
      } finally {
        setLoading(false);
      }
    };

    loadExamRoom();
    return () => {
      if (sessionUnsub) sessionUnsub();
    };
  }, [examId, profile, sessionDocId, deviceSessionId, localCacheKey, navigate]);

  const handleStartExam = async () => {
    if (!exam || !profile || !sessionDocId) return;
    setLoading(true);
    try {
      const orderIds = questions.map((q) => q.id);
      const baseSession = {
        examId: exam.id,
        examTitle: exam.title,
        userId: profile.uid,
        userName: profile.displayName,
        nisNisn: profile.nisNisn || '',
        classId: profile.classId || '',
        className: profile.className || '',
        attemptNumber,
        status: 'in_progress' as const,
        startedAt: serverTimestamp(),
        durationMinutes: exam.durationMinutes,
        extraMinutes: 0,
        lastHeartbeatAt: serverTimestamp(),
        connectionStatus: 'online' as const,
        answeredCount: 0,
        totalQuestions: questions.length,
        tabSwitchCount: 0,
        refreshCount: 0,
        deviceSessionId,
        questionOrder: orderIds,
        ...(tokenHashAttempt ? { tokenHashAttempt } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'exam_sessions', sessionDocId), baseSession);
      await setDoc(doc(db, 'exam_answers', sessionDocId), {
        sessionId: sessionDocId,
        examId: exam.id,
        userId: profile.uid,
        answers: {},
        updatedAt: serverTimestamp(),
      });

      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Memulai sesi ujian',
        category: 'exam',
        examId: exam.id,
        details: `Percobaan #${attemptNumber}`,
      });

      setStarted(true);
      showToast('Ujian dimulai. Selamat mengerjakan!', 'success');
    } catch (err) {
      showToast('Gagal memulai ujian', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  // Sync answers helper (Firestore + local fallback)
  const persistAnswers = useCallback(
    async (nextAnswers: Record<string, StudentAnswerEntry>) => {
      if (!sessionDocId || !exam || !profile) return;
      if (localCacheKey) {
        window.localStorage.setItem(localCacheKey, JSON.stringify(nextAnswers));
      }

      if (!navigator.onLine) {
        setSaveStatus('offline_queued');
        return;
      }

      setSaveStatus('saving');
      try {
        const answeredCount = Object.values(nextAnswers).filter(
          (a) => a.value !== null && a.value !== '' && !(Array.isArray(a.value) && a.value.length === 0)
        ).length;

        await updateDoc(doc(db, 'exam_answers', sessionDocId), {
          answers: nextAnswers,
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'exam_sessions', sessionDocId), {
          answeredCount,
          lastHeartbeatAt: serverTimestamp(),
          connectionStatus: 'online',
          updatedAt: serverTimestamp(),
        });
        setSaveStatus('saved');
      } catch (err) {
        console.warn('Autosave error:', err);
        setSaveStatus('offline_queued');
      }
    },
    [sessionDocId, exam, profile, localCacheKey]
  );

  const updateQuestionAnswer = (questionId: string, value: AnswerKeyValue | null, flagged?: boolean) => {
    setAnswers((prev) => {
      const existing = prev[questionId];
      const next: Record<string, StudentAnswerEntry> = {
        ...prev,
        [questionId]: {
          value: value !== undefined ? value : existing?.value ?? null,
          flagged: flagged !== undefined ? flagged : existing?.flagged ?? false,
          updatedAtMs: Date.now(),
        },
      };

      if (localCacheKey) {
        window.localStorage.setItem(localCacheKey, JSON.stringify(next));
      }
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      setSaveStatus(navigator.onLine ? 'saving' : 'offline_queued');
      debounceRef.current = window.setTimeout(() => {
        persistAnswers(next);
      }, 1200);

      return next;
    });
  };

  // Online / Offline listeners + auto-flush local queue
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      showToast('Koneksi kembali normal — menyinkronkan jawaban', 'success');
      persistAnswers(answers);
    };
    const onOffline = () => {
      setIsOnline(false);
      setSaveStatus('offline_queued');
      showToast('Koneksi internet terputus. Jawaban tetap disimpan sementara di perangkat.', 'warning');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [answers, persistAnswers]);

  // Tab switch detection & transparent incident logging
  useEffect(() => {
    if (!started || !exam || !profile || !sessionDocId) return;
    const onVisibilityChange = async () => {
      if (document.visibilityState === 'hidden') {
        setTabSwitchCount((prev) => {
          const next = prev + 1;
          updateDoc(doc(db, 'exam_sessions', sessionDocId), {
            tabSwitchCount: next,
            updatedAt: serverTimestamp(),
          }).catch(() => {});

          const incId = generateSafeId('inc');
          setDoc(doc(db, 'proctor_incidents', incId), {
            examId: exam.id,
            examTitle: exam.title,
            sessionId: sessionDocId,
            studentId: profile.uid,
            studentName: profile.displayName,
            type: 'tab_switch',
            description: `Peserta berpindah tab/jendela (${next}/${exam.tabSwitchTolerance ?? 3})`,
            severity: next > (exam.tabSwitchTolerance ?? 3) ? 'high' : 'medium',
            resolved: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});

          showToast(
            `Peringatan: Perpindahan tab tercatat (${next}/${exam.tabSwitchTolerance ?? 3})`,
            'warning'
          );
          return next;
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [started, exam, profile, sessionDocId]);

  const handleSubmitExam = useCallback(
    async (isAutoTimeout = false) => {
      if (submitting || !exam || !profile || !sessionDocId) return;
      if (autoSubmittedRef.current && isAutoTimeout) return;
      if (isAutoTimeout) autoSubmittedRef.current = true;

      setSubmitting(true);
      try {
        if (debounceRef.current) window.clearTimeout(debounceRef.current);
        await persistAnswers(answers);

        await updateDoc(doc(db, 'exam_sessions', sessionDocId), {
          status: 'submitted',
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await logActivity({
          userId: profile.uid,
          userName: profile.displayName,
          userRole: profile.role,
          action: isAutoTimeout ? 'Ujian berakhir otomatis (waktu habis)' : 'Menyelesaikan ujian',
          category: 'exam',
          examId: exam.id,
          details: `Sesi ${sessionDocId}`,
        });

        if (localCacheKey) {
          window.localStorage.removeItem(localCacheKey);
        }

        showToast(
          isAutoTimeout ? 'Waktu ujian habis — jawaban dikirim otomatis' : 'Ujian berhasil diselesaikan',
          'success'
        );
        setConfirmFinishOpen(false);
        navigate(`/grading?examId=${exam.id}`);
      } catch (err) {
        showToast('Gagal mengirim ujian', 'error', formatFirestoreErrorMessage(err));
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, exam, profile, sessionDocId, answers, persistAnswers, localCacheKey, navigate]
  );

  // Server-anchored countdown timer
  useEffect(() => {
    if (!started || !session || !exam || exam.durationMinutes === 0) {
      setRemainingSeconds(null);
      return;
    }

    const startMs = timestampToMs(session.startedAt) || Date.now();
    const totalMs = (exam.durationMinutes + (session.extraMinutes || 0)) * 60 * 1000;

    const tick = () => {
      const serverNowMs = Date.now() + serverOffsetMsRef.current;
      const elapsed = Math.max(0, serverNowMs - startMs);
      const rem = Math.max(0, Math.floor((totalMs - elapsed) / 1000));
      setRemainingSeconds(rem);
      if (rem <= 0 && session.status === 'in_progress') {
        handleSubmitExam(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [started, session, exam, handleSubmitExam]);

  const formatTimer = (secs: number | null) => {
    if (secs === null) return 'Bebas Waktu';
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <p className="text-sm text-slate-500">Mempersiapkan ruang ujian...</p>
      </div>
    );
  }

  if (!exam) return null;

  // Pre-exam instructions screen
  if (!started) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {settings.appName} · {exam.subjectName || 'Ujian'}
              </p>
              <h1 className="font-display text-2xl font-bold mt-1">{exam.title}</h1>
            </div>
            <button
              type="button"
              onClick={() => navigate('/exams')}
              className="text-xs text-slate-500 hover:underline"
            >
              Kembali
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Peserta</p>
              <p className="font-semibold mt-1 truncate">{profile?.displayName}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Jumlah Soal</p>
              <p className="font-mono-num font-bold mt-1">{questions.length} Soal</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Durasi</p>
              <p className="font-mono-num font-bold mt-1">
                {exam.durationMinutes === 0 ? 'Bebas' : `${exam.durationMinutes} Menit`}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Percobaan</p>
              <p className="font-mono-num font-bold mt-1">
                #{attemptNumber} dari {exam.maxAttempts || 1}
              </p>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <p className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
              Petunjuk Pengerjaan
            </p>
            <p>{exam.instructions}</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Waktu berjalan sesuai acuan server dan tidak tereset saat refresh halaman.</li>
              <li>Jawaban tersimpan otomatis setiap perubahan dan disinkronkan ke server.</li>
              <li>Perpindahan tab tercatat untuk pengawas (batas toleransi: {exam.tabSwitchTolerance ?? 3} kali).</li>
            </ul>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/exams')}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleStartExam}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
            >
              Mulai Kerjakan Ujian
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentQ = questions[currentIdx];
  const currentAns = currentQ ? answers[currentQ.id] : undefined;
  const answeredTotal = questions.filter((q) => {
    const a = answers[q.id];
    return a && a.value !== null && a.value !== '' && !(Array.isArray(a.value) && a.value.length === 0);
  }).length;
  const progressPct = questions.length
    ? Math.round((answeredTotal / questions.length) * 100)
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Exam Top Bar */}
      <header className="sticky top-0 z-20 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-sm sm:text-base truncate">{exam.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {profile?.displayName} · Progres {answeredTotal}/{questions.length} ({progressPct}%)
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Save & Connection Status */}
          <div className="hidden sm:flex items-center gap-1.5 text-xs">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-600" />
            )}
            <span className="text-slate-500">
              {saveStatus === 'saving'
                ? 'Menyimpan...'
                : saveStatus === 'offline_queued'
                  ? 'Tersimpan lokal (Offline)'
                  : 'Tersimpan'}
            </span>
          </div>

          <div
            className={`px-3 py-1.5 rounded-lg border font-mono-num text-sm font-bold flex items-center gap-1.5 ${
              remainingSeconds !== null && remainingSeconds < 300
                ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'
            }`}
          >
            <Clock className="w-4 h-4" />
            {formatTimer(remainingSeconds)}
          </div>

          <button
            type="button"
            onClick={() => setConfirmFinishOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            Selesai
          </button>
        </div>
      </header>

      {/* Banners for Offline or Dual-Device */}
      {!isOnline && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-6 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Koneksi internet terputus. Jawaban Anda disimpan sementara di perangkat dan akan otomatis disinkronkan saat koneksi kembali.
        </div>
      )}

      {conflictWarning && (
        <div className="bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-800 px-6 py-2 text-xs text-rose-900 dark:text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          Sesi terdeteksi terbuka pada perangkat atau tab lain. Hindari membuka ujian di dua tempat bersamaan.
        </div>
      )}

      {/* Exam Body */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Question Viewport */}
        <div className="lg:col-span-8 xl:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 flex flex-col justify-between gap-6">
          {currentQ ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                <span className="font-mono-num text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  Soal No. {currentIdx + 1} dari {questions.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateQuestionAnswer(
                      currentQ.id,
                      currentAns?.value ?? null,
                      !currentAns?.flagged
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    currentAns?.flagged
                      ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  {currentAns?.flagged ? 'Ditandai Ragu-Ragu' : 'Tandai untuk Ditinjau'}
                </button>
              </div>

              {currentQ.stimulus && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm">
                  <RichQuestionText text={currentQ.stimulus} />
                </div>
              )}

              {currentQ.tableData && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        {currentQ.tableData.headers.map((h, i) => (
                          <th key={i} className="py-2.5 px-3 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {currentQ.tableData.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => (
                            <td key={cIdx} className="py-2 px-3">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {currentQ.mediaUrl && isSafeUrl(currentQ.mediaUrl) && (
                <div>
                  {currentQ.mediaType === 'image' && (
                    <img
                      src={currentQ.mediaUrl}
                      alt="Lampiran soal"
                      referrerPolicy="no-referrer"
                      className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-800 object-contain"
                    />
                  )}
                  {currentQ.mediaType === 'audio' && (
                    <audio controls src={currentQ.mediaUrl} className="w-full max-w-md" />
                  )}
                  {currentQ.mediaType === 'video' && (
                    <video
                      controls
                      src={currentQ.mediaUrl}
                      className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800"
                    />
                  )}
                </div>
              )}

              <div className="text-base leading-relaxed">
                <RichQuestionText text={currentQ.prompt} />
              </div>

              {currentQ.mathFormula && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <RichQuestionText text={`$$${currentQ.mathFormula}$$`} />
                </div>
              )}

              {/* Answer Input Area per Question Type */}
              <div className="pt-2 space-y-2.5">
                {currentQ.type === 'true_false' && (
                  <div className="grid grid-cols-2 gap-3 max-w-md">
                    {[
                      { val: true, label: 'Benar' },
                      { val: false, label: 'Salah' },
                    ].map((opt) => {
                      const active = currentAns?.value === opt.val;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => updateQuestionAnswer(currentQ.id, opt.val)}
                          className={`py-3 px-4 rounded-xl border text-sm font-semibold transition-colors ${
                            active
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQ.type === 'complex_multiple_choice' && currentQ.options && (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-500">Pilih lebih dari satu jawaban yang benar:</p>
                    {currentQ.options.map((opt) => {
                      const selectedList = Array.isArray(currentAns?.value)
                        ? (currentAns.value as string[])
                        : [];
                      const checked = selectedList.includes(opt.label);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const next = checked
                              ? selectedList.filter((x) => x !== opt.label)
                              : [...selectedList, opt.label];
                            updateQuestionAnswer(currentQ.id, next);
                          }}
                          className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                            checked
                              ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/40'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 ${
                              checked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {checked ? <CheckCircle2 className="w-4 h-4" /> : opt.label}
                          </span>
                          <div className="text-sm">
                            <RichQuestionText text={opt.text} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQ.type === 'matching' && currentQ.matchingLefts && (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500">Pasangkan setiap pernyataan dengan jawaban yang sesuai:</p>
                    {currentQ.matchingLefts.map((left) => {
                      const curMap =
                        currentAns?.value && typeof currentAns.value === 'object' && !Array.isArray(currentAns.value)
                          ? (currentAns.value as Record<string, string>)
                          : {};
                      return (
                        <div
                          key={left.id}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center p-3 rounded-xl border border-slate-200 dark:border-slate-800"
                        >
                          <span className="text-sm font-medium">{left.text}</span>
                          <select
                            value={curMap[left.id] || ''}
                            onChange={(e) =>
                              updateQuestionAnswer(currentQ.id, {
                                ...curMap,
                                [left.id]: e.target.value,
                              })
                            }
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                          >
                            <option value="">-- Pilih Pasangan --</option>
                            {(currentQ.matchingRights || []).map((r, i) => (
                              <option key={i} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}

                {currentQ.type === 'short_answer' && (
                  <input
                    type="text"
                    value={typeof currentAns?.value === 'string' ? currentAns.value : ''}
                    onChange={(e) => updateQuestionAnswer(currentQ.id, e.target.value)}
                    placeholder="Ketik jawaban singkat Anda..."
                    className="w-full max-w-lg px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                )}

                {(currentQ.type === 'essay' || currentQ.type === 'short_essay') && (
                  <div className="space-y-1.5">
                    <textarea
                      rows={currentQ.type === 'essay' ? 7 : 3}
                      value={typeof currentAns?.value === 'string' ? currentAns.value : ''}
                      onChange={(e) => updateQuestionAnswer(currentQ.id, e.target.value)}
                      placeholder="Tuliskan jawaban uraian Anda secara lengkap dan jelas..."
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-xs text-slate-400 tabular-nums">
                      {typeof currentAns?.value === 'string'
                        ? currentAns.value.trim().split(/\s+/).filter(Boolean).length
                        : 0}{' '}
                      kata
                    </p>
                  </div>
                )}

                {currentQ.options &&
                  currentQ.type !== 'complex_multiple_choice' && (
                    <div className="space-y-2.5">
                      {currentQ.options.map((opt) => {
                        const selected = currentAns?.value === opt.label;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateQuestionAnswer(currentQ.id, opt.label)}
                            className={`w-full text-left p-3.5 rounded-xl border flex items-start gap-3 transition-colors ${
                              selected
                                ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/40'
                                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <span
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center text-xs font-bold shrink-0 ${
                                selected
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {opt.label}
                            </span>
                            <div className="text-sm pt-0.5">
                              <RichQuestionText text={opt.text} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
              </div>
            </div>
          ) : null}

          {/* Previous / Next */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              disabled={!exam.allowBackNavigation || currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
              Sebelumnya
            </button>

            {currentIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Berikutnya
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmFinishOpen(true)}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
              >
                Kirim Ujian
              </button>
            )}
          </div>
        </div>

        {/* Question Number Navigator */}
        <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 self-start">
          <div>
            <h2 className="text-sm font-semibold">Navigasi Nomor Soal</h2>
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 mt-2 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const a = answers[q.id];
              const isAnswered =
                a &&
                a.value !== null &&
                a.value !== '' &&
                !(Array.isArray(a.value) && a.value.length === 0);
              const isFlagged = Boolean(a?.flagged);
              const isCurrent = idx === currentIdx;
              const disabledNav = !exam.allowBackNavigation && idx < currentIdx;

              let cls =
                'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300';
              if (isFlagged) {
                cls =
                  'border-amber-500 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300';
              } else if (isAnswered) {
                cls = 'border-emerald-600 bg-emerald-600 text-white';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  disabled={disabledNav}
                  onClick={() => setCurrentIdx(idx)}
                  className={`h-10 rounded-lg border font-mono-num text-xs font-bold transition-all disabled:opacity-40 ${cls} ${
                    isCurrent ? 'ring-2 ring-offset-2 ring-emerald-500 dark:ring-offset-slate-900' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1.5 text-slate-500 dark:text-slate-400">
            <p className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Sudah dijawab
            </p>
            <p className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Ditandai ragu-ragu
            </p>
            <p className="flex items-center gap-2">
              <span className="w-3 h-3 rounded border border-slate-300 inline-block" /> Belum dijawab
            </p>
          </div>
        </aside>
      </div>

      <ConfirmModal
        open={confirmFinishOpen}
        title="Akhiri & Kirim Ujian?"
        message={`Anda telah menjawab ${answeredTotal} dari ${questions.length} soal. Setelah dikirim, jawaban terkunci dan tidak dapat diubah lagi.`}
        confirmLabel="Ya, Kirim Sekarang"
        loading={submitting}
        onCancel={() => setConfirmFinishOpen(false)}
        onConfirm={() => handleSubmitExam(false)}
      />
    </div>
  );
}
