import React, { useEffect, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  Printer,
  Upload,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import {
  fetchClasses,
  fetchExamResults,
  fetchExamSessions,
  fetchExams,
  fetchQuestions,
  fetchSubjects,
  fetchUsersPaginated,
  logActivity,
} from '../services/firestoreService';
import {
  exportQuestionsToExcel,
  exportResultsToExcel,
  exportResultsToPdf,
  exportUsersToExcel,
} from '../services/exportService';
import type { ExamConfig, ExamResult } from '../types';
import { formatDateTimeId, generateSafeId } from '../utils/crypto';
import { ConfirmModal } from '../components/ConfirmModal';

interface BackupHistoryItem {
  id: string;
  actionType: 'export' | 'restore';
  scope: string;
  itemCount: number;
  notes?: string;
  createdByName?: string;
  createdAt?: unknown;
}

export function ReportsBackupPage() {
  const { profile } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [results, setResults] = useState<ExamResult[]>([]);
  const [backupLogs, setBackupLogs] = useState<BackupHistoryItem[]>([]);
  const [selectedExamId, setSelectedExamId] = useState('all');
  const [reportFilter, setReportFilter] = useState<'all' | 'passed' | 'failed'>('all');

  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    data: Record<string, Record<string, unknown>[]>;
    totalCount: number;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);

  const isSuperAdmin = profile?.role === 'super_admin';

  const loadAll = async () => {
    try {
      const [examsRes, resultsRes] = await Promise.allSettled([
        fetchExams(true),
        fetchExamResults({}),
      ]);
      const failures: string[] = [];

      if (examsRes.status === 'fulfilled') {
        setExams(examsRes.value);
      } else {
        failures.push(formatFirestoreErrorMessage(examsRes.reason));
      }

      if (resultsRes.status === 'fulfilled') {
        setResults(resultsRes.value);
      } else {
        failures.push(formatFirestoreErrorMessage(resultsRes.reason));
      }

      if (isSuperAdmin) {
        try {
          const bSnap = await getDocs(
            query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(20))
          );
          setBackupLogs(
            bSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupHistoryItem, 'id'>) }))
          );
        } catch (err) {
          failures.push(formatFirestoreErrorMessage(err));
        }
      }

      if (failures.length > 0) {
        showToast('Sebagian data laporan gagal dimuat', 'error', failures[0]);
      }
    } catch (err) {
      showToast('Gagal memuat laporan', 'error', formatFirestoreErrorMessage(err));
    }
  };

  useEffect(() => {
    loadAll();
  }, [isSuperAdmin]);

  const filteredResults = results.filter((r) => {
    const matchExam = selectedExamId === 'all' || r.examId === selectedExamId;
    const matchStatus =
      reportFilter === 'all' ||
      (reportFilter === 'passed' && r.passed) ||
      (reportFilter === 'failed' && !r.passed);
    return matchExam && matchStatus;
  });

  const handleExportFullBackup = async () => {
    if (!profile) return;
    try {
      const [uRes, cls, subjs, qList, eList, rList, sList] = await Promise.all([
        fetchUsersPaginated({ limitCount: 200 }),
        fetchClasses(),
        fetchSubjects(),
        fetchQuestions({ limitCount: 200 }),
        fetchExams(true),
        fetchExamResults({}),
        fetchExamSessions(),
      ]);

      const payload = {
        exportedAt: new Date().toISOString(),
        appName: settings.appName,
        collections: {
          classes: cls,
          subjects: subjs,
          questions: qList,
          exams: eList,
          exam_results: rList,
          exam_sessions: sList,
          users_summary: uRes.items,
        },
      };

      const itemCount =
        cls.length + subjs.length + qList.length + eList.length + rList.length;

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup_${settings.appName.replace(/\s+/g, '_')}_${new Date()
        .toISOString()
        .slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (isSuperAdmin) {
        const bId = generateSafeId('bkp');
        await setDoc(doc(db, 'backups', bId), {
          actionType: 'export',
          scope: 'full_json_snapshot',
          itemCount,
          notes: 'Ekspor penuh bank soal, kelas, mapel, ujian, dan hasil',
          createdBy: profile.uid,
          createdByName: profile.displayName,
          createdAt: serverTimestamp(),
        });
      }

      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Melakukan backup database JSON',
        category: 'backup',
        details: `${itemCount} dokumen diekspor`,
      });
      showToast(`Backup selesai (${itemCount} dokumen)`, 'success');
      await loadAll();
    } catch (err) {
      showToast('Gagal mengekspor backup', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
        throw new Error('Struktur file backup JSON tidak valid.');
      }
      const cols = parsed.collections as Record<string, Record<string, unknown>[]>;
      const restorableKeys = ['classes', 'subjects'];
      const totalCount = restorableKeys.reduce(
        (acc, k) => acc + (Array.isArray(cols[k]) ? cols[k].length : 0),
        0
      );
      setPendingRestore({ fileName: file.name, data: cols, totalCount });
    } catch (err) {
      showToast('File backup tidak valid', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = '';
    }
  };

  const executeValidatedRestore = async () => {
    if (!pendingRestore || !profile) return;
    setRestoring(true);
    try {
      // Non-destructive merge restore for validated master collections (classes, subjects)
      const batch = writeBatch(db);
      let restored = 0;

      for (const colName of ['classes', 'subjects'] as const) {
        const items = pendingRestore.data[colName];
        if (!Array.isArray(items)) continue;
        for (const item of items.slice(0, 150)) {
          const id = typeof item.id === 'string' ? item.id : generateSafeId(colName);
          const clean = { ...item };
          delete clean.id;
          batch.set(
            doc(db, colName, id),
            {
              ...clean,
              createdBy: profile.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          restored++;
        }
      }

      await batch.commit();

      if (isSuperAdmin) {
        const bId = generateSafeId('rst');
        await setDoc(doc(db, 'backups', bId), {
          actionType: 'restore',
          scope: 'classes_subjects_merge',
          itemCount: restored,
          notes: `Restore aman (merge) dari ${pendingRestore.fileName}`,
          createdBy: profile.uid,
          createdByName: profile.displayName,
          createdAt: serverTimestamp(),
        });
      }

      showToast(`${restored} data berhasil direstore secara aman (non-destruktif)`, 'success');
      setPendingRestore(null);
      await loadAll();
    } catch (err) {
      showToast('Restore gagal', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          Laporan Evaluasi &amp; Backup Data
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Unduh rekapitulasi resmi dalam format PDF, Excel XLSX, CSV, serta lakukan backup/restore database.
        </p>
      </div>

      {/* Report Export Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="all">Semua Ujian</option>
              {exams.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </select>
            <select
              value={reportFilter}
              onChange={(e) => setReportFilter(e.target.value as 'all' | 'passed' | 'failed')}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="all">Semua Status Kelulusan</option>
              <option value="passed">Peserta Lulus / Tuntas</option>
              <option value="failed">Belum Tuntas</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportResultsToPdf(filteredResults, settings, 'Rekap Hasil Evaluasi CBT')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Unduh PDF
            </button>
            <button
              type="button"
              onClick={() => exportResultsToExcel(filteredResults, 'Rekap_Nilai_CBT', 'xlsx')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Export XLSX
            </button>
            <button
              type="button"
              onClick={() => exportResultsToExcel(filteredResults, 'Rekap_Nilai_CBT', 'csv')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak
            </button>
          </div>
        </div>
      </div>

      {/* Printable Report Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src={settings.logoUrl}
              alt={settings.appName}
              className="w-10 h-10 rounded-lg object-cover"
            />
            <div>
              <h2 className="font-display font-bold text-base">{settings.institutionName}</h2>
              <p className="text-xs text-slate-500">
                {settings.appName} · {settings.examPeriod} ({settings.academicYear})
              </p>
            </div>
          </div>
          <span className="text-xs font-mono-num text-slate-500">
            Total Baris: {filteredResults.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <tr>
                <th className="py-2.5 px-3">No</th>
                <th className="py-2.5 px-3">Nama Peserta</th>
                <th className="py-2.5 px-3">Kelas</th>
                <th className="py-2.5 px-3">Ujian</th>
                <th className="py-2.5 px-3">Nilai</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredResults.map((r, i) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-3 font-mono-num">{i + 1}</td>
                  <td className="py-2.5 px-3 font-medium">{r.userName}</td>
                  <td className="py-2.5 px-3">{r.className || '-'}</td>
                  <td className="py-2.5 px-3">{r.examTitle}</td>
                  <td className="py-2.5 px-3 font-mono-num font-bold">{r.totalScore.toFixed(1)}</td>
                  <td className="py-2.5 px-3">{r.passed ? 'Lulus' : 'Belum Tuntas'}</td>
                </tr>
              ))}
              {filteredResults.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Tidak ada data hasil pada filter ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Backup & Restore Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2">
              <DatabaseBackup className="w-5 h-5 text-emerald-600" /> Backup &amp; Restore Database
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Ekspor cadangan penuh JSON/Excel atau restore tervalidasi (mode merge aman tanpa menghapus data aktif).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const q = await fetchQuestions({ limitCount: 200 });
                exportQuestionsToExcel(q, 'Backup_Bank_Soal');
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Backup Soal (XLSX)
            </button>
            <button
              type="button"
              onClick={async () => {
                const u = await fetchUsersPaginated({ limitCount: 200 });
                exportUsersToExcel(u.items, 'Backup_Peserta');
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Backup Peserta (XLSX)
            </button>
            <button
              type="button"
              onClick={handleExportFullBackup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Backup Lengkap (JSON)
            </button>
            {isSuperAdmin && (
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={handleSelectRestoreFile}
                  className="hidden"
                />
              </label>
            )}
          </div>
        </div>

        {isSuperAdmin && backupLogs.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold mb-2">Riwayat Backup &amp; Restore</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {backupLogs.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between gap-4">
                  <span>
                    <strong className="uppercase">{b.actionType}</strong> · {b.notes || b.scope} ({b.itemCount} item)
                  </span>
                  <span className="text-slate-400 tabular-nums">{formatDateTimeId(b.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingRestore)}
        title="Konfirmasi Restore Data"
        message={`File "${pendingRestore?.fileName}" berisi ${pendingRestore?.totalCount ?? 0} data master (kelas & mata pelajaran) yang akan digabungkan (merge) secara aman tanpa menghapus database yang ada. Lanjutkan?`}
        variant="warning"
        confirmLabel="Jalankan Restore"
        loading={restoring}
        onCancel={() => setPendingRestore(null)}
        onConfirm={executeValidatedRestore}
      />
    </div>
  );
}
