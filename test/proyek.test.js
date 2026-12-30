// Tes proyek, dua sampah, dan format dokumen dari file Word (tanpa Electron).
// Jalankan: node test/proyek.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const db = require('../src/main/db');
const backup = require('../src/main/backup');
const formats = require('../src/main/formats');
const { bacaZip, tulisZip } = require('../src/main/zip');
const Kerangka = require('../src/shared/kerangka');
const { bacaFormat, bacaJudul, gaya } = require('../src/main/format-word');
const { exportDocx } = require('../src/main/export-docx');
const { buildPdfHtml } = require('../src/main/export-html');
const { templat, PNG } = require('./templat-word');

const ok = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('  ✓ ' + m); };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `: dapat ${JSON.stringify(a)}, seharusnya ${JSON.stringify(b)}`}`);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'juknisia-proyek-'));
  await db.init(dir);
  const F = formats(dir);
  const shots = path.join(dir, 'shots'); fs.mkdirSync(shots);

  // ---------- proyek ----------
  const a = db.createBook('Manual Book Modul HR', '', 'http://contoh.lokal');
  const bab = db.addNode(a, null, 1, 'Menu HR'); const bab2 = db.addNode(a, null, 1, 'Payroll');
  const s1 = db.addNode(a, bab, 2, 'Attendance'); const s2 = db.addNode(a, bab, 2, 'Permission');
  const p1 = db.addNode(a, s1, 3, 'Manual Adjustment'); const p2 = db.addNode(a, s1, 3, 'Attendance Data'); db.addNode(a, s2, 3, 'Leave');
  const isi = (node) => { const rec = db.createRecording(node, ''); const g = path.join(shots, `g${rec}.png`); fs.writeFileSync(g, PNG); db.addStep(rec, { type: 'click', label: 'Lihat', text: 'Klik tombol Lihat.', caption: 'Tombol Lihat', shot_path: g, blur_check: node === p1 ? 1 : 0 }); db.finishRecording(rec); return g; };
  const g1 = isi(p1); const g2 = isi(p2);
  const r = db.bookSummaries()[0];
  same([r.parts, r.belum, r.cek, r.app_url], [3, 1, 1, 'http://contoh.lokal'], 'ringkasan proyek untuk dashboard');

  // ---------- sampah di dalam proyek ----------
  const urut = () => db.getTree(a).filter((n) => n.level === 3).map((n) => n.number + ' ' + n.title);
  db.trashNode(p1);
  same(urut(), ['1.1.1 Attendance Data', '1.2.1 Leave'], 'subbab yang dihapus hilang dari buku');
  let t = db.listTrashNodes(a);
  same([t.length, t[0].deleted_no, t[0].induk, t[0].langkah, t[0].sisa], [1, '1.1.1', 'Attendance', 1, 30], 'subbab masuk ke sampah proyek dengan nomor lamanya');
  same(db.listTrashBooks().length, 0, 'subbab tidak masuk ke sampah dashboard');
  ok(fs.existsSync(g1), 'gambarnya masih tersimpan selama di sampah');
  ok(!backup.exportBook(db, a).nodes.some((n) => n.id === p1), 'isi sampah tidak ikut cadangan');
  db.trashNode(bab);
  same(db.getTree(a).map((n) => n.title), ['Payroll'], 'bab yang dihapus membawa semua isinya');
  same(db.restoreNode(p1), ['Menu HR'], 'memulihkan subbab ikut memulihkan babnya');
  same(urut(), ['1.1.1 Manual Adjustment', '1.1.2 Attendance Data', '1.2.1 Leave'], 'semua kembali ke urutan semula');
  db.trashNode(p2);
  db.moveNode(p1, 1); same(urut()[0], '1.1.1 Manual Adjustment', 'memindah bagian mengabaikan isi sampah');
  ok(db.purgeNode(p1) === null && fs.existsSync(g1), 'yang tidak ada di sampah tidak bisa dihapus permanen');
  ok(db.purgeNode(p2) && !fs.existsSync(g2), 'hapus permanen ikut menghapus gambar rekaman');

  // ---------- sampah proyek ----------
  db.trashNode(bab2);
  const mundur = (tabel, id, hari) => db.run(`UPDATE ${tabel} SET deleted_at = datetime('now','localtime','-${hari} days') WHERE id = ?`, [id]);
  mundur('nodes', bab2, 40);
  db.trashBook(a);
  same([db.listBooks().length, db.listTrashBooks().length, db.listTrashBooks()[0].parts], [0, 1, 2], 'proyek pindah ke sampah dashboard');
  same(db.overdueTrash(), { books: [], nodes: [] }, 'sampah di dalam proyek yang ikut terhapus tidak dibersihkan sendiri');
  mundur('books', a, 27); same(db.listTrashBooks()[0].sisa, 3, 'sisa hari dihitung');
  mundur('books', a, 29); same(db.overdueTrash().books, [], 'hari ke-29 belum dihapus');
  mundur('books', a, 30); same(db.overdueTrash().books, [a], 'hari ke-30 dihapus otomatis');
  mundur('books', a, 12); same([db.overdueTrash().books, db.overdueTrash(10).books], [[], [a]], 'batas 10 hari ikut dihormati');
  db.restoreBook(a); same([urut(), db.listTrashNodes(a).length], [['1.1.1 Manual Adjustment', '1.2.1 Leave'], 1], 'proyek pulih utuh termasuk sampahnya');
  same(db.overdueTrash().nodes, [bab2], 'bab yang lewat batas masuk daftar bersih-bersih');

  // ---------- daftar bab ----------
  const K = (t) => Kerangka.nomori(Kerangka.baca(t)).map((n) => `${n.nomor} ${n.title}`);
  same(K('bab1 pendahuluan\nlatar belakang'), ['BAB I pendahuluan', '1.1 latar belakang'], 'ketikan santai "bab1" dan baris tanpa nomor terbaca');
  same(K('BAB II Menu HR\n2.1 Attendance\n2.1.1 Data\nTanpa nomor\n2.2 Izin'), ['BAB I Menu HR', '1.1 Attendance', '1.1.1 Data', '1.1.2 Tanpa nomor', '1.2 Izin'], 'format bernomor tetap sama');
  same(K('BAB I\nPENDAHULUAN\nA. Latar Belakang\nBAB II — MENU LOGIN ........ 12\n2.1 Masuk\t13'), ['BAB I PENDAHULUAN', '1.1 Latar Belakang', 'BAB II MENU LOGIN', '2.1 Masuk'], 'judul di baris kedua, tanda hubung, dan nomor halaman');
  same(K('Menu HR\n  Attendance\n    Data\n    Sick Leave\n  Izin\nPayroll\n  Slip'), ['BAB I Menu HR', '1.1 Attendance', '1.1.1 Data', '1.1.2 Sick Leave', '1.2 Izin', 'BAB II Payroll', '2.1 Slip'], 'daftar menjorok tanpa nomor');
  same(K('1. Menu HR\n1.1 Attendance\n2. Payroll'), ['BAB I Menu HR', '1.1 Attendance', 'BAB II Payroll'], 'tanpa kata BAB');
  same(K('Babi panggang'), ['BAB I Babi panggang'], 'kata yang kebetulan diawali "bab" bukan nomor bab');
  same(K('1.1.1 Data'), ['BAB I Bab baru', '1.1 Sub bab baru', '1.1.1 Data'], 'induk yang tidak ditulis dilengkapi');
  same(K(Kerangka.tulis(Kerangka.baca('Bab 1 A\n1.1 B\n1.1.1 C'))), ['BAB I A', '1.1 B', '1.1.1 C'], 'daftar dari file bisa dibaca ulang');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const word = (ps) => tulisZip({ 'word/styles.xml': Buffer.from(`<w:styles ${W}>${[1, 2, 3, 4].map((n) => `<w:style w:type="paragraph" w:styleId="J${n}"><w:name w:val="heading ${n}"/></w:style>`).join('')}<w:style w:type="paragraph" w:styleId="T1"><w:name w:val="toc 1"/></w:style></w:styles>`), 'word/document.xml': Buffer.from(`<w:document ${W}><w:body>${ps.map(([g, t]) => `<w:p><w:pPr>${g ? `<w:pStyle w:val="${g}"/>` : ''}</w:pPr><w:r><w:t>${t.replace('|', '</w:t><w:br/><w:t>')}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) });
  const J = (ps) => Kerangka.nomori(bacaJudul(word(ps))).map((n) => `${n.nomor} ${n.title}`);
  same(J([['J1', 'DAFTAR ISI'], ['T1', 'BAB I LAMA 1'], ['J1', 'BAB I|MENU HR &amp; GA'], ['', 'Paragraf rahasia'], ['J2', '1.1 Attendance'], ['J3', '1.1.1 Data'], ['J4', 'Terlalu dalam'], ['J1', 'BAB II'], ['J1', 'PAYROLL']]), ['BAB I MENU HR & GA', '1.1 Attendance', '1.1.1 Data', 'BAB II PAYROLL'], 'judul Heading di Word jadi kerangka, isinya tidak ikut');
  same(J([['', 'BAB I PENDAHULUAN'], ['', '1.1 Latar belakang'], ['', 'Isi paragraf biasa.'], ['', '1.1 Latar belakang']]), ['BAB I PENDAHULUAN', '1.1 Latar belakang'], 'Word tanpa gaya Heading dibaca dari nomornya');
  let tolak = ''; try { bacaJudul(word([['', 'Halo dunia']])); } catch (e) { tolak = e.message; } ok(/Heading/.test(tolak), 'dokumen tanpa judul memberi pesan yang jelas');

  // ---------- zip ----------
  const z = { 'a.txt': Buffer.from('halo '.repeat(500)), 'b/kosong.bin': Buffer.alloc(0) };
  const z2 = bacaZip(tulisZip(z)); ok(z2['a.txt'].equals(z['a.txt']) && z2['b/kosong.bin'].length === 0, 'zip ditulis lalu dibaca kembali');

  // ---------- baca format Word ----------
  const f = bacaFormat(await templat(), 'Template perusahaan.docx');
  same([f.style.body.font, f.style.body.size], ['Arial', 11], 'font isi (dari tema) dan ukuran');
  same([f.style.h[0].size, f.style.h[0].color, f.style.h[0].bold, f.style.h[1].font], [16, '1849A9', true, 'Arial'], 'gaya judul, termasuk yang mewarisi');
  same([f.style.nomor[0], f.style.nomor[1]], [{ fmt: 'decimal', teks: '%1.' }, { fmt: 'decimal', teks: '%1.%2' }], 'penomoran judul');
  same([f.style.margin.left, f.style.margin.top], [1134, 1440], 'margin halaman');
  same([f.style.caption.label, f.style.caption.perBab, f.style.caption.italic], ['Figure', false, true], 'caption gambar');
  ok(/LOGO PERUSAHAAN/.test(f.style.header) && f.punya.hf, 'header terbaca');
  ok(f.punya.cover, 'sampul terbaca'); same(f.opts.cover, false, 'sampul mati secara bawaan');
  ok(!JSON.stringify(f).includes('RAHASIA ISI DOKUMEN'), 'isi dokumen tidak ikut tersimpan');
  let pesan = ''; try { bacaFormat(Buffer.from('bukan zip'), 'x.docx'); } catch (e) { pesan = e.message; } ok(/\.docx/.test(pesan), 'file yang bukan Word ditolak dengan pesan jelas');

  // ---------- pakai di ekspor ----------
  db.updateStep(db.listSteps(db.latestRecording(p1).id)[0].id, { blur_check: 0 });
  F.simpan(db, a, f);
  const muat = F.muat(db.getBook(a)); same(muat.name, 'Template perusahaan.docx', 'format tersimpan di proyek');
  const ekspor = async (opts) => { const out = path.join(dir, `e-${Object.values(opts).join('')}.docx`); await exportDocx({ db, bookId: a, scope: { type: 'all' }, filePath: out, userName: 'Penguji', format: { ...muat, opts: { ...muat.opts, ...opts } } }); return bacaZip(fs.readFileSync(out)); };
  let e = await ekspor({}); let doc = e['word/document.xml'].toString(); const nama = Object.keys(e);
  const hdr = nama.filter((n) => /word\/tpl_header.*\.xml$/.test(n));
  ok(hdr.length === 1 && /LOGO PERUSAHAAN/.test(e[hdr[0]].toString()) && /Penguji/.test(e[hdr[0]].toString()), 'header template terpasang bersama nama pengunduh');
  ok(nama.some((n) => /word\/media\/tpl_/.test(n)), 'logo di header ikut disalin');
  ok(/w:left="1134"/.test(doc) && /Figure 1/.test(doc) && /1\. Menu HR/.test(doc.replace(/<[^>]+>/g, '')), 'margin, caption, dan nomor judul mengikuti template');
  ok(!/RAHASIA/.test(doc) && !/PANDUAN LAMA/.test(doc), 'isi dan sampul template tidak ikut');
  e = await ekspor({ cover: true }); doc = e['word/document.xml'].toString().replace(/<[^>]+>/g, '');
  ok(/Manual Book Modul HR/.test(doc) && /PT Contoh/.test(doc) && !/PANDUAN LAMA/.test(doc) && !/RAHASIA/.test(doc), 'sampul template dipakai dengan judul buku yang baru');
  e = await ekspor({ font: false, heading: false, margin: false, hf: false, caption: false }); doc = e['word/document.xml'].toString();
  ok(/Times New Roman/.test(doc) && /Gambar 1\.1/.test(doc) && /BAB I/.test(doc) && /w:left="2268"/.test(doc), 'semua pilihan dimatikan = format Juknisia');
  const html = buildPdfHtml({ db, bookId: a, scope: { type: 'all' }, userName: 'Penguji', format: muat });
  ok(/Arial/.test(html.html) && /Figure 1/.test(html.html) && /LOGO PERUSAHAAN/.test(html.headerTemplate), 'PDF memakai format yang sama');
  same(gaya(null).nomorLabel(1, '2'), 'BAB II', 'tanpa format = penomoran Juknisia');

  // ---------- cadangan membawa format, hapus permanen membersihkannya ----------
  const cad = JSON.parse(JSON.stringify(backup.exportBook(db, a, F)));
  const baru = backup.importBook(db, cad, shots, F);
  same([F.muat(db.getBook(baru)).name, db.getBook(baru).app_url], ['Template perusahaan.docx', 'http://contoh.lokal'], 'cadangan membawa format dan alamat aplikasi');
  const file = path.join(dir, 'formats', db.getBook(baru).format); ok(fs.existsSync(file), 'format disimpan sebagai file sendiri');
  db.trashBook(baru); F.hapus(db.purgeBook(baru)); ok(!fs.existsSync(file), 'hapus permanen ikut menghapus format');
  if (process.env.UI_OUT) for (const n of fs.readdirSync(dir)) if (n.endsWith('.docx')) fs.copyFileSync(path.join(dir, n), path.join(process.env.UI_OUT, n));
  console.log('\nSEMUA TES PROYEK LULUS');
  process.exit(0);
})().catch((e) => { console.error(e.message.startsWith('GAGAL') ? '  ✗ ' + e.message : e); process.exit(1); });
