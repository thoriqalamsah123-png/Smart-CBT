import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Download,
  IdCard,
  MapPin,
  Printer,
  QrCode,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { useToast } from '../context/ToastContext';
import {
  subscribeClasses,
  subscribeExamSupervisors,
  subscribeExams,
  subscribeUsers,
  updateExamRoomInfo,
  type ExamSupervisorRecord,
} from '../services/firestoreService';
import {
  exportExamCardsPdf,
  generateParticipantCards,
  type ExamParticipantCardRecord,
} from '../services/examCardService';
import type { ClassGroup, ExamConfig, UserProfile } from '../types';

export function ExamCardsPage() {
  const { profile, authReady } = useAuth();
  const { settings } = useBranding();
  const { showToast } = useToast();

  const [exams, setExams] = useState<ExamConfig[]>([]);
  const [participants, setParticipants] = useState<UserProfile[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [supervisors, setSupervisors] = useState<ExamSupervisorRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedExamId, setSelectedExamId] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [roomName, setRoomName] = useState('Ruang Ujian 01');
  const [roomLocation, setRoomLocation] = useState('Gedung Utama CBT');
  const [sessionLabel, setSessionLabel] = useState('Sesi 1');
  const [numberPrefix, setNumberPrefix] = useState('');
  const [autoSplitRooms, setAutoSplitRooms] = useState(true);
  const [maxPerRoom, setMaxPerRoom] = useState(20);
  const [savingRoom, setSavingRoom] = useState(false);

  const [cards, setCards] = useState<ExamParticipantCardRecord[]>([]);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [inspectCard, setInspectCard] = useState<ExamParticipantCardRecord | null>(null);

  const isStaff = profile
    ? ['super_admin', 'admin', 'guru', 'pengawas'].includes(profile.role)
    : false;
  const canEditRoom = profile
    ? ['super_admin', 'admin', 'guru'].includes(profile.role)
    : false;

  useEffect(() => {
    if (!authReady || !profile) return;
    setLoading(true);

    const unsubs: Array<() => void> = [];
    unsubs.push(
      subscribeExams(
        isStaff,
        (list) => {
          const usable = isStaff
            ? list
            : list.filter(
                (e) =>
                  (e.status === 'published' || e.status === 'ongoing') &&
                  (!e.targetClassIds?.length ||
                    (profile.classId && e.targetClassIds.includes(profile.classId)))
              );
          setExams(usable);
          setSelectedExamId((prev) =>
            prev && usable.some((e) => e.id === prev) ? prev : usable[0]?.id || ''
          );
          setLoading(false);
        },
        (msg) => {
          showToast('Gagal memuat jadwal ujian', 'error', msg);
          setLoading(false);
        }
      )
    );

    if (isStaff) {
      unsubs.push(
        subscribeUsers(
          { roleFilter: 'peserta', limitCount: 200 },
          (items) => setParticipants(items.filter((u) => u.status === 'active')),
          (msg) => showToast('Gagal memuat peserta', 'error', msg)
        )
      );
      unsubs.push(
        subscribeClasses(
          (items) => setClasses(items),
          (msg) => showToast('Gagal memuat kelas', 'error', msg)
        )
      );
      unsubs.push(
        subscribeExamSupervisors(
          (items) => setSupervisors(items),
          () => {}
        )
      );
    } else {
      setParticipants([profile]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, profile, isStaff]);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const selectedSupervisor = useMemo(
    () => supervisors.find((s) => s.examId === selectedExamId),
    [supervisors, selectedExamId]
  );

  useEffect(() => {
    if (!selectedExam) return;
    setRoomName(selectedExam.roomName || selectedSupervisor?.roomName || 'Ruang Ujian 01');
    setRoomLocation(selectedExam.roomLocation || 'Gedung Utama CBT');
    setSessionLabel(selectedExam.sessionLabel || 'Sesi 1');
  }, [selectedExam, selectedSupervisor]);

  const eligibleParticipants = useMemo(() => {
    if (!selectedExam) return [];
    const targetIds = selectedExam.targetClassIds || [];
    const text = search.trim().toLowerCase();

    return participants.filter((u) => {
      if (isStaff && targetIds.length > 0 && (!u.classId || !targetIds.includes(u.classId))) {
        return false;
      }
      if (isStaff && classFilter !== 'all' && u.classId !== classFilter) {
        return false;
      }
      if (text) {
        const hay = `${u.displayName} ${u.nisNisn || ''} ${u.username || ''} ${u.className || ''}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
  }, [selectedExam, participants, isStaff, classFilter, search]);

  useEffect(() => {
    let active = true;
    const build = async () => {
      if (!selectedExam || eligibleParticipants.length === 0) {
        setCards([]);
        return;
      }
      const generated = await generateParticipantCards({
        exam: selectedExam,
        participants: eligibleParticipants,
        supervisor: selectedSupervisor,
        settings,
        numberPrefix,
        defaultRoomName: roomName,
        defaultRoomLocation: roomLocation,
        defaultSessionLabel: sessionLabel,
        autoSplitRooms,
        maxPerRoom,
      });
      if (active) setCards(generated);
    };
    build();
    return () => {
      active = false;
    };
  }, [
    selectedExam,
    eligibleParticipants,
    selectedSupervisor,
    settings,
    numberPrefix,
    roomName,
    roomLocation,
    sessionLabel,
    autoSplitRooms,
    maxPerRoom,
  ]);

  const handleSaveRoomToExam = async () => {
    if (!selectedExam) return;
    setSavingRoom(true);
    try {
      await updateExamRoomInfo(selectedExam.id, {
        roomName,
        roomLocation,
        sessionLabel,
      });
      showToast('Informasi ruang ujian tersimpan & langsung live ke semua perangkat', 'success');
    } catch (err) {
      showToast(
        'Gagal menyimpan ruang ujian',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingRoom(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (cards.length === 0) return;
    setExportingPdf(true);
    try {
      await exportExamCardsPdf(cards, settings);
      showToast(`PDF ${cards.length} kartu peserta berhasil diunduh`, 'success');
    } catch (err) {
      showToast(
        'Gagal mengekspor PDF kartu',
        'error',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <IdCard className="w-6 h-6 text-emerald-600" />
            Kartu Peserta Ujian &amp; QR Code
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isStaff
              ? 'Cetak kartu peserta otomatis lengkap dengan QR Code verifikasi, nomor meja, sesi, dan informasi ruang ujian.'
              : 'Unduh atau cetak kartu peserta ujian resmi Anda lengkap dengan QR Code dan detail ruang ujian.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={cards.length === 0 || exportingPdf}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exportingPdf ? 'Membuat PDF...' : `Unduh PDF (${cards.length})`}
          </button>
          <button
            type="button"
            disabled={cards.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            Cetak A4
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={isStaff ? '' : 'sm:col-span-2 lg:col-span-4'}>
            <label className="block text-xs font-medium mb-1">Pilih Jadwal Ujian</label>
            <select
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            >
              {exams.length === 0 ? (
                <option value="">Belum ada ujian tersedia</option>
              ) : (
                exams.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title} ({e.subjectName || 'Umum'})
                  </option>
                ))
              )}
            </select>
          </div>

          {isStaff && (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">Filter Kelas</label>
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="all">Semua Kelas Target</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Cari Peserta</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Nama / NISN / Username..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Prefix Nomor Peserta</label>
                <input
                  type="text"
                  value={numberPrefix}
                  onChange={(e) => setNumberPrefix(e.target.value)}
                  placeholder="Otomatis (mis: CBT-2026)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono uppercase"
                />
              </div>
            </>
          )}
        </div>

        {isStaff && selectedExam && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                <Building2 className="w-4 h-4 text-emerald-600" />
                Pengaturan Ruang Ujian &amp; Pembagian Kursi Otomatis
              </p>
              {canEditRoom && (
                <button
                  type="button"
                  onClick={handleSaveRoomToExam}
                  disabled={savingRoom}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingRoom ? 'Menyimpan...' : 'Simpan Info Ruang ke Ujian'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Nama Ruang Ujian</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Lab Komputer 01"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Lokasi / Gedung</label>
                <input
                  type="text"
                  value={roomLocation}
                  onChange={(e) => setRoomLocation(e.target.value)}
                  placeholder="Gedung A Lantai 2"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Sesi / Gelombang</label>
                <input
                  type="text"
                  value={sessionLabel}
                  onChange={(e) => setSessionLabel(e.target.value)}
                  placeholder="Sesi 1"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Kapasitas / Ruang</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  disabled={!autoSplitRooms}
                  value={maxPerRoom}
                  onChange={(e) => setMaxPerRoom(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-num disabled:opacity-50"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSplitRooms}
                    onChange={(e) => setAutoSplitRooms(e.target.checked)}
                  />
                  <span>Bagi ruang otomatis</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Cards Preview & Printable Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2].map((n) => (
            <div key={n} className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center no-print">
          <Users className="w-9 h-9 mx-auto mb-2 text-slate-400" />
          <p className="text-sm font-medium">Tidak ada kartu peserta untuk ditampilkan</p>
          <p className="text-xs text-slate-500 mt-1">
            Pastikan ujian telah dibuat dan terdapat akun peserta berstatus Aktif yang sesuai filter kelas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 print:grid-cols-2 gap-5 print:gap-4">
          {cards.map((card) => (
            <article
              key={`${card.examId}-${card.participantUid}`}
              className="print-card rounded-2xl border border-slate-300 dark:border-slate-700 bg-white text-slate-900 overflow-hidden shadow-xs"
            >
              {/* Kop Header */}
              <div className="bg-emerald-600 text-white px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={settings.logoUrl}
                    alt={settings.appName}
                    className="w-10 h-10 rounded-lg object-cover bg-white p-0.5 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-xs tracking-wide uppercase truncate">
                      {settings.institutionName}
                    </p>
                    <p className="text-[11px] opacity-90 truncate">
                      KARTU PESERTA UJIAN · {settings.appName}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] opacity-85 uppercase">No. Peserta</p>
                  <p className="font-mono-num text-xs font-bold tracking-wider">
                    {card.examNumber}
                  </p>
                </div>
              </div>

              {/* Period Bar */}
              <div className="px-4 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                <span className="font-medium truncate">
                  {settings.examPeriod} · {settings.academicYear} ({settings.semester})
                </span>
                <span className="font-mono-num font-semibold text-emerald-700 shrink-0">
                  {card.verificationCode}
                </span>
              </div>

              {/* Body: Identity + QR Code */}
              <div className="p-4 flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0 space-y-2">
                  <div>
                    <p className="text-[11px] text-slate-500">Nama Lengkap Peserta</p>
                    <p className="font-display font-bold text-base text-slate-900 leading-tight truncate">
                      {card.participantName}
                    </p>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div>
                      <dt className="text-[10px] text-slate-500">NIS / NISN</dt>
                      <dd className="font-mono-num font-semibold text-slate-800 truncate">
                        {card.nisNisn || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Kelas</dt>
                      <dd className="font-semibold text-slate-800 truncate">{card.className}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Username Login</dt>
                      <dd className="font-mono-num text-slate-700 truncate">
                        {card.username || card.email.split('@')[0]}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-500">Mata Pelajaran</dt>
                      <dd className="text-slate-700 truncate">{card.subjectName}</dd>
                    </div>
                  </dl>

                  <div className="pt-1 border-t border-slate-100 text-xs">
                    <p className="font-semibold text-slate-900 truncate">{card.examTitle}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                      Jadwal: {card.scheduleLabel} · Durasi {card.durationLabel}
                    </p>
                  </div>
                </div>

                {/* QR Block */}
                <button
                  type="button"
                  onClick={() => setInspectCard(card)}
                  title="Perbesar QR Code Verifikasi"
                  className="shrink-0 flex flex-col items-center p-2 rounded-xl border border-slate-200 bg-white hover:border-emerald-500 transition-colors"
                >
                  <img
                    src={card.qrDataUrl}
                    alt={`QR Code ${card.participantName}`}
                    className="w-24 h-24 object-contain"
                  />
                  <span className="mt-1 font-mono-num text-[10px] font-semibold text-slate-600 flex items-center gap-1">
                    <QrCode className="w-3 h-3 text-emerald-600" />
                    {card.verificationCode}
                  </span>
                </button>
              </div>

              {/* Exam Room Highlight Strip */}
              <div className="mx-4 mb-3 p-3 rounded-xl bg-slate-100 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500">Ruang Ujian</p>
                  <p className="font-bold text-emerald-700 truncate">{card.roomName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500">Sesi &amp; Meja</p>
                  <p className="font-semibold text-slate-900 font-mono-num truncate">
                    {card.sessionLabel} · {card.seatNumber}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Lokasi
                  </p>
                  <p className="font-medium text-slate-700 truncate">{card.roomLocation}</p>
                </div>
              </div>

              {/* Card Footer */}
              <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[10px] text-slate-500">
                <span className="truncate">
                  {card.supervisorName
                    ? `Pengawas: ${card.supervisorName}`
                    : 'Tunjukkan QR Code kepada pengawas saat memasuki ruang ujian'}
                </span>
                <span className="font-semibold text-slate-700 shrink-0">Panitia CBT</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* QR Verification Modal */}
      {inspectCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs no-print">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">QR Verifikasi Kartu Peserta</h3>
              <button
                type="button"
                onClick={() => setInspectCard(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col items-center bg-white p-4 rounded-xl border border-slate-200">
              <img
                src={inspectCard.qrDataUrl}
                alt="QR Code Besar"
                className="w-52 h-52 object-contain"
              />
              <p className="font-mono-num text-sm font-bold text-slate-900 mt-2">
                {inspectCard.examNumber} · Kode {inspectCard.verificationCode}
              </p>
            </div>

            <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
              <p>
                <strong>Nama:</strong> {inspectCard.participantName} ({inspectCard.className})
              </p>
              <p>
                <strong>Ruang:</strong> {inspectCard.roomName} · {inspectCard.sessionLabel} ·{' '}
                {inspectCard.seatNumber}
              </p>
              <p>
                <strong>Lokasi:</strong> {inspectCard.roomLocation}
              </p>
              <p className="text-[11px] text-slate-400 pt-1 break-all font-mono">
                Payload QR: {inspectCard.qrPayload}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
