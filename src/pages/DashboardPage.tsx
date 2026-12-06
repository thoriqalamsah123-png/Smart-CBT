import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileUp,
  GraduationCap,
  Play,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import {
  fetchAnnouncements,
  fetchDashboardCounts,
  fetchExamResults,
  fetchExams,
} from '../services/firestoreService';
import type {
  ActivityLogItem,
  AnnouncementItem,
  ExamConfig,
  ExamResult,
  ExamSession,
} from '../types';
import { ROLE_LABELS, formatDateTimeId } from '../utils/crypto';

export function DashboardPage() {
  const { profile, authReady } = useAuth();
  const { settings } = useBranding();

  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState({
    totalPeserta: 0,
    totalGuru: 0,
    totalClasses: 0,
    totalExams: 0,
    ongoingExams: 0,
    completedExams: 0,
  });
  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [sessions, setSessions] = useState<ExamSession[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);

  const isStaff = profile ? ['super_admin', 'admin', 'guru', 'pengawas'].includes(profile.role) : false;

  useEffect(() => {
    if (!authReady || !profile) return;

    let active = true;
    const loadInitial = async () => {
      setLoading(true);
      try {
        const [examList, annList, resultList] = await Promise.all([
          fetchExams(isStaff),
          fetchAnnouncements(isStaff),
          isStaff
            ? fetchExamResults({})
            : fetchExamResults({ userId: profile.uid, publishedOnly: true }),
        ]);

        if (isStaff) {
          const c = await fetchDashboardCounts();
          if (active) setCounts(c);
        }

        if (active) {
          setExams(examList);
          setAnnouncements(annList);
          setResults(resultList);
        }
      } catch (err) {
        console.warn('Dashboard load issue:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadInitial();

    // Realtime listeners for live exam sessions and activity logs (bounded)
    const sessionQuery = isStaff
      ? query(collection(db, 'exam_sessions'), orderBy('updatedAt', 'desc'), limit(60))
      : query(
          collection(db, 'exam_sessions'),
          where('userId', '==', profile.uid),
          limit(20)
        );

    const toMillis = (ts: unknown): number => {
      if (!ts || typeof ts !== 'object') return 0;
      if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      if ('seconds' in ts) return Number((ts as { seconds: number }).seconds) * 1000;
      return 0;
    };

    const unsubSessions = onSnapshot(
      sessionQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamSession, 'id'>) }));
        if (!isStaff) {
          list.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        }
        setSessions(list);
      },
      (err) => console.warn('Session listener:', err.message)
    );

    let unsubLogs: (() => void) | undefined;
    if (isStaff) {
      const logQuery = query(
        collection(db, 'activity_logs'),
        orderBy('createdAt', 'desc'),
        limit(12)
      );
      unsubLogs = onSnapshot(
        logQuery,
        (snap) => {
          setLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLogItem, 'id'>) })));
        },
        (err) => console.warn('Log listener:', err.message)
      );
    }

    return () => {
      active = false;
      unsubSessions();
      if (unsubLogs) unsubLogs();
    };
  }, [authReady, profile, isStaff]);

  const finishedSessionsCount = sessions.filter(
    (s) => s.status === 'submitted' || s.status === 'graded'
  ).length;
  const activeSessionsCount = sessions.filter((s) => s.status === 'in_progress').length;
  const upcomingExamsCount = exams.filter((e) => e.status === 'published').length;
  const avgScore = results.length
    ? Number((results.reduce((a, b) => a + b.totalScore, 0) / results.length).toFixed(1))
    : 0;

  // Chart Data derived strictly from real Firestore results & exams
  const scoreByExamMap = new Map<string, { name: string; total: number; count: number }>();
  results.forEach((r) => {
    const prev = scoreByExamMap.get(r.examId) || {
      name: r.examTitle.slice(0, 18),
      total: 0,
      count: 0,
    };
    prev.total += r.totalScore;
    prev.count += 1;
    scoreByExamMap.set(r.examId, prev);
  });

  const scoreTrendData = Array.from(scoreByExamMap.values()).map((v) => ({
    name: v.name,
    rataRata: Number((v.total / v.count).toFixed(1)),
  }));

  const examStatusData = [
    { status: 'Draft', jumlah: exams.filter((e) => e.status === 'draft').length },
    { status: 'Terjadwal', jumlah: exams.filter((e) => e.status === 'published').length },
    { status: 'Berlangsung', jumlah: exams.filter((e) => e.status === 'ongoing').length },
    { status: 'Selesai', jumlah: exams.filter((e) => e.status === 'completed').length },
  ];

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {profile ? ROLE_LABELS[profile.role] : ''} · {settings.institutionName}
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight mt-1">
            Selamat datang, {profile?.displayName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Periode aktif: {settings.examPeriod} — Tahun Ajaran {settings.academicYear} ({settings.semester})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {profile?.role === 'peserta' ? (
            <Link
              to="/exams"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              Mulai / Lihat Ujian
            </Link>
          ) : (
            <>
              {(profile?.role === 'super_admin' ||
                profile?.role === 'admin' ||
                profile?.role === 'guru') && (
                <>
                  <Link
                    to="/import-docx"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <FileUp className="w-4 h-4 text-amber-600" />
                    Import Word
                  </Link>
                  <Link
                    to="/exam-builder"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    Buat Ujian Baru
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </>
              )}
              {profile?.role === 'pengawas' && (
                <Link
                  to="/proctor"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Pantau Ruang Ujian
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </>
          )}
        </div>
      </div>

      {/* KPI Metrics */}
      {isStaff ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Total Peserta &amp; Guru</span>
              <Users className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{counts.totalPeserta}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {counts.totalGuru} Guru · {counts.totalClasses} Kelas terdaftar
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Status Ujian</span>
              <Calendar className="w-4 h-4 text-amber-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{counts.totalExams}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {counts.ongoingExams} Berlangsung · {upcomingExamsCount} Mendatang · {counts.completedExams} Selesai
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Partisipasi Sesi Ujian</span>
              <Clock className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{finishedSessionsCount}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {activeSessionsCount} Sedang mengerjakan · {Math.max(0, counts.totalPeserta - finishedSessionsCount)} Belum selesai
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Rata-Rata Nilai</span>
              <GraduationCap className="w-4 h-4 text-amber-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{avgScore.toFixed(1)}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Dari {results.length} hasil penilaian tersimpan
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Ujian Tersedia</span>
              <BookOpen className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">
              {exams.filter((e) => e.status === 'published' || e.status === 'ongoing').length}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Siap diikuti atau terjadwal
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Ujian Diselesaikan</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{finishedSessionsCount}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {activeSessionsCount} Sedang berlangsung
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Rata-Rata Nilai Terbit</span>
              <GraduationCap className="w-4 h-4 text-amber-600" />
            </div>
            <p className="mt-2 font-mono-num text-2xl font-bold">{avgScore.toFixed(1)}</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {results.length} hasil dipublikasikan
            </p>
          </div>
        </div>
      )}

      {/* Charts for Staff */}
      {isStaff && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-sm font-semibold mb-4">Perkembangan Rata-Rata Nilai per Ujian</h2>
            {scoreTrendData.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada nilai ujian untuk ditampilkan pada grafik.
              </div>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={scoreTrendData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="rataRata"
                      stroke="#059669"
                      fill="#10b981"
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-sm font-semibold mb-4">Distribusi Status Ujian</h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={examStatusData}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                  <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="jumlah" fill="#d97706" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Grid: Recent Exams + Announcements / Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Ujian Terbaru</h2>
            <Link
              to={isStaff ? '/exam-builder' : '/exams'}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          {exams.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Belum ada jadwal ujian dibuat.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {exams.slice(0, 6).map((exam) => (
                <div
                  key={exam.id}
                  className="py-3 flex items-center justify-between gap-4 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{exam.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {exam.subjectName || 'Umum'} · {exam.questionCount} Soal · {exam.durationMinutes} Menit
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 capitalize">
                      {exam.status}
                    </span>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      KKM {exam.passingScore}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">Pengumuman</h2>
              <Link
                to="/announcements"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Kelola
              </Link>
            </div>
            {announcements.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Belum ada pengumuman terbaru.</p>
            ) : (
              <div className="space-y-3">
                {announcements.slice(0, 3).map((a) => (
                  <div
                    key={a.id}
                    className="pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {a.title}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {a.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isStaff && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold mb-3">Aktivitas Terbaru</h3>
              {logs.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada log aktivitas.</p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto">
                  {logs.slice(0, 6).map((l) => (
                    <div key={l.id} className="text-xs flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {l.userName} — {l.action}
                        </p>
                        {l.details && (
                          <p className="text-slate-500 dark:text-slate-400 truncate">{l.details}</p>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {formatDateTimeId(l.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
