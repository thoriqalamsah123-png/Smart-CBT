import React, { useState } from 'react';
import { Lock, Mail, Moon, ShieldAlert, Sun, UserPlus, LogIn } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import {
  firebaseInitVerification,
  firebaseProjectId,
  isFirebaseConfigured,
} from '../firebase/config';
import { diagnoseFirebaseAuthConfig } from '../firebase/diagnostics';
import { formatFirestoreErrorMessage, isOperationNotAllowedError } from '../firebase/errors';

export function LoginPage() {
  const {
    loginWithGoogle,
    loginWithIdentifier,
    registerStudent,
    resetPassword,
    accountInactiveError,
  } = useAuth();
  const { settings } = useBranding();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [nisNisn, setNisNisn] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [providerNotice, setProviderNotice] = useState<string | null>(() => {
    if (!firebaseInitVerification.valid && firebaseInitVerification.errors.length > 0) {
      return `Verifikasi inisialisasi Firebase mendeteksi kendala konfigurasi: ${firebaseInitVerification.errors.join(' ')}`;
    }
    return null;
  });

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    setProviderNotice(null);
    try {
      await loginWithGoogle();
      showToast('Berhasil masuk dengan akun Google', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('auth/unauthorized-domain') ||
        msg.includes('auth/invalid-api-key') ||
        msg.includes('auth/configuration-not-found')
      ) {
        const report = await diagnoseFirebaseAuthConfig();
        if (report.errors.length > 0) {
          setProviderNotice(
            `${report.errors.join(' ')}${report.recommendations.length > 0 ? ` Saran: ${report.recommendations[0]}` : ''}`
          );
        } else {
          const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
          setProviderNotice(
            `Domain "${currentHost}" belum terdaftar pada Authorized domains di proyek Firebase aktif (${firebaseProjectId}).`
          );
        }
      } else if (msg.includes('auth/operation-not-allowed')) {
        setProviderNotice(
          `Provider Google Sign-In belum diaktifkan pada Firebase Console proyek "${firebaseProjectId}" (Authentication > Sign-in method > Google).`
        );
      }
      showToast('Login Google dibatalkan atau gagal', 'error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setProviderNotice(null);
    try {
      if (mode === 'login') {
        await loginWithIdentifier(identifier, password);
        showToast('Selamat datang kembali', 'success');
      } else if (mode === 'register') {
        await registerStudent({
          displayName,
          email: identifier,
          password,
          username,
          nisNisn,
        });
        showToast('Pendaftaran peserta berhasil', 'success');
      } else if (mode === 'reset') {
        await resetPassword(resetEmail);
        showToast('Tautan reset kata sandi telah dikirim ke email Anda', 'success');
        setMode('login');
      }
    } catch (err) {
      const friendlyMsg = formatFirestoreErrorMessage(err, firebaseProjectId);
      if (isOperationNotAllowedError(err)) {
        setProviderNotice(
          `Provider Email/Password belum diaktifkan pada proyek "${firebaseProjectId}". Aktifkan melalui Firebase Console > Authentication > Sign-in method > Email/Password, atau gunakan tombol "Masuk dengan Google".`
        );
      }
      showToast('Autentikasi gagal', 'error', friendlyMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 grid lg:grid-cols-12">
      {/* Left Auth Panel */}
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-10 lg:p-12 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={settings.logoUrl}
              alt={settings.appName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <h1 className="font-display font-bold text-lg tracking-tight truncate">
                {settings.appName}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {settings.institutionName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            aria-label="Ubah tema"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="my-auto py-8 max-w-md w-full mx-auto">
          {!isFirebaseConfigured && (
            <div className="mb-6 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <p className="font-semibold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" /> Konfigurasi Firebase Belum Tersedia
              </p>
              <p>
                Tambahkan kredensial Firebase pada <code>firebase-applet-config.json</code> atau environment variable <code>VITE_FIREBASE_*</code> agar autentikasi dan database dapat digunakan.
              </p>
            </div>
          )}

          {accountInactiveError && (
            <div className="mb-6 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs text-rose-800 dark:text-rose-200">
              {accountInactiveError}
            </div>
          )}

          {providerNotice && (
            <div className="mb-6 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              {providerNotice}
            </div>
          )}

          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {mode === 'login'
                ? 'Masuk ke Portal Ujian'
                : mode === 'register'
                  ? 'Registrasi Akun Peserta'
                  : 'Atur Ulang Kata Sandi'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login'
                ? 'Gunakan Email, Username, NIS/NISN, atau Akun Google terverifikasi.'
                : mode === 'register'
                  ? 'Buat akun peserta ujian untuk mengakses jadwal Try Out dan CBT.'
                  : 'Masukkan alamat email terdaftar untuk menerima tautan pemulihan.'}
            </p>
          </div>

          {mode === 'login' && (
            <>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={submitting || !isFirebaseConfigured}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Masuk dengan Google
              </button>

              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white dark:bg-slate-900 px-3 text-slate-400">
                    atau kredensial akun
                  </span>
                </div>
              </div>
            </>
          )}

          <form onSubmit={handleCredentialsSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1.5">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Contoh: Nadia Putri"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1.5">Username (Opsional)</label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="nadia.p"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5">NIS / NISN (Opsional)</label>
                    <input
                      type="text"
                      value={nisNisn}
                      onChange={(e) => setNisNisn(e.target.value)}
                      placeholder="20260012"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </>
            )}

            {mode !== 'reset' ? (
              <>
                <div>
                  <label className="block text-xs font-medium mb-1.5">
                    {mode === 'login' ? 'Email / Username / NISN' : 'Alamat Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={mode === 'register' ? 'email' : 'text'}
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        mode === 'login'
                          ? 'email@sekolah.sch.id atau NISN'
                          : 'peserta@sekolah.sch.id'
                      }
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium">Kata Sandi</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => setMode('reset')}
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        Lupa kata sandi?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs font-medium mb-1.5">Email Terdaftar</label>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="nama@sekolah.sch.id"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isFirebaseConfigured}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {mode === 'register' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              {submitting
                ? 'Memproses...'
                : mode === 'login'
                  ? 'Masuk Sekarang'
                  : mode === 'register'
                    ? 'Daftar Akun Peserta'
                    : 'Kirim Tautan Reset'}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-slate-600 dark:text-slate-400">
            {mode === 'login' && settings.allowSelfRegistration && (
              <p>
                Belum memiliki akun peserta?{' '}
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Daftar di sini
                </button>
              </p>
            )}
            {mode !== 'login' && (
              <p>
                Sudah memiliki akun?{' '}
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Kembali ke halaman masuk
                </button>
              </p>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-400 dark:text-slate-500">
          {settings.appName} · Tahun Ajaran {settings.academicYear} ({settings.semester})
        </p>
      </div>

      {/* Right Visual Showcase */}
      <div className="hidden lg:block lg:col-span-7 relative overflow-hidden bg-slate-900">
        <img
          src="/src/assets/images/login_campus_hero_1796518050066.jpg"
          alt="Ruang Evaluasi Akademik Modern"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/20" />
        <div className="relative h-full flex flex-col justify-end p-12 text-white max-w-2xl">
          <p className="text-xs font-medium tracking-wide text-amber-300 mb-3">
            {settings.examPeriod} · {settings.academicYear}
          </p>
          <h2 className="font-display text-3xl font-bold leading-tight text-balance">
            {settings.description}
          </h2>
          <div className="mt-6 grid grid-cols-3 gap-6 pt-6 border-t border-white/15 text-xs">
            <div>
              <p className="text-white/60">Tipe Soal</p>
              <p className="mt-1 font-semibold text-sm">14 Format Evaluasi</p>
            </div>
            <div>
              <p className="text-white/60">Sinkronisasi</p>
              <p className="mt-1 font-semibold text-sm">Autosave Realtime</p>
            </div>
            <div>
              <p className="text-white/60">Keamanan</p>
              <p className="mt-1 font-semibold text-sm">Isolasi Kunci &amp; RBAC</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
