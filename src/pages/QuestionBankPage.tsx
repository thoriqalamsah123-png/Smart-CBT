import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  Edit3,
  Eye,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  deleteQuestion,
  fetchQuestionBanks,
  fetchQuestions,
  fetchSubjects,
  saveQuestion,
  saveQuestionBank,
  uploadMediaFile,
} from '../services/firestoreService';
import { exportQuestionsToExcel } from '../services/exportService';
import type {
  ComplexScoringMode,
  DifficultyLevel,
  MatchingPair,
  QuestionBank,
  QuestionItem,
  QuestionOption,
  QuestionType,
  Subject,
} from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/crypto';
import { RichQuestionText } from '../components/MathRenderer';
import { ConfirmModal } from '../components/ConfirmModal';

const DEFAULT_OPTIONS: QuestionOption[] = [
  { id: 'A', label: 'A', text: '' },
  { id: 'B', label: 'B', text: '' },
  { id: 'C', label: 'C', text: '' },
  { id: 'D', label: 'D', text: '' },
];

export function QuestionBankPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedBankId, setSelectedBankId] = useState<string>('all');
  const [filterSubject, setFilterSubject] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterDifficulty, setFilterDifficulty] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Bank creation modal
  const [bankModal, setBankModal] = useState(false);
  const [bankTitle, setBankTitle] = useState('');
  const [bankSubjectId, setBankSubjectId] = useState('');
  const [bankDesc, setBankDesc] = useState('');

  // Question editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [qBankId, setQBankId] = useState('');
  const [qType, setQType] = useState<QuestionType>('multiple_choice');
  const [qDifficulty, setQDifficulty] = useState<DifficultyLevel>('medium');
  const [qWeight, setQWeight] = useState(2);
  const [qStatus, setQStatus] = useState<'draft' | 'active'>('active');
  const [qTopic, setQTopic] = useState('');
  const [qTags, setQTags] = useState('');
  const [qStimulus, setQStimulus] = useState('');
  const [qPrompt, setQPrompt] = useState('');
  const [qMediaType, setQMediaType] = useState<'none' | 'image' | 'audio' | 'video'>('none');
  const [qMediaUrl, setQMediaUrl] = useState('');
  const [qMathFormula, setQMathFormula] = useState('');
  const [qTableText, setQTableText] = useState('');
  const [qOptions, setQOptions] = useState<QuestionOption[]>(DEFAULT_OPTIONS);
  const [qMatchingPairs, setQMatchingPairs] = useState<MatchingPair[]>([
    { id: 'p_1', left: '', right: '' },
    { id: 'p_2', left: '', right: '' },
  ]);
  const [qSingleKey, setQSingleKey] = useState('A');
  const [qComplexKeys, setQComplexKeys] = useState<string[]>(['A']);
  const [qComplexMode, setQComplexMode] = useState<ComplexScoringMode>('partial');
  const [qTrueFalseKey, setQTrueFalseKey] = useState<boolean>(true);
  const [qShortAnswerKey, setQShortAnswerKey] = useState('');
  const [qCaseSensitive, setQCaseSensitive] = useState(false);
  const [qRubric, setQRubric] = useState('');
  const [qExplanation, setQExplanation] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);

  const [previewItem, setPreviewItem] = useState<QuestionItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [banksRes, subjectsRes, questionsRes] = await Promise.allSettled([
        fetchQuestionBanks(),
        fetchSubjects(),
        fetchQuestions({ limitCount: 200 }),
      ]);

      const failures: string[] = [];
      if (banksRes.status === 'fulfilled') {
        setBanks(banksRes.value);
        if (banksRes.value.length && !qBankId) setQBankId(banksRes.value[0].id);
      } else {
        failures.push(`Bank soal: ${formatFirestoreErrorMessage(banksRes.reason)}`);
      }

      if (subjectsRes.status === 'fulfilled') {
        setSubjects(subjectsRes.value);
        if (subjectsRes.value.length && !bankSubjectId) setBankSubjectId(subjectsRes.value[0].id);
      } else {
        failures.push(`Mata pelajaran: ${formatFirestoreErrorMessage(subjectsRes.reason)}`);
      }

      if (questionsRes.status === 'fulfilled') {
        setQuestions(questionsRes.value);
      } else {
        failures.push(`Daftar soal: ${formatFirestoreErrorMessage(questionsRes.reason)}`);
      }

      if (failures.length > 0) {
        showToast('Sebagian data bank soal gagal dimuat', 'error', failures[0]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openNewQuestion = () => {
    if (!banks.length) {
      showToast('Buat wadah Bank Soal terlebih dahulu', 'warning');
      setBankModal(true);
      return;
    }
    setEditingId(null);
    setQBankId(selectedBankId !== 'all' ? selectedBankId : banks[0].id);
    setQType('multiple_choice');
    setQDifficulty('medium');
    setQWeight(2);
    setQStatus('active');
    setQTopic('');
    setQTags('');
    setQStimulus('');
    setQPrompt('');
    setQMediaType('none');
    setQMediaUrl('');
    setQMathFormula('');
    setQTableText('');
    setQOptions(DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setQMatchingPairs([
      { id: 'p_1', left: '', right: '' },
      { id: 'p_2', left: '', right: '' },
    ]);
    setQSingleKey('A');
    setQComplexKeys(['A']);
    setQComplexMode('partial');
    setQTrueFalseKey(true);
    setQShortAnswerKey('');
    setQCaseSensitive(false);
    setQRubric('');
    setQExplanation('');
    setEditorOpen(true);
  };

  const openEditQuestion = (q: QuestionItem) => {
    setEditingId(q.id);
    setQBankId(q.bankId);
    setQType(q.type);
    setQDifficulty(q.difficulty);
    setQWeight(q.weight);
    setQStatus(q.status);
    setQTopic(q.topic || '');
    setQTags((q.tags || []).join(', '));
    setQStimulus(q.stimulus || '');
    setQPrompt(q.prompt);
    setQMediaType(q.mediaType || 'none');
    setQMediaUrl(q.mediaUrl || '');
    setQMathFormula(q.mathFormula || '');
    setQTableText(
      q.tableData
        ? [q.tableData.headers.join(' | '), ...q.tableData.rows.map((r) => r.join(' | '))].join('\n')
        : ''
    );
    setQOptions(q.options?.length ? q.options : DEFAULT_OPTIONS.map((o) => ({ ...o })));
    setQMatchingPairs(
      q.matchingPairs?.length
        ? q.matchingPairs
        : [
            { id: 'p_1', left: '', right: '' },
            { id: 'p_2', left: '', right: '' },
          ]
    );
    const val = q.answerKey?.value;
    if (q.type === 'complex_multiple_choice' && Array.isArray(val)) {
      setQComplexKeys(val);
    } else if (q.type === 'true_false') {
      setQTrueFalseKey(Boolean(val));
    } else if (q.type === 'short_answer') {
      setQShortAnswerKey(Array.isArray(val) ? val.join('|') : String(val ?? ''));
    } else if (typeof val === 'string') {
      setQSingleKey(val);
    }
    setQComplexMode(q.scoringConfig?.complexMode || 'partial');
    setQCaseSensitive(Boolean(q.scoringConfig?.caseSensitive));
    setQRubric(q.scoringConfig?.rubric || '');
    setQExplanation(q.explanation || '');
    setEditorOpen(true);
  };

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const subj = subjects.find((s) => s.id === bankSubjectId);
    if (!subj) {
      showToast('Pilih mata pelajaran terlebih dahulu (tambah di menu Peserta & Kelas)', 'warning');
      return;
    }
    try {
      const id = await saveQuestionBank(
        {
          title: bankTitle.trim(),
          subjectId: subj.id,
          subjectName: subj.name,
          description: bankDesc.trim(),
          ownerId: profile.uid,
          ownerName: profile.displayName,
          visibility: 'shared',
          questionCount: 0,
        },
        profile.uid
      );
      showToast('Bank soal dibuat', 'success');
      setBankModal(false);
      setBankTitle('');
      setBankDesc('');
      setSelectedBankId(id);
      await loadData();
    } catch (err) {
      showToast('Gagal membuat bank soal', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await uploadMediaFile(file, 'questions');
      setQMediaUrl(url);
      if (file.type.startsWith('image/')) setQMediaType('image');
      else if (file.type.startsWith('audio/')) setQMediaType('audio');
      else if (file.type.startsWith('video/')) setQMediaType('video');
      showToast('Media berhasil diunggah', 'success');
    } catch (err) {
      showToast('Upload gagal', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const bank = banks.find((b) => b.id === qBankId);
    if (!bank) return;

    setSavingQuestion(true);
    try {
      let tableData = undefined;
      if (qTableText.trim()) {
        const lines = qTableText
          .split('\n')
          .map((l) => l.split('|').map((c) => c.trim()))
          .filter((r) => r.some(Boolean));
        if (lines.length >= 2) {
          tableData = { headers: lines[0], rows: lines.slice(1) };
        }
      }

      let answerVal: QuestionItem['answerKey']['value'] = qSingleKey;
      if (qType === 'complex_multiple_choice') answerVal = qComplexKeys;
      else if (qType === 'true_false') answerVal = qTrueFalseKey;
      else if (qType === 'short_answer') answerVal = qShortAnswerKey;
      else if (qType === 'matching') {
        const m: Record<string, string> = {};
        qMatchingPairs.forEach((p) => {
          if (p.left && p.right) m[p.id] = p.right;
        });
        answerVal = m;
      } else if (qType === 'essay' || qType === 'short_essay') {
        answerVal = qRubric || 'Penilaian manual guru';
      }

      const needsOptions = ![
        'true_false',
        'matching',
        'short_answer',
        'short_essay',
        'essay',
      ].includes(qType);

      await saveQuestion(
        {
          bankId: bank.id,
          subjectId: bank.subjectId,
          subjectName: bank.subjectName,
          topic: qTopic.trim() || undefined,
          tags: qTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 10),
          type: qType,
          difficulty: qDifficulty,
          weight: Number(qWeight) || 1,
          status: qStatus,
          stimulus: qStimulus.trim() || undefined,
          prompt: qPrompt.trim(),
          mediaType: qMediaType,
          mediaUrl: qMediaUrl.trim() || undefined,
          tableData,
          mathFormula: qMathFormula.trim() || undefined,
          options: needsOptions ? qOptions.filter((o) => o.text.trim()) : undefined,
          matchingPairs:
            qType === 'matching' ? qMatchingPairs.filter((p) => p.left && p.right) : undefined,
          answerKey: { value: answerVal },
          scoringConfig: {
            complexMode: qComplexMode,
            caseSensitive: qCaseSensitive,
            rubric: qRubric.trim() || undefined,
          },
          explanation: qExplanation.trim() || undefined,
        },
        profile.uid,
        editingId || undefined
      );

      showToast(editingId ? 'Soal diperbarui' : 'Soal baru ditambahkan', 'success');
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      showToast('Gagal menyimpan soal', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDuplicate = async (q: QuestionItem) => {
    if (!profile) return;
    try {
      await saveQuestion(
        {
          bankId: q.bankId,
          subjectId: q.subjectId,
          subjectName: q.subjectName,
          topic: q.topic,
          tags: q.tags,
          type: q.type,
          difficulty: q.difficulty,
          weight: q.weight,
          status: 'draft',
          stimulus: q.stimulus,
          prompt: `${q.prompt} (Salinan)`,
          mediaType: q.mediaType,
          mediaUrl: q.mediaUrl,
          tableData: q.tableData,
          mathFormula: q.mathFormula,
          options: q.options,
          matchingPairs: q.matchingPairs,
          answerKey: q.answerKey,
          scoringConfig: q.scoringConfig,
          explanation: q.explanation,
        },
        profile.uid
      );
      showToast('Soal berhasil diduplikasi', 'success');
      await loadData();
    } catch (err) {
      showToast('Gagal menduplikasi', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleBulkDelete = async () => {
    for (const id of Array.from(selectedIds)) {
      await deleteQuestion(id);
    }
    showToast(`${selectedIds.size} soal dihapus`, 'success');
    setSelectedIds(new Set());
    await loadData();
  };

  const filteredQuestions = questions.filter((q) => {
    const matchBank = selectedBankId === 'all' || q.bankId === selectedBankId;
    const matchSubj = filterSubject === 'all' || q.subjectId === filterSubject;
    const matchType = filterType === 'all' || q.type === filterType;
    const matchDiff = filterDifficulty === 'all' || q.difficulty === filterDifficulty;
    const text = search.toLowerCase();
    const matchSearch =
      !text ||
      q.prompt.toLowerCase().includes(text) ||
      (q.topic || '').toLowerCase().includes(text);
    return matchBank && matchSubj && matchType && matchDiff && matchSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Bank Soal</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Mendukung 14 tipe soal evaluasi, rumus matematika KaTeX, media, tabel, dan rubrik uraian.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setBankModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4 text-amber-600" />
            Wadah Bank Baru
          </button>
          <button
            type="button"
            onClick={() => exportQuestionsToExcel(filteredQuestions)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={openNewQuestion}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Tambah Soal
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pertanyaan atau topik..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
        </div>
        <select
          value={selectedBankId}
          onChange={(e) => setSelectedBankId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="all">Semua Bank Soal</option>
          {banks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>
        <select
          value={filterSubject}
          onChange={(e) => setFilterSubject(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="all">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="all">Semua Tipe Soal</option>
          {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={filterDifficulty}
          onChange={(e) => setFilterDifficulty(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
        >
          <option value="all">Semua Tingkat Kesulitan</option>
          <option value="easy">Mudah</option>
          <option value="medium">Sedang</option>
          <option value="hard">Sulit</option>
        </select>
      </div>

      {selectedIds.size > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-center justify-between text-xs">
          <span className="font-medium tabular-nums">{selectedIds.size} soal dipilih</span>
          <button
            type="button"
            onClick={handleBulkDelete}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
          >
            Hapus Terpilih
          </button>
        </div>
      )}

      {/* Questions List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Memuat daftar soal...</div>
        ) : filteredQuestions.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium">Belum ada soal pada filter ini</p>
            <p className="text-xs text-slate-500 mt-1">
              Tambahkan soal secara manual atau gunakan fitur Import Word (.docx).
            </p>
          </div>
        ) : (
          filteredQuestions.map((q) => (
            <div
              key={q.id}
              className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <input
                  type="checkbox"
                  checked={selectedIds.has(q.id)}
                  onChange={(e) => {
                    const next = new Set(selectedIds);
                    if (e.target.checked) next.add(q.id);
                    else next.delete(q.id);
                    setSelectedIds(next);
                  }}
                  className="mt-1 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {QUESTION_TYPE_LABELS[q.type]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{q.subjectName || q.subjectId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{q.difficulty}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Bobot {q.weight}</span>
                    <span aria-hidden="true">·</span>
                    <span className={q.status === 'active' ? 'text-emerald-600' : 'text-amber-600'}>
                      {q.status === 'active' ? 'Aktif' : 'Draft'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm text-slate-900 dark:text-slate-100 line-clamp-2">
                    <RichQuestionText text={q.prompt} />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewItem(q)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Preview soal"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditQuestion(q)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Edit soal"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicate(q)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Duplikasi soal"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(q.id)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  title="Hapus soal"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* New Question Bank Modal */}
      {bankModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleSaveBank}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-semibold">Buat Wadah Bank Soal</h3>
            <div>
              <label className="block text-xs font-medium mb-1">Judul Bank Soal</label>
              <input
                type="text"
                required
                value={bankTitle}
                onChange={(e) => setBankTitle(e.target.value)}
                placeholder="Contoh: Bank Soal PAS Matematika Kelas XII"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Mata Pelajaran</label>
              <select
                required
                value={bankSubjectId}
                onChange={(e) => setBankSubjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">-- Pilih Mata Pelajaran --</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Deskripsi</label>
              <textarea
                rows={2}
                value={bankDesc}
                onChange={(e) => setBankDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBankModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
              >
                Simpan Bank Soal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Question Editor Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <form
            onSubmit={handleSaveQuestion}
            className="w-full max-w-3xl my-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-semibold">
                {editingId ? 'Edit Soal' : 'Tambah Soal Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Tutup
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Bank Soal</label>
                <select
                  value={qBankId}
                  onChange={(e) => setQBankId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tipe Soal</label>
                <select
                  value={qType}
                  onChange={(e) => setQType(e.target.value as QuestionType)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1">Kesulitan</label>
                  <select
                    value={qDifficulty}
                    onChange={(e) => setQDifficulty(e.target.value as DifficultyLevel)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="easy">Mudah</option>
                    <option value="medium">Sedang</option>
                    <option value="hard">Sulit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Bobot</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={qWeight}
                    onChange={(e) => setQWeight(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Topik / KD</label>
                <input
                  type="text"
                  value={qTopic}
                  onChange={(e) => setQTopic(e.target.value)}
                  placeholder="Contoh: Limit Fungsi"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tag (pisah koma)</label>
                <input
                  type="text"
                  value={qTags}
                  onChange={(e) => setQTags(e.target.value)}
                  placeholder="hots, literasi"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Status</label>
                <select
                  value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as 'draft' | 'active')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="active">Aktif</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Stimulus / Bacaan Panjang (Opsional)
              </label>
              <textarea
                rows={2}
                value={qStimulus}
                onChange={(e) => setQStimulus(e.target.value)}
                placeholder="Wacana atau pengantar soal..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Pertanyaan (Mendukung inline LaTeX $...$ atau $$...$$)
              </label>
              <textarea
                rows={3}
                required
                value={qPrompt}
                onChange={(e) => setQPrompt(e.target.value)}
                placeholder="Tulis pertanyaan di sini..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            {/* Media & Formula & Table */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Media Pendukung (Gambar / Audio / Video)
                </label>
                <div className="flex gap-2">
                  <select
                    value={qMediaType}
                    onChange={(e) =>
                      setQMediaType(e.target.value as 'none' | 'image' | 'audio' | 'video')
                    }
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="none">Tanpa Media</option>
                    <option value="image">Gambar</option>
                    <option value="audio">Audio</option>
                    <option value="video">Video</option>
                  </select>
                  <input
                    type="text"
                    value={qMediaUrl}
                    onChange={(e) => setQMediaUrl(e.target.value)}
                    placeholder="URL media HTTPS..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                  <label className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer inline-flex items-center">
                    <Upload className="w-3.5 h-3.5" />
                    <input type="file" onChange={handleMediaUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Rumus LaTeX Khusus (Opsional)</label>
                <input
                  type="text"
                  value={qMathFormula}
                  onChange={(e) => setQMathFormula(e.target.value)}
                  placeholder="\int_0^1 x^2 dx"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            </div>

            {(qType === 'table_based' || qTableText) && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Data Tabel (Pisahkan kolom dengan | dan baris dengan Enter)
                </label>
                <textarea
                  rows={3}
                  value={qTableText}
                  onChange={(e) => setQTableText(e.target.value)}
                  placeholder={'Tahun | Produksi\n2024 | 120\n2025 | 145'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            )}

            {/* Dynamic Answer Builder */}
            {qType === 'true_false' && (
              <div>
                <label className="block text-xs font-medium mb-1">Kunci Jawaban Benar / Salah</label>
                <div className="flex gap-3">
                  {[
                    { val: true, label: 'Benar' },
                    { val: false, label: 'Salah' },
                  ].map((item) => (
                    <button
                      key={String(item.val)}
                      type="button"
                      onClick={() => setQTrueFalseKey(item.val)}
                      className={`px-4 py-2 rounded-lg border text-xs font-semibold ${
                        qTrueFalseKey === item.val
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {qType === 'matching' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">Pasangan Menjodohkan</label>
                  <button
                    type="button"
                    onClick={() =>
                      setQMatchingPairs((p) => [
                        ...p,
                        { id: `p_${p.length + 1}`, left: '', right: '' },
                      ])
                    }
                    className="text-xs text-emerald-600 font-semibold"
                  >
                    + Tambah Baris
                  </button>
                </div>
                {qMatchingPairs.map((pair, idx) => (
                  <div key={pair.id} className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder={`Pernyataan ${idx + 1}`}
                      value={pair.left}
                      onChange={(e) => {
                        const next = [...qMatchingPairs];
                        next[idx] = { ...next[idx], left: e.target.value };
                        setQMatchingPairs(next);
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <input
                      type="text"
                      placeholder={`Pasangan Benar ${idx + 1}`}
                      value={pair.right}
                      onChange={(e) => {
                        const next = [...qMatchingPairs];
                        next[idx] = { ...next[idx], right: e.target.value };
                        setQMatchingPairs(next);
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}

            {qType === 'short_answer' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Kunci Isian Singkat (Pisah variasi dengan |)
                  </label>
                  <input
                    type="text"
                    value={qShortAnswerKey}
                    onChange={(e) => setQShortAnswerKey(e.target.value)}
                    placeholder="Jakarta|DKI Jakarta"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={qCaseSensitive}
                      onChange={(e) => setQCaseSensitive(e.target.checked)}
                    />
                    Peka huruf besar/kecil (Case Sensitive)
                  </label>
                </div>
              </div>
            )}

            {(qType === 'essay' || qType === 'short_essay') && (
              <div>
                <label className="block text-xs font-medium mb-1">Rubrik / Pedoman Penilaian Uraian</label>
                <textarea
                  rows={2}
                  value={qRubric}
                  onChange={(e) => setQRubric(e.target.value)}
                  placeholder="Kriteria poin penilaian untuk korektor..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            )}

            {![
              'true_false',
              'matching',
              'short_answer',
              'short_essay',
              'essay',
            ].includes(qType) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">Pilihan Jawaban &amp; Kunci</label>
                  {qType === 'complex_multiple_choice' && (
                    <select
                      value={qComplexMode}
                      onChange={(e) => setQComplexMode(e.target.value as ComplexScoringMode)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <option value="exact">Penilaian Exact Match</option>
                      <option value="partial">Partial Credit</option>
                      <option value="penalty">Penalti Pilihan Salah</option>
                    </select>
                  )}
                </div>
                {qOptions.map((opt, idx) => {
                  const isSelected =
                    qType === 'complex_multiple_choice'
                      ? qComplexKeys.includes(opt.label)
                      : qSingleKey === opt.label;
                  return (
                    <div key={opt.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (qType === 'complex_multiple_choice') {
                            setQComplexKeys((prev) =>
                              prev.includes(opt.label)
                                ? prev.filter((x) => x !== opt.label)
                                : [...prev, opt.label]
                            );
                          } else {
                            setQSingleKey(opt.label);
                          }
                        }}
                        className={`w-8 h-8 rounded-lg text-xs font-bold border shrink-0 ${
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        onChange={(e) => {
                          const next = [...qOptions];
                          next[idx] = { ...next[idx], text: e.target.value };
                          setQOptions(next);
                        }}
                        placeholder={`Teks opsi ${opt.label}`}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Pembahasan Soal (Opsional)</label>
              <textarea
                rows={2}
                value={qExplanation}
                onChange={(e) => setQExplanation(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingQuestion}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {savingQuestion ? 'Menyimpan...' : 'Simpan Soal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Preview · {QUESTION_TYPE_LABELS[previewItem.type]}
              </span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="text-xs text-slate-500"
              >
                Tutup
              </button>
            </div>
            {previewItem.stimulus && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <RichQuestionText text={previewItem.stimulus} />
              </div>
            )}
            <div className="text-sm">
              <RichQuestionText text={previewItem.prompt} />
            </div>
            {previewItem.mathFormula && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950">
                <RichQuestionText text={`$$${previewItem.mathFormula}$$`} />
              </div>
            )}
            {previewItem.mediaUrl && previewItem.mediaType === 'image' && (
              <img
                src={previewItem.mediaUrl}
                alt="Media soal"
                referrerPolicy="no-referrer"
                className="max-h-64 rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
              />
            )}
            {previewItem.options && previewItem.options.length > 0 && (
              <div className="space-y-2">
                {previewItem.options.map((o) => (
                  <div
                    key={o.id}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex gap-2"
                  >
                    <span className="font-bold">{o.label}.</span>
                    <RichQuestionText text={o.text} />
                  </div>
                ))}
              </div>
            )}
            {previewItem.explanation && (
              <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 text-xs">
                <p className="font-semibold mb-1">Pembahasan:</p>
                <RichQuestionText text={previewItem.explanation} />
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Soal"
        message="Apakah Anda yakin ingin menghapus soal ini dari bank soal?"
        variant="danger"
        confirmLabel="Hapus"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteQuestion(deleteTarget);
          showToast('Soal dihapus', 'success');
          setDeleteTarget(null);
          await loadData();
        }}
      />
    </div>
  );
}
