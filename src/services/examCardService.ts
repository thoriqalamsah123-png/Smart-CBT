import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import type { ApplicationSettings, ExamConfig, UserProfile } from '../types';
import { formatDateTimeId, sha256Hex } from '../utils/crypto';
import type { ExamSupervisorRecord } from './firestoreService';

export interface ExamParticipantCardRecord {
  participantUid: string;
  participantName: string;
  email: string;
  username?: string;
  nisNisn?: string;
  classId?: string;
  className: string;
  examId: string;
  examTitle: string;
  subjectName: string;
  examNumber: string;
  roomName: string;
  roomLocation: string;
  sessionLabel: string;
  seatNumber: string;
  supervisorName?: string;
  scheduleLabel: string;
  durationLabel: string;
  verificationCode: string;
  qrPayload: string;
  qrDataUrl: string;
}

export interface CardGenerationOptions {
  exam: ExamConfig;
  participants: UserProfile[];
  supervisor?: ExamSupervisorRecord;
  settings: ApplicationSettings;
  numberPrefix?: string;
  defaultRoomName?: string;
  defaultRoomLocation?: string;
  defaultSessionLabel?: string;
  autoSplitRooms?: boolean;
  maxPerRoom?: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#059669').replace('#', '');
  if (clean.length !== 6) return [5, 150, 105];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return [5, 150, 105];
  return [r, g, b];
}

async function resolveImageDataUrl(src?: string): Promise<string | null> {
  if (!src) return null;
  try {
    if (src.startsWith('data:image/png') || src.startsWith('data:image/jpeg')) {
      return src;
    }
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(64, Math.min(240, img.naturalWidth || 120));
    canvas.height = Math.max(64, Math.min(240, img.naturalHeight || 120));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export async function generateParticipantCards(
  options: CardGenerationOptions
): Promise<ExamParticipantCardRecord[]> {
  const {
    exam,
    participants,
    supervisor,
    settings,
    numberPrefix,
    defaultRoomName,
    defaultRoomLocation,
    defaultSessionLabel,
    autoSplitRooms = true,
    maxPerRoom = 20,
  } = options;

  const yearCode = (settings.academicYear || '2026').replace(/[^0-9]/g, '').slice(0, 4) || '2026';
  const prefix = (numberPrefix || `CBT-${yearCode}`).trim().toUpperCase();
  const baseRoom =
    (exam.roomName || '').trim() ||
    (supervisor?.roomName || '').trim() ||
    (defaultRoomName || '').trim() ||
    'Ruang Ujian 01';
  const roomLocation =
    (exam.roomLocation || '').trim() || (defaultRoomLocation || '').trim() || 'Gedung Utama CBT';
  const sessionLabel =
    (exam.sessionLabel || '').trim() || (defaultSessionLabel || '').trim() || 'Sesi 1';
  const cap = Math.max(1, Number(maxPerRoom) || 20);

  const sorted = [...participants].sort((a, b) => {
    const clsCmp = (a.className || 'ZZZ').localeCompare(b.className || 'ZZZ', 'id');
    if (clsCmp !== 0) return clsCmp;
    return a.displayName.localeCompare(b.displayName, 'id');
  });

  const scheduleLabel = exam.startTime ? formatDateTimeId(exam.startTime) : 'Sesuai Jadwal Lembaga';
  const durationLabel =
    exam.durationMinutes === 0 ? 'Latihan Bebas' : `${exam.durationMinutes} Menit`;

  const cards = await Promise.all(
    sorted.map(async (u, idx) => {
      const seq = idx + 1;
      const roomIndex = autoSplitRooms ? Math.floor(idx / cap) + 1 : 1;
      const seatIndex = autoSplitRooms ? (idx % cap) + 1 : seq;
      const assignedRoom =
        autoSplitRooms && sorted.length > cap
          ? `${baseRoom} · R.${String(roomIndex).padStart(2, '0')}`
          : baseRoom;
      const seatNumber = `Meja ${String(seatIndex).padStart(2, '0')}`;
      const examNumber = `${prefix}-${String(seq).padStart(4, '0')}`;

      const digest = await sha256Hex(`${exam.id}|${u.uid}|${examNumber}|${assignedRoom}`);
      const verificationCode = digest.slice(0, 8).toUpperCase();

      const qrObj = {
        v: 1,
        no: examNumber,
        uid: u.uid,
        nama: u.displayName,
        nisn: u.nisNisn || '-',
        kls: u.className || '-',
        ujian: exam.title,
        ruang: assignedRoom,
        lokasi: roomLocation,
        sesi: sessionLabel,
        kursi: seatNumber,
        kode: verificationCode,
      };
      const qrPayload = JSON.stringify(qrObj);
      const qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });

      return {
        participantUid: u.uid,
        participantName: u.displayName,
        email: u.email,
        username: u.username,
        nisNisn: u.nisNisn,
        classId: u.classId,
        className: u.className || 'Umum',
        examId: exam.id,
        examTitle: exam.title,
        subjectName: exam.subjectName || 'Umum',
        examNumber,
        roomName: assignedRoom,
        roomLocation,
        sessionLabel,
        seatNumber,
        supervisorName: supervisor?.supervisorName,
        scheduleLabel,
        durationLabel,
        verificationCode,
        qrPayload,
        qrDataUrl,
      };
    })
  );

  return cards;
}

export async function exportExamCardsPdf(
  cards: ExamParticipantCardRecord[],
  settings: ApplicationSettings
): Promise<void> {
  if (!cards.length) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoDataUrl = await resolveImageDataUrl(settings.logoUrl);
  const [pr, pg, pb] = hexToRgb(settings.primaryColor);

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 9;
  const marginY = 10;
  const gapX = 6;
  const gapY = 6;
  const cardW = (pageWidth - marginX * 2 - gapX) / 2; // ~93mm
  const cardH = 88;

  cards.forEach((card, i) => {
    const slot = i % 6;
    if (i > 0 && slot === 0) {
      doc.addPage();
    }

    const col = slot % 2;
    const row = Math.floor(slot / 2);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    // Outer card border
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5);

    // Top brand header bar
    doc.setFillColor(pr, pg, pb);
    doc.roundedRect(x, y, cardW, 13.5, 2.5, 2.5, 'F');
    doc.rect(x, y + 8, cardW, 5.5, 'F');

    if (logoDataUrl) {
      try {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(x + 2.8, y + 2, 9.5, 9.5, 1.4, 1.4, 'F');
        doc.addImage(logoDataUrl, 'PNG', x + 3.3, y + 2.5, 8.5, 8.5);
      } catch {
        // Skip broken image cleanly
      }
    }

    const textStartX = logoDataUrl ? x + 14.2 : x + 3.5;
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(settings.institutionName.toUpperCase().slice(0, 38), textStartX, y + 5.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.text(
      `KARTU PESERTA UJIAN · ${settings.appName.slice(0, 22)}`,
      textStartX,
      y + 10.2
    );

    // Sub-header period & exam number
    doc.setFillColor(248, 250, 252);
    doc.rect(x + 0.3, y + 13.5, cardW - 0.6, 6.2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(x, y + 19.7, x + cardW, y + 19.7);

    doc.setTextColor(71, 85, 105);
    doc.setFontSize(6.2);
    doc.text(
      `${settings.examPeriod || 'Evaluasi'} · ${settings.academicYear}`,
      x + 3.2,
      y + 17.6
    );
    doc.setFont('courier', 'bold');
    doc.setTextColor(pr, pg, pb);
    doc.setFontSize(7);
    doc.text(card.examNumber, x + cardW - 3.2, y + 17.6, { align: 'right' });

    // QR Code box on the right
    const qrSize = 23.5;
    const qrX = x + cardW - qrSize - 3.5;
    const qrY = y + 22.2;
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2, 1.5, 1.5);
    if (card.qrDataUrl) {
      doc.addImage(card.qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
    }
    doc.setFont('courier', 'bold');
    doc.setFontSize(6);
    doc.setTextColor(71, 85, 105);
    doc.text(card.verificationCode, qrX + qrSize / 2, qrY + qrSize + 3.8, { align: 'center' });

    // Student Identity Left Column
    const infoMaxW = cardW - qrSize - 10;
    let cy = y + 25;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(card.participantName, infoMaxW);
    doc.text(nameLines.slice(0, 2), x + 3.5, cy);
    cy += nameLines.slice(0, 2).length * 4 + 1;

    const addField = (label: string, val: string) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(100, 116, 139);
      doc.text(label, x + 3.5, cy);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(30, 41, 59);
      const clipped = doc.splitTextToSize(val || '-', infoMaxW - 15)[0] || '-';
      doc.text(clipped, x + 19, cy);
      cy += 4.3;
    };

    addField('NIS/NISN', card.nisNisn || '-');
    addField('Username', card.username || card.email.split('@')[0]);
    addField('Kelas', card.className);
    addField('Ujian', card.examTitle);
    addField('Jadwal', `${card.scheduleLabel} (${card.durationLabel})`);

    // Room & Seat Highlight Strip
    const roomBoxY = y + 58;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(x + 3.2, roomBoxY, cardW - 6.4, 15.5, 1.5, 1.5, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x + 3.2, roomBoxY, cardW - 6.4, 15.5, 1.5, 1.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text('RUANG UJIAN', x + 5.2, roomBoxY + 4.3);
    doc.text('SESI / KURSI', x + cardW * 0.56, roomBoxY + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(pr, pg, pb);
    doc.text(card.roomName.slice(0, 26), x + 5.2, roomBoxY + 9);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${card.sessionLabel} · ${card.seatNumber}`.slice(0, 24),
      x + cardW * 0.56,
      roomBoxY + 9
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Lokasi: ${card.roomLocation}${card.supervisorName ? ` · Pengawas: ${card.supervisorName}` : ''}`.slice(
        0,
        58
      ),
      x + 5.2,
      roomBoxY + 13.4
    );

    // Footer instruction & signature line
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Kartu ini wajib dibawa saat ujian & diverifikasi melalui QR Code.',
      x + 3.5,
      y + cardH - 4.2
    );
    doc.text('Panitia Ujian CBT', x + cardW - 3.5, y + cardH - 4.2, { align: 'right' });
  });

  const safeTitle = (cards[0]?.examTitle || 'Kartu_Peserta').replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Kartu_Peserta_${safeTitle}.pdf`);
}
