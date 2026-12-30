// Menyusun HTML siap cetak untuk ekspor PDF (dipakai Electron printToPDF).
const { pathToFileURL } = require('url');
const { buildDocModel } = require('./docmodel');
const { gaya } = require('./format-word');

const e = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// pageNums: { indeksItem: nomorHalaman } dari render pertama; kosong = kolom nomor dibiarkan kosong
function buildPdfHtml({ db, bookId, scope, userName, watermark = true, withCover = true, toc = true, pageNums = null, format = null }) {
  const model = buildDocModel(db, bookId, scope);
  const G = gaya(format);
  const bab = (it) => (G.babDuaBaris ? [G.nomorLabel(1, it.number), it.title.toUpperCase()] : [`${G.nomorLabel(1, it.number)} ${it.title}`]);
  const nomor = (it) => `${G.nomorLabel(it.kind === 'sub' ? 2 : 3, it.number)} ${it.title}`;
  const stamp = `Dokumen internal · diunduh oleh ${userName || '-'} · ${new Date().toLocaleString('id-ID')}`;
  const body = [];
  if (withCover) body.push(`<section class="cover"><h1 class="book">${e(model.book.title)}</h1>${model.book.subtitle ? `<p class="sub">${e(model.book.subtitle)}</p>` : ''}<p class="made">Dibuat dengan Juknisia · ${e(new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }))}</p></section>`);

  // daftar isi dengan nomor halaman (diisi pada render kedua)
  const pg = (i) => `<span class="dots"></span><span class="pg">${pageNums && pageNums[i] ? pageNums[i] : '&nbsp;'}</span>`;
  const needles = [];
  const tocRows = model.items.map((it, i) => {
    if (it.kind === 'bab') { needles.push({ key: i, text: bab(it).join(' ') }); return `<li class="t1"><span>${e(bab(it).join(' '))}</span>${pg(i)}</li>`; }
    if (it.lanjutan) return '';
    needles.push({ key: i, text: nomor(it) });
    return `<li class="${it.kind === 'sub' ? 't2' : 't3'}"><span>${e(nomor(it))}</span>${pg(i)}</li>`;
  }).join('');
  if (toc) body.push(`<section class="toc"><h2 class="center">DAFTAR ISI</h2><ul>${tocRows}</ul></section>`);

  for (const it of model.items) {
    if (it.kind === 'bab') { body.push(`<h2 class="bab">${bab(it).map(e).join('<br>')}</h2>`); continue; }
    if (it.kind === 'sub') { body.push(`<h3>${e(nomor(it))}</h3>`); continue; }
    if (!it.lanjutan) body.push(`<h4>${e(nomor(it))}</h4>`);
    if (it.intro) body.push(`<p>${e(it.intro)}</p>`);
    if (!it.groups.length) body.push('<p class="muted">(Bagian ini belum direkam.)</p>');
    for (const g of it.groups) {
      if (g.title) body.push(`<p class="group">${e(g.title)}</p>`);
      body.push(`<ol class="${g.title ? 'in' : ''}">`);
      for (const s of g.steps) {
        body.push(`<li><span class="n">${s.n})</span><div><p>${e(s.text)}</p>${s.image ? `<figure><img src="${pathToFileURL(s.image).href}"><figcaption>${e(G.figLabel(s.figNo, s.figUrut))} ${e(s.caption)}</figcaption></figure>` : ''}</div></li>`);
      }
      body.push('</ol>');
    }
  }

  const f = (n) => `"${String(n).replace(/["\\<>;{}]/g, '')}", "Times New Roman", serif`;
  const css = (st) => `font-family:${f(st.font)};font-size:${st.size}pt;font-weight:${st.bold ? 'bold' : 'normal'};font-style:${st.italic ? 'italic' : 'normal'};color:#${st.color};text-align:${st.align};text-transform:${st.caps ? 'uppercase' : 'none'};`;
  const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${e(model.book.title)}</title><style>
@page { size: ${G.page.w / 20}pt ${G.page.h / 20}pt; margin: ${['top', 'right', 'bottom', 'left'].map((k) => G.margin[k] / 20 + 'pt').join(' ')}; }
body { font-family: ${f(G.body.font)}; font-size: ${G.body.size}pt; line-height: ${(G.body.line / 240).toFixed(2)}; color: #${G.body.color}; margin: 0; }
.cover { height: 230mm; display: flex; flex-direction: column; justify-content: center; text-align: center; page-break-after: always; }
.book { font-size: 20pt; text-transform: uppercase; margin: 0 0 10pt; }
.sub { font-size: 13pt; margin: 0; } .made { color: #666; font-size: 10pt; }
.toc { page-break-after: always; } .toc ul { list-style: none; padding: 0; } .toc li { margin: 2pt 0; display: flex; align-items: baseline; }
.toc .dots { flex: 1; border-bottom: 1px dotted #000; margin: 0 4pt; transform: translateY(-3pt); } .toc .pg { min-width: 18pt; text-align: right; }
.t1 { font-weight: bold; margin-top: 8pt !important; } .t2 { padding-left: 14pt; } .t3 { padding-left: 32pt; }
.center { text-align: center; }
h2.bab { ${css(G.h[0])} page-break-before: always; margin: 0 0 18pt; }
h3, h4 { margin: 14pt 0 6pt; page-break-after: avoid; } h3 { ${css(G.h[1])} } h4 { ${css(G.h[2])} }
p { text-align: ${G.body.align}; margin: 0 0 6pt; }
.group { font-weight: bold; margin-left: 18pt; page-break-after: avoid; }
ol { list-style: none; padding: 0; margin: 0 0 0 18pt; } ol.in { margin-left: 36pt; }
ol li { display: flex; gap: 6pt; margin-bottom: 6pt; } .n { min-width: 16pt; }
figure { margin: 6pt 0 12pt; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 120mm; border: 1px solid #ddd; }
figcaption { ${css(G.caption)} margin-top: 4pt; }
.muted { color: #999; }
</style></head><body>${body.join('\n')}</body></html>`;
  // tanda unduhan dipasang di header printToPDF agar muncul di setiap halaman tanpa menimpa isi.
  // Header dan footer template disusun ulang di sini: teks, tab, logo, dan nomor halaman.
  const kiri = G.margin.left / 20; const kanan = G.margin.right / 20;
  const baris = (p) => {
    const isi = [[]]; for (const g of p.seg) { if (g.tab) isi.push([]); else isi[isi.length - 1].push(g.img ? `<img src="${g.img}" style="height:${Math.min(40, g.h || 24)}pt;vertical-align:middle;margin-right:6pt">` : g.hal ? '<span class="pageNumber"></span>' : g.total ? '<span class="totalPages"></span>' : e(g.t)); }
    const ada = isi.map((x) => x.join('')).filter(Boolean);
    return `<div style="display:flex;align-items:center;gap:8pt;justify-content:${ada.length > 1 ? 'space-between' : { center: 'center', right: 'flex-end' }[p.align] || 'flex-start'}">${ada.map((x) => `<span>${x}</span>`).join('')}</div>`;
  };
  const blok = (ps, x = '') => `<div style="width:100%;font-size:8px;font-family:${f(G.body.font).replace(/"/g, "'")};color:#444;padding:0 ${kanan}pt 0 ${kiri}pt;-webkit-print-color-adjust:exact">${ps.map(baris).join('')}${x}</div>`;
  const cap = watermark ? `<div style="color:#9a9a9a;text-align:right;font-size:7px">${e(stamp)}</div>` : '';
  const headerTemplate = G.hf ? blok(G.hf.header, cap) : watermark
    ? `<div style="width:100%;font:7px Arial,sans-serif;color:#9a9a9a;text-align:right;padding:0 12mm">${e(stamp)}</div>`
    : '<span></span>';
  const footerTemplate = G.hf && G.hf.footer.length ? blok(G.hf.footer) : '<div style="width:100%;text-align:center;font-size:9px;font-family:Times New Roman"><span class="pageNumber"></span></div>';
  const cetak = { pageSize: { width: G.page.w / 1440, height: G.page.h / 1440 }, margins: Object.fromEntries(['top', 'bottom', 'left', 'right'].map((k) => [k, G.margin[k] / 1440])) };
  return { html, needles, headerTemplate, footerTemplate, cetak, stamp };
}

function buildHtml(opts) { return buildPdfHtml(opts).html; }

module.exports = { buildHtml, buildPdfHtml };
