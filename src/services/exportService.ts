import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ApplicationSettings, ExamResult, QuestionItem, UserProfile } from '../types';

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function exportRowsAsWorkbook(
  headers: string[],
  rows: unknown[][],
  sheetName: string,
  fileName: string,
  format: 'xlsx' | 'csv' = 'xlsx'
): Promise<void> {
  if (format === 'csv') {
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    triggerBlobDownload(
      new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' }),
      `${fileName}.csv`
    );
    return;
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  ws.getRow(1).font = { bold: true };
  rows.forEach((r) => ws.addRow(r));

  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `${fileName}.xlsx`
  );
}

export async function exportResultsToExcel(
  results: ExamResult[],
  fileName: string,
  format: 'xlsx' | 'csv' = 'xlsx'
): Promise<void> {
  const headers = [
    'No',
    'Nama Peserta',
    'NIS/NISN',
    'Kelas',
    'Ujian',
    'Mata Pelajaran',
    'Benar',
    'Salah',
    'Kosong',
    'Nilai Akhir',
    'KKM',
    'Status',
  ];
  const rows = results.map((r, index) => [
    index + 1,
    r.userName,
    r.nisNisn || '-',
    r.className || '-',
    r.examTitle,
    r.subjectName || '-',
    r.correctCount ?? 0,
    r.wrongCount ?? 0,
    r.unansweredCount ?? 0,
    r.totalScore,
    r.kkm ?? 75,
    r.passed ? 'LULUS' : 'BELUM TUNTAS',
  ]);
  await exportRowsAsWorkbook(headers, rows, 'Hasil Ujian', fileName, format);
}

export async function exportUsersToExcel(
  users: UserProfile[],
  fileName = 'Daftar_Peserta'
): Promise<void> {
  const headers = [
    'No',
    'Nama Lengkap',
    'Email',
    'Username',
    'NIS/NISN',
    'Role',
    'Kelas',
    'Angkatan',
    'Jurusan',
    'Status',
  ];
  const rows = users.map((u, idx) => [
    idx + 1,
    u.displayName,
    u.email,
    u.username || '-',
    u.nisNisn || '-',
    u.role,
    u.className || '-',
    u.batchYear || '-',
    u.major || '-',
    u.status,
  ]);
  await exportRowsAsWorkbook(headers, rows, 'Pengguna', fileName, 'xlsx');
}

export async function downloadStudentImportTemplate(): Promise<void> {
  const headers = [
    'displayName',
    'email',
    'password',
    'username',
    'nisNisn',
    'className',
    'batchYear',
    'major',
  ];
  const rows = [
    [
      'Ahmad Fauzi',
      'ahmad.fauzi@sekolah.sch.id',
      'Password123!',
      'ahmad.fauzi',
      '20260001',
      'XII IPA 1',
      '2026',
      'IPA',
    ],
  ];
  await exportRowsAsWorkbook(
    headers,
    rows,
    'Template_Peserta',
    'Template_Import_Peserta',
    'xlsx'
  );
}

function parseCsvLines(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, '')));
}

export async function parseUsersSpreadsheet(file: File): Promise<
  Array<{
    displayName: string;
    email: string;
    password: string;
    username?: string;
    nisNisn?: string;
    className?: string;
    batchYear?: string;
    major?: string;
  }>
> {
  let rawObjects: Record<string, unknown>[] = [];

  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    const matrix = parseCsvLines(text);
    if (matrix.length >= 2) {
      const headers = matrix[0];
      rawObjects = matrix.slice(1).map((cols) => {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, i) => {
          obj[h] = cols[i] ?? '';
        });
        return obj;
      });
    }
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    if (ws) {
      const headers: string[] = [];
      ws.getRow(1).eachCell((cell, colNum) => {
        headers[colNum] = String(cell.value ?? '').trim();
      });
      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return;
        const obj: Record<string, unknown> = {};
        row.eachCell((cell, colNum) => {
          const key = headers[colNum];
          if (key) obj[key] = cell.value ?? '';
        });
        rawObjects.push(obj);
      });
    }
  }

  return rawObjects
    .map((r) => ({
      displayName: String(r.displayName || r.Nama || r.nama || '').trim(),
      email: String(r.email || r.Email || '').trim().toLowerCase(),
      password: String(r.password || r.Password || 'SmartCBT2026!').trim(),
      username: r.username || r.Username ? String(r.username || r.Username).trim() : undefined,
      nisNisn: r.nisNisn || r.NISN || r.NIS ? String(r.nisNisn || r.NISN || r.NIS).trim() : undefined,
      className: r.className || r.Kelas ? String(r.className || r.Kelas).trim() : undefined,
      batchYear: r.batchYear || r.Angkatan ? String(r.batchYear || r.Angkatan).trim() : undefined,
      major: r.major || r.Jurusan ? String(r.major || r.Jurusan).trim() : undefined,
    }))
    .filter((u) => u.displayName && u.email);
}

export async function exportQuestionsToExcel(
  questions: QuestionItem[],
  fileName = 'Bank_Soal'
): Promise<void> {
  const headers = [
    'No',
    'Tipe',
    'Mata Pelajaran',
    'Topik',
    'Kesulitan',
    'Bobot',
    'Pertanyaan',
    'Kunci',
    'Pembahasan',
  ];
  const rows = questions.map((q, idx) => [
    idx + 1,
    q.type,
    q.subjectName || q.subjectId,
    q.topic || '-',
    q.difficulty,
    q.weight,
    q.prompt,
    typeof q.answerKey?.value === 'object'
      ? JSON.stringify(q.answerKey.value)
      : String(q.answerKey?.value ?? ''),
    q.explanation || '',
  ]);
  await exportRowsAsWorkbook(headers, rows, 'Bank_Soal', fileName, 'xlsx');
}

export function exportResultsToPdf(
  results: ExamResult[],
  settings: ApplicationSettings,
  reportTitle: string
): void {
  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFontSize(14);
  doc.setTextColor(5, 150, 105);
  doc.text(settings.appName.toUpperCase(), 14, 16);

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.institutionName, 14, 22);

  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${reportTitle} | Tahun Ajaran ${settings.academicYear} (${settings.semester})`,
    14,
    28
  );

  autoTable(doc, {
    startY: 34,
    head: [
      [
        'No',
        'Nama Peserta',
        'NIS/NISN',
        'Kelas',
        'Ujian',
        'Benar',
        'Salah',
        'Kosong',
        'Nilai',
        'Status',
      ],
    ],
    body: results.map((r, i) => [
      i + 1,
      r.userName,
      r.nisNisn || '-',
      r.className || '-',
      r.examTitle,
      r.correctCount ?? 0,
      r.wrongCount ?? 0,
      r.unansweredCount ?? 0,
      r.totalScore.toFixed(1),
      r.passed ? 'Lulus' : 'Belum Tuntas',
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [5, 150, 105], textColor: 255 },
  });

  doc.save(`${reportTitle.replace(/\s+/g, '_')}.pdf`);
}

export function exportTryOutCertificatePdf(
  result: ExamResult,
  settings: ApplicationSettings
): void {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(2);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.7);
  doc.rect(14, 14, w - 28, h - 28);

  doc.setFontSize(13);
  doc.setTextColor(5, 150, 105);
  doc.text(settings.institutionName.toUpperCase(), w / 2, 34, { align: 'center' });

  doc.setFontSize(26);
  doc.setTextColor(15, 23, 42);
  doc.text('SERTIFIKAT HASIL EVALUASI', w / 2, 52, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(100, 116, 139);
  doc.text(`${settings.appName} — ${settings.examPeriod} (${settings.academicYear})`, w / 2, 62, {
    align: 'center',
  });

  doc.setFontSize(12);
  doc.setTextColor(71, 85, 105);
  doc.text('Diberikan kepada:', w / 2, 82, { align: 'center' });

  doc.setFontSize(22);
  doc.setTextColor(5, 150, 105);
  doc.text(result.userName, w / 2, 95, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `NIS/NISN: ${result.nisNisn || '-'}   |   Kelas: ${result.className || '-'}`,
    w / 2,
    105,
    { align: 'center' }
  );

  doc.setFontSize(12);
  doc.text(`Telah menyelesaikan ujian "${result.examTitle}" dengan capaian:`, w / 2, 122, {
    align: 'center',
  });

  doc.setFontSize(34);
  doc.setTextColor(15, 23, 42);
  doc.text(`${result.totalScore.toFixed(1)}`, w / 2, 142, { align: 'center' });

  doc.setFontSize(11);
  doc.setTextColor(result.passed ? 5 : 180, result.passed ? 150 : 83, result.passed ? 105 : 9);
  doc.text(
    `Predikat: ${result.passed ? 'TUNTAS / LULUS' : 'PERLU PEMBINAAN'} (KKM: ${result.kkm ?? 75})`,
    w / 2,
    152,
    { align: 'center' }
  );

  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Diterbitkan resmi melalui ${settings.appName} pada ${new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })}`,
    w / 2,
    182,
    { align: 'center' }
  );

  doc.save(`Sertifikat_${result.userName.replace(/\s+/g, '_')}.pdf`);
}
