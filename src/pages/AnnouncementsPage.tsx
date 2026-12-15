import React, { useEffect, useState } from 'react';
import { Megaphone, Pin, Plus, Trash2 } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { createNotificationBroadcast, subscribeAnnouncements } from '../services/firestoreService';
import type { AnnouncementItem } from '../types';
import { formatDateTimeId, generateSafeId } from '../utils/crypto';
import { ConfirmModal } from '../components/ConfirmModal';

export function AnnouncementsPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();

  const [list, setList] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState<AnnouncementItem['priority']>('info');
  const [targetRole, setTargetRole] = useState<AnnouncementItem['targetRole']>('all');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const isAdmin = profile ? ['super_admin', 'admin'].includes(profile.role) : false;
  const isStaff = profile ? ['super_admin', 'admin', 'guru', 'pengawas'].includes(profile.role) : false;

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);
    return subscribeAnnouncements(
      isStaff,
      (items) => {
        setList(items);
        setLoading(false);
      },
      (msg) => {
        showToast('Gagal memuat pengumuman', 'error', msg);
        setLoading(false);
      }
    );
  }, [authReady, profile, isStaff]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const id = generateSafeId('ann');
      await setDoc(doc(db, 'announcements', id), {
        title: title.trim(),
        content: content.trim(),
        priority,
        targetRole,
        pinned,
        authorId: profile.uid,
        authorName: profile.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await createNotificationBroadcast({
        recipientId: 'all',
        targetRole: targetRole === 'all' ? 'all' : targetRole,
        type: 'system',
        title: title.trim(),
        message: content.trim().slice(0, 180),
        createdBy: profile.uid,
      });

      showToast('Pengumuman dipublikasikan', 'success');
      setTitle('');
      setContent('');
      setPinned(false);
    } catch (err) {
      showToast('Gagal menyimpan pengumuman', 'error', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Pengumuman &amp; Informasi</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Informasi resmi jadwal ujian, pembaruan teknis, dan pengumuman lembaga.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {isAdmin && (
          <form
            onSubmit={handlePublish}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 self-start"
          >
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" /> Buat Pengumuman Baru
            </h2>
            <div>
              <label className="block text-xs font-medium mb-1">Judul</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Prioritas</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as AnnouncementItem['priority'])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="info">Informasi</option>
                  <option value="important">Penting</option>
                  <option value="urgent">Mendesak</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Target Penerima</label>
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value as AnnouncementItem['targetRole'])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">Semua Pengguna</option>
                  <option value="peserta">Peserta / Siswa</option>
                  <option value="guru">Guru</option>
                  <option value="pengawas">Pengawas</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Isi Pengumuman</label>
              <textarea
                rows={4}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              Sematkan di bagian atas
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              {saving ? 'Menerbitkan...' : 'Terbitkan Pengumuman'}
            </button>
          </form>
        )}

        <div className={isAdmin ? 'lg:col-span-7 space-y-4' : 'lg:col-span-12 space-y-4'}>
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Memuat pengumuman...</div>
          ) : list.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              <Megaphone className="w-8 h-8 mx-auto mb-2 text-slate-400" />
              Belum ada pengumuman.
            </div>
          ) : (
            list.map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      {a.pinned && <Pin className="w-3.5 h-3.5 text-amber-600" />}
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400 capitalize">
                        {a.priority}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Untuk: {a.targetRole}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDateTimeId(a.createdAt)}</span>
                    </div>
                    <h3 className="text-base font-bold mt-1">{a.title}</h3>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setDeleteId(a.id)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {a.content}
                </p>
                <p className="text-[11px] text-slate-400">Oleh {a.authorName || 'Administrator'}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteId)}
        title="Hapus Pengumuman"
        message="Anda yakin ingin menghapus pengumuman ini?"
        variant="danger"
        confirmLabel="Hapus"
        onCancel={() => setDeleteId(null)}
        onConfirm={async () => {
          if (!deleteId) return;
          await deleteDoc(doc(db, 'announcements', deleteId));
          showToast('Pengumuman dihapus', 'success');
          setDeleteId(null);
        }}
      />
    </div>
  );
}
