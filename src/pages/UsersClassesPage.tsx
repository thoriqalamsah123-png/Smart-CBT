import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  IdCard,
  KeyRound,
  MailCheck,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Wand2,
} from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, firebaseProjectId } from '../firebase/config';
import { formatFirestoreErrorMessage, isOperationNotAllowedError } from '../firebase/errors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  createPendingUserInvite,
  deleteClassGroup,
  deletePendingUserInvite,
  deleteSubject,
  logActivity,
  provisionUserWithCredentials,
  saveClassGroup,
  saveSubject,
  subscribeClasses,
  subscribePendingUsers,
  subscribeSubjects,
  subscribeUsers,
  updateUserProfileRecord,
} from '../services/firestoreService';
import {
  downloadStudentImportTemplate,
  exportUsersToExcel,
  parseUsersSpreadsheet,
} from '../services/exportService';
import type { ClassGroup, PendingUserInvite, Subject, UserProfile, UserRole } from '../types';
import { ROLE_LABELS } from '../utils/crypto';
import { ConfirmModal } from '../components/ConfirmModal';

export function UsersClassesPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'users' | 'classes' | 'subjects'>('users');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [pendingUsers, setPendingUsers] = useState<PendingUserInvite[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [classFilter, setClassFilter] = useState<string>('all');

  // Create user modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [provisionMode, setProvisionMode] = useState<'credentials' | 'google_invite'>('credentials');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('SmartCBT2026!');
  const [newUsername, setNewUsername] = useState('');
  const [newNisNisn, setNewNisNisn] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('peserta');
  const [newClassId, setNewClassId] = useState('');
  const [newBatchYear, setNewBatchYear] = useState('2026');
  const [newMajor, setNewMajor] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [emailProviderDisabled, setEmailProviderDisabled] = useState(false);
  const [userFormError, setUserFormError] = useState<string | null>(null);

  // Batch generator modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchPrefix, setBatchPrefix] = useState('peserta');
  const [batchDomain, setBatchDomain] = useState('sekolah.sch.id');
  const [batchCount, setBatchCount] = useState(5);
  const [batchClassId, setBatchClassId] = useState('');
  const [batchPassword, setBatchPassword] = useState('SmartCBT2026!');

  // Class form
  const [className, setClassName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('XII');
  const [classBatch, setClassBatch] = useState('2026');
  const [classMajor, setClassMajor] = useState('IPA');
  const [homeroom, setHomeroom] = useState('');

  // Subject form
  const [subjCode, setSubjCode] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjDesc, setSubjDesc] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'class' | 'subject';
    id: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);
    const unsubs = [
      subscribeUsers(
        { limitCount: 200 },
        (items) => {
          setUsers(items);
          setLoading(false);
        },
        (msg) => {
          showToast('Gagal memuat daftar pengguna', 'error', msg);
          setLoading(false);
        }
      ),
      subscribePendingUsers(
        (items) => setPendingUsers(items.filter((item) => item.status === 'pending')),
        () => {
          // Non-admin staff won't list pending_users; ignore silently
        }
      ),
      subscribeClasses(
        (items) => setClasses(items),
        (msg) => showToast('Gagal memuat daftar kelas', 'error', msg)
      ),
      subscribeSubjects(
        (items) => setSubjects(items),
        (msg) => showToast('Gagal memuat mata pelajaran', 'error', msg)
      ),
    ];

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, profile]);

  const firebaseProvidersUrl = `https://console.firebase.google.com/project/${firebaseProjectId}/authentication/providers`;

  const resetUserForm = () => {
    setNewName('');
    setNewEmail('');
    setNewUsername('');
    setNewNisNisn('');
    setNewClassId('');
    setNewMajor('');
    setUserFormError(null);
  };

  const submitAsGoogleInvite = async (roleOverride?: Exclude<UserRole, 'super_admin'>) => {
    if (!profile) return;
    const effectiveRole = roleOverride ?? newRole;
    const normalizedEmail = newEmail.trim().toLowerCase();
    if (!newName.trim() || !normalizedEmail) {
      setUserFormError('Nama lengkap dan alamat email wajib diisi.');
      return;
    }
    if (effectiveRole === 'super_admin') {
      setUserFormError('Pra-registrasi Google hanya mendukung role Peserta, Guru, Pengawas, atau Administrator.');
      return;
    }
    const existingActive = users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (existingActive) {
      setUserFormError(`Email ${normalizedEmail} sudah terdaftar aktif. Silakan ubah role atau kelas langsung pada tabel pengguna.`);
      return;
    }
    const existingPending = pendingUsers.find((p) => p.email.toLowerCase() === normalizedEmail);
    if (existingPending) {
      setUserFormError(`Email ${normalizedEmail} sudah ada dalam daftar Pra-Registrasi Google.`);
      return;
    }

    setSavingUser(true);
    setUserFormError(null);
    try {
      const cls = classes.find((c) => c.id === newClassId);
      await createPendingUserInvite(
        {
          displayName: newName,
          email: normalizedEmail,
          username: newUsername || undefined,
          nisNisn: newNisNisn || undefined,
          role: effectiveRole,
          classId: cls?.id,
          className: cls?.name,
          batchYear: newBatchYear || cls?.batchYear,
          major: newMajor || cls?.major,
        },
        profile.uid
      );
      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Menambahkan pra-registrasi akun Google',
        category: 'admin',
        details: `${newName} (${effectiveRole}) - ${normalizedEmail}`,
      });
      showToast(
        'Pra-registrasi akun Google berhasil disimpan',
        'success',
        'Pengguna dapat langsung masuk melalui tombol "Masuk dengan Google" dan role otomatis aktif.'
      );
      setUserModalOpen(false);
      resetUserForm();
    } catch (err) {
      const msg = formatFirestoreErrorMessage(err, firebaseProjectId);
      setUserFormError(msg);
      showToast('Gagal menyimpan pra-registrasi akun', 'error', msg);
    } finally {
      setSavingUser(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setUserFormError(null);

    if (provisionMode === 'google_invite') {
      await submitAsGoogleInvite();
      return;
    }

    const normalizedEmail = newEmail.trim().toLowerCase();
    const existingActive = users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (existingActive) {
      setUserFormError(`Email ${normalizedEmail} sudah terdaftar pada tabel pengguna.`);
      return;
    }

    setSavingUser(true);
    try {
      const cls = classes.find((c) => c.id === newClassId);
      await provisionUserWithCredentials(
        {
          displayName: newName,
          email: normalizedEmail,
          password: newPassword,
          username: newUsername || undefined,
          nisNisn: newNisNisn || undefined,
          role: newRole,
          classId: cls?.id,
          className: cls?.name,
          batchYear: newBatchYear || cls?.batchYear,
          major: newMajor || cls?.major,
        },
        profile.uid
      );
      await logActivity({
        userId: profile.uid,
        userName: profile.displayName,
        userRole: profile.role,
        action: 'Menambahkan akun pengguna baru',
        category: 'admin',
        details: `${newName} (${newRole})`,
      });
      showToast('Akun pengguna berhasil dibuat', 'success');
      setUserModalOpen(false);
      resetUserForm();
    } catch (err) {
      const msg = formatFirestoreErrorMessage(err, firebaseProjectId);
      if (isOperationNotAllowedError(err)) {
        setEmailProviderDisabled(true);
      }
      setUserFormError(msg);
      showToast('Gagal membuat akun', 'error', msg);
    } finally {
      setSavingUser(false);
    }
  };

  const handleSpreadsheetImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    try {
      const parsed = await parseUsersSpreadsheet(file);
      if (parsed.length === 0) {
        showToast('Tidak ada baris valid ditemukan di file Excel/CSV', 'warning');
        return;
      }
      let success = 0;
      let providerBlocked = false;
      for (const row of parsed.slice(0, 50)) {
        const matchedClass = classes.find(
          (c) => c.name.toLowerCase() === (row.className || '').toLowerCase()
        );
        try {
          await provisionUserWithCredentials(
            {
              displayName: row.displayName,
              email: row.email,
              password: row.password,
              username: row.username,
              nisNisn: row.nisNisn,
              role: 'peserta',
              classId: matchedClass?.id,
              className: matchedClass?.name || row.className,
              batchYear: row.batchYear,
              major: row.major,
            },
            profile.uid
          );
          success++;
        } catch (innerErr) {
          if (isOperationNotAllowedError(innerErr)) {
            providerBlocked = true;
            setEmailProviderDisabled(true);
            break;
          }
          console.warn(`Skip ${row.email}:`, innerErr);
        }
      }
      if (providerBlocked) {
        showToast(
          'Import dihentikan: Provider Email/Password belum aktif',
          'error',
          `Aktifkan Email/Password pada Firebase Console proyek ${firebaseProjectId} (Authentication > Sign-in method).`
        );
      } else {
        showToast(`Berhasil mengimpor ${success} dari ${parsed.length} peserta`, 'success');
      }
    } catch (err) {
      showToast('Gagal membaca file Excel/CSV', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      e.target.value = '';
    }
  };

  const handleBatchGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingUser(true);
    try {
      const cls = classes.find((c) => c.id === batchClassId);
      const count = Math.min(30, Math.max(1, batchCount));
      let created = 0;
      for (let i = 1; i <= count; i++) {
        const suffix = `${Date.now().toString().slice(-4)}${String(i).padStart(2, '0')}`;
        const uname = `${batchPrefix}${suffix}`.toLowerCase();
        const email = `${uname}@${batchDomain}`;
        const nisn = `2026${suffix}`;
        await provisionUserWithCredentials(
          {
            displayName: `Peserta ${batchPrefix.toUpperCase()} ${i}`,
            email,
            password: batchPassword,
            username: uname,
            nisNisn: nisn,
            role: 'peserta',
            classId: cls?.id,
            className: cls?.name,
            batchYear: cls?.batchYear,
            major: cls?.major,
          },
          profile.uid
        );
        created++;
      }
      showToast(`${created} akun peserta berhasil digenerate`, 'success');
      setBatchModalOpen(false);
    } catch (err) {
      if (isOperationNotAllowedError(err)) {
        setEmailProviderDisabled(true);
      }
      showToast('Gagal generate akun massal', 'error', formatFirestoreErrorMessage(err, firebaseProjectId));
    } finally {
      setSavingUser(false);
    }
  };

  const toggleStatus = async (u: UserProfile) => {
    if (!profile || u.uid === profile.uid) return;
    const nextStatus = u.status === 'active' ? 'inactive' : 'active';
    try {
      await updateUserProfileRecord(u.uid, { status: nextStatus });
      showToast(
        nextStatus === 'active' ? 'Akun diaktifkan' : 'Akun dinonaktifkan',
        'success'
      );
      setUsers((prev) =>
        prev.map((item) => (item.uid === u.uid ? { ...item, status: nextStatus } : item))
      );
    } catch (err) {
      showToast('Gagal mengubah status', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const changeRole = async (u: UserProfile, nextRole: UserRole) => {
    if (!profile) return;
    if (profile.role !== 'super_admin' && (u.role === 'super_admin' || nextRole === 'super_admin')) {
      showToast('Hanya Super Admin yang dapat mengatur role Super Admin', 'warning');
      return;
    }
    try {
      await updateUserProfileRecord(u.uid, { role: nextRole });
      showToast('Role pengguna diperbarui', 'success');
      setUsers((prev) => prev.map((item) => (item.uid === u.uid ? { ...item, role: nextRole } : item)));
    } catch (err) {
      showToast('Gagal mengubah role', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleTriggerReset = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email);
      showToast(`Email reset sandi dikirim ke ${email}`, 'success');
    } catch (err) {
      showToast('Gagal mengirim reset sandi', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await saveClassGroup(
        {
          name: className.trim(),
          gradeLevel: gradeLevel.trim(),
          batchYear: classBatch.trim(),
          major: classMajor.trim(),
          homeroomTeacher: homeroom.trim(),
        },
        profile.uid
      );
      showToast('Kelas berhasil ditambahkan', 'success');
      setClassName('');
      setHomeroom('');
    } catch (err) {
      showToast('Gagal menyimpan kelas', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    try {
      await saveSubject(
        {
          code: subjCode.trim().toUpperCase(),
          name: subjName.trim(),
          description: subjDesc.trim(),
        },
        profile.uid
      );
      showToast('Mata pelajaran ditambahkan', 'success');
      setSubjCode('');
      setSubjName('');
      setSubjDesc('');
    } catch (err) {
      showToast('Gagal menyimpan mata pelajaran', 'error', formatFirestoreErrorMessage(err));
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = search.toLowerCase();
    const matchText =
      !q ||
      u.displayName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.nisNisn || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q);
    const matchRole = roleFilter === 'all' || u.role === roleFilter;
    const matchClass = classFilter === 'all' || u.classId === classFilter;
    return matchText && matchRole && matchClass;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Manajemen Peserta, Kelas &amp; Mata Pelajaran
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Kelola akun multi-role, rombongan belajar, import Excel/CSV, dan daftar mata pelajaran.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 self-start">
          {[
            { id: 'users', label: 'Pengguna' },
            { id: 'classes', label: 'Kelas' },
            { id: 'subjects', label: 'Mata Pelajaran' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'users' | 'classes' | 'subjects')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'users' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, email, NISN..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">Semua Role</option>
                <option value="peserta">Peserta</option>
                <option value="guru">Guru</option>
                <option value="pengawas">Pengawas</option>
                <option value="admin">Administrator</option>
                <option value="super_admin">Super Admin</option>
              </select>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadStudentImportTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Template Excel
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                Import Excel/CSV
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleSpreadsheetImport}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => exportUsersToExcel(filteredUsers)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Export Excel
              </button>
              <button
                type="button"
                onClick={() => setBatchModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-medium whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Generate Massal
              </button>
              <Link
                to="/exam-cards"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <IdCard className="w-3.5 h-3.5 text-emerald-600" />
                Kartu Ujian
              </Link>
              <button
                type="button"
                onClick={() => {
                  setUserFormError(null);
                  setUserModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Akun
              </button>
            </div>
          </div>

          {emailProviderDisabled && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-950 dark:text-amber-100 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Provider Email/Password Belum Aktif di Firebase Console ({firebaseProjectId})
                    </p>
                    <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                      Error <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60">auth/operation-not-allowed</code> terjadi karena pembuatan akun dengan kata sandi memerlukan metode login <strong>Email/Password</strong> yang diaktifkan terlebih dahulu.
                    </p>
                    <ol className="list-decimal pl-4 space-y-0.5 text-amber-900/90 dark:text-amber-200/90">
                      <li>Buka Firebase Console &rarr; <strong>Authentication</strong> &rarr; <strong>Sign-in method</strong>.</li>
                      <li>Klik <strong>Email/Password</strong>, aktifkan tombol <strong>Enable</strong>, lalu klik <strong>Save</strong>.</li>
                      <li>Atau gunakan tab <strong>Pra-Registrasi Google</strong> saat menekan <strong>Tambah Akun</strong> tanpa perlu menunggu aktivasi Email/Password.</li>
                    </ol>
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      <a
                        href={firebaseProvidersUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                      >
                        Buka Sign-in Method di Firebase Console
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setProvisionMode('google_invite');
                          setUserFormError(null);
                          setUserModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 font-semibold hover:bg-amber-100/60 dark:hover:bg-slate-800"
                      >
                        <MailCheck className="w-3.5 h-3.5 text-emerald-600" />
                        Tambah via Pra-Registrasi Google
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEmailProviderDisabled(false)}
                  className="text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:underline shrink-0"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {/* Users Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Memuat daftar akun...</div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                <Users className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                Tidak ada pengguna sesuai filter.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Nama &amp; Email</th>
                    <th className="py-3 px-4 font-semibold">Username / NISN</th>
                    <th className="py-3 px-4 font-semibold">Kelas</th>
                    <th className="py-3 px-4 font-semibold">Role</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {u.displayName}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-slate-600 dark:text-slate-300">
                        {u.username || '-'} / {u.nisNisn || '-'}
                      </td>
                      <td className="py-3 px-4">{u.className || '-'}</td>
                      <td className="py-3 px-4">
                        <select
                          value={u.role}
                          disabled={u.uid === profile?.uid}
                          onChange={(e) => changeRole(u, e.target.value as UserRole)}
                          className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs disabled:opacity-60"
                        >
                          {Object.entries(ROLE_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-medium ${
                            u.status === 'active'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {u.status === 'active' ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleTriggerReset(u.email)}
                          title="Kirim email reset kata sandi"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                        {u.uid !== profile?.uid && (
                          <button
                            type="button"
                            onClick={() => toggleStatus(u)}
                            title={u.status === 'active' ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex"
                          >
                            {u.status === 'active' ? (
                              <UserX className="w-3.5 h-3.5 text-rose-600" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {pendingUsers.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <div>
                    <h3 className="text-xs font-semibold">
                      Pra-Registrasi Akun Google ({pendingUsers.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Role &amp; kelas otomatis aktif saat pengguna login pertama kali menggunakan tombol &ldquo;Masuk dengan Google&rdquo;.
                    </p>
                  </div>
                </div>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Nama &amp; Email Google</th>
                    <th className="py-2.5 px-4 font-semibold">Username / NISN</th>
                    <th className="py-2.5 px-4 font-semibold">Kelas</th>
                    <th className="py-2.5 px-4 font-semibold">Role Ditetapkan</th>
                    <th className="py-2.5 px-4 font-semibold">Status</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingUsers.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {inv.displayName}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400">{inv.email}</p>
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600 dark:text-slate-300">
                        {inv.username || '-'} / {inv.nisNisn || '-'}
                      </td>
                      <td className="py-2.5 px-4">{inv.className || '-'}</td>
                      <td className="py-2.5 px-4 font-medium">{ROLE_LABELS[inv.role] || inv.role}</td>
                      <td className="py-2.5 px-4">
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          Menunggu Login Google
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deletePendingUserInvite(inv.id);
                              showToast('Pra-registrasi dibatalkan', 'success');
                            } catch (err) {
                              showToast(
                                'Gagal menghapus pra-registrasi',
                                'error',
                                formatFirestoreErrorMessage(err)
                              );
                            }
                          }}
                          title="Batalkan pra-registrasi"
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'classes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddClass}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 self-start"
          >
            <h2 className="text-sm font-semibold">Tambah Kelas / Kelompok</h2>
            <div>
              <label className="block text-xs font-medium mb-1">Nama Kelas</label>
              <input
                type="text"
                required
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="Contoh: XII IPA 1"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Tingkat</label>
                <input
                  type="text"
                  required
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Angkatan</label>
                <input
                  type="text"
                  value={classBatch}
                  onChange={(e) => setClassBatch(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Jurusan / Program</label>
              <input
                type="text"
                value={classMajor}
                onChange={(e) => setClassMajor(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Wali Kelas (Opsional)</label>
              <input
                type="text"
                value={homeroom}
                onChange={(e) => setHomeroom(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Simpan Kelas
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <tr>
                  <th className="py-3 px-4 font-semibold">Nama Kelas</th>
                  <th className="py-3 px-4 font-semibold">Tingkat / Angkatan</th>
                  <th className="py-3 px-4 font-semibold">Jurusan</th>
                  <th className="py-3 px-4 font-semibold">Wali Kelas</th>
                  <th className="py-3 px-4 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {classes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Belum ada data kelas.
                    </td>
                  </tr>
                ) : (
                  classes.map((c) => (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-semibold">{c.name}</td>
                      <td className="py-3 px-4 tabular-nums">
                        {c.gradeLevel} · {c.batchYear || '-'}
                      </td>
                      <td className="py-3 px-4">{c.major || '-'}</td>
                      <td className="py-3 px-4">{c.homeroomTeacher || '-'}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ type: 'class', id: c.id, label: c.name })
                          }
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'subjects' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddSubject}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 self-start"
          >
            <h2 className="text-sm font-semibold">Tambah Mata Pelajaran</h2>
            <div>
              <label className="block text-xs font-medium mb-1">Kode Mapel</label>
              <input
                type="text"
                required
                value={subjCode}
                onChange={(e) => setSubjCode(e.target.value)}
                placeholder="Contoh: MAT-12"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nama Mata Pelajaran</label>
              <input
                type="text"
                required
                value={subjName}
                onChange={(e) => setSubjName(e.target.value)}
                placeholder="Matematika Wajib"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Deskripsi</label>
              <textarea
                rows={3}
                value={subjDesc}
                onChange={(e) => setSubjDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Simpan Mata Pelajaran
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
                <tr>
                  <th className="py-3 px-4 font-semibold">Kode</th>
                  <th className="py-3 px-4 font-semibold">Nama Mata Pelajaran</th>
                  <th className="py-3 px-4 font-semibold">Deskripsi</th>
                  <th className="py-3 px-4 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {subjects.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Belum ada mata pelajaran.
                    </td>
                  </tr>
                ) : (
                  subjects.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4 font-mono-num font-semibold">{s.code}</td>
                      <td className="py-3 px-4 font-medium">{s.name}</td>
                      <td className="py-3 px-4 text-slate-500">{s.description || '-'}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ type: 'subject', id: s.id, label: s.name })
                          }
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Single User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4 my-8"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Tambah Pengguna Baru</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pilih metode aktivasi akun peserta, guru, pengawas, atau admin.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => {
                  setProvisionMode('credentials');
                  setUserFormError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  provisionMode === 'credentials'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Email &amp; Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setProvisionMode('google_invite');
                  if (newRole === 'super_admin') setNewRole('admin');
                  setUserFormError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  provisionMode === 'google_invite'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Pra-Registrasi Google
              </button>
            </div>

            {provisionMode === 'google_invite' && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-[11px] text-emerald-900 dark:text-emerald-200 leading-relaxed">
                Pengguna cukup login dengan tombol <strong>Masuk dengan Google</strong> menggunakan alamat email di bawah. Role, kelas, dan NISN otomatis aktif tanpa perlu kata sandi awal.
              </div>
            )}

            {userFormError && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-950 dark:text-amber-100 space-y-2">
                <p className="leading-relaxed">{userFormError}</p>
                {emailProviderDisabled && provisionMode === 'credentials' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingUser}
                      onClick={() => {
                        setProvisionMode('google_invite');
                        const nextRole = newRole === 'super_admin' ? 'admin' : newRole;
                        if (newRole === 'super_admin') setNewRole('admin');
                        void submitAsGoogleInvite(nextRole);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                    >
                      <MailCheck className="w-3.5 h-3.5" />
                      Simpan sebagai Pra-Registrasi Google
                    </button>
                    <a
                      href={firebaseProvidersUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 font-semibold hover:bg-amber-100/60 dark:hover:bg-slate-800"
                    >
                      Aktifkan di Firebase Console
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {provisionMode === 'google_invite' ? 'Email Google Pengguna' : 'Email'}
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="nama@gmail.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              {provisionMode === 'credentials' && (
                <div>
                  <label className="block text-xs font-medium mb-1">Password Awal</label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="peserta">Peserta</option>
                  <option value="guru">Guru</option>
                  <option value="pengawas">Pengawas</option>
                  <option value="admin">Administrator</option>
                  {profile?.role === 'super_admin' && provisionMode === 'credentials' && (
                    <option value="super_admin">Super Admin</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Username</label>
                <input
                  type="text"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">NIS / NISN</label>
                <input
                  type="text"
                  value={newNisNisn}
                  onChange={(e) => setNewNisNisn(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Kelas</label>
                <select
                  value={newClassId}
                  onChange={(e) => setNewClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Angkatan</label>
                <input
                  type="text"
                  value={newBatchYear}
                  onChange={(e) => setNewBatchYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setUserModalOpen(false);
                  setUserFormError(null);
                }}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingUser
                  ? 'Memproses...'
                  : provisionMode === 'google_invite'
                    ? 'Simpan Pra-Registrasi'
                    : 'Buat Akun'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Generate Modal */}
      {batchModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <form
            onSubmit={handleBatchGenerate}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-semibold">Generate Akun Peserta Massal</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Prefix Username</label>
                <input
                  type="text"
                  required
                  value={batchPrefix}
                  onChange={(e) => setBatchPrefix(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Jumlah Akun (Max 30)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  required
                  value={batchCount}
                  onChange={(e) => setBatchCount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Domain Email</label>
              <input
                type="text"
                required
                value={batchDomain}
                onChange={(e) => setBatchDomain(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Kelas Tujuan</label>
              <select
                value={batchClassId}
                onChange={(e) => setBatchClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">-- Tanpa Kelas --</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Password Bawaan</label>
              <input
                type="text"
                required
                minLength={6}
                value={batchPassword}
                onChange={(e) => setBatchPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {savingUser ? 'Membuat Akun...' : 'Generate Sekarang'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="Hapus Data"
        message={`Anda yakin ingin menghapus "${confirmDelete?.label}"? Tindakan ini tidak dapat dibatalkan.`}
        variant="danger"
        confirmLabel="Hapus"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          try {
            if (confirmDelete.type === 'class') {
              await deleteClassGroup(confirmDelete.id);
            } else {
              await deleteSubject(confirmDelete.id);
            }
            showToast('Data berhasil dihapus', 'success');
            setConfirmDelete(null);
          } catch (err) {
            showToast('Gagal menghapus', 'error', formatFirestoreErrorMessage(err));
          }
        }}
      />
    </div>
  );
}
