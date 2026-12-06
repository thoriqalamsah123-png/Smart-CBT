import React, { useEffect, useState } from 'react';
import { Check, Database, Save, ShieldCheck, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import { firebaseDatabaseId, firebaseProjectId } from '../firebase/config';
import {
  logActivity,
  saveApplicationSettings,
  uploadMediaFile,
} from '../services/firestoreService';
import type { ApplicationSettings } from '../types';

export function SettingsPage() {
  const { profile } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();

  const [form, setForm] = useState<ApplicationSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleLogoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'faviconUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await uploadMediaFile(file, 'branding');
      setForm((prev) => ({ ...prev, [field]: url }));
      showToast('Gambar identitas berhasil diunggah', 'success');
    } catch (err) {
      showToast('Upload gagal', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      await saveApplicationSettings(form, profile.uid);
      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Memperbarui branding & konfigurasi aplikasi',
        category: 'admin',
        details: `${form.appName} — ${form.institutionName}`,
      });
      showToast('Pengaturan aplikasi berhasil diperbarui di seluruh halaman', 'success');
    } catch (err) {
      showToast('Gagal menyimpan pengaturan', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">
          Identitas Aplikasi &amp; Konfigurasi Sistem
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Perubahan nama aplikasi, logo, lembaga, dan periode akademik langsung tersinkronisasi di seluruh halaman, sertifikat, dan laporan.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nama Aplikasi</label>
            <input
              type="text"
              required
              value={form.appName}
              onChange={(e) => setForm({ ...form, appName: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nama Lembaga / Sekolah</label>
            <input
              type="text"
              required
              value={form.institutionName}
              onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">Deskripsi Aplikasi</label>
          <textarea
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Tahun Ajaran</label>
            <input
              type="text"
              required
              value={form.academicYear}
              onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Semester</label>
            <select
              value={form.semester}
              onChange={(e) =>
                setForm({ ...form, semester: e.target.value as 'Ganjil' | 'Genap' })
              }
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Periode Ujian</label>
            <input
              type="text"
              value={form.examPeriod}
              onChange={(e) => setForm({ ...form, examPeriod: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Logo Aplikasi (URL / Unggah)</label>
            <div className="flex items-center gap-2">
              <img
                src={form.logoUrl}
                alt="Preview Logo"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <input
                type="text"
                value={form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs cursor-pointer inline-flex items-center gap-1">
                <Upload className="w-3.5 h-3.5" />
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleLogoUpload(e, 'logoUrl')}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Warna Utama Aplikasi</label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={form.primaryColor}
                onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                className="w-12 h-10 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
              />
              <input
                type="text"
                value={form.primaryColor}
                onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={form.allowSelfRegistration}
              onChange={(e) =>
                setForm({ ...form, allowSelfRegistration: e.target.checked })
              }
            />
            Izinkan pendaftaran mandiri peserta pada halaman Login
          </label>
          <div className="flex items-center gap-2 text-xs">
            <span>Toleransi pindah tab default:</span>
            <input
              type="number"
              min={0}
              max={20}
              value={form.defaultTabTolerance}
              onChange={(e) =>
                setForm({ ...form, defaultTabTolerance: Number(e.target.value) })
              }
              className="w-16 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            {saving ? <Save className="w-4 h-4" /> : <Check className="w-4 h-4" />}
            {saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}
          </button>
        </div>
      </form>

      {/* Firebase & Vercel Info Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 text-xs">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <Database className="w-4 h-4 text-emerald-600" /> Integrasi Firebase &amp; Kesiapan Vercel
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Firebase Project ID</p>
            <p className="font-mono font-semibold mt-0.5">{firebaseProjectId}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Firestore Database ID</p>
            <p className="font-mono font-semibold mt-0.5">{firebaseDatabaseId}</p>
          </div>
        </div>
        <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          Aturan keamanan Firestore (RBAC &amp; isolasi kunci soal) dan konfigurasi SPA Vercel (<code>vercel.json</code>) telah aktif.
        </p>
      </div>
    </div>
  );
}
