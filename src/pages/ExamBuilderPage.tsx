import React, { useEffect, useState } from 'react';
import { Calendar, Check, IdCard, Plus, Shuffle, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import {
  createNotificationBroadcast,
  deleteExamCascade,
  logActivity,
  subscribeClasses,
  subscribeExams,
  subscribeQuestions,
  subscribeSubjects,
  subscribeUsers,
} from '../services/firestoreService';
import type {
  ClassGroup,
  ExamConfig,
  ExamMode,
  ExamStatus,
  QuestionItem,
  SanitizedExamQuestion,
  Subject,
  UserProfile,
} from '../types';
import { QUESTION_TYPE_LABELS, generateSafeId, sha256Hex } from '../utils/crypto';
import { ConfirmModal } from '../components/ConfirmModal';

export function ExamBuilderPage() {
  const { profile, authReady } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [supervisors, setSupervisors] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<ExamMode>('tryout');
  const [subjectId, setSubjectId] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [passingScore, setPassingScore] = useState(75);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [allowBackNavigation, setAllowBackNavigation] = useState(true);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [requireToken, setRequireToken] = useState(false);
  const [examToken, setExamToken] = useState('CBT2026');
  const [roomName, setRoomName] = useState('Ruang Ujian 01');
  const [roomLocation, setRoomLocation] = useState('Gedung Utama CBT');
  const [sessionLabel, setSessionLabel] = useState('Sesi 1');
  const [instructions, setInstructions] = useState(
    'Bacalah setiap soal dengan teliti. Jawaban Anda tersimpan otomatis selama koneksi internet stabil.'
  );
  const [status, setStatus] = useState<ExamStatus>('published');
  const [publishResults, setPublishResults] = useState(true);
  const [showRanking, setShowRanking] = useState(true);
  const [showAnswersAfterSubmit, setShowAnswersAfterSubmit] = useState(false);
  const [tabTolerance, setTabTolerance] = useState(3);
  const [allowProctorExtraTime, setAllowProctorExtraTime] = useState(true);

  // Question selection
  const [selectionMode, setSelectionMode] = useState<'manual' | 'random'>('manual');
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<Set<string>>(new Set());
  const [randomCount, setRandomCount] = useState(10);
  const [randomDiff, setRandomDiff] = useState<string>('all');
  const [assignedSupervisorId, setAssignedSupervisorId] = useState('');

  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);
    const unsubs = [
      subscribeExams(
        true,
        (items) => {
          setExams(items);
          setLoading(false);
        },
        (msg) => {
          showToast('Gagal memuat ujian', 'error', msg);
          setLoading(false);
        }
      ),
      subscribeSubjects(
        (items) => {
          setSubjects(items);
          setSubjectId((prev) => prev || items[0]?.id || '');
        },
        (msg) => showToast('Gagal memuat mata pelajaran', 'error', msg)
      ),
      subscribeClasses(
        (items) => setClasses(items),
        (msg) => showToast('Gagal memuat kelas', 'error', msg)
      ),
      subscribeQuestions(
        { limitCount: 200 },
        (items) => setQuestions(items.filter((q) => q.status === 'active')),
        (msg) => showToast('Gagal memuat daftar soal', 'error', msg)
      ),
      subscribeUsers(
        { roleFilter: 'pengawas', limitCount: 50 },
        (items) => setSupervisors(items),
        (msg) => showToast('Gagal memuat pengawas', 'error', msg)
      ),
    ];

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, profile]);

  const subjectQuestions = questions.filter((q) => !subjectId || q.subjectId === subjectId);

  const handleRandomPick = () => {
    const pool = subjectQuestions.filter(
      (q) => randomDiff === 'all' || q.difficulty === randomDiff
    );
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const picked = shuffled.slice(0, Math.min(randomCount, shuffled.length));
    setSelectedQuestionIds(new Set(picked.map((p) => p.id)));
    showToast(`${picked.length} soal dipilih secara acak`, 'info');
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const chosenQuestions = questions.filter((q) => selectedQuestionIds.has(q.id));
    if (chosenQuestions.length === 0) {
      showToast('Pilih minimal 1 soal untuk ujian ini', 'warning');
      return;
    }

    setSaving(true);
    try {
      const examId = generateSafeId('exam');
      const subj = subjects.find((s) => s.id === subjectId);
      const tokenTrimmed = examToken.trim().toUpperCase();
      const tokenHash = requireToken && tokenTrimmed
        ? await sha256Hex(`${examId}:${tokenTrimmed}`)
        : undefined;

      const totalMaxScore = chosenQuestions.reduce((sum, q) => sum + Number(q.weight || 1), 0);
      const hasEssay = chosenQuestions.some(
        (q) => q.type === 'essay' || q.type === 'short_essay'
      );

      // Build sanitized exam_papers (NO answer keys, NO explanation!)
      const sanitizedQuestions: SanitizedExamQuestion[] = chosenQuestions.map((q, idx) => {
        const rights = q.matchingPairs?.map((p) => p.right) ?? [];
        const shuffledRights = [...rights].sort(() => Math.random() - 0.5);
        return {
          id: q.id,
          type: q.type,
          difficulty: q.difficulty,
          weight: q.weight,
          stimulus: q.stimulus,
          prompt: q.prompt,
          mediaUrl: q.mediaUrl,
          mediaType: q.mediaType,
          tableData: q.tableData,
          mathFormula: q.mathFormula,
          options: q.options,
          matchingLefts: q.matchingPairs?.map((p) => ({ id: p.id, text: p.left })),
          matchingRights: shuffledRights.length ? shuffledRights : undefined,
          order: idx + 1,
        };
      });

      // Build isolated exam_secrets (keys & explanation strictly isolated!)
      const keysMap: Record<string, unknown> = {};
      const practiceMap: Record<string, unknown> = {};
      chosenQuestions.forEach((q) => {
        keysMap[q.id] = {
          type: q.type,
          weight: q.weight,
          answerKey: q.answerKey,
          scoringConfig: q.scoringConfig ?? {},
          explanation: q.explanation ?? '',
          prompt: q.prompt.slice(0, 140),
        };
        practiceMap[q.id] = {
          answerKey: q.answerKey.value,
          explanation: q.explanation ?? '',
        };
      });

      const batch = writeBatch(db);
      const examPayload = Object.fromEntries(
        Object.entries({
          title: title.trim(),
          description: description.trim() || undefined,
          mode,
          subjectId: subj?.id || subjectId || 'general',
          subjectName: subj?.name || 'Umum',
          teacherId: profile.uid,
          teacherName: profile.displayName,
          academicYear: settings.academicYear,
          semester: settings.semester,
          targetClassIds: selectedClasses,
          startTime: startTime || undefined,
          endTime: endTime || undefined,
          durationMinutes: mode === 'practice' ? 0 : Number(durationMinutes),
          questionCount: chosenQuestions.length,
          passingScore: Number(passingScore),
          shuffleQuestions,
          shuffleOptions,
          allowBackNavigation,
          maxAttempts: Number(maxAttempts) || 1,
          requireToken,
          tokenHash,
          requirePassword: false,
          instructions: instructions.trim(),
          status,
          publishResults,
          showRanking,
          showAnswersAfterSubmit,
          tabSwitchTolerance: Number(tabTolerance),
          allowProctorExtraTime,
          hasEssayQuestions: hasEssay,
          totalMaxScore,
          roomName: roomName.trim() || undefined,
          roomLocation: roomLocation.trim() || undefined,
          sessionLabel: sessionLabel.trim() || undefined,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: profile.uid,
        }).filter(([, v]) => v !== undefined)
      );

      batch.set(doc(db, 'exams', examId), examPayload);
      batch.set(doc(db, 'exam_papers', examId), {
        examId,
        questions: sanitizedQuestions,
        updatedAt: serverTimestamp(),
        updatedBy: profile.uid,
      });
      batch.set(
        doc(db, 'exam_secrets', examId),
        Object.fromEntries(
          Object.entries({
            examId,
            examToken: requireToken ? tokenTrimmed : undefined,
            keys: keysMap,
            updatedAt: serverTimestamp(),
            updatedBy: profile.uid,
          }).filter(([, v]) => v !== undefined)
        )
      );

      if (showAnswersAfterSubmit) {
        batch.set(doc(db, 'practice_solutions', examId), {
          examId,
          solutions: practiceMap,
          updatedAt: serverTimestamp(),
          updatedBy: profile.uid,
        });
      }

      if (assignedSupervisorId) {
        const sup = supervisors.find((s) => s.uid === assignedSupervisorId);
        if (sup) {
          const assignId = generateSafeId('sup');
          batch.set(doc(db, 'exam_supervisors', assignId), {
            examId,
            examTitle: title.trim(),
            supervisorId: sup.uid,
            supervisorName: sup.displayName,
            roomName: roomName.trim() || 'Ruang Utama',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: profile.uid,
          });
        }
      }

      await batch.commit();

      if (status === 'published' || status === 'ongoing') {
        await createNotificationBroadcast({
          recipientId: 'all',
          targetRole: 'peserta',
          type: 'exam_new',
          title: `Ujian Baru: ${title.trim()}`,
          message: `${subj?.name || 'Ujian'} (${chosenQuestions.length} soal) telah dijadwalkan.`,
          examId,
          createdBy: profile.uid,
        });
      }

      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Membuat jadwal ujian baru',
        category: 'exam',
        examId,
        details: `${title.trim()} (${chosenQuestions.length} soal)`,
      });

      showToast('Ujian berhasil dibuat & kunci soal terisolasi', 'success');
      setFormOpen(false);
      setTitle('');
      setSelectedQuestionIds(new Set());
    } catch (err) {
      showToast('Gagal menyimpan ujian', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const updateExamStatus = async (exam: ExamConfig, nextStatus: ExamStatus) => {
    if (!profile) return;
    try {
      await setDoc(
        doc(db, 'exams', exam.id),
        { status: nextStatus, updatedAt: serverTimestamp() },
        { merge: true }
      );
      showToast(`Status ujian diubah ke ${nextStatus}`, 'success');
      setExams((prev) =>
        prev.map((item) => (item.id === exam.id ? { ...item, status: nextStatus } : item))
      );
    } catch (err) {
      showToast('Gagal mengubah status', 'error', formatFirestoreErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Pembuatan &amp; Penjadwalan Ujian
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Atur mode Try Out, ujian terjadwal, token akses, acak soal/opsi, serta isolasi kunci jawaban.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <Link
            to="/exam-cards"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
          >
            <IdCard className="w-4 h-4 text-emerald-600" />
            Cetak Kartu Peserta
          </Link>
          <button
            type="button"
            onClick={() => setFormOpen((p) => !p)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {formOpen ? 'Tutup Form Ujian' : 'Buat Ujian Baru'}
          </button>
        </div>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSaveExam}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6"
        >
          <h2 className="text-base font-semibold border-b border-slate-200 dark:border-slate-800 pb-3">
            Konfigurasi Ujian Baru
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Nama Ujian</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Try Out UTBK SNBT Gelombang 1"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Mode Ujian</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ExamMode)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="tryout">Mode Try Out Resmi</option>
                <option value="scheduled">Ujian Terjadwal</option>
                <option value="practice">Latihan Mandiri (Tanpa Batas Waktu)</option>
                <option value="token">Ujian Token</option>
                <option value="class">Ujian Per Kelas</option>
                <option value="combined">Ujian Gabungan</option>
                <option value="remedial">Mode Remedial</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Mata Pelajaran</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">Semua / Umum</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Waktu Mulai</label>
              <input
                type="datetime-local"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Waktu Selesai</label>
              <input
                type="datetime-local"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Durasi (Menit) {mode === 'practice' && '— Nonaktif pada Latihan'}
              </label>
              <input
                type="number"
                min={1}
                max={600}
                disabled={mode === 'practice'}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs disabled:opacity-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">KKM / Nilai Minimum (0–100)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1">Maks Percobaan</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Toleransi Tab</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={tabTolerance}
                  onChange={(e) => setTabTolerance(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Kelas Peserta (Kosong = Semua Kelas)</label>
              <div className="flex flex-wrap gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 min-h-[48px]">
                {classes.map((c) => {
                  const active = selectedClasses.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setSelectedClasses((prev) =>
                          active ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        active
                          ? 'bg-emerald-600 border-emerald-600 text-white font-semibold'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
                {classes.length === 0 && (
                  <span className="text-xs text-slate-400">Belum ada kelas terdaftar</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Status Awal</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ExamStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="published">Terjadwal / Publish</option>
                  <option value="ongoing">Sedang Berlangsung (Buka Sekarang)</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tugaskan Pengawas</label>
                <select
                  value={assignedSupervisorId}
                  onChange={(e) => setAssignedSupervisorId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">-- Opsional --</option>
                  {supervisors.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {s.displayName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Ruang Ujian (Untuk Kartu Peserta)</label>
              <input
                type="text"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Contoh: Ruang Ujian 01 / Lab CBT"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Lokasi / Gedung</label>
              <input
                type="text"
                value={roomLocation}
                onChange={(e) => setRoomLocation(e.target.value)}
                placeholder="Contoh: Gedung A Lantai 2"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Sesi / Gelombang</label>
              <input
                type="text"
                value={sessionLabel}
                onChange={(e) => setSessionLabel(e.target.value)}
                placeholder="Contoh: Sesi 1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 text-xs pt-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
              />
              Acak urutan soal
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
              />
              Acak pilihan jawaban
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allowBackNavigation}
                onChange={(e) => setAllowBackNavigation(e.target.checked)}
              />
              Boleh kembali ke soal sebelumnya
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={publishResults}
                onChange={(e) => setPublishResults(e.target.checked)}
              />
              Publikasikan nilai ke peserta
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showRanking}
                onChange={(e) => setShowRanking(e.target.checked)}
              />
              Aktifkan papan peringkat
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={showAnswersAfterSubmit}
                onChange={(e) => setShowAnswersAfterSubmit(e.target.checked)}
              />
              Tampilkan pembahasan usai ujian
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={allowProctorExtraTime}
                onChange={(e) => setAllowProctorExtraTime(e.target.checked)}
              />
              Izinkan pengawas tambah waktu
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={requireToken}
                onChange={(e) => setRequireToken(e.target.checked)}
              />
              Wajib Token Ujian
            </label>
          </div>

          {requireToken && (
            <div className="max-w-xs">
              <label className="block text-xs font-medium mb-1">Token Ujian (Akan di-hash SHA-256)</label>
              <input
                type="text"
                required
                value={examToken}
                onChange={(e) => setExamToken(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono uppercase"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Petunjuk Pengerjaan Ujian</label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>

          {/* Question Picker */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">
                  Penyusunan Soal ({selectedQuestionIds.size} terpilih)
                </h3>
                <p className="text-xs text-slate-500">
                  Pilih manual dari bank soal atau ambil acak berdasarkan tingkat kesulitan.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectionMode('manual')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    selectionMode === 'manual'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Pilih Manual
                </button>
                <button
                  type="button"
                  onClick={() => setSelectionMode('random')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    selectionMode === 'random'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Ambil Acak
                </button>
              </div>
            </div>

            {selectionMode === 'random' && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs">
                <span>Jumlah soal:</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={randomCount}
                  onChange={(e) => setRandomCount(Number(e.target.value))}
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <select
                  value={randomDiff}
                  onChange={(e) => setRandomDiff(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="all">Semua Kesulitan</option>
                  <option value="easy">Mudah</option>
                  <option value="medium">Sedang</option>
                  <option value="hard">Sulit</option>
                </select>
                <button
                  type="button"
                  onClick={handleRandomPick}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Acak Sekarang
                </button>
              </div>
            )}

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
              {subjectQuestions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Belum ada soal berstatus Aktif pada mata pelajaran ini.
                </div>
              ) : (
                subjectQuestions.map((q) => {
                  const checked = selectedQuestionIds.has(q.id);
                  return (
                    <label
                      key={q.id}
                      className="flex items-start gap-3 p-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = new Set(selectedQuestionIds);
                          if (checked) next.delete(q.id);
                          else next.add(q.id);
                          setSelectedQuestionIds(next);
                        }}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                          {q.prompt}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          {QUESTION_TYPE_LABELS[q.type]} · {q.difficulty} · Bobot {q.weight}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan & Publikasikan Ujian'}
            </button>
          </div>
        </form>
      )}

      {/* Exam List Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat jadwal ujian...</div>
        ) : exams.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            <Calendar className="w-8 h-8 mx-auto mb-2 text-slate-400" />
            Belum ada ujian yang dibuat.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <tr>
                <th className="py-3 px-4 font-semibold">Nama Ujian</th>
                <th className="py-3 px-4 font-semibold">Mode / Mapel</th>
                <th className="py-3 px-4 font-semibold">Soal / Durasi</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {exams.map((exam) => (
                <tr key={exam.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{exam.title}</p>
                    <p className="text-slate-500">
                      {exam.requireToken ? 'Token Aktif · ' : ''}
                      KKM {exam.passingScore}
                      {exam.roomName ? ` · ${exam.roomName}` : ''}
                      {exam.sessionLabel ? ` (${exam.sessionLabel})` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-4 capitalize">
                    {exam.mode} · {exam.subjectName || 'Umum'}
                  </td>
                  <td className="py-3 px-4 tabular-nums">
                    {exam.questionCount} soal ·{' '}
                    {exam.durationMinutes === 0 ? 'Bebas' : `${exam.durationMinutes} mnt`}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={exam.status}
                      onChange={(e) => updateExamStatus(exam, e.target.value as ExamStatus)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Terjadwal (Published)</option>
                      <option value="ongoing">Sedang Berlangsung</option>
                      <option value="completed">Selesai</option>
                      <option value="archived">Arsip</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setDeleteId(exam.id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex"
                      title="Hapus ujian"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteId)}
        title="Hapus Ujian"
        message="Menghapus ujian akan menghapus paket soal dan kunci ujian terkait. Lanjutkan?"
        variant="danger"
        confirmLabel="Hapus Ujian"
        onCancel={() => setDeleteId(null)}
        onConfirm={async () => {
          if (!deleteId) return;
          await deleteExamCascade(deleteId);
          showToast('Ujian berhasil dihapus', 'success');
          setDeleteId(null);
        }}
      />
    </div>
  );
}
