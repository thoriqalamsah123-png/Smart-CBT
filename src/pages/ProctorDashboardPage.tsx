import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Eye, PlusCircle, ShieldAlert } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { fetchExams, logActivity } from '../services/firestoreService';
import type { ExamConfig, ExamSession, ProctorIncidentItem } from '../types';
import { formatDateTimeId, generateSafeId } from '../utils/crypto';

export function ProctorDashboardPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('');
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [incidents, setIncidents] = useState<ProctorIncidentItem[]>([]);

  const [reportText, setReportText] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  useEffect(() => {
    fetchExams(true)
      .then((list) => {
        setExams(list);
        if (list.length) setSelectedExamId(list[0].id);
      })
      .catch((err) => {
        showToast('Gagal memuat daftar ujian', 'error', formatFirestoreErrorMessage(err));
      });
  }, []);

  useEffect(() => {
    if (!authReady || !profile || !selectedExamId) return;

    const toMillis = (ts: unknown): number => {
      if (!ts || typeof ts !== 'object') return 0;
      if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      if ('seconds' in ts) return Number((ts as { seconds: number }).seconds) * 1000;
      return 0;
    };

    const sessQ = query(
      collection(db, 'exam_sessions'),
      where('examId', '==', selectedExamId),
      limit(150)
    );
    const unsubSess = onSnapshot(
      sessQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ExamSession, 'id'>) }))
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setSessions(list);
      },
      (err) => console.warn('Proctor session stream:', err.message)
    );

    const incQ = query(
      collection(db, 'proctor_incidents'),
      where('examId', '==', selectedExamId),
      limit(60)
    );
    const unsubInc = onSnapshot(
      incQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ProctorIncidentItem, 'id'>) }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setIncidents(list);
      },
      (err) => console.warn('Incident stream:', err.message)
    );

    return () => {
      unsubSess();
      unsubInc();
    };
  }, [authReady, profile, selectedExamId]);

  const selectedExam = exams.find((e) => e.id === selectedExamId);

  const handleGrantExtraTime = async (session: ExamSession, minutes: number) => {
    if (!profile) return;
    if (selectedExam && selectedExam.allowProctorExtraTime === false && profile.role === 'pengawas') {
      showToast('Administrator tidak mengizinkan penambahan waktu pada ujian ini', 'warning');
      return;
    }
    try {
      await updateDoc(doc(db, 'exam_sessions', session.id), {
        extraMinutes: (session.extraMinutes || 0) + minutes,
        updatedAt: serverTimestamp(),
      });
      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: `Menambah waktu ujian +${minutes} menit`,
        category: 'proctor',
        examId: session.examId,
        details: session.userName,
      });
      showToast(`Tambahan waktu +${minutes} menit diberikan kepada ${session.userName}`, 'success');
    } catch (err) {
      showToast('Gagal menambah waktu', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleManualIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedExam || !reportText.trim()) return;
    const stu = sessions.find((s) => s.userId === reportStudentId);
    const id = generateSafeId('inc');
    try {
      await setDoc(doc(db, 'proctor_incidents', id), {
        examId: selectedExam.id,
        examTitle: selectedExam.title,
        sessionId: stu?.id || '',
        studentId: stu?.userId || 'general',
        studentName: stu?.userName || 'Umum / Ruang Ujian',
        supervisorId: profile.uid,
        supervisorName: profile.displayName,
        type: 'manual_report',
        description: reportText.trim(),
        severity: 'medium',
        resolved: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportText('');
      showToast('Laporan kendala pengawas tersimpan', 'success');
    } catch (err) {
      showToast('Gagal menyimpan laporan', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const inProgressCount = sessions.filter((s) => s.status === 'in_progress').length;
  const completedCount = sessions.filter(
    (s) => s.status === 'submitted' || s.status === 'graded'
  ).length;
  const offlineCount = sessions.filter((s) => s.connectionStatus === 'offline').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Dashboard Pengawas Ujian
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Pantau status peserta secara realtime, progres pengerjaan, kendala koneksi, dan catatan aktivitas.
          </p>
        </div>

        <select
          value={selectedExamId}
          onChange={(e) => setSelectedExamId(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs self-start"
        >
          {exams.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </div>

      {/* Proctor Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Sedang Mengerjakan</p>
          <p className="font-mono-num text-2xl font-bold mt-1 text-amber-600">{inProgressCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Sudah Selesai</p>
          <p className="font-mono-num text-2xl font-bold mt-1 text-emerald-600">{completedCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Koneksi Terputus</p>
          <p className="font-mono-num text-2xl font-bold mt-1 text-rose-600">{offlineCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500">Catatan Gangguan</p>
          <p className="font-mono-num text-2xl font-bold mt-1">{incidents.length}</p>
        </div>
      </div>

      {/* Live Sessions Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Eye className="w-4 h-4 text-emerald-600" /> Pemantauan Sesi Peserta
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{sessions.length} sesi</span>
          </div>
          {sessions.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Belum ada peserta yang memulai ujian ini.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <tr>
                  <th className="py-3 px-4 font-semibold">Peserta</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Progres</th>
                  <th className="py-3 px-4 font-semibold">Pindah Tab</th>
                  <th className="py-3 px-4 text-right font-semibold">Tambahan Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold">{s.userName}</p>
                      <p className="text-slate-500">
                        {s.className || '-'} · {s.nisNisn || '-'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          s.status === 'in_progress'
                            ? 'text-amber-600'
                            : s.status === 'submitted' || s.status === 'graded'
                              ? 'text-emerald-600'
                              : 'text-rose-600'
                        }`}
                      >
                        {s.status === 'in_progress'
                          ? 'Mengerjakan'
                          : s.status === 'submitted' || s.status === 'graded'
                            ? 'Selesai'
                            : 'Dihentikan'}
                      </span>
                      {s.extraMinutes > 0 && (
                        <span className="block text-[11px] text-slate-400">
                          +{s.extraMinutes} mnt
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono-num">
                      {s.answeredCount ?? 0}/{s.totalQuestions}
                    </td>
                    <td className="py-3 px-4 font-mono-num">
                      <span
                        className={
                          (s.tabSwitchCount || 0) > (selectedExam?.tabSwitchTolerance ?? 3)
                            ? 'text-rose-600 font-bold'
                            : ''
                        }
                      >
                        {s.tabSwitchCount ?? 0}x
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {s.status === 'in_progress' && (
                        <button
                          type="button"
                          onClick={() => handleGrantExtraTime(s, 10)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                        >
                          <Clock className="w-3 h-3" /> +10 mnt
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Proctor Incident Report & Feed */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleManualIncident}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <PlusCircle className="w-4 h-4 text-amber-600" /> Catat Laporan Kendala
            </h3>
            <select
              value={reportStudentId}
              onChange={(e) => setReportStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="">-- Umum / Semua Peserta --</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.userId}>
                  {s.userName}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              required
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Contoh: Peserta mengalami pemadaman listrik lokal selama 5 menit..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Simpan Laporan
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-rose-600" /> Log Gangguan &amp; Aktivitas
            </h3>
            {incidents.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada gangguan tercatat.</p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        {inc.studentName || 'Peserta'}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {formatDateTimeId(inc.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{inc.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
