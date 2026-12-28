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
tes(1, 'mode aman: tombol pengubah data dan tombol tak dikenal tidak ditekan', async () => {
  const label = ['Tambah', 'Buat', 'Create', 'OK', 'Ya', 'Ya, hapus', 'Proses', 'Generate Payroll', 'Import', 'Void', 'Terima', 'button', 'Zzz Aneh', 'Simpan'];
  const s = await server({ '/': label.map((l, i) => `<button id="b${i}" onclick="hit(${i})">${l === 'button' ? '★' : l}</button>`).join('') + '<input type="checkbox" id="c" onchange="hit(\'centang\')"><button id="lihat" onclick="hit(\'lihat\')">Lihat</button><button id="setuju" onclick="hit(\'setuju\')">Zzz Lain</button>' });
  try {
    const r = rekaman(s.url, [L.buka(s.url + '/'), ...label.map((l, i) => L.klik('b' + i, l)), L.centang('c', 'Aktif', { danger: 1 }), L.klik('lihat', 'Lihat'), L.klik('setuju', 'Zzz Lain', { danger: 0 })]);
    const rp = await putar(r);
    ok(rp.ok, 'replay gagal: ' + rp.error);
    same(s.hits, ['lihat', 'setuju'], 'yang ditekan');
    ok(rp.dangerSkipped.length === label.length + 1, 'semua yang ditahan harus dilaporkan');
  } finally { await s.close(); }
});
tes(1, 'aturan tombol hanya ada di satu tempat', async () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
  for (const f of ['main/replayer.js', 'renderer/app.js']) ok(!/approve\|/.test(src(f)), 'aturan masih disalin di ' + f);
  const A = require('../src/shared/aturan');
  const plan = A.rencana([{ id: 1, ...L.klik('a', 'Lihat') }, { id: 2, ...L.klik('b', 'Simpan') }, { id: 3, ...L.klik('c', 'Zzz') }, { id: 4, ...L.centang('d', 'Aktif') }]);
  same(plan.map((p) => [p.id, p.jenis, p.tekan]), [[1, 'aman', true], [2, 'data', false], [3, 'asing', false]], 'rencana');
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
