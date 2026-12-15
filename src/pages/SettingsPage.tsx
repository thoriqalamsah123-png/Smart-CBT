import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Database,
  ImagePlus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_BRANDING, useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import { firebaseAuthDomain, firebaseDatabaseId, firebaseProjectId } from '../firebase/config';
import {
  diagnoseFirebaseAuthConfig,
  type FirebaseAuthDiagnosticReport,
} from '../firebase/diagnostics';
import {
  logActivity,
  processBrandingImageFile,
  saveApplicationSettings,
} from '../services/firestoreService';
import type { ApplicationSettings } from '../types';

export function SettingsPage() {
  const { profile } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();

  const [form, setForm] = useState<ApplicationSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosticReport, setDiagnosticReport] = useState<FirebaseAuthDiagnosticReport | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleRunDiagnostics = async () => {
    setDiagnosing(true);
    try {
      const report = await diagnoseFirebaseAuthConfig();
      setDiagnosticReport(report);
      showToast(
        report.ok
          ? 'Verifikasi Firebase Auth & Authorized Domains lolos'
          : 'Ditemukan ketidaksesuaian konfigurasi Firebase Auth',
        report.ok ? 'success' : 'error'
      );
    } catch (err) {
      showToast(
        'Gagal menjalankan diagnostik Firebase',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDiagnosing(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await processBrandingImageFile(file);
      setForm((prev) => ({
        ...prev,
        logoUrl: dataUrl,
        faviconUrl: dataUrl,
      }));
      showToast('Gambar logo berhasil diproses. Klik "Simpan Konfigurasi" untuk menerapkan live ke semua perangkat.', 'success');
    } catch (err) {
      showToast('Gagal memproses gambar logo', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleResetLogo = () => {
    setForm((prev) => ({
      ...prev,
      logoUrl: DEFAULT_BRANDING.logoUrl,
      faviconUrl: DEFAULT_BRANDING.faviconUrl,
    }));
    showToast('Logo dikembalikan ke emblem bawaan', 'info');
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
            <label className="block text-xs font-medium mb-1.5">Logo Aplikasi (Unggah Gambar)</label>
            <div className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/70">
              <img
                src={form.logoUrl}
                alt="Preview Logo"
                className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingLogo ? 'Memproses...' : 'Unggah Gambar'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      disabled={uploadingLogo}
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleResetLogo}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Default
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  PNG, JPG, WebP, atau SVG. Otomatis dioptimalkan agar langsung tersimpan &amp; sinkron ke seluruh perangkat.
                </p>
              </div>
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
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600" /> Integrasi Firebase &amp; Kesiapan Vercel
          </h2>
          <button
            type="button"
            onClick={handleRunDiagnostics}
            disabled={diagnosing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${diagnosing ? 'animate-spin' : ''}`} />
            {diagnosing ? 'Memeriksa...' : 'Verifikasi Konfigurasi Auth'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Firebase Project ID</p>
            <p className="font-mono font-semibold mt-0.5 truncate">{firebaseProjectId}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Auth Domain</p>
            <p className="font-mono font-semibold mt-0.5 truncate">{firebaseAuthDomain}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <p className="text-slate-500">Firestore Database ID</p>
            <p className="font-mono font-semibold mt-0.5 truncate">{firebaseDatabaseId}</p>
          </div>
        </div>

        {diagnosticReport && (
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              diagnosticReport.ok
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold flex items-center gap-1.5">
                {diagnosticReport.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                )}
                {diagnosticReport.ok
                  ? 'Injeksi apiKey, appId & Authorized Domains Terverifikasi'
                  : 'Terdeteksi Masalah Konfigurasi Firebase Auth'}
              </p>
              <span className="font-mono text-[11px] text-slate-500">
                Sumber: {diagnosticReport.initialization.environmentStatus}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                <p className="text-slate-500">Injeksi apiKey &amp; appId</p>
                <p className="font-mono mt-0.5">
                  apiKey: {diagnosticReport.maskedApiKey} (
                  {diagnosticReport.initialization.apiKeyInjected ? 'valid' : 'gagal'})
                </p>
                <p className="font-mono mt-0.5">
                  appId: {diagnosticReport.maskedAppId} (
                  {diagnosticReport.initialization.appIdInjected ? 'valid' : 'gagal'})
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                <p className="text-slate-500">Cocok dengan Authorized Domains</p>
                <p className="mt-0.5">
                  authDomain ({diagnosticReport.authDomain}):{' '}
                  <span className="font-semibold">
                    {diagnosticReport.remoteVerification.authDomainMatchesAuthorizedDomains === true
                      ? 'Terdaftar'
                      : diagnosticReport.remoteVerification.authDomainMatchesAuthorizedDomains === false
                        ? 'Tidak Terdaftar'
                        : 'Tidak Diperiksa'}
                  </span>
                </p>
                <p className="mt-0.5">
                  Host saat ini ({diagnosticReport.currentHostname}):{' '}
                  <span className="font-semibold">
                    {diagnosticReport.remoteVerification.currentHostnameMatchesAuthorizedDomains === true
                      ? 'Terdaftar'
                      : diagnosticReport.remoteVerification.currentHostnameMatchesAuthorizedDomains === false
                        ? 'Belum Terdaftar'
                        : 'Tidak Diperiksa'}
                  </span>
                </p>
              </div>
            </div>

            {(diagnosticReport.errors.length > 0 || diagnosticReport.warnings.length > 0) && (
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-700 dark:text-slate-200">
                {diagnosticReport.errors.map((errMsg, idx) => (
                  <li key={`err-${idx}`}>{errMsg}</li>
                ))}
                {diagnosticReport.warnings.map((warnMsg, idx) => (
                  <li key={`warn-${idx}`}>{warnMsg}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="space-y-1.5 pt-1 text-slate-500 dark:text-slate-400">
          <p className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            Aturan keamanan Firestore (RBAC &amp; isolasi kunci soal) dan konfigurasi SPA Vercel (<code>vercel.json</code>) telah aktif.
          </p>
          <p className="pl-5 text-[11px]">
            Untuk membuat akun dengan Email &amp; Password dari panel Admin, pastikan metode login <strong>Email/Password</strong> sudah diaktifkan pada{' '}
            <a
              href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/providers`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-700 dark:text-emerald-400 font-semibold underline"
            >
              Firebase Console &rarr; Authentication &rarr; Sign-in method
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
