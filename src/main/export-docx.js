// Ekspor ke Word (.docx) dengan format manual book:
// BAB di tengah, sub bab 2.1, anak sub bab 2.1.2, poin a/b/c, langkah 1) 2),
// gambar di bawah langkah, caption "Gambar 2.11 ..." di bawah gambar.
const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun,
  TableOfContents, Header, Footer, PageNumber, PageBreak, PageOrientation,
  HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom
} = require('docx');
const { buildDocModel, imageInfo } = require('./docmodel');
const { gaya, tempel } = require('./format-word');

const JC = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };

async function exportDocx({ db, bookId, scope, filePath, userName, watermark = true, toc = true, coverPng = null, format = null }) {
  const model = buildDocModel(db, bookId, scope);
  // G = gaya dokumen: format Juknisia, atau yang diambil dari template Word proyek ini
  const G = gaya(format);
  const FONT = G.body.font;
  if (G.tempelSampul) coverPng = null;
  const tanpaSampul = !coverPng && !G.tempelSampul;
  const MAX_IMG_W = Math.min(900, Math.round((G.page.w - G.margin.left - G.margin.right) / 15) - (G.page.w === 11906 && G.margin.left === 2268 ? 9 : 24)); // px, lebar area tulis
  const run = (st, text, x = {}) => new TextRun({ text, bold: !!st.bold, italics: !!st.italic, allCaps: !!st.caps, size: Math.round(st.size * 2), font: st.font, color: st.color, ...x });
  const p = (text, opts = {}) => new Paragraph({
    alignment: opts.align || JC[G.body.align],
    spacing: { line: G.body.line, after: opts.after ?? G.body.after, before: opts.before ?? 0 },
    indent: opts.indent,
    keepNext: opts.keepNext,
    children: [new TextRun({ text, bold: !!opts.bold, size: opts.size || Math.round(G.body.size * 2), font: FONT, color: opts.color || G.body.color })]
  });
  const judul = (level, text, x = {}) => { const h = G.h[level - 1]; return new Paragraph({ heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][level - 1], alignment: JC[h.align], spacing: { before: h.before, after: h.after }, keepNext: level > 1, children: [run(h, text)], ...x }); };
  const children = [];

  // sampul teks sederhana hanya dipakai kalau sampul bergambar gagal dibuat
  if (tanpaSampul) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 2400, after: 240 }, children: [new TextRun({ text: model.book.title.toUpperCase(), bold: true, size: 36, font: FONT })] }));
    if (model.book.subtitle) children.push(p(model.book.subtitle, { align: AlignmentType.CENTER, size: 26 }));
    children.push(p(`Dibuat dengan Juknisia · ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`, { align: AlignmentType.CENTER, size: 20, color: '666666' }));
  }

  if (toc) {
    if (tanpaSampul) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: 'DAFTAR ISI', bold: true, size: 28, font: FONT })] }));
    children.push(new TableOfContents('Daftar Isi', { hyperlink: true, headingStyleRange: '1-3' }));
    children.push(p('(Jika daftar isi kosong, klik kanan di area ini lalu pilih Update Field.)', { size: 18, color: '888888', align: AlignmentType.CENTER }));
  }

  for (const it of model.items) {
    if (it.kind === 'bab') {
      children.push(new Paragraph({ children: [new PageBreak()] }));
      const h = G.h[0]; const no = G.nomorLabel(1, it.number);
      children.push(G.babDuaBaris ? judul(1, no, { children: [run(h, no), run(h, it.title.toUpperCase(), { break: 1 })] }) : judul(1, `${no} ${it.title}`));
    } else if (it.kind === 'sub') {
      children.push(judul(2, `${G.nomorLabel(2, it.number)} ${it.title}`));
    } else if (it.kind === 'part') {
      if (!it.lanjutan) children.push(judul(3, `${G.nomorLabel(3, it.number)} ${it.title}`));
      if (it.intro) children.push(p(it.intro));
      if (!it.groups.length) children.push(p('(Bagian ini belum direkam.)', { color: '999999' }));
      for (const g of it.groups) {
        if (g.title) children.push(p(g.title, { bold: true, keepNext: true, indent: { left: 360 } }));
        for (const s of g.steps) {
          children.push(new Paragraph({
            alignment: JC[G.body.align], spacing: { line: G.body.line, after: Math.min(80, G.body.after || 80) }, keepNext: !!s.image,
            indent: { left: g.title ? 720 : 360, hanging: 360 },
            children: [run({ ...G.body, bold: false, italic: false }, `${s.n})\t${s.text}`)]
          }));
          if (s.image) {
            const { type, width, height } = imageInfo(s.image);
            const w = Math.min(MAX_IMG_W, width);
            const h = Math.round((height / width) * w);
            children.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 80, after: 60 }, children: [new ImageRun({ type, data: fs.readFileSync(s.image), transformation: { width: w, height: h } })] }));
            children.push(new Paragraph({ alignment: JC[G.caption.align], spacing: { before: G.caption.before, after: Math.max(120, G.caption.after) }, children: [run(G.caption, `${G.figLabel(s.figNo, s.figUrut)} ${s.caption}`.trim())] }));
          }
        }
      }
    }
  }

  const stamp = `Dokumen internal · diunduh oleh ${userName || '-'} · ${new Date().toLocaleString('id-ID')}`;
  // library docx menukar lebar dan tinggi sendiri untuk halaman mendatar
  const datar = G.page.w > G.page.h;
  const ukuran = { width: datar ? G.page.h : G.page.w, height: datar ? G.page.w : G.page.h, orientation: datar ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT };
  const doc = new Document({
    creator: 'Juknisia',
    title: model.book.title,
    features: { updateFields: toc },
    styles: { default: { document: { run: { font: FONT, size: Math.round(G.body.size * 2) } } } },
    sections: [...(coverPng ? [{
      // halaman sampul: gambar penuh A4 di belakang teks, tanpa margin, tanpa header/footer
      properties: { page: { margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } },
      children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [new ImageRun({
        type: 'png', data: coverPng, transformation: { width: 794, height: 1123 },
        floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 }, behindDocument: true, allowOverlap: true }
      })] })]
    }] : []), {
      properties: { page: { size: ukuran, margin: G.margin, pageNumbers: { start: 1 } } },
      headers: watermark && !G.tempelHF ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: stamp, size: 16, color: 'A0A0A0', font: FONT })] })] }) } : undefined,
      footers: G.tempelHF && format.bagian.footer ? undefined : { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 20, font: FONT })] })] }) },
      children
    }]
  });
  const buf = tempel(await Packer.toBuffer(doc), format, { stamp: watermark ? stamp : '', title: model.book.title });
  fs.writeFileSync(filePath, buf);
  return { filePath, stats: model.stats };
}

module.exports = { exportDocx };
