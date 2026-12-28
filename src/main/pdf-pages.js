// Mencari di halaman berapa setiap judul muncul pada PDF hasil printToPDF.
// Dipakai untuk mengisi nomor halaman di daftar isi (render dua kali).
const { pathToFileURL } = require('url');

let pdfjs = null;
async function lib() {
  if (!pdfjs) {
    const p = require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
    pdfjs = await import(pathToFileURL(p).href);
  }
  return pdfjs;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

// needles: [{ key, text }]; startPage: halaman pertama yang boleh dicari (1-based)
// Judul dicari berurutan, jadi judul yang sama di daftar isi tidak ikut terhitung.
async function findPages(buf, needles, startPage = 1) {
  const { getDocument } = await lib();
  const doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: false, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push(norm(tc.items.map((t) => t.str).join(' ')));
  }
  await doc.destroy();
  const out = {};
  let p = Math.max(0, startPage - 1), pos = 0;
  for (const n of needles) {
    const t = norm(n.text);
    if (!t) continue;
    let found = false;
    for (let i = p; i < pages.length && !found; i++) {
      const at = pages[i].indexOf(t, i === p ? pos : 0);
      if (at >= 0) { out[n.key] = i + 1; p = i; pos = at + t.length; found = true; }
    }
  }
  return { pages: out, count: pages.length };
}

module.exports = { findPages };
