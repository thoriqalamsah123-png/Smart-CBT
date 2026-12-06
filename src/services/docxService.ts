import mammoth from 'mammoth';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type {
  DifficultyLevel,
  DocxParseItem,
  DocxParseReport,
  QuestionOption,
  QuestionType,
} from '../types';

export async function downloadOfficialDocxTemplate(): Promise<void> {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: 'TEMPLATE RESMI IMPORT SOAL — SMART CBT',
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            children: [
              new TextRun({
                text: 'Panduan Singkat: Pertahankan nomor soal (1., 2., dst.) dan tag metadata [TIPE: ...], [KUNCI: ...], [BOBOT: ...], [KESULITAN: ...], [STIMULUS: ...], [PEMBAHASAN: ...]. Gambar yang disisipkan di dalam paragraf soal akan otomatis diekstrak.',
                italics: true,
              }),
            ],
          }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '1. ', bold: true }),
              new TextRun({ text: '[TIPE: PG] [BOBOT: 2] [KESULITAN: easy]' }),
            ],
          }),
          new Paragraph({
            text: 'Hasil dari $\\frac{3}{4} + \\frac{1}{2}$ adalah ...',
          }),
          new Paragraph({ text: 'A. 1/4' }),
          new Paragraph({ text: 'B. 5/4' }),
          new Paragraph({ text: 'C. 3/2' }),
          new Paragraph({ text: 'D. 7/4' }),
          new Paragraph({ text: '[KUNCI: B]' }),
          new Paragraph({ text: '[PEMBAHASAN: Samakan penyebut menjadi 4 sehingga 3/4 + 2/4 = 5/4.]' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '2. ', bold: true }),
              new TextRun({ text: '[TIPE: PGK] [BOBOT: 3] [KESULITAN: medium]' }),
            ],
          }),
          new Paragraph({
            text: 'Pilihlah dua bilangan prima di bawah ini!',
          }),
          new Paragraph({ text: 'A. 9' }),
          new Paragraph({ text: 'B. 11' }),
          new Paragraph({ text: 'C. 15' }),
          new Paragraph({ text: 'D. 17' }),
          new Paragraph({ text: '[KUNCI: B, D]' }),
          new Paragraph({ text: '[PEMBAHASAN: 11 dan 17 hanya habis dibagi 1 dan bilangan itu sendiri.]' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '3. ', bold: true }),
              new TextRun({ text: '[TIPE: BS] [BOBOT: 1] [KESULITAN: easy]' }),
            ],
          }),
          new Paragraph({
            text: 'Fotosintesis pada tumbuhan hijau berlangsung di dalam organel kloroplas.',
          }),
          new Paragraph({ text: '[KUNCI: BENAR]' }),
          new Paragraph({ text: '[PEMBAHASAN: Kloroplas mengandung klorofil untuk menyerap energi cahaya.]' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '4. ', bold: true }),
              new TextRun({ text: '[TIPE: MENJODOHKAN] [BOBOT: 4] [KESULITAN: medium]' }),
            ],
          }),
          new Paragraph({
            text: 'Pasangkan besaran fisika berikut dengan satuan SI yang tepat:',
          }),
          new Paragraph({ text: '1) Gaya = Newton' }),
          new Paragraph({ text: '2) Energi = Joule' }),
          new Paragraph({ text: '3) Daya = Watt' }),
          new Paragraph({ text: '[KUNCI: 1->Newton | 2->Joule | 3->Watt]' }),
          new Paragraph({ text: '[PEMBAHASAN: Satuan SI Gaya adalah Newton, Energi adalah Joule, Daya adalah Watt.]' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '5. ', bold: true }),
              new TextRun({ text: '[TIPE: ISIAN] [BOBOT: 2] [KESULITAN: easy]' }),
            ],
          }),
          new Paragraph({
            text: 'Ibu kota negara Indonesia pada tahun 2024 adalah ...',
          }),
          new Paragraph({ text: '[KUNCI: Jakarta|DKI Jakarta]' }),
          new Paragraph({ text: '[PEMBAHASAN: Gunakan tanda | untuk memisahkan variasi jawaban benar.]' }),
          new Paragraph({ text: '' }),
          new Paragraph({
            children: [
              new TextRun({ text: '6. ', bold: true }),
              new TextRun({ text: '[TIPE: URAIAN] [BOBOT: 10] [KESULITAN: hard]' }),
            ],
          }),
          new Paragraph({
            text: '[STIMULUS: Perhatikan perkembangan teknologi kecerdasan buatan di bidang pendidikan modern.]',
          }),
          new Paragraph({
            text: 'Jelaskan tiga prinsip etika penggunaan teknologi digital dalam evaluasi pembelajaran!',
          }),
          new Paragraph({ text: '[KUNCI: Kejujuran akademik, perlindungan privasi data peserta, dan keadilan akses.]' }),
          new Paragraph({ text: '[PEMBAHASAN: Dinilai manual berdasarkan rubrik kelengkapan 3 poin etika.]' }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Template_Soal_SMART_CBT.docx';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function mapTypeAlias(raw: string): QuestionType {
  const norm = raw.trim().toUpperCase();
  if (norm === 'PG' || norm === 'PILIHAN GANDA') return 'multiple_choice';
  if (norm === 'PGK' || norm === 'PILIHAN GANDA KOMPLEKS' || norm === 'MULTIPLE SELECT') {
    return 'complex_multiple_choice';
  }
  if (norm === 'BS' || norm === 'BENAR SALAH' || norm === 'BENAR/SALAH') return 'true_false';
  if (norm === 'MENJODOHKAN' || norm === 'MATCHING') return 'matching';
  if (norm === 'ISIAN' || norm === 'ISIAN SINGKAT') return 'short_answer';
  if (norm === 'JAWABAN PENDEK') return 'short_essay';
  if (norm === 'URAIAN' || norm === 'ESSAY') return 'essay';
  if (norm === 'GAMBAR') return 'image_based';
  if (norm === 'TABEL') return 'table_based';
  if (norm === 'STIMULUS' || norm === 'BACAAN') return 'stimulus_based';
  if (norm === 'MATEMATIKA' || norm === 'RUMUS') return 'math_formula';
  return 'multiple_choice';
}

function mapDifficultyAlias(raw: string): DifficultyLevel {
  const norm = raw.trim().toLowerCase();
  if (norm === 'hard' || norm === 'sulit' || norm === 'sukar') return 'hard';
  if (norm === 'medium' || norm === 'sedang') return 'medium';
  return 'easy';
}

export async function parseDocxQuestions(file: File): Promise<{
  items: DocxParseItem[];
  report: DocxParseReport;
}> {
  const arrayBuffer = await file.arrayBuffer();
  let imagesExtracted = 0;

  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement((image) => {
        return image.read('base64').then((imageBuffer) => {
          imagesExtracted++;
          // Keep embedded image data URI when reasonable size
          const contentType = image.contentType || 'image/png';
          return {
            src: `data:${contentType};base64,${imageBuffer}`,
          };
        });
      }),
    }
  );

  const parser = new DOMParser();
  const htmlDoc = parser.parseFromString(result.value, 'text/html');
  const blocks: { text: string; imageSrc?: string }[] = [];

  htmlDoc.body.childNodes.forEach((node) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === 'TABLE') {
      const rows: string[] = [];
      node.querySelectorAll('tr').forEach((tr) => {
        const cols = Array.from(tr.querySelectorAll('td, th')).map((c) =>
          (c.textContent || '').trim()
        );
        if (cols.some(Boolean)) rows.push(cols.join(' | '));
      });
      if (rows.length) {
        blocks.push({ text: `[TABEL]\n${rows.join('\n')}` });
      }
      return;
    }

    const img = node.querySelector('img');
    const text = (node.textContent || '').trim();
    const imgSrc = img?.getAttribute('src') || undefined;
    if (text || imgSrc) {
      blocks.push({ text, imageSrc: imgSrc });
    }
  });

  // Group blocks by numbered question start ("1. ...", "2. ...")
  const questionGroups: { order: number; lines: { text: string; imageSrc?: string }[] }[] = [];
  let currentGroup: { order: number; lines: { text: string; imageSrc?: string }[] } | null = null;

  for (const blk of blocks) {
    const startMatch = blk.text.match(/^(\d{1,3})\.\s*(.*)$/);
    if (startMatch) {
      const num = parseInt(startMatch[1], 10);
      currentGroup = {
        order: num,
        lines: [{ text: startMatch[2].trim(), imageSrc: blk.imageSrc }],
      };
      questionGroups.push(currentGroup);
    } else if (currentGroup) {
      currentGroup.lines.push(blk);
    }
  }

  const items: DocxParseItem[] = [];
  const errors: string[] = [];
  const byType: Record<string, number> = {};

  questionGroups.forEach((grp, idx) => {
    let type: QuestionType = 'multiple_choice';
    let weight = 1;
    let difficulty: DifficultyLevel = 'medium';
    let stimulus = '';
    let explanation = '';
    let rawKey = '';
    const promptLines: string[] = [];
    const options: QuestionOption[] = [];
    const matchingPairs: { id: string; left: string; right: string }[] = [];
    let mediaUrl: string | undefined;
    const warnings: string[] = [];

    for (const lineObj of grp.lines) {
      let line = lineObj.text;
      if (lineObj.imageSrc && !mediaUrl) {
        mediaUrl = lineObj.imageSrc;
      }

      const tipeMatch = line.match(/\[TIPE:\s*([^\]]+)\]/i);
      if (tipeMatch) {
        type = mapTypeAlias(tipeMatch[1]);
        line = line.replace(tipeMatch[0], '').trim();
      }

      const weightMatch = line.match(/\[BOBOT:\s*([\d.]+)\]/i);
      if (weightMatch) {
        weight = Math.max(0.5, Number(weightMatch[1]) || 1);
        line = line.replace(weightMatch[0], '').trim();
      }

      const diffMatch = line.match(/\[KESULITAN:\s*([^\]]+)\]/i);
      if (diffMatch) {
        difficulty = mapDifficultyAlias(diffMatch[1]);
        line = line.replace(diffMatch[0], '').trim();
      }

      const stimMatch = line.match(/\[STIMULUS:\s*([^\]]+)\]/i);
      if (stimMatch) {
        stimulus = stimMatch[1].trim();
        line = line.replace(stimMatch[0], '').trim();
      }

      const keyMatch = line.match(/\[KUNCI:\s*([^\]]+)\]/i);
      if (keyMatch) {
        rawKey = keyMatch[1].trim();
        line = line.replace(keyMatch[0], '').trim();
      }

      const expMatch = line.match(/\[PEMBAHASAN:\s*([^\]]+)\]/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        line = line.replace(expMatch[0], '').trim();
      }

      if (!line) continue;

      const optMatch = line.match(/^([A-E])[.)]\s+(.+)$/i);
      if (optMatch && (type === 'multiple_choice' || type === 'complex_multiple_choice' || type === 'image_based' || type === 'math_formula' || type === 'stimulus_based' || type === 'table_based')) {
        const label = optMatch[1].toUpperCase();
        options.push({
          id: label,
          label,
          text: optMatch[2].trim(),
        });
        continue;
      }

      const matchLine = line.match(/^\d+\)\s*(.+?)\s*=\s*(.+)$/);
      if (matchLine && type === 'matching') {
        matchingPairs.push({
          id: `p_${matchingPairs.length + 1}`,
          left: matchLine[1].trim(),
          right: matchLine[2].trim(),
        });
        continue;
      }

      promptLines.push(line);
    }

    const prompt = promptLines.join('\n').trim();
    if (!prompt) {
      warnings.push('Teks pertanyaan kosong.');
    }

    // Parse answer key per type
    let parsedKey: DocxParseItem['answerKey'] = rawKey;
    if (type === 'multiple_choice' || type === 'image_based' || type === 'math_formula' || type === 'stimulus_based' || type === 'table_based') {
      if (options.length < 2) warnings.push('Pilihan ganda minimal memiliki 2 opsi (A, B, ...).');
      const cleaned = rawKey.toUpperCase().replace(/[^A-E]/g, '').slice(0, 1);
      if (!cleaned) warnings.push('Kunci jawaban pilihan ganda (A-E) belum terdeteksi.');
      parsedKey = cleaned || 'A';
    } else if (type === 'complex_multiple_choice') {
      const list = rawKey
        .toUpperCase()
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^[A-E]$/.test(s));
      if (!list.length) warnings.push('Kunci jawaban PG Kompleks belum terdeteksi (contoh: A, C).');
      parsedKey = list;
    } else if (type === 'true_false') {
      const norm = rawKey.toUpperCase();
      if (!norm) warnings.push('Kunci Benar/Salah belum diisi.');
      parsedKey = norm === 'BENAR' || norm === 'TRUE' || norm === 'B';
    } else if (type === 'matching') {
      const map: Record<string, string> = {};
      matchingPairs.forEach((p) => {
        map[p.id] = p.right;
      });
      if (!matchingPairs.length) warnings.push('Pasangan menjodohkan (1) kiri = kanan) tidak ditemukan.');
      parsedKey = map;
    } else if (type === 'short_answer') {
      if (!rawKey) warnings.push('Kunci isian singkat belum diisi.');
      parsedKey = rawKey;
    }

    const isValid = warnings.length === 0;
    if (!isValid) {
      errors.push(`Soal #${grp.order || idx + 1}: ${warnings.join(' ')}`);
    }

    byType[type] = (byType[type] || 0) + 1;

    items.push({
      tempId: `docx_${idx}_${Date.now()}`,
      order: grp.order || idx + 1,
      type,
      prompt: prompt || `(Soal #${grp.order} belum memiliki teks)`,
      stimulus: stimulus || undefined,
      options,
      matchingPairs: matchingPairs.length ? matchingPairs : undefined,
      answerKey: parsedKey,
      weight,
      difficulty,
      explanation: explanation || undefined,
      mediaUrl,
      mediaType: mediaUrl ? 'image' : 'none',
      isValid,
      warnings,
    });
  });

  return {
    items,
    report: {
      totalDetected: items.length,
      successCount: items.filter((i) => i.isValid).length,
      failedCount: items.filter((i) => !i.isValid).length,
      imagesExtracted,
      byType,
      errors,
    },
  };
}
