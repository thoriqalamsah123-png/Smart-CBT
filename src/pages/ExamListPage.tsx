import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, IdCard, KeyRound, MapPin, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { subscribeExams } from '../services/firestoreService';
import type { ExamConfig, ExamSession } from '../types';
import { formatDateTimeId, sha256Hex } from '../utils/crypto';

export function ExamListPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [loading, setLoading] = useState(true);

  const [tokenModalExam, setTokenModalExam] = useState<ExamConfig | null>(null);
  const [enteredToken, setEnteredToken] = useState('');
  const [verifying, setVerifying] = useState(false);

  const isStaff = profile ? ['super_admin', 'admin', 'guru', 'pengawas'].includes(profile.role) : false;

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);

    const unsubExams = subscribeExams(
      isStaff,
      (list) => {
        const filtered = isStaff
          ? list
          : list.filter(
              (e) =>
                (e.status === 'published' || e.status === 'ongoing') &&
                (!e.targetClassIds?.length ||
                  (profile.classId && e.targetClassIds.includes(profile.classId)))
            );
        setExams(filtered);
        setLoading(false);
      },
      (msg) => {
        showToast('Gagal memuat ujian', 'error', msg);
        setLoading(false);
      }
    );

    const sessQuery = query(
      collection(db, 'exam_sessions'),
      where('userId', '==', profile.uid),
      limit(50)
    );
    const unsubSessions = onSnapshot(
      sessQuery,
      (snap) => {
        setSessions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamSession, 'id'>) }))
        );
      },
      (err) => {
        showToast('Gagal memantau sesi ujian', 'error', formatFirestoreErrorMessage(err));
      }
    );

    return () => {
      unsubExams();
      unsubSessions();
    };
  }, [authReady, profile, isStaff]);

  const handleEnterExam = (exam: ExamConfig) => {
    const activeSession = sessions.find(
      (s) => s.examId === exam.id && s.status === 'in_progress'
    );
    if (activeSession) {
      navigate(`/exam-room/${exam.id}?attempt=${activeSession.attemptNumber}`);
      return;
    }

    const attemptsDone = sessions.filter((s) => s.examId === exam.id).length;
    const maxAttempts = exam.maxAttempts || 1;
    if (attemptsDone >= maxAttempts && !isStaff) {
      showToast(`Batas percobaan (${maxAttempts}x) telah tercapai`, 'warning');
      return;
    }

    if (exam.requireToken && !isStaff) {
      setTokenModalExam(exam);
      setEnteredToken('');
      return;
    }

    navigate(`/exam-room/${exam.id}?attempt=${attemptsDone + 1}`);
  };

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenModalExam) return;
    setVerifying(true);
    try {
      const hash = await sha256Hex(
        `${tokenModalExam.id}:${enteredToken.trim().toUpperCase()}`
      );
      if (tokenModalExam.tokenHash && hash !== tokenModalExam.tokenHash) {
        showToast('Token ujian tidak valid', 'error');
        return;
      }
      const attemptsDone = sessions.filter((s) => s.examId === tokenModalExam.id).length;
      const targetId = tokenModalExam.id;
      setTokenModalExam(null);
      navigate(`/exam-room/${targetId}?attempt=${attemptsDone + 1}&t=${encodeURIComponent(hash)}`);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Daftar Ujian &amp; Try Out</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Pilih jadwal ujian atau latihan mandiri yang tersedia untuk akun Anda.
          </p>
        </div>
        <Link
          to="/exam-cards"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold self-start whitespace-nowrap"
        >
          <IdCard className="w-4 h-4 text-emerald-600" />
          Kartu Peserta &amp; QR
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : exams.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center">
          <p className="text-sm font-medium">Belum ada ujian yang aktif saat ini</p>
          <p className="text-xs text-slate-500 mt-1">
            Silakan periksa pengumuman atau hubungi administrator apabila jadwal belum muncul.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {exams.map((exam) => {
            const mySessions = sessions.filter((s) => s.examId === exam.id);
            const activeSess = mySessions.find((s) => s.status === 'in_progress');
            const attemptsUsed = mySessions.length;
            const maxAttempts = exam.maxAttempts || 1;
            const canRetake = attemptsUsed < maxAttempts;

            return (
              <div
                key={exam.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400 capitalize">
                      {exam.mode}
                    </span>
                    <span className="tabular-nums">
                      {exam.durationMinutes === 0 ? 'Tanpa Batas Waktu' : `${exam.durationMinutes} Menit`}
                    </span>
                  </div>

                  <h2 className="mt-2 font-display text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {exam.title}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {exam.subjectName || 'Umum'} · {exam.questionCount} Soal · KKM {exam.passingScore}
                  </p>

                  {exam.startTime && (
                    <p className="mt-3 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 tabular-nums">
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      {formatDateTimeId(exam.startTime)}
                    </p>
                  )}

                  {exam.roomName && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                      {exam.roomName}
                      {exam.sessionLabel ? ` · ${exam.sessionLabel}` : ''}
                    </p>
                  )}

                  {exam.requireToken && (
                    <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" /> Memerlukan token ujian
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 tabular-nums">
                    Percobaan: {attemptsUsed}/{maxAttempts}
                  </span>

                  {activeSess ? (
                    <button
                      type="button"
                      onClick={() => handleEnterExam(exam)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Lanjutkan Ujian
                    </button>
                  ) : canRetake || isStaff ? (
                    <button
                      type="button"
                      onClick={() => handleEnterExam(exam)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      {attemptsUsed > 0 ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      {attemptsUsed > 0 ? 'Kerjakan Ulang' : 'Buka Ujian'}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> Selesai
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Token Gate Modal */}
      {tokenModalExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleVerifyToken}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-semibold">Masukkan Token Ujian</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dapatkan token dari pengawas ruang untuk memulai <strong>{tokenModalExam.title}</strong>.
            </p>
            <input
              type="text"
              required
              autoFocus
              value={enteredToken}
              onChange={(e) => setEnteredToken(e.target.value)}
              placeholder="Contoh: CBT2026"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono uppercase text-center tracking-widest"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTokenModalExam(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={verifying}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                Verifikasi &amp; Masuk
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
