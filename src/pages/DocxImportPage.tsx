import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  FileUp,
  Save,
  Trash2,
} from 'lucide-react';
import { formatFirestoreErrorMessage } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  batchCreateQuestions,
  logActivity,
  subscribeQuestionBanks,
} from '../services/firestoreService';
import { downloadOfficialDocxTemplate, parseDocxQuestions } from '../services/docxService';
import type { DocxParseItem, DocxParseReport, QuestionBank, QuestionType } from '../types';
import { QUESTION_TYPE_LABELS } from '../utils/crypto';

export function DocxImportPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();

  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [targetBankId, setTargetBankId] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<DocxParseItem[]>([]);
  const [report, setReport] = useState<DocxParseReport | null>(null);
  const [fileName, setFileName] = useState('');

  useEffect(() => {
    if (!authReady || !profile) return;
    return subscribeQuestionBanks(
      (list) => {
        setBanks(list);
        setTargetBankId((prev) => prev || list[0]?.id || '');
      },
      (msg) => showToast('Gagal memuat bank soal', 'error', msg)
    );
  }, [authReady, profile]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.docx')) {
      showToast('Gunakan file Microsoft Word format .docx', 'warning');
      return;
    }
    setParsing(true);
    setFileName(file.name);
    try {
      const res = await parseDocxQuestions(file);
      setItems(res.items);
      setReport(res.report);
      showToast(
        `Parsing selesai: ${res.report.totalDetected} soal terdeteksi`,
        res.report.failedCount > 0 ? 'warning' : 'success'
      );
    } catch (err) {
      showToast('Gagal membaca file DOCX', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setParsing(false);
      e.target.value = '';
    }
  };

  const updateItem = (tempId: string, patch: Partial<DocxParseItem>) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.tempId !== tempId) return item;
        const next = { ...item, ...patch };
        next.isValid = Boolean(next.prompt.trim());
        return next;
      })
    );
  };

  const removeItem = (tempId: string) => {
    setItems((prev) => prev.filter((i) => i.tempId !== tempId));
  };

  const handleCommitToBank = async () => {
    if (!profile) return;
    const bank = banks.find((b) => b.id === targetBankId);
    if (!bank) {
      showToast('Pilih wadah Bank Soal tujuan terlebih dahulu', 'warning');
      return;
    }
    const validItems = items.filter((i) => i.prompt.trim());
    if (!validItems.length) {
      showToast('Tidak ada soal valid untuk disimpan', 'warning');
      return;
    }

    setSaving(true);
    try {
      const payload = validItems.map((item) => ({
        bankId: bank.id,
        subjectId: bank.subjectId,
        subjectName: bank.subjectName,
        type: item.type,
        difficulty: item.difficulty,
        weight: item.weight,
        status: 'active' as const,
        stimulus: item.stimulus,
        prompt: item.prompt,
        mediaUrl: item.mediaUrl && item.mediaUrl.length <= 2000 ? item.mediaUrl : undefined,
        mediaType: (item.mediaUrl && item.mediaUrl.length <= 2000 ? 'image' : 'none') as 'none' | 'image',
        options: item.options,
        matchingPairs: item.matchingPairs,
        answerKey: { value: item.answerKey },
        explanation: item.explanation,
      }));

      const savedCount = await batchCreateQuestions(payload, profile.uid);
      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Import soal dari DOCX',
        category: 'bank',
        targetId: bank.id,
        details: `${savedCount} soal dari ${fileName} ke ${bank.title}`,
      });
      showToast(`${savedCount} soal berhasil disimpan ke ${bank.title}`, 'success');
      setItems([]);
      setReport(null);
      setFileName('');
    } catch (err) {
      showToast('Gagal menyimpan hasil import', 'error', formatFirestoreErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Import Soal dari Microsoft Word (.DOCX)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Unggah dokumen Word sesuai template resmi, periksa hasil ekstraksi pada pratinjau, lalu simpan ke bank soal.
          </p>
        </div>

        <button
          type="button"
          onClick={downloadOfficialDocxTemplate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap self-start"
        >
          <Download className="w-4 h-4 text-emerald-600" />
          Unduh Template Resmi (.DOCX)
        </button>
      </div>

      {/* Upload & Target Bank Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-5 space-y-3">
          <label className="block text-xs font-semibold">1. Pilih Bank Soal Tujuan</label>
          <select
            value={targetBankId}
            onChange={(e) => setTargetBankId(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="">-- Pilih Bank Soal --</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title} ({b.subjectName})
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Gunakan tag <code>[TIPE: PG|PGK|BS|MENJODOHKAN|ISIAN|URAIAN]</code>, <code>[KUNCI: ...]</code>, <code>[BOBOT: ...]</code>, dan <code>[PEMBAHASAN: ...]</code> pada dokumen Word agar parsing akurat.
          </p>
        </div>

        <div className="lg:col-span-7">
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 dark:hover:border-emerald-500 p-8 cursor-pointer transition-colors bg-slate-50/70 dark:bg-slate-950/50">
            <FileUp className="w-8 h-8 text-emerald-600 mb-2" />
            <span className="text-sm font-semibold">
              {parsing ? 'Membaca dokumen Word...' : 'Klik untuk memilih file .DOCX'}
            </span>
            <span className="text-xs text-slate-500 mt-1">
              {fileName ? `Terpilih: ${fileName}` : 'Mendukung paragraf, tabel, gambar, stimulus, dan kunci jawaban'}
            </span>
            <input
              type="file"
              accept=".docx"
              onChange={handleFileUpload}
              disabled={parsing}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Parsing Report */}
      {report && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-sm font-semibold">Laporan Hasil Parsing Dokumen</h2>
            <button
              type="button"
              onClick={handleCommitToBank}
              disabled={saving || items.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : `Simpan ${items.length} Soal ke Bank Soal`}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Berhasil Dibaca</p>
              <p className="mt-1 font-mono-num text-lg font-bold text-emerald-600">
                {report.successCount}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Perlu Koreksi</p>
              <p className="mt-1 font-mono-num text-lg font-bold text-amber-600">
                {report.failedCount}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Gambar Diekstrak</p>
              <p className="mt-1 font-mono-num text-lg font-bold">{report.imagesExtracted}</p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-slate-500">Rincian Tipe</p>
              <p className="mt-1 text-xs font-medium">
                {Object.entries(report.byType)
                  .map(([t, c]) => `${QUESTION_TYPE_LABELS[t] || t}: ${c}`)
                  .join(' · ') || '-'}
              </p>
            </div>
          </div>

          {report.errors.length > 0 && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs space-y-1">
              <p className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Catatan Validasi Parsing
              </p>
              {report.errors.map((err, i) => (
                <p key={i} className="text-amber-800 dark:text-amber-300">
                  {err}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preview & Inline Correction Editor */}
      {items.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-sm font-semibold">
            Pratinjau &amp; Editor Koreksi ({items.length} Soal)
          </h2>
          {items.map((item, idx) => (
            <div
              key={item.tempId}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono-num font-bold">#{idx + 1}</span>
                  {item.isValid ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Siap Disimpan
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-600 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" /> {item.warnings.join(' ')}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={item.type}
                    onChange={(e) =>
                      updateItem(item.tempId, { type: e.target.value as QuestionType })
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={item.weight}
                    onChange={(e) =>
                      updateItem(item.tempId, { weight: Number(e.target.value) || 1 })
                    }
                    className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono-num"
                    title="Bobot"
                  />
                  <button
                    type="button"
                    onClick={() => removeItem(item.tempId)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    title="Hapus soal ini"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                value={item.prompt}
                onChange={(e) => updateItem(item.tempId, { prompt: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />

              {item.mediaUrl && (
                <img
                  src={item.mediaUrl}
                  alt="Gambar soal"
                  className="max-h-44 rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
                />
              )}

              {item.options.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {item.options.map((opt) => (
                    <div
                      key={opt.id}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                    >
                      <span className="font-bold mr-1.5">{opt.label}.</span>
                      {opt.text}
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1">Kunci Jawaban</label>
                  <input
                    type="text"
                    value={
                      typeof item.answerKey === 'object'
                        ? JSON.stringify(item.answerKey)
                        : String(item.answerKey)
                    }
                    onChange={(e) => updateItem(item.tempId, { answerKey: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Pembahasan</label>
                  <input
                    type="text"
                    value={item.explanation || ''}
                    onChange={(e) => updateItem(item.tempId, { explanation: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {!report && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
          <FileText className="w-8 h-8 mx-auto mb-2 text-slate-400" />
          Belum ada dokumen yang diunggah. Unduh template resmi di atas untuk melihat format penulisan soal yang didukung.
        </div>
      )}
    </div>
  );
}
