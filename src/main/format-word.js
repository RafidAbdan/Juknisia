// Mengambil gaya dokumen dari file Word (.docx) dan memakainya saat ekspor.
// Yang diambil: font, judul dan penomoran, margin, header/footer/logo, caption gambar, dan (opsional) sampul.
// Isi dokumennya tidak disimpan.
const path = require('path');
const { bacaZip, tulisZip } = require('./zip');
const Kerangka = require('../shared/kerangka');

const PILIHAN = ['font', 'heading', 'margin', 'hf', 'caption', 'cover'];
const TIPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf', svg: 'image/svg+xml' };
const HAK = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
const NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// ---------- XML kecil: pohon elemen yang ingat posisinya, jadi potongan aslinya bisa disalin utuh ----------
const buka = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function urai(xml) {
  const akar = { n: '', a: {}, k: [], s: 0, e: xml.length }; const tumpuk = [akar];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const atas = tumpuk[tumpuk.length - 1];
    if (m[5] !== undefined) { if (atas.n === 'w:t' || atas.n === 'w:instrText') atas.t = (atas.t || '') + buka(m[5]); continue; }
    if (!m[2]) continue;
    if (m[1]) { if (tumpuk.length > 1) { atas.e = re.lastIndex; tumpuk.pop(); } continue; }
    const a = {}; m[3].replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, v, w) => { a[k] = buka(v ?? w); });
    const el = { n: m[2], a, k: [], s: m.index, i: re.lastIndex, e: re.lastIndex };
    atas.k.push(el);
    if (!m[4]) tumpuk.push(el);
  }
  return akar;
}
const anak = (el, n) => (el ? el.k.find((x) => x.n === n) : undefined);
const jalur = (el, ...ns) => ns.reduce((e, n) => anak(e, n), el);
const val = (el, n) => { const x = anak(el, n); return x ? x.a['w:val'] : undefined; };
function semua(el, n, out = []) { for (const x of el ? el.k : []) { if (x.n === n) out.push(x); semua(x, n, out); } return out; }
const nyala = (el, n) => { const x = anak(el, n); return x ? !['0', 'false', 'off'].includes(x.a['w:val']) : undefined; };
const teksP = (p) => semua(p, 'w:t').map((t) => t.t || '').join('');

// ---------- membaca ----------
function bacaFormat(buf, nama = 'Template.docx') {
  let z;
  try { z = bacaZip(buf); } catch (e) { throw new Error('File ini tidak bisa dibaca sebagai Word. Pakai file .docx (kalau filenya .doc, buka di Word lalu Save As .docx).'); }
  if (!z['word/document.xml'] || !z['word/styles.xml']) throw new Error('File ini bukan dokumen Word (.docx).');
  const str = (f) => (z[f] ? z[f].toString('utf8') : '');
  const doc = str('word/document.xml'); const pohon = urai(doc); const body = jalur(pohon, 'w:document', 'w:body');
  if (!body) throw new Error('Isi dokumen Word ini tidak bisa dibaca.');
  const relasi = (f) => {
    const out = {};
    for (const r of semua(urai(str(path.posix.join(path.posix.dirname(f), '_rels', path.posix.basename(f) + '.rels'))), 'Relationship')) out[r.a.Id] = { type: r.a.Type || '', target: r.a.Target || '', luar: r.a.TargetMode === 'External', file: path.posix.normalize(r.a.Target.startsWith('/') ? r.a.Target.slice(1) : path.posix.join(path.posix.dirname(f), r.a.Target)) };
    return out;
  };
  const relDoc = relasi('word/document.xml');

  // font tema
  const temaFile = (Object.values(relDoc).find((r) => /\/theme$/.test(r.type)) || {}).file || 'word/theme/theme1.xml';
  const tema = urai(str(temaFile)); const huruf = (n) => { const l = anak(semua(tema, n)[0], 'a:latin'); return l && l.a.typeface; };
  const fontTema = { major: huruf('a:majorFont') || '', minor: huruf('a:minorFont') || '' };

  // gaya beserta induknya
  const styles = str('word/styles.xml'); const pohonS = jalur(urai(styles), 'w:styles');
  const peta = {}; let normal = null;
  for (const s of semua(pohonS, 'w:style')) { peta[s.a['w:styleId']] = s; if (s.a['w:type'] === 'paragraph' && ['1', 'true'].includes(s.a['w:default'])) normal = s.a['w:styleId']; }
  const namaGaya = (id) => String(val(peta[id], 'w:name') || '').toLowerCase();
  const idGaya = (nm) => Object.keys(peta).find((id) => namaGaya(id) === nm && peta[id].a['w:type'] === 'paragraph');
  const rantai = (id) => { const out = []; while (id && peta[id] && !out.includes(id)) { out.unshift(id); id = val(peta[id], 'w:basedOn'); } return out; };

  const ambilR = (o, r) => {
    if (!r) return o;
    const f = anak(r, 'w:rFonts');
    if (f) { const t = f.a['w:asciiTheme'] || f.a['w:hAnsiTheme']; const v = t ? fontTema[/^major/.test(t) ? 'major' : 'minor'] : f.a['w:ascii'] || f.a['w:hAnsi']; if (v) o.font = v; }
    const sz = val(r, 'w:sz'); if (+sz > 0) o.size = +sz / 2;
    for (const [k, n] of [['bold', 'w:b'], ['italic', 'w:i'], ['caps', 'w:caps']]) { const v = nyala(r, n); if (v !== undefined) o[k] = v; }
    const c = val(r, 'w:color'); if (c) o.color = /^[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : '000000';
    return o;
  };
  const ambilP = (o, p) => {
    if (!p) return o;
    const j = val(p, 'w:jc'); if (j) o.align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[j] || 'left';
    const sp = anak(p, 'w:spacing');
    if (sp) { if (sp.a['w:before'] !== undefined) o.before = +sp.a['w:before'] || 0; if (sp.a['w:after'] !== undefined) o.after = +sp.a['w:after'] || 0; if (+sp.a['w:line'] && !['exact', 'atLeast'].includes(sp.a['w:lineRule'])) o.line = +sp.a['w:line']; }
    return o;
  };
  const DASAR = { font: 'Times New Roman', size: 10, bold: false, italic: false, caps: false, color: '000000', align: 'left', before: 0, after: 0, line: 240 };
  const dariGaya = (id) => {
    const o = { ...DASAR }; const d = anak(pohonS, 'w:docDefaults');
    ambilR(o, jalur(d, 'w:rPrDefault', 'w:rPr')); ambilP(o, jalur(d, 'w:pPrDefault', 'w:pPr'));
    for (const s of rantai(id || normal)) { ambilR(o, anak(peta[s], 'w:rPr')); ambilP(o, anak(peta[s], 'w:pPr')); }
    return o;
  };

  // sampul = semua yang ada sebelum pergantian halaman pertama
  const blok = body.k.filter((x) => x.n !== 'w:sectPr');
  let cover = null; let akhirSampul = 0;
  for (let i = 0; i < Math.min(blok.length, 80); i++) {
    const b = blok[i]; const g = val(anak(b, 'w:pPr'), 'w:pStyle');
    if (b.n === 'w:sdt') { const gal = val(semua(b, 'w:docPartObj')[0], 'w:docPartGallery'); if (/cover/i.test(gal || '')) { akhirSampul = i + 1; cover = blok.slice(0, i + 1).map((x) => doc.slice(x.s, x.e)); } break; }
    if (nyala(anak(b, 'w:pPr'), 'w:pageBreakBefore') && i) { akhirSampul = i; cover = blok.slice(0, i).map((x) => doc.slice(x.s, x.e)); break; }
    const ganti = semua(b, 'w:br').some((x) => x.a['w:type'] === 'page'); const seksi = jalur(b, 'w:pPr', 'w:sectPr');
    if (b.n === 'w:p' && (ganti || seksi)) {
      akhirSampul = i + 1; cover = blok.slice(0, i).map((x) => doc.slice(x.s, x.e));
      if (seksi) cover.push(doc.slice(b.s, seksi.s) + doc.slice(seksi.e, b.e));
      else { const run = b.k.find((r) => semua(r, 'w:br').some((x) => x.a['w:type'] === 'page')); cover.push(doc.slice(b.s, run ? run.s : b.i) + '</w:p>'); }
      break;
    }
    if (/^(heading \d|toc)/.test(namaGaya(g))) break;
  }

  // Gaya yang benar-benar terlihat dihitung dari paragrafnya, karena banyak dokumen (termasuk hasil unduhan
  // Google Docs) mengatur font langsung di teks, bukan lewat gaya.
  const suara = { body: {}, h1: {}, h2: {}, h3: {}, caption: {} };
  const catat = (jenis, o, n) => { for (const [k, v] of Object.entries(o)) { const t = (suara[jenis][k] ||= new Map()); t.set(v, (t.get(v) || 0) + n); } };
  let label = null;
  for (const b of blok.slice(akhirSampul)) {
    if (b.n !== 'w:p') continue;
    const pp = anak(b, 'w:pPr'); const g = val(pp, 'w:pStyle'); const nm = namaGaya(g); const teks = teksP(b).trim();
    if (!teks || /^(toc|table of)/.test(nm)) continue;
    const cap = teks.length < 220 && teks.match(/^(Gambar|Figure|Fig\.?|Gbr\.?)\s*(\d+)([.\-]\d+)?\s*([.:])?/i);
    const jenis = /^heading [123]$/.test(nm) ? 'h' + nm.slice(-1) : cap || nm === 'caption' ? 'caption' : /^heading|title/.test(nm) ? null : 'body';
    if (!jenis) continue;
    if (cap && !label) label = { label: cap[1], perBab: !!cap[3], sep: cap[4] || '' };
    const op = ambilP(dariGaya(g), pp);
    for (const r of semua(b, 'w:r')) { const n = semua(r, 'w:t').reduce((k, t) => k + (t.t || '').trim().length, 0); if (n) catat(jenis, ambilR({ ...op }, anak(r, 'w:rPr')), n); }
  }
  const menang = (jenis, id, ada) => {
    const o = dariGaya(id); const s = suara[jenis];
    if (!Object.keys(s).length) return ada ? o : null;
    for (const [k, t] of Object.entries(s)) o[k] = [...t.entries()].sort((x, y) => y[1] - x[1])[0][0];
    return o;
  };
  const isi = menang('body', normal, true);
  const h = [1, 2, 3].map((n) => { const id = idGaya('heading ' + n); return menang('h' + n, id, !!id); });
  const capId = idGaya('caption'); const cp = menang('caption', capId, !!capId);

  // penomoran judul
  const num = urai(str('word/numbering.xml')); const abs = {}; const instansi = {};
  for (const a of semua(num, 'w:abstractNum')) abs[a.a['w:abstractNumId']] = a;
  for (const n of semua(num, 'w:num')) instansi[n.a['w:numId']] = abs[val(n, 'w:abstractNumId')];
  const nomor = [1, 2, 3].map((n) => {
    const id = idGaya('heading ' + n); let numId; let ilvl;
    for (const s of rantai(id)) { const np = jalur(peta[s], 'w:pPr', 'w:numPr'); if (np) { numId = val(np, 'w:numId') ?? numId; ilvl = val(np, 'w:ilvl') ?? ilvl; } }
    if (!id || !numId || numId === '0' || !instansi[numId]) return null;
    const lv = semua(instansi[numId], 'w:lvl'); const l = lv.find((x) => val(x, 'w:pStyle') === id) || lv.find((x) => x.a['w:ilvl'] === String(ilvl ?? 0));
    const teks = l && val(l, 'w:lvlText'); const fmt = l && val(l, 'w:numFmt');
    return teks && /%\d/.test(teks) && fmt !== 'none' ? { fmt: fmt || 'decimal', teks } : null;
  });

  // halaman, header, footer (dari bagian terakhir yang punya isi)
  const seksi = semua(body, 'w:sectPr'); const akhir = seksi[seksi.length - 1];
  const mar = anak(akhir, 'w:pgMar'); const sz = anak(akhir, 'w:pgSz'); const m = (k, d) => Math.abs(+((mar && mar.a['w:' + k]) || d)) || 0;
  const margin = { top: m('top', 1440), right: m('right', 1440), bottom: m('bottom', 1440), left: m('left', 1440), header: m('header', 708), footer: m('footer', 708) };
  const page = { w: +((sz && sz.a['w:w']) || 11906), h: +((sz && sz.a['w:h']) || 16838) };

  const media = {}; const gayaIkut = {};
  const fontAsli = (x) => x.replace(/<w:rFonts\b[^>]*>/g, (t) => {
    let u = t.replace(/\s+w:(?:cs|eastAsia)[Tt]heme="[^"]*"/g, '');
    for (const k of ['ascii', 'hAnsi']) u = u.replace(new RegExp(`\\s+w:${k}Theme="(\\w+)"`), (_, v) => { const f = fontTema[/^major/.test(v) ? 'major' : 'minor']; return f ? ` w:${k}="${esc(f)}"` : ''; });
    return u;
  });
  const bersih = (x) => fontAsli(x).replace(/<w:numPr>[\s\S]*?<\/w:numPr>/g, '').replace(/<w:(?:bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd|proofErr)\b[^>]*\/>/g, '');
  // menyalin satu potongan XML beserta gambar dan gaya yang dipakainya; null kalau ada bagian yang tidak bisa dibawa
  const angkut = (xml, rel) => {
    if (/<w:(footnoteReference|endnoteReference|commentReference|altChunk|object|control)\b|<c:chart\b|<dgm:relIds\b/.test(xml)) return null;
    const pakai = {}; let gagal = false;
    for (const mm of xml.matchAll(/\br:(?:embed|id|link|pict)="([^"]+)"/g)) {
      const r = rel[mm[1]]; if (!r) { gagal = true; break; }
      if (/\/hyperlink$/.test(r.type) && r.luar) { pakai[mm[1]] = { type: r.type, target: r.target, luar: true }; continue; }
      const ext = path.posix.extname(r.file).slice(1).toLowerCase();
      if (r.luar || !/\/image$/.test(r.type) || !z[r.file] || !TIPE[ext]) { gagal = true; break; }
      const nm = 'tpl_' + path.posix.basename(r.file).replace(/[^\w.-]/g, '_');
      media[nm] = z[r.file].toString('base64'); pakai[mm[1]] = { type: r.type, target: 'media/' + nm };
    }
    if (gagal) return null;
    for (const mm of xml.matchAll(/<w:(?:pStyle|rStyle|tblStyle)\s+w:val="([^"]+)"/g)) for (const id of rantai(buka(mm[1]))) {
      gayaIkut[id] ||= bersih(styles.slice(peta[id].s, peta[id].e)).replace(/\s+w:default="[^"]*"/, '').replace(/<w:(?:link|next)\b[^>]*\/>/g, '')
        .replace(/w:styleId="([^"]*)"/, 'w:styleId="tpl_$1"').replace(/<w:basedOn w:val="([^"]*)"/, '<w:basedOn w:val="tpl_$1"').replace(/<w:name w:val="([^"]*)"/, '<w:name w:val="tpl $1"');
    }
    return { xml: bersih(xml).replace(/<w:(pStyle|rStyle|tblStyle)(\s+)w:val="([^"]+)"/g, (t, a, b, id) => (peta[buka(id)] ? `<w:${a}${b}w:val="tpl_${id}"` : t)), rel: pakai };
  };
  const polos = (x, rel) => semua(urai(x), 'w:p').map((p) => {
    const seg = []; let kode = null; let hasil = false;
    const jalan = (el) => { for (const c of el.k) {
      if (c.n === 'mc:Fallback') continue;
      if (c.n === 'w:fldChar') { const t = c.a['w:fldCharType']; if (t === 'begin') { kode = ''; hasil = false; } else if (t === 'separate') hasil = true; else { if (/NUMPAGES|SECTIONPAGES/.test(kode)) seg.push({ total: 1 }); else if (/PAGE/.test(kode)) seg.push({ hal: 1 }); kode = null; hasil = false; } }
      else if (c.n === 'w:instrText') { if (kode !== null) kode += c.t || ''; }
      else if (c.n === 'w:fldSimple') { const i = c.a['w:instr'] || ''; if (/NUMPAGES/.test(i)) seg.push({ total: 1 }); else if (/PAGE/.test(i)) seg.push({ hal: 1 }); else jalan(c); }
      else if (c.n === 'w:t') { if (kode === null || (hasil && !/PAGE/.test(kode))) seg.push({ t: c.t || '' }); }
      else if (c.n === 'w:tab') { if (el.n === 'w:r') seg.push({ tab: 1 }); }
      else if (c.n === 'a:blip' && rel[c.a['r:embed']]) { const r = rel[c.a['r:embed']]; const ext = path.posix.extname(r.file).slice(1).toLowerCase(); if (z[r.file] && ['png', 'jpg', 'jpeg'].includes(ext)) { const e = semua(p, 'wp:extent')[0]; seg.push({ img: `data:${TIPE[ext]};base64,${z[r.file].toString('base64')}`, h: e ? Math.round(+e.a.cy / 12700) : 24 }); } }
      else jalan(c);
    } };
    jalan(p);
    return { align: ambilP(dariGaya(val(anak(p, 'w:pPr'), 'w:pStyle')), anak(p, 'w:pPr')).align, seg };
  }).filter((p) => p.seg.some((s) => s.img || s.hal || s.total || (s.t || '').trim()));
  const hf = { header: null, footer: null }; const datar = { header: [], footer: [] };
  for (const jenis of ['header', 'footer']) {
    const ref = seksi.flatMap((s) => s.k.filter((x) => x.n === `w:${jenis}Reference`)).reverse().sort((x, y) => (y.a['w:type'] === 'default') - (x.a['w:type'] === 'default'));
    for (const r of ref) {
      const rl = relDoc[r.a['r:id']]; if (!rl || !z[rl.file]) continue;
      const xml = str(rl.file); const rel = relasi(rl.file); const d = polos(xml, rel);
      if (!d.length) continue;
      const bawa = angkut(xml, rel); if (bawa) { hf[jenis] = bawa; datar[jenis] = d; }
      break;
    }
  }
  const akar = pohon.k.find((x) => x.n === 'w:document').a;
  const sampul = cover && cover.some((x) => /<w:t[ >]|<w:drawing|<w:pict/.test(x)) ? angkut(cover.join(''), relDoc) : null;
  const punya = { font: true, heading: h.some(Boolean), margin: true, hf: !!(hf.header || hf.footer), caption: !!(cp || label), cover: !!sampul };
  return {
    source: 'word', name: nama, versi: 1, punya,
    opts: Object.fromEntries(PILIHAN.map((k) => [k, k !== 'cover' && punya[k]])),
    style: { body: isi, h, nomor, margin, page, caption: { ...(cp || isi), ...(label || { label: 'Gambar', perBab: true, sep: '' }) }, header: datar.header.map((p) => p.seg.map((s) => s.t || (s.tab ? '  ' : '')).join('')).join(' ').trim(), logo: (datar.header.flatMap((p) => p.seg).find((s) => s.img) || {}).img || '' },
    datar, bagian: { header: hf.header, footer: hf.footer, cover: sampul, ns: Object.fromEntries(Object.entries(akar).filter(([k]) => /^xmlns:|^mc:Ignorable$/.test(k))), ukuranJudul: sampul ? judulSampul(sampul.xml, dariGaya, buka) : null },
    media, gaya: gayaIkut
  };
}

// Mengambil daftar judul dari dokumen Word untuk dijadikan kerangka. Hanya judulnya, isinya tidak diambil.
const BUKAN_BAB = /^(daftar (isi|gambar|tabel|pustaka|lampiran)|kata pengantar|table of contents|contents|list of (figures|tables))$/i;
function bacaJudul(buf) {
  let z; try { z = bacaZip(buf); } catch (_) { z = {}; }
  if (!z['word/document.xml']) throw new Error('File ini tidak bisa dibaca sebagai Word (.docx).');
  const gaya = {}; for (const s of semua(urai(z['word/styles.xml'] ? z['word/styles.xml'].toString('utf8') : ''), 'w:style')) gaya[s.a['w:styleId']] = s;
  const tingkat = (id) => { for (let k = 0; id && gaya[id] && k < 12; k++) { const m = String(val(gaya[id], 'w:name') || '').match(/^heading ([1-9])$/i); if (m) return +m[1]; id = val(gaya[id], 'w:basedOn'); } return 0; };
  const isiP = (p) => { let t = ''; (function jalan(e) { for (const c of e.k) { if (c.n === 'mc:Fallback' || c.n === 'w:instrText') continue; if (c.n === 'w:t') t += c.t || ''; else if (c.n === 'w:tab' && e.n === 'w:r') t += '\t'; else if (c.n === 'w:br' || c.n === 'w:cr') t += '\n'; else jalan(c); } })(p); return t.trim(); };
  const ps = semua(jalur(urai(z['word/document.xml'].toString('utf8')), 'w:document', 'w:body'), 'w:p').map((p) => { const id = val(anak(p, 'w:pPr'), 'w:pStyle'); return { l: tingkat(id), toc: /^toc/i.test(val(gaya[id], 'w:name') || ''), t: isiP(p) }; }).filter((p) => p.t);
  // nomor yang diketik di depan judul dibuang, karena Juknisia menomori sendiri
  const judul = []; let babKosong = null;
  for (const p of ps.filter((x) => x.l)) {
    const t = p.t.replace(/\s+/g, ' '); if (BUKAN_BAB.test(t)) continue;
    const m = t.match(/^bab\s*(?:\d+|[ivxlc]+)(?![\p{L}\p{N}])[\s.:)–—-]*(.*)$/iu);
    const isi = (m ? m[1] : t.replace(/^\d+(\.\d+)*[.)]?\s+/, '')).trim();
    if (babKosong && !m && p.l === 1) { babKosong.title = isi; babKosong = null; continue; }
    babKosong = null;
    const n = { level: m ? 1 : p.l, title: isi }; judul.push(n); if (m && !isi) babKosong = n;
  }
  if (judul.length) {
    // dokumen yang judul teratasnya bukan Heading 1 digeser naik; Heading 4 ke bawah tidak ikut
    const atas = Math.min(...judul.map((n) => n.level)) - 1;
    return lengkapi(judul.map((n) => ({ level: n.level - atas, title: n.title || 'Bab baru' })).filter((n) => n.level <= 3));
  }
  // tanpa gaya Heading: pakai daftar isi, atau baris yang jelas bernomor
  const jelas = (x) => x.filter((p) => /^(bab\s*(\d+|[ivxlc]+)(?![\p{L}\p{N}])|\d+\.\d+(\.\d+)*\.?\s)/iu.test(p.t) && p.t.length < 160);
  const toc = ps.filter((p) => p.toc); const pilih = jelas(toc.length ? toc : ps);
  const lihat = new Set(); const unik = pilih.map((p) => p.t.replace(/\n/g, ' ')).filter((t) => { const k = t.replace(/[\s.…]*\d*$/, '').toLowerCase(); return !lihat.has(k) && lihat.add(k); });
  const hasil = Kerangka.baca(unik.join('\n'));
  if (!hasil.length) throw new Error('Judul bab tidak ditemukan di file ini. Pastikan judulnya memakai gaya Heading di Word, atau ketik saja daftarnya.');
  return hasil;
}
function lengkapi(list) {
  const out = []; let ada = 0;
  for (const n of list) { if (n.level > 1 && ada < 1) { out.push({ level: 1, title: 'Bab baru' }); ada = 1; } if (n.level > 2 && ada < 2) out.push({ level: 2, title: 'Sub bab baru' }); out.push(n); ada = n.level; }
  return out;
}

// teks terbesar di sampul dianggap judul dokumen, nanti diganti judul buku
function judulSampul(xml, dariGaya) {
  let pilih = null;
  for (const p of semua(urai(xml), 'w:p')) {
    const t = teksP(p).trim(); if (!t || semua(p, 'w:p').length) continue;
    const g = (val(anak(p, 'w:pPr'), 'w:pStyle') || '').replace(/^tpl_/, '');
    const uk = Math.max(...semua(p, 'w:r').filter((r) => semua(r, 'w:t').length).map((r) => +val(anak(r, 'w:rPr'), 'w:sz') / 2 || dariGaya(g).size));
    if (!pilih || uk > pilih.uk) pilih = { uk, t };
  }
  return pilih && pilih.t;
}

// ---------- gaya siap pakai untuk ekspor ----------
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const romawi = (n) => { let o = ''; for (const [v, s] of ROMAN) while (n >= v) { o += s; n -= v; } return o; };
const angka = (n, fmt) => ({ upperRoman: romawi(n), lowerRoman: romawi(n).toLowerCase(), upperLetter: String.fromCharCode(64 + ((n - 1) % 26) + 1), lowerLetter: String.fromCharCode(96 + ((n - 1) % 26) + 1), decimalZero: String(n).padStart(2, '0') }[fmt] || String(n));

function gaya(format) {
  const on = (k) => !!(format && format.style && format.opts && format.opts[k] && format.punya[k]);
  const st = format && format.style;
  const TNR = 'Times New Roman';
  const body = on('font') ? { ...st.body } : { font: TNR, size: 12, color: '000000', align: 'justify', line: 360, after: 120, before: 0, bold: false, italic: false };
  const bawaan = [
    { font: body.font, size: 14, bold: true, color: '000000', align: 'center', before: 0, after: 360 },
    { font: body.font, size: 12, bold: true, color: '000000', align: 'left', before: 240, after: 120 },
    { font: body.font, size: 12, bold: true, color: '000000', align: 'left', before: 200, after: 120 }
  ];
  const h = bawaan.map((d, i) => (on('heading') && st.h[i] ? { ...st.h[i] } : d));
  const nomor = on('heading') ? st.nomor : [null, null, null];
  const caption = on('caption') ? { ...st.caption } : { font: body.font, size: 11, bold: true, italic: false, color: '000000', align: 'center', before: 0, after: 200, label: 'Gambar', perBab: true, sep: '' };
  return {
    body, h, caption,
    margin: on('margin') ? st.margin : { top: 1701, bottom: 1701, left: 2268, right: 1701, header: 708, footer: 708 },
    page: on('margin') ? st.page : { w: 11906, h: 16838 },
    // judul bab dua baris (BAB I lalu judulnya) hanya kalau template tidak punya penomoran sendiri
    babDuaBaris: !nomor[0],
    nomorLabel(level, number) {
      const ns = String(number).split('.').map(Number); const f = nomor[level - 1];
      if (f) return f.teks.replace(/%(\d)/g, (_, k) => (ns[k - 1] ? angka(ns[k - 1], (nomor[k - 1] || {}).fmt && +k !== level ? nomor[k - 1].fmt : +k === level ? f.fmt : 'decimal') : ''));
      return level === 1 ? 'BAB ' + romawi(ns[0]) : String(number);
    },
    figLabel(perBab, urut) { return `${caption.label} ${caption.perBab ? perBab : urut}${caption.sep}`; },
    hf: on('hf') ? format.datar : null,
    tempelHF: on('hf'), tempelSampul: on('cover')
  };
}

// ---------- memasang header, footer, dan sampul template ke .docx hasil ekspor ----------
function tempel(buf, format, { stamp = '', title = '' } = {}) {
  const g = gaya(format); if (!g.tempelHF && !g.tempelSampul) return buf;
  const z = bacaZip(buf); const B = format.bagian; const str = (f) => z[f].toString('utf8');
  let doc = str('word/document.xml'); let ct = str('[Content_Types].xml'); let relDoc = str('word/_rels/document.xml.rels');
  let urut = 0; const pakaiMedia = new Set();
  const relXml = (id, r) => { if (!r.luar) pakaiMedia.add(r.target); return `<Relationship Id="${id}" Type="${esc(r.type)}" Target="${esc(r.target)}"${r.luar ? ' TargetMode="External"' : ''}/>`; };
  const tambahRel = (x) => { relDoc = relDoc.replace('</Relationships>', x + '</Relationships>'); };
  const cap = `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="A0A0A0"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${esc(stamp)}</w:t></w:r></w:p>`;

  if (g.tempelHF) {
    let ref = '';
    for (const [jenis, tag] of [['header', 'w:hdr'], ['footer', 'w:ftr']]) {
      const b = B[jenis]; let xml = b && b.xml;
      if (!xml && jenis === 'header' && stamp) xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:hdr>`;
      if (!xml) continue;
      if (jenis === 'header' && stamp) xml = xml.replace(`</${tag}>`, cap + `</${tag}>`);
      const nama = `tpl_${jenis}1.xml`; z['word/' + nama] = Buffer.from(xml);
      const rl = Object.entries((b && b.rel) || {});
      if (rl.length) z[`word/_rels/${nama}.rels`] = Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rl.map(([id, r]) => relXml(id, r)).join('')}</Relationships>`);
      ct = ct.replace('</Types>', `<Override PartName="/word/${nama}" ContentType="${HAK}${jenis}+xml"/></Types>`);
      tambahRel(`<Relationship Id="rIdTpl${jenis}" Type="${NSR}/${jenis}" Target="${nama}"/>`);
      ref += `<w:${jenis}Reference w:type="default" r:id="rIdTpl${jenis}"/>`;
    }
    const i = doc.lastIndexOf('<w:sectPr'); const j = doc.indexOf('>', i) + 1;
    doc = doc.slice(0, j) + ref + doc.slice(j);
  }
  if (g.tempelSampul && B.cover) {
    let x = B.cover.xml;
    for (const [id, r] of Object.entries(B.cover.rel)) { const baru = `rIdSampul${++urut}`; x = x.replace(new RegExp(`(\\br:(?:embed|id|link|pict)=")${id}"`, 'g'), `$1${baru}"`); tambahRel(relXml(baru, r)); }
    if (B.ukuranJudul && title) {
      const ps = semua(urai(x), 'w:p').filter((p) => !semua(p, 'w:p').length && teksP(p).trim() === B.ukuranJudul);
      const ganti = ps.flatMap((p) => semua(p, 'w:t').map((t, i) => ({ s: t.s, e: t.e, x: `<w:t xml:space="preserve">${i ? '' : esc(title)}</w:t>` }))).sort((a, b) => b.s - a.s);
      for (const q of ganti) x = x.slice(0, q.s) + q.x + x.slice(q.e);
    }
    const s = format.style; const mg = s.margin;
    x += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:sectPr><w:pgSz w:w="${s.page.w}" w:h="${s.page.h}"${s.page.w > s.page.h ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${mg.top}" w:right="${mg.right}" w:bottom="${mg.bottom}" w:left="${mg.left}" w:header="${mg.header}" w:footer="${mg.footer}" w:gutter="0"/></w:sectPr></w:pPr></w:p>`;
    doc = doc.replace('<w:body>', () => '<w:body>' + x);
    // awalan nama yang dipakai sampul harus dikenal di dokumen tujuan
    doc = doc.replace(/<w:document\b[^>]*>/, (t) => {
      for (const [k, v] of Object.entries(B.ns)) if (k !== 'mc:Ignorable' && !t.includes(k + '=')) t = t.replace(/>$/, ` ${k}="${esc(v)}">`);
      const ig = new Set([...((t.match(/mc:Ignorable="([^"]*)"/) || [])[1] || '').split(' '), ...String(B.ns['mc:Ignorable'] || '').split(' ')].filter((p) => p && t.includes(`xmlns:${p}=`)));
      t = t.replace(/\s+mc:Ignorable="[^"]*"/, '');
      return ig.size && t.includes('xmlns:mc=') ? t.replace(/>$/, ` mc:Ignorable="${[...ig].join(' ')}">`) : t;
    });
  }
  for (const t of pakaiMedia) {
    const nm = t.replace('media/', ''); z['word/' + t] = Buffer.from(format.media[nm], 'base64');
    const ext = path.posix.extname(nm).slice(1).toLowerCase();
    if (!new RegExp(`Extension="${ext}"`, 'i').test(ct)) ct = ct.replace(/<Types\b[^>]*>/, (a) => a + `<Default Extension="${ext}" ContentType="${TIPE[ext]}"/>`);
  }
  const gy = Object.values(format.gaya || {}).join('');
  if (gy) z['word/styles.xml'] = Buffer.from(str('word/styles.xml').replace('</w:styles>', () => gy + '</w:styles>'));
  z['word/document.xml'] = Buffer.from(doc); z['[Content_Types].xml'] = Buffer.from(ct); z['word/_rels/document.xml.rels'] = Buffer.from(relDoc);
  return tulisZip(z);
}

module.exports = { bacaFormat, bacaJudul, gaya, tempel, PILIHAN };
