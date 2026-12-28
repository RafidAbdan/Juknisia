// Ekspor ke Word (.docx) dengan format manual book:
// BAB di tengah, sub bab 2.1, anak sub bab 2.1.2, poin a/b/c, langkah 1) 2),
// gambar di bawah langkah, caption "Gambar 2.11 ..." di bawah gambar.
const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun,
  TableOfContents, Header, Footer, PageNumber, PageBreak,
  HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom
} = require('docx');
const { buildDocModel, imageInfo } = require('./docmodel');

const FONT = 'Times New Roman';
const MAX_IMG_W = 520; // px, kira-kira lebar area tulis A4

function p(text, opts = {}) {
  return new Paragraph({
    alignment: opts.align || AlignmentType.JUSTIFIED,
    spacing: { line: 360, after: opts.after ?? 120, before: opts.before ?? 0 },
    indent: opts.indent,
    keepNext: opts.keepNext,
    children: [new TextRun({ text, bold: !!opts.bold, size: opts.size || 24, font: FONT, color: opts.color })]
  });
}

async function exportDocx({ db, bookId, scope, filePath, userName, watermark = true, toc = true, coverPng = null }) {
  const model = buildDocModel(db, bookId, scope);
  const children = [];

  // sampul teks sederhana hanya dipakai kalau sampul bergambar gagal dibuat
  if (!coverPng) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 2400, after: 240 }, children: [new TextRun({ text: model.book.title.toUpperCase(), bold: true, size: 36, font: FONT })] }));
    if (model.book.subtitle) children.push(p(model.book.subtitle, { align: AlignmentType.CENTER, size: 26 }));
    children.push(p(`Dibuat dengan Juknisia · ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, { align: AlignmentType.CENTER, size: 20, color: '666666' }));
  }

  if (toc) {
    if (!coverPng) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: 'DAFTAR ISI', bold: true, size: 28, font: FONT })] }));
    children.push(new TableOfContents('Daftar Isi', { hyperlink: true, headingStyleRange: '1-3' }));
    children.push(p('(Jika daftar isi kosong, klik kanan di area ini lalu pilih Update Field.)', { size: 18, color: '888888', align: AlignmentType.CENTER }));
  }

  for (const it of model.items) {
    if (it.kind === 'bab') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
      children.push(new Paragraph({
        heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 360 },
        children: [new TextRun({ text: it.label, bold: true, size: 28, font: FONT, color: '000000' }), new TextRun({ text: it.title.toUpperCase(), bold: true, size: 28, font: FONT, color: '000000', break: 1 })]
      }));
    } else if (it.kind === 'sub') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 }, keepNext: true, children: [new TextRun({ text: `${it.number} ${it.title}`, bold: true, size: 24, font: FONT, color: '000000' })] }));
    } else if (it.kind === 'part') {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 120 }, keepNext: true, children: [new TextRun({ text: `${it.number} ${it.title}`, bold: true, size: 24, font: FONT, color: '000000' })] }));
      if (it.intro) children.push(p(it.intro));
      if (!it.groups.length) children.push(p('(Bagian ini belum direkam.)', { color: '999999' }));
      for (const g of it.groups) {
        if (g.title) children.push(p(g.title, { bold: true, keepNext: true, indent: { left: 360 } }));
        for (const s of g.steps) {
          children.push(new Paragraph({
            alignment: AlignmentType.JUSTIFIED, spacing: { line: 360, after: 80 }, keepNext: !!s.image,
            indent: { left: g.title ? 720 : 360, hanging: 360 },
            children: [new TextRun({ text: `${s.n})\t${s.text}`, size: 24, font: FONT })]
          }));
          if (s.image) {
            const { type, width, height } = imageInfo(s.image);
            const w = Math.min(MAX_IMG_W, width);
            const h = Math.round((height / width) * w);
            children.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 80, after: 60 }, children: [new ImageRun({ type, data: fs.readFileSync(s.image), transformation: { width: w, height: h } })] }));
            children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: `Gambar ${s.figNo} ${s.caption}`.trim(), bold: true, size: 22, font: FONT })] }));
          }
        }
      }
    }
  }

  const stamp = `Dokumen internal · diunduh oleh ${userName || '-'} · ${new Date().toLocaleString('id-ID')}`;
  const doc = new Document({
    creator: 'Juknisia',
    title: model.book.title,
    features: { updateFields: toc },
    styles: { default: { document: { run: { font: FONT, size: 24 } } } },
    sections: [...(coverPng ? [{
      // halaman sampul: gambar penuh A4 di belakang teks, tanpa margin, tanpa header/footer
      properties: { page: { margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } },
      children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [new ImageRun({
        type: 'png', data: coverPng, transformation: { width: 794, height: 1123 },
        floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 }, behindDocument: true, allowOverlap: true }
      })] })]
    }] : []), {
      properties: { page: { margin: { top: 1701, bottom: 1701, left: 2268, right: 1701 }, pageNumbers: { start: 1 } } },
      headers: watermark ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: stamp, size: 16, color: 'A0A0A0', font: FONT })] })] }) } : undefined,
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 20, font: FONT })] })] }) },
      children
    }]
  });
  const buf = await Packer.toBuffer(doc);
  fs.writeFileSync(filePath, buf);
  return { filePath, stats: model.stats };
}

module.exports = { exportDocx };
