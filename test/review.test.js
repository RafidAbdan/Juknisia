// Tes regresi untuk temuan review commit 40cabc6. Tiap tes memakai server lokal, tidak menyentuh aplikasi asli.
// Jalankan semua: node test/review.test.js   · satu nomor saja: node test/review.test.js 7
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const db = require('../src/main/db');
const { replay } = require('../src/main/replayer');
const { server, langkah: L } = require('./bantuan');

const launchExtra = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
const ok = (c, m) => { if (!c) throw new Error(m); };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: dapat ${JSON.stringify(a)}, seharusnya ${JSON.stringify(b)}`);
const tests = [];
const tes = (no, nama, fn) => tests.push({ no, nama, fn });
let dir; let book; let sub; let urut = 0;

function bagian(nama = 'Bagian ' + (++urut)) { return db.addNode(book, sub, 3, nama); }
function rekaman(url, steps, node = bagian()) {
  const rec = db.createRecording(node, url);
  const ids = steps.map((s) => db.addStep(rec, { url, ...s }));
  db.updateRecording(rec, { status: 'ready' });
  if (db.finishRecording) db.finishRecording(rec);
  return { node, rec, ids, langkah: (i) => db.getStep(ids[i]) };
}
function putar(r, opts = {}) {
  return replay({ db, recordingId: r.rec, profileDir: path.join(dir, 'profil-' + (++urut)), shotsDir: path.join(dir, 'shots'), launchExtra, headless: true, ...opts });
}

// ---------------------------------------------------------------- 1
tes(1, 'mode aman: tombol pengubah data dan tombol yang tidak jelas tidak ditekan', async () => {
  const label = ['OK', 'Ya', 'Ya, hapus', 'Proses', 'Generate Payroll', 'Import', 'Void', 'Terima', 'Clock In', 'button', 'Simpan'];
  const s = await server({ '/': label.map((l, i) => `<button id="b${i}" onclick="hit(${i})">${l === 'button' ? '★' : l}</button>`).join('') + '<input type="checkbox" id="c" onchange="hit(\'centang\')"><button id="lihat" onclick="hit(\'lihat\')">Lihat</button><button id="new" onclick="hit(\'new\')">New Request</button><button id="setuju" onclick="hit(\'setuju\')">Simpan Draf</button><form method="post" action="/api/form"><button id="kirim">Tambah</button></form><input id="n"><button id="create" onclick="hit(\'create\')">Create</button>' });
  try {
    const r = rekaman(s.url, [L.buka(s.url + '/'), ...label.map((l, i) => L.klik('b' + i, l)), L.klik('lihat', 'Lihat'), L.klik('new', 'New Request'), L.klik('setuju', 'Simpan Draf', { danger: 0 }), L.klik('kirim', 'Tambah'), L.centang('c', 'Aktif', { danger: 1 }), L.isi('n', 'Nama', 'Rina'), L.klik('create', 'Create')]);
    const rp = await putar(r);
    ok(rp.ok, 'replay gagal: ' + rp.error);
    same(s.hits, ['lihat', 'new', 'setuju'], 'yang ditekan');
    ok(rp.dangerSkipped.length === label.length + 3, 'semua yang ditahan harus dilaporkan');
  } finally { await s.close(); }
});
tes(1, 'tautan tanpa nama ditekan hanya kalau jelas membuka halaman lain', async () => {
  const buka = (h) => () => ({ html: h });
  let hapus = 0;
  const s = await server({ '/': '<a id="hapus" href="/users/delete/5"><i>★</i></a><a id="ikon" href="/x"><i class="fa fa-trash">★</i></a><a id="js" href="#" onclick="hit(\'js\')">★</a><a id="maju" href="/dua">★</a>', '/dua': buka('<button id="t" onclick="hit(\'dua\')">Lihat</button>'), '/users/delete/5': () => { hapus++; return 'x'; }, '/x': () => { hapus++; return 'x'; } });
  try {
    const u = s.url + '/'; const link = (el) => L.klik(el, 'link', { role: 'link', url: u });
    const r = rekaman(u, [L.buka(u), link('hapus'), link('ikon'), link('js'), link('maju'), L.klik('t', 'Lihat', { url: s.url + '/dua' })]);
    const rp = await putar(r);
    ok(rp.ok && !rp.bergantung.length, 'replay: ' + (rp.error || JSON.stringify(rp.bergantung)));
    ok(hapus === 0, 'tautan hapus tidak boleh dibuka'); same(s.hits, ['dua'], 'yang ditekan');
    ok(rp.dangerSkipped.length === 3, 'yang ditahan: ' + rp.dangerSkipped.length);
  } finally { await s.close(); }
});
tes(1, 'aturan tombol hanya ada di satu tempat', async () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  for (const f of ['main/replayer.js', 'renderer/app.js']) ok(!/approve\|/.test(src(f)), 'aturan masih disalin di ' + f);
  const A = require('../src/shared/aturan');
  const jenis = (steps) => { const a = steps.map((x, i) => ({ id: i + 1, ...x })); const k = A.konteks(a); return a.filter((x) => x.type === 'click').map((x) => A.jenis(x, k)); };
  same(jenis([L.klik('a', 'Lihat'), L.klik('b', 'Simpan'), L.klik('c', 'New Request'), L.klik('d', 'link')]), ['aman', 'data', 'biasa', 'ragu'], 'jenis tombol');
  same(jenis([L.isi('q', 'Cari nama', 'a'), L.klik('a', 'Tambah'), L.isi('n', 'Nama', 'a'), L.klik('b', 'Create'), L.klik('c', 'Simpan'), L.klik('d', 'Tambah')]), ['biasa', 'ragu', 'data', 'biasa'], 'sesudah formulir diisi');
});

// ---------------------------------------------------------------- 2
tes(2, 'rekaman baru tidak menggantikan isi lama sampai replay-nya sukses', async () => {
  const s = await server({ '/': '<button id="a">Lihat</button>' });
  try {
    const lama = rekaman(s.url, [L.buka(s.url + '/')]);
    db.promoteRecording(lama.rec);
    db.updateNode(lama.node, { is_final: 1 });
    const baru = db.createRecording(lama.node, s.url);
    db.addStep(baru, L.buka(s.url + '/')); db.addStep(baru, L.klik('tidakada', 'Lihat Detail'));
    const cek = (kapan) => { const n = db.findNode(lama.node); ok(n.recording.id === lama.rec && n.status === 'final', `${kapan}: isi lama/statusnya berubah (${n.status})`); ok(n.pending && n.pending.id === baru, `${kapan}: rekaman baru harus tetap tersedia`); };
    db.finishRecording(baru); cek('setelah rekam');
    const rp = await putar({ rec: baru }); ok(!rp.ok, 'replay ini harus gagal'); cek('setelah gagal');
    const b = await putar({ rec: baru }, { control: { cancelled: true } }); ok(b.cancelled, 'harus batal'); cek('setelah batal');
    db.discardPending(lama.node); ok(!db.findNode(lama.node).pending, 'rekaman baru bisa dibuang'); ok(db.findNode(lama.node).recording.id === lama.rec, 'isi lama tetap ada');
    const ketiga = db.createRecording(lama.node, s.url); db.addStep(ketiga, L.buka(s.url + '/')); db.finishRecording(ketiga);
    ok((await putar({ rec: ketiga })).ok, 'replay ketiga'); db.promoteRecording(ketiga);
    const n = db.findNode(lama.node); ok(n.recording.id === ketiga && !db.getRecording(lama.rec) && n.status === 'draf', 'setelah sukses, isi lama diganti');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 4
const backup = require('../src/main/backup');
const { buildDocModel } = require('../src/main/docmodel');
const { exportDocx } = require('../src/main/export-docx');
const PNG = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'assets', 'juknisia-ikon.png'));
function gambar(nama, isi) { const f = path.join(dir, `${++urut}-${nama}`); fs.writeFileSync(f, isi); return f; }
const berbeda = (tanda) => Buffer.concat([PNG, Buffer.from(tanda)]);   // PNG tetap valid, isinya bisa dikenali
tes(4, 'cadangan tidak memuat gambar asli dari langkah yang punya blur', async () => {
  const buku = db.createBook('Cadangan'); const b1 = db.addNode(buku, null, 1, 'A'); const b2 = db.addNode(buku, b1, 2, 'B'); const node = db.addNode(buku, b2, 3, 'C');
  const red = [{ x: 1, y: 1, w: 10, h: 10 }];
  const r = rekaman('http://x/', [
    { ...L.klik('a', 'Lihat'), shot_path: gambar('asli.png', berbeda('RAHASIA-ASLI')), rendered_path: gambar('blur.png', berbeda('SUDAH-BLUR')), redactions: red },
    { ...L.klik('b', 'Cari'), shot_path: gambar('asli2.png', berbeda('RAHASIA-DUA')), redactions: red },
    { ...L.isi('g', 'Gaji', '7500000'), shot_path: gambar('biasa.png', berbeda('BIASA')) }], node);
  const data = backup.exportBook(db, buku);
  const semua = Object.values(data.images).map((x) => Buffer.from(x, 'base64').toString('latin1')).join('');
  ok(!semua.includes('RAHASIA'), 'gambar asli tanpa blur ikut tersimpan');
  ok(semua.includes('SUDAH-BLUR') && semua.includes('BIASA'), 'gambar yang aman harus ikut');
  same(backup.ringkas(db, buku), { isian: 1, tanpaBlur: 1, belumDicek: 0 }, 'pemberitahuan sebelum menyimpan');
  const baru = backup.importBook(db, JSON.parse(JSON.stringify(data)), path.join(dir, 'pulih'));
  const steps = db.listSteps(db.getTree(baru).find((n) => n.level === 3).recording.id);
  ok(steps.length === 3 && steps[0].redactions.length === 1 && steps[0].rendered_path !== steps[0].shot_path, 'area blur harus ikut pulih supaya replay berikutnya tetap diblur');
  const res = await exportDocx({ db, bookId: baru, scope: { type: 'all' }, filePath: path.join(dir, 'pulih.docx'), toc: false });
  ok(res.stats.images === 2, 'hasil pemulihan harus bisa diekspor');
});

// ---------------------------------------------------------------- 5
tes(5, 'ekspor ditahan selama posisi blur belum dicek, hanya dalam cakupan ekspor', async () => {
  const buku = db.createBook('Cek blur'); const babs = [0, 1].map((i) => db.addNode(buku, null, 1, 'Bab ' + i));
  const parts = babs.map((b, i) => db.addNode(buku, db.addNode(buku, b, 2, 'S'), 3, 'Bagian ' + i));
  const red = [{ x: 1, y: 1, w: 10, h: 10 }];
  rekaman('http://x/', [{ ...L.klik('a', 'Lihat'), shot_path: gambar('p.png', PNG) }], parts[0]);
  const r = rekaman('http://x/', [{ ...L.klik('a', 'Cari'), shot_path: gambar('q.png', PNG) }, { ...L.klik('b', 'Lihat Gaji'), shot_path: gambar('r.png', PNG), rendered_path: gambar('s.png', PNG), redactions: red, blur_check: 1 }], parts[1]);
  buildDocModel(db, buku, { type: 'bab', babId: babs[0] });
  let err; try { buildDocModel(db, buku, { type: 'all' }); } catch (e) { err = e; }
  ok(err && err.code === 'BLUR_CHECK', 'ekspor tidak ditahan');
  ok(/2\.1\.1/.test(err.message) && /langkah 2/.test(err.message) && /Lihat Gaji/.test(err.message), 'pesan harus menyebut langkahnya: ' + err.message);
  db.updateStep(r.ids[1], { blur_check: 0 });
  buildDocModel(db, buku, { type: 'all' });
});

// ---------------------------------------------------------------- 6
const LOGIN = (submit) => `<form id="f"><input id="u"><input id="p" type="password"><button id="s">${submit}</button></form>
<div id="home" hidden><button id="rh" onclick="hit('riwayat')">Request History</button><button id="ps" onclick="hit('slip')">Pay Slip</button><button id="rf" onclick="hit('filter')">Remove Filter</button><button id="dr" onclick="hit('HAPUS')">Hapus Riwayat</button></div>
<script>f.onsubmit=(e)=>{e.preventDefault();hit('masuk');f.hidden=true;home.hidden=false;}</script>`;
tes(6, 'tombol login "Submit" dan tombol navigasi tetap ditekan di mode aman', async () => {
  const s = await server({ '/login': { html: LOGIN('Submit'), title: 'Login' } });
  try {
    const u = s.url + '/login';
    const r = rekaman(u, [L.buka(u), L.isi('u', 'Username', 'rafid'), L.isi('p', 'Password', '', { masked: 1 }), L.klik('s', 'Submit'), L.klik('rh', 'Request History'), L.klik('ps', 'Pay Slip'), L.klik('rf', 'Remove Filter'), L.klik('dr', 'Hapus Riwayat')]);
    const rp = await putar(r, { secrets: { default: 'x' } });
    ok(rp.ok, 'replay gagal: ' + rp.error);
    same(s.hits, ['masuk', 'riwayat', 'slip', 'filter'], 'yang ditekan');
  } finally { await s.close(); }
});
tes(6, '"Submit" di formulir berkata sandi yang bukan halaman login tetap ditahan', () => {
  const A = require('../src/shared/aturan');
  const form = (x) => [L.isi('n', 'Nama', 'A', x), L.isi('p', 'Password', '', { masked: 1, ...x }), L.klik('s', 'Submit', x)].map((s, i) => ({ id: i + 1, ...s }));
  const tekan = (steps) => !A.ditahan(steps.find((p) => p.label === 'Submit'), A.konteks(steps));
  ok(tekan(form({ url: 'http://x/login' })), 'login harus ditekan');
  ok(!tekan(form({ url: 'http://x/users/create', page_title: 'Tambah User' })), 'form tambah user harus ditahan');
  ok(!tekan([{ id: 9, ...L.isi('q', 'Password Baru', '', { masked: 1, url: 'http://x/login' }) }, ...form({ url: 'http://x/login' })]), 'ganti kata sandi harus ditahan');
});

// ---------------------------------------------------------------- 7
tes(7, 'langkah yang bergantung pada tombol yang ditahan diberi status dilewati, replay lanjut', async () => {
  const s = await server({ '/': `<button id="simpan" onclick="hit('simpan');h.hidden=false">Simpan</button><button id="h" hidden>Lihat Hasil</button><button id="cari" onclick="hit('cari')">Cari</button>` });
  try {
    const r = rekaman(s.url + '/', [L.buka(s.url + '/'), L.klik('simpan', 'Simpan'), L.klik('h', 'Lihat Hasil'), L.klik('cari', 'Cari')]);
    const rp = await putar(r);
    ok(rp.ok, 'replay berhenti: ' + rp.error);
    ok(r.langkah(2).status === 'dilewati' && /mode aman/.test(r.langkah(2).error), `status langkah: ${r.langkah(2).status}`);
    same(s.hits, ['cari'], 'langkah sesudahnya tetap jalan');
    same(rp.bergantung.map((x) => x.label), ['Lihat Hasil'], 'laporan');
    const t = rekaman(s.url + '/', [L.buka(s.url + '/'), L.klik('tidakada', 'Lihat Hasil')]);
    const rt = await putar(t); ok(!rt.ok && t.langkah(1).status === 'gagal', 'tanpa tombol ditahan tetap gagal');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 8
tes(8, 'klik tersembunyi tetap dijalankan, kecuali ditandai lewati saat replay', async () => {
  const s = await server({ '/': `<button id="buka" onclick="hit('buka');n.hidden=false">Tampilkan</button><input id="n" hidden><button id="salah" onclick="hit('salah')">Lihat</button>` });
  try {
    const r = rekaman(s.url + '/', [L.buka(s.url + '/'), L.klik('buka', 'Tampilkan', { hidden: 1 }), L.klik('salah', 'Lihat', { hidden: 1, skip_replay: 1 }), L.isi('n', 'Nama', 'Rina')]);
    const rp = await putar(r);
    ok(rp.ok, 'replay gagal: ' + rp.error); same(s.hits, ['buka'], 'yang ditekan');
    ok(!r.langkah(1).shot_path, 'langkah tersembunyi tidak difoto');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 9
tes(9, 'gambar JPG masuk Word dengan ukuran yang benar', async () => {
  const b = await chromium.launch(launchExtra); let jpg;
  try { const p = await b.newPage({ viewport: { width: 400, height: 200 } }); await p.setContent('<h1>Foto</h1>'); jpg = await p.screenshot({ type: 'jpeg' }); } finally { await b.close(); }
  const buku = db.createBook('JPG'); const node = db.addNode(buku, db.addNode(buku, db.addNode(buku, null, 1, 'A'), 2, 'B'), 3, 'C');
  rekaman('http://x/', [{ ...L.klik('a', 'Lihat'), shot_path: gambar('foto.jpg', jpg) }], node);
  const f = path.join(dir, 'jpg.docx');
  await exportDocx({ db, bookId: buku, scope: { type: 'all' }, filePath: f, toc: false });
  const zip = require('fflate').unzipSync(fs.readFileSync(f));
  const xml = Buffer.from(zip['word/document.xml']).toString('utf8');
  const m = xml.match(/<wp:extent cx="([^"]*)" cy="([^"]*)"/);
  ok(m && +m[1] > 0 && Math.abs(+m[1] / +m[2] - 2) < 0.02, `ukuran di dokumen: ${m && m.slice(1)}`);
  ok(Object.keys(zip).some((n) => /media\/.*\.jpe?g$/.test(n)), 'gambar harus disimpan sebagai JPG');
});

// ---------------------------------------------------------------- 10
tes(10, 'gambar pengganti tidak ditimpa replay tanpa persetujuan', async () => {
  const s = await server({ '/': '<button id="a">Lihat</button>' });
  try {
    const milik = gambar('manual-1.png', PNG);
    const r = rekaman(s.url + '/', [L.buka(s.url + '/'), { ...L.klik('a', 'Lihat'), shot_path: milik, custom_shot: 1 }]);
    for (let i = 0; i < 2; i++) ok((await putar(r)).ok, 'replay gagal');
    ok(r.langkah(1).shot_path === milik && fs.existsSync(milik), 'gambar pengganti hilang');
    db.updateStep(r.ids[1], { custom_shot: 0 });
    ok((await putar(r)).ok && r.langkah(1).shot_path !== milik && r.langkah(1).prev_shot_path === milik, 'setelah disetujui, gambar diperbarui dan yang lama masih bisa dibandingkan');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 11
tes(11, 'sensor menutup nominal tanpa Rp dan NIK bertitik, tanpa salah sensor', async () => {
  const { decorate } = require('../src/main/inject/page-helpers');
  const tutup = ['<span>500.000</span>', '<span>3174.0512.3456.0001</span>', '<span>31.74.05.123456.0001</span>',
    '<label for="g1">Gaji Pokok</label><input id="g1" class="x" value="7500000">', '<input class="x" name="basic_salary" value="7500000">',
    '<div><b>Gaji</b> <span>7500000</span></div>', '<dl><dt>Tunjangan</dt><dd class="x">1250000</dd></dl>',
    '<table><tr><th>Nama</th><th>Gaji</th></tr><tr><td>Rina</td><td class="x">7500000</td></tr></table>', '<table><tr><td>Take Home Pay</td><td class="x">7500000</td></tr></table>'];
  const biarkan = ['<span>28/12/2026</span>', '<span>28.12.2026</span>', '<span>08:00 - 17:00</span>', '<span>12500 lembar</span>', '<div><b>No Dokumen</b> <span>7500000</span></div>',
    '<div><b>Tahun Pajak</b> <span>2026</span></div>', '<label for="q1">Jumlah Karyawan</label><input id="q1" class="x" value="12500">', '<span>Versi 10.2.1</span>',
    '<table><tr><th>Kode</th><th>Gaji</th></tr><tr><td class="x">7500000</td><td>-</td></tr></table>'];
  const b = await chromium.launch(launchExtra);
  try {
    const p = await b.newPage({ viewport: { width: 900, height: 1400 } });
    await p.setContent([...tutup, ...biarkan].map((h) => `<div class="kasus" style="margin:14px">${h}</div>`).join(''));
    await p.evaluate(decorate, { box: null, maskPatterns: true, extraMasks: [] });
    const kena = await p.evaluate(() => { const m = [...document.querySelectorAll('.__langkah_mask')].map((x) => x.getBoundingClientRect());
      return [...document.querySelectorAll('.kasus')].map((k) => { const e = k.querySelector('.x') || k.querySelector('span'); const r = e.getBoundingClientRect(); const cx = r.left + Math.min(10, r.width / 2), cy = r.top + r.height / 2; return m.some((q) => cx > q.left && cx < q.right && cy > q.top && cy < q.bottom); }); });
    const lolos = tutup.filter((_, i) => !kena[i]); const salah = biarkan.filter((_, i) => kena[tutup.length + i]);
    ok(!lolos.length && !salah.length, `tidak tertutup: ${lolos.join(' | ') || '-'} ; salah sensor: ${salah.join(' | ') || '-'}`);
  } finally { await b.close(); }
});
tes(11, 'foto tanpa sensor tidak pernah disimpan kalau pemasangan sensor error', async () => {
  const s = await server({ '/': '<p>Gaji Rp 7.500.000</p><button id="a">Lihat</button><script>document.createTreeWalker=()=>{throw new Error("rusak")}</script>' });
  try {
    const r = rekaman(s.url + '/', [L.buka(s.url + '/'), L.klik('a', 'Lihat')]);
    const rp = await putar(r);
    const d = path.join(dir, 'shots', 'rec-' + r.rec); const isi = fs.existsSync(d) ? fs.readdirSync(d) : [];
    ok(!isi.length, `${isi.length} foto tanpa sensor tersimpan`);
    ok(!rp.ok && /sensor/i.test(rp.error), 'pengguna harus diberi tahu: ' + rp.error);
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 12
const loginSitus = (sandi) => {
  const masuk = (req) => /s=1/.test(req.headers.cookie || '');
  return {
    '/login': (req) => (masuk(req) ? { redirect: '/home' } : { title: 'Login', html: `<form id="f"><input id="u"><input id="p" type="password"><button id="s">Masuk</button></form><script>f.onsubmit=async(e)=>{e.preventDefault();await hit(u.value+':'+p.value);if((${JSON.stringify(sandi)})[u.value]===p.value){document.cookie='s=1;max-age=9999';location='/home'}}</script>` }),
    '/home': (req) => (masuk(req) ? { title: 'Beranda', html: '<button id="l" onclick="hit(\'lihat\')">Lihat</button><button id="k" onclick="document.cookie=\'s=;max-age=0\';location=\'/login\'">Keluar</button>' } : { redirect: '/login' })
  };
};
const langkahLogin = (url, akun) => [L.isi('u', 'Username', akun, { url: url + '/login' }), L.isi('p', 'Password', '', { masked: 1, url: url + '/login' }), L.klik('s', 'Masuk', { url: url + '/login' })];
tes(12, 'kata sandi dibedakan per akun walau nama kolomnya sama', async () => {
  const A = require('../src/shared/aturan');
  const s = await server(loginSitus({ staf: 'satu', atasan: 'dua' }));
  try {
    const u = s.url;
    const r = rekaman(u + '/login', [L.buka(u + '/login'), ...langkahLogin(u, 'staf'), L.klik('k', 'Keluar', { url: u + '/home', danger: 0 }), ...langkahLogin(u, 'atasan'), L.klik('l', 'Lihat', { url: u + '/home' })]);
    const k = A.kelompokSandi(db.listSteps(r.rec));
    same(k.map((x) => [x.label, x.akun, x.ids.length]), [['Password', 'staf', 1], ['Password', 'atasan', 1]], 'kelompok');
    ok(k[0].kunci !== k[1].kunci, 'kunci harus berbeda');
    const rp = await putar(r, { secrets: { [k[0].ids[0]]: 'satu', [k[1].ids[0]]: 'dua' } });
    ok(rp.ok, 'replay gagal: ' + rp.error); same(s.hits, ['staf:satu', 'atasan:dua', 'lihat'], 'yang dikirim');
    same(A.kelompokSandi([...db.listSteps(r.rec), ...db.listSteps(r.rec).map((x) => ({ ...x, id: x.id + 1000 }))].map((x) => x)).length, 2, 'akun yang sama cukup ditanya sekali');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 13
tes(13, 'login gagal berhenti sekali, tidak mencoba kata sandi yang salah berulang', async () => {
  const s = await server(loginSitus({ staf: 'satu' }));
  try {
    const u = s.url;
    const r = rekaman(u + '/login', [L.buka(u + '/login'), ...langkahLogin(u, 'staf'), L.klik('l', 'Lihat', { url: u + '/home' })]);
    const rp = await putar(r, { secrets: { [r.ids[2]]: 'salah' } });
    ok(!rp.ok && rp.loginFailed, 'login gagal harus dikenali: ' + rp.error);
    same(s.hits, ['staf:salah'], 'percobaan login');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 14
tes(14, 'replay login tetap jalan walau sesi login perekam masih ada', async () => {
  const s = await server(loginSitus({ staf: 'satu' }));
  try {
    const u = s.url; const profileDir = path.join(dir, 'profil-perekam');
    const c = await chromium.launchPersistentContext(profileDir, { headless: true, ...launchExtra });
    const p = await c.newPage(); await p.goto(u + '/login'); await p.fill('#u', 'staf'); await p.fill('#p', 'satu'); await p.click('#s'); await p.waitForURL(/home/); await c.close();
    s.hits.length = 0;
    const r = rekaman(u + '/login', [L.buka(u + '/login'), ...langkahLogin(u, 'staf'), L.klik('l', 'Lihat', { url: u + '/home' })]);
    const rp = await putar(r, { profileDir, secrets: { [r.ids[2]]: 'satu' } });
    ok(rp.ok, 'dengan kata sandi: ' + rp.error); same(s.hits, ['staf:satu', 'lihat'], 'dengan kata sandi');
    s.hits.length = 0;
    const r2 = await putar(r, { profileDir });
    ok(r2.ok, 'tanpa kata sandi harus memakai sesi yang ada: ' + r2.error); same(s.hits, ['lihat'], 'tanpa kata sandi');
    // rekaman tanpa langkah login butuh sesi perekam
    s.hits.length = 0;
    const r3 = await putar(rekaman(u + '/home', [L.buka(u + '/home'), L.klik('l', 'Lihat')]), { profileDir });
    ok(r3.ok, 'rekaman tanpa login: ' + r3.error); same(s.hits, ['lihat'], 'rekaman tanpa login');
    ok(!fs.readdirSync(dir).some((f) => /^profil-perekam-/.test(f)), 'profil sementara harus dihapus');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 15
const { Recorder } = require('../src/main/recorder');
const KONFIRMASI = '<button id="a" onclick="if(confirm(\'Yakin?\')){hit(\'ya\');n.hidden=false}else hit(\'batal\')">Lihat</button><button id="n" hidden>Cari</button>';
tes(15, 'dialog confirm() saat merekam menunggu jawaban pengguna', async () => {
  const s = await server({ '/': KONFIRMASI });
  const rec = new Recorder({ db, profileDir: path.join(dir, 'profil-dialog'), launchExtra });
  try {
    await rec.start({ recordingId: db.createRecording(bagian(), s.url), startUrl: s.url + '/', headless: true });
    const page = rec.ctx.pages()[0];
    const cdp = await rec.ctx.newCDPSession(page); await cdp.send('Page.enable');
    let terbuka = false; cdp.on('Page.javascriptDialogOpening', () => (terbuka = true));
    const klik = page.click('#a').catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    ok(terbuka, 'dialog harus muncul'); same(s.hits, [], 'dialog dijawab sendiri oleh aplikasi');
    await cdp.send('Page.handleJavaScriptDialog', { accept: true });
    await klik; await page.waitForTimeout(300);
    same(s.hits, ['ya'], 'jawaban pengguna');
  } finally { await rec.stop(); await s.close(); }
});
tes(15, 'replay mode aman menjawab Batal dan melaporkannya', async () => {
  const s = await server({ '/': KONFIRMASI });
  try {
    const steps = [L.buka(s.url + '/'), L.klik('a', 'Lihat'), L.klik('n', 'Cari')];
    const r = rekaman(s.url + '/', steps); const rp = await putar(r);
    same(s.hits.filter((x, i, a) => a.indexOf(x) === i), ['batal'], 'jawaban mode aman');
    ok(rp.ok && r.langkah(2).status === 'dilewati', 'langkah sesudahnya bergantung pada dialog: ' + r.langkah(2).status);
    ok(rp.warnings.some((w) => /Yakin\?/.test(w.note)), 'dialog harus dilaporkan');
  } finally { await s.close(); }
});

// ---------------------------------------------------------------- 16
tes(16, 'daftar isi PDF benar-benar hilang kalau dimatikan', () => {
  const { buildPdfHtml } = require('../src/main/export-html');
  const buku = db.createBook('Daftar isi'); db.addNode(buku, null, 1, 'Pembuka');
  const o = { db, bookId: buku, scope: { type: 'all' }, userName: 'x' };
  ok(/DAFTAR ISI/.test(buildPdfHtml({ ...o, toc: true }).html), 'seharusnya ada');
  ok(!/DAFTAR ISI/.test(buildPdfHtml({ ...o, toc: false }).html), 'daftar isi masih tercetak');
});

// ---------------------------------------------------------------- 19
tes(19, 'klik di dalam iframe diberi peringatan saat merekam', async () => {
  const s = await server({ '/': '<button id="a">Lihat</button><iframe src="/isi" width="300" height="100"></iframe>', '/isi': '<button id="x">Di dalam</button>' });
  const rec = new Recorder({ db, profileDir: path.join(dir, 'profil-iframe'), launchExtra }); let n = 0; rec.on('iframe', () => n++);
  try {
    const id = db.createRecording(bagian(), s.url);
    await rec.start({ recordingId: id, startUrl: s.url + '/', headless: true });
    const page = rec.ctx.pages()[0];
    await page.click('#a'); await page.waitForTimeout(300); ok(n === 0, 'klik biasa tidak boleh memicu peringatan');
    const fr = page.frames().find((f) => f.url().endsWith('/isi')); await fr.click('#x'); await page.waitForTimeout(500);
    ok(n === 1, 'aplikasi tidak diberi tahu');
    ok(/tidak ikut terekam/.test(await page.evaluate(() => document.getElementById('__langkah_badge').shadowRoot.textContent)), 'peringatan harus tampil di browser');
    same(db.listSteps(id).filter((x) => x.type === 'click').length, 1, 'jumlah klik terekam');
  } finally { await rec.stop(); await s.close(); }
});

// ---------------------------------------------------------------- 24
tes(24, 'bar kontrol rekam muncul di situs berpengaman ketat (seperti Google dan YouTube)', async () => {
  const csp = "default-src 'self'; script-src 'self'; style-src 'self'; require-trusted-types-for 'script'; trusted-types situs";
  const s = await server({ '/': { csp, html: '<button id="a">Lihat</button>' } });
  const rec = new Recorder({ db, profileDir: path.join(dir, 'profil-csp'), launchExtra }); let stop = 0; rec.on('stop-request', () => stop++);
  try {
    const id = db.createRecording(bagian(), s.url);
    await rec.start({ recordingId: id, startUrl: s.url + '/', headless: true, number: '1.1.1', title: 'Siapkan Browser' });
    const page = rec.ctx.pages()[0]; const bar = page.locator('#br');
    await bar.waitFor({ timeout: 5000 });
    ok(/Merekam 1\.1\.1/.test(await bar.innerText()), 'isi bar: ' + await bar.innerText());
    same(await bar.evaluate((e) => [getComputedStyle(e).position, getComputedStyle(e).backgroundColor]), ['fixed', 'rgb(10, 74, 56)'], 'gaya bar');
    await page.click('#a'); await page.waitForTimeout(300); await page.click('#tg'); await page.locator('#pl .it.last', { hasText: 'Lihat' }).waitFor({ timeout: 3000 });
    if (process.env.UI_OUT) await page.screenshot({ path: path.join(process.env.UI_OUT, 'bar-ketat.png') });
    await page.click('#b-sec'); await page.fill('#sec-in', 'Bagian <b>baru</b>'); await page.click('#sec-ok'); await page.locator('#pl .sec', { hasText: 'a. Bagian <b>baru</b>' }).waitFor({ timeout: 3000 });
    await page.waitForTimeout(600); await page.click('#b-pause'); await page.locator('#br.paused').waitFor({ timeout: 3000 }); ok(rec.paused, 'jeda harus sampai ke aplikasi');
    await page.evaluate(() => document.getElementById('__langkah_badge').remove()); await bar.waitFor({ timeout: 4000 });
    await page.waitForTimeout(600); await page.click('#b-stop'); await page.waitForTimeout(200); ok(stop === 1, 'Selesai harus sampai ke aplikasi');
    const isi = db.listSteps(id); same(isi.filter((x) => x.type === 'click').map((x) => x.label), ['Lihat'], 'klik di bar tidak ikut terekam');
    await rec.stop(); db.finishRecording(id); const rp = await putar({ rec: id }); ok(rp.ok, 'putar ulang di situs ketat gagal: ' + rp.error);
  } finally { await rec.stop(); await s.close(); }
});

// ---------------------------------------------------------------- 20
tes(25, 'sub bab direkam langsung: status, nomor gambar, ekspor, cadangan', async () => {
  const b = db.createBook('Sub'); const bab = db.addNode(b, null, 1, 'Satu'); const s1 = db.addNode(b, bab, 2, 'Persiapan'); const k1 = db.addNode(b, s1, 3, 'Browser'); const s2 = db.addNode(b, bab, 2, 'Kosong');
  const pohon = () => db.getTree(b).map((n) => [n.number, !!n.bagian, n.status]);
  same(pohon(), [['1', false, null], ['1.1', false, null], ['1.1.1', true, 'belum'], ['1.2', true, 'belum']], 'sebelum direkam');
  const png = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'assets', 'juknisia-ikon.png'));
  const isi = (node, label) => rekaman('http://x/', [{ ...L.klik('a', label), text: 'Klik ' + label, shot_path: gambar(label + '.png', png) }], node);
  isi(k1, 'Anak'); isi(s1, 'Induk'); db.updateNode(s1, { intro: 'Pembuka sub.' });
  same(pohon().map((x) => x[2]), [null, 'draf', 'draf', 'belum'], 'sesudah direkam');
  const { buildDocModel } = require('../src/main/docmodel');
  const ring = (sc) => buildDocModel(db, b, sc).items.map((i) => i.kind + ' ' + i.number + (i.groups ? ' ' + i.groups.flatMap((g) => g.steps.map((x) => x.figNo + ' ' + x.text)).join() : ''));
  same(ring(), ['bab 1', 'sub 1.1', 'part 1.1 1.1 Klik Induk', 'part 1.1.1 1.2 Klik Anak', 'sub 1.2'], 'susunan dokumen');
  db.updateNode(k1, { is_final: 1 });
  same(ring({ type: 'final' }), ['bab 1', 'sub 1.1', 'part 1.1.1 1.1 Klik Anak'], 'hanya final: isi sub bab yang masih draf tidak ikut');
  db.updateNode(s1, { is_final: 1 }); ok(ring({ type: 'final' }).length === 4, 'sub bab final ikut');
  const { buildPdfHtml } = require('../src/main/export-html');
  const h = buildPdfHtml({ db, bookId: b, scope: { type: 'all' }, userName: 'x' }).html;
  ok(h.split('Persiapan').length === 3 && h.includes('Pembuka sub.'), 'judul sub bab cukup sekali di daftar isi dan sekali di isi');
  const f = path.join(dir, 'sub.docx'); await exportDocx({ db, bookId: b, scope: { type: 'all' }, filePath: f, toc: false });
  const xml = Buffer.from(require('fflate').unzipSync(fs.readFileSync(f))['word/document.xml']).toString('utf8');
  ok(xml.split('Persiapan').length === 2 && xml.indexOf('Klik Induk') > 0 && xml.indexOf('Klik Induk') < xml.indexOf('Klik Anak'), 'isi Word');
  const { exportBook, importBook } = require('../src/main/backup');
  const baru = importBook(db, JSON.parse(JSON.stringify(exportBook(db, b))), path.join(dir, 'shots'));
  same(db.getTree(baru).map((n) => n.step_count), [0, 1, 1, 0], 'cadangan membawa rekaman sub bab');
});
tes(20, 'versi Node.js di README sesuai kebutuhan Electron', () => {
  const butuh = require('electron/package.json').engines.node.match(/(\d+)\.(\d+)/).slice(1).map(Number);
  const m = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8').match(/Node\.js (\d+)(?:\.(\d+))?/);
  const tulis = [+m[1], +(m[2] || 0)];
  ok(tulis[0] > butuh[0] || (tulis[0] === butuh[0] && tulis[1] >= butuh[1]), `README menulis ${tulis.join('.')}, Electron butuh ${butuh.join('.')}`);
});

// ---------------------------------------------------------------- pelaksana
(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'juknisia-review-'));
  await db.init(dir);
  db.setSettings({ ai_mode: 'template' });
  book = db.createBook('Buku Uji'); const bab = db.addNode(book, null, 1, 'Bab Uji'); sub = db.addNode(book, bab, 2, 'Sub Uji');
  const only = process.argv[2] ? +process.argv[2] : 0;
  let gagal = 0;
  for (const t of tests) {
    if (only && t.no !== only) continue;
    try { await t.fn(); console.log(`  ✓ #${t.no} ${t.nama}`); }
    catch (e) { gagal++; console.log(`  ✗ #${t.no} ${t.nama}\n      ${String(e.message).split('\n')[0]}`); }
  }
  db.saveNow();
  console.log(gagal ? `\n${gagal} TES GAGAL` : '\nSEMUA TES REVIEW LULUS');
  process.exit(gagal ? 1 : 0);
})();
