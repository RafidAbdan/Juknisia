// Menyusun HTML siap cetak untuk ekspor PDF (dipakai Electron printToPDF).
const { pathToFileURL } = require('url');
const { buildDocModel } = require('./docmodel');

const e = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function buildHtml({ db, bookId, scope, userName, watermark = true, withCover = true }) {
  const model = buildDocModel(db, bookId, scope);
  const stamp = `Dokumen internal · diunduh oleh ${userName || '-'} · ${new Date().toLocaleString('id-ID')}`;
  const body = [];
  if (withCover) body.push(`<section class="cover"><h1 class="book">${e(model.book.title)}</h1>${model.book.subtitle ? `<p class="sub">${e(model.book.subtitle)}</p>` : ''}<p class="made">Dibuat dengan Juknisia · ${e(new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }))}</p></section>`);

  // daftar isi sederhana
  const tocRows = model.items.map((it) => {
    if (it.kind === 'bab') return `<li class="t1">${e(it.label)} ${e(it.title.toUpperCase())}</li>`;
    if (it.kind === 'sub') return `<li class="t2">${e(it.number)} ${e(it.title)}</li>`;
    return `<li class="t3">${e(it.number)} ${e(it.title)}</li>`;
  }).join('');
  body.push(`<section class="toc"><h2 class="center">DAFTAR ISI</h2><ul>${tocRows}</ul></section>`);

  for (const it of model.items) {
    if (it.kind === 'bab') { body.push(`<h2 class="bab">${e(it.label)}<br>${e(it.title.toUpperCase())}</h2>`); continue; }
    if (it.kind === 'sub') { body.push(`<h3>${e(it.number)} ${e(it.title)}</h3>`); continue; }
    body.push(`<h4>${e(it.number)} ${e(it.title)}</h4>`);
    if (it.intro) body.push(`<p>${e(it.intro)}</p>`);
    if (!it.groups.length) body.push('<p class="muted">(Bagian ini belum direkam.)</p>');
    for (const g of it.groups) {
      if (g.title) body.push(`<p class="group">${e(g.title)}</p>`);
      body.push(`<ol class="${g.title ? 'in' : ''}">`);
      for (const s of g.steps) {
        body.push(`<li><span class="n">${s.n})</span><div><p>${e(s.text)}</p>${s.image ? `<figure><img src="${pathToFileURL(s.image).href}"><figcaption>Gambar ${e(s.figNo)} ${e(s.caption)}</figcaption></figure>` : ''}</div></li>`);
      }
      body.push('</ol>');
    }
  }

  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${e(model.book.title)}</title><style>
@page { size: A4; margin: 30mm 30mm 30mm 40mm; }
body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.5; color: #000; margin: 0; }
.cover { height: 230mm; display: flex; flex-direction: column; justify-content: center; text-align: center; page-break-after: always; }
.book { font-size: 20pt; text-transform: uppercase; margin: 0 0 10pt; }
.sub { font-size: 13pt; margin: 0; } .made { color: #666; font-size: 10pt; }
.toc { page-break-after: always; } .toc ul { list-style: none; padding: 0; } .toc li { margin: 2pt 0; }
.t1 { font-weight: bold; margin-top: 8pt !important; } .t2 { padding-left: 14pt; } .t3 { padding-left: 32pt; }
.center { text-align: center; }
h2.bab { text-align: center; font-size: 14pt; page-break-before: always; margin: 0 0 18pt; }
h3, h4 { font-size: 12pt; margin: 14pt 0 6pt; page-break-after: avoid; }
p { text-align: justify; margin: 0 0 6pt; }
.group { font-weight: bold; margin-left: 18pt; page-break-after: avoid; }
ol { list-style: none; padding: 0; margin: 0 0 0 18pt; } ol.in { margin-left: 36pt; }
ol li { display: flex; gap: 6pt; margin-bottom: 6pt; } .n { min-width: 16pt; }
figure { margin: 6pt 0 12pt; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 120mm; border: 1px solid #ddd; }
figcaption { font-weight: bold; font-size: 11pt; margin-top: 4pt; }
.muted { color: #999; }
.wm { position: fixed; top: -18mm; right: 0; font: 8pt Arial, sans-serif; color: #9a9a9a; }
</style></head><body>${watermark ? `<div class="wm">${e(stamp)}</div>` : ''}${body.join('\n')}</body></html>`;
}

module.exports = { buildHtml };
