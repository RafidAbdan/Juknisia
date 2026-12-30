// Sampul manual book bergaya logo Juknisia: latar hijau tua, judul besar "Buku Panduan",
// nama buku di bawahnya, dan simbol J besar di kanan bawah (terpotong tepi halaman).
// Dipakai untuk ekspor PDF (vektor) dan .docx (gambar penuh satu halaman).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const ASSETS = path.join(__dirname, '..', 'renderer', 'assets');
const e = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function symbolSvg() {
  const raw = fs.readFileSync(path.join(ASSETS, 'juknisia-simbol-gelap.svg'), 'utf8');
  return raw.replace(/<title>.*?<\/title>/, '').replace('<svg ', '<svg class="sym" preserveAspectRatio="xMinYMin meet" ');
}

// zoom 1 = ukuran A4 pada 96 dpi (794 x 1123 px). Untuk gambar .docx dipakai zoom lebih besar agar tajam.
function coverHtml({ title, subtitle, zoom = 1 }) {
  const font = (w) => `@font-face{font-family:Figtree;font-weight:${w};src:url('${pathToFileURL(path.join(ASSETS, 'fonts', `figtree-latin-${w}-normal.woff2`)).href}') format('woff2')}`;
  const date = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
${font(500)}${font(800)}
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #0A4A38; overflow: hidden; }
::-webkit-scrollbar { display: none; }
.page { width: 794px; height: 1123px; position: relative; overflow: hidden; background: #0A4A38; zoom: ${zoom}; font-family: Figtree, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { position: absolute; left: 66px; top: 62px; margin: 0; color: #fff; font-weight: 800; font-size: 104px; line-height: 0.9; letter-spacing: -2px; }
.name { position: absolute; left: 66px; top: 268px; width: 620px; color: #8FE9BF; font-weight: 500; font-size: 30px; line-height: 1.25; }
.meta { position: absolute; left: 66px; top: 330px; width: 620px; color: #C9F7E0; opacity: .75; font-weight: 500; font-size: 15px; line-height: 1.6; }
.sym { position: absolute; left: 96px; top: 452px; width: 640px; height: auto; }
</style></head><body><div class="page">
<h1>Buku<br>Panduan</h1>
<div class="name" id="name">${e(title)}</div>
<div class="meta" id="meta">${subtitle ? e(subtitle) + '<br>' : ''}${e(date)}</div>
${symbolSvg()}
</div>
<script>
  // judul buku yang panjang: geser baris keterangan ke bawah sesuai tinggi judul
  const n = document.getElementById('name'); const m = document.getElementById('meta');
  m.style.top = (268 + n.offsetHeight + 14) + 'px';
</script></body></html>`;
}

async function withPage(BrowserWindow, html, size, fn) {
  const tmp = path.join(os.tmpdir(), `juknisia-cover-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const w = new BrowserWindow({ show: false, width: size.w, height: size.h, useContentSize: true, webPreferences: { offscreen: true, partition: 'cetak' } });
  try {
    await w.loadFile(tmp);
    await w.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    await new Promise((r) => setTimeout(r, 150));
    return await fn(w);
  } finally {
    w.destroy();
    fs.unlink(tmp, () => {});
  }
}

// PDF satu halaman A4 tanpa margin (vektor, teks tetap bisa diseleksi)
function renderCoverPdf({ BrowserWindow, title, subtitle }) {
  return withPage(BrowserWindow, coverHtml({ title, subtitle, zoom: 1 }), { w: 794, h: 1123 }, (w) =>
    w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } }));
}

// PNG 1588 x 2246 untuk .docx
function renderCoverPng({ BrowserWindow, title, subtitle }) {
  return withPage(BrowserWindow, coverHtml({ title, subtitle, zoom: 2 }), { w: 1588, h: 2246 }, async (w) => {
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: 1588, height: 2246 });
    return img.toPNG();
  });
}

module.exports = { coverHtml, renderCoverPdf, renderCoverPng };
