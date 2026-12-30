// Tes inti tanpa Electron: rekam (disimulasikan) → replay → tulis langkah → ekspor .docx + HTML.
// Jalankan: node test/core.test.js   (opsional: CHROME_PATH=/path/ke/chrome)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const db = require('../src/main/db');
const { Recorder } = require('../src/main/recorder');
const { replay } = require('../src/main/replayer');
const { ditahan, dilewati } = require('../src/shared/aturan');
const { findPages } = require('../src/main/pdf-pages');
const backup = require('../src/main/backup');
const { writeSteps } = require('../src/main/writer');
const { exportDocx } = require('../src/main/export-docx');
const { buildHtml, buildPdfHtml } = require('../src/main/export-html');

const launchExtra = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};
const assert = (c, m) => { if (!c) throw new Error('GAGAL: ' + m); console.log('  ✓ ' + m); };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'langkah-test-'));
  await db.init(dir);
  db.setSettings({ ai_mode: 'template', user_name: 'Penguji' });
  const bookId = db.createBook('Manual Book Modul HR', 'Sinersia ERP');
  const bab = db.addNode(bookId, null, 1, 'Menu HR Management');
  const sub = db.addNode(bookId, bab, 2, 'Attendance');
  const part = db.addNode(bookId, sub, 3, 'Manual Adjustment');
  const tree = db.getTree(bookId);
  assert(tree.find((n) => n.id === part).number === '1.1.1', 'penomoran kerangka otomatis');

  const startUrl = pathToFileURL(path.join(__dirname, '..', 'demo', 'sinersia', 'login.html')).href;
  const recId = db.createRecording(part, startUrl);
  const profile = path.join(dir, 'profile');
  const rec = new Recorder({ db, profileDir: profile, launchExtra });
  const got = [];
  rec.on('step', (s) => got.push(s));
  await rec.start({ recordingId: recId, startUrl, headless: true });

  // simulasi pengguna
  const page = rec.ctx.pages()[0];
  await page.fill('#username', 'rafid');
  await page.fill('#password', 'rahasia123');
  await page.click('[data-testid=btn-login]');
  await page.waitForURL(/attendance/);
  await page.waitForTimeout(300);
  rec.addSection('Menambahkan data absensi');
  await page.click('#btn-new');
  await page.fill('#employee', 'Rina Wulandari');
  await page.fill('#date', '2026-12-20');
  await page.selectOption('#type', { label: 'Half Day' });
  await page.check('#agree');
  await page.click('button[type=submit]');
  await page.waitForTimeout(400);
  await rec.stop();
  db.finishRecording(recId);

  const steps = db.listSteps(recId);
  console.log('  langkah terekam:', steps.map((s) => s.type + ':' + (s.label || s.section_title)).join(' | '));
  assert(steps[0].type === 'navigate', 'langkah pertama = buka halaman');
  const pw = steps.find((s) => s.type === 'fill' && s.masked);
  assert(pw && pw.value === '', 'password tidak disimpan');
  assert(steps.some((s) => s.type === 'section'), 'penanda bagian tersimpan');
  assert(steps.some((s) => s.type === 'select' && s.value === 'Half Day'), 'pilihan dropdown terekam');
  assert(steps.some((s) => s.type === 'check'), 'centang terekam');

  // pengguna menyetujui tombol pembuka formulir (di aplikasi: dialog "Tombol yang akan ditekan")
  db.updateStep(steps.find((s) => s.label === 'New Request').id, { danger: 0 });
  // replay bersih (profil baru agar mulai dari kondisi kosong)
  fs.rmSync(profile, { recursive: true, force: true });
  const rp = await replay({ db, recordingId: recId, profileDir: profile, shotsDir: path.join(dir, 'shots'), launchExtra, headless: true, secrets: { default: 'rahasia123' } });
  console.log('  replay:', JSON.stringify(rp));
  assert(rp.ok, 'replay berhasil sampai akhir');
  const after = db.listSteps(recId).filter((s) => s.type !== 'section');
  assert(after.every((s) => s.shot_path && fs.existsSync(s.shot_path)), 'semua langkah punya screenshot');

  const w = await writeSteps({ db, settings: db.getSettings(), recordingId: recId, nodeTitle: 'Manual Adjustment' });
  db.updateNode(part, { intro: w.intro });
  const written = db.listSteps(recId).filter((s) => s.type !== 'section');
  console.log('  contoh teks:', written.slice(0, 4).map((s) => s.text).join(' / '));
  assert(written.every((s) => s.text && s.caption), 'semua langkah punya teks & caption');

  // replay gagal: ubah selector jadi tidak ada
  const target = written.find((s) => s.label.includes('New Request'));
  const keep = target.selectors;
  db.updateStep(target.id, { selectors: [{ kind: 'id', value: 'tidak-ada' }] });
  const rp2 = await replay({ db, recordingId: recId, profileDir: profile, shotsDir: path.join(dir, 'shots'), launchExtra, headless: true, secrets: { default: 'x' } });
  assert(!rp2.ok && rp2.failedStepId === target.id, 'langkah gagal terdeteksi saat replay');
  db.updateStep(target.id, { selectors: keep });
  const rp3 = await replay({ db, recordingId: recId, profileDir: profile, shotsDir: path.join(dir, 'shots'), launchExtra, headless: true, secrets: { default: 'x' } });
  assert(rp3.ok, 'replay pulih setelah selector diperbaiki');

  const out = path.join(dir, 'manual.docx');
  const res = await exportDocx({ db, bookId, scope: { type: 'all' }, filePath: out, userName: 'Penguji' });
  assert(fs.statSync(out).size > 20000, `docx dibuat (${res.stats.images} gambar)`);
  const html = buildHtml({ db, bookId, scope: { type: 'all' }, userName: 'Penguji' });
  const htmlFile = path.join(dir, 'manual.html');
  fs.writeFileSync(htmlFile, html);
  const b = await chromium.launch({ ...launchExtra });
  const pg = await b.newPage();
  await pg.goto(pathToFileURL(htmlFile).href);
  await pg.pdf({ path: path.join(dir, 'manual.pdf'), format: 'A4', printBackground: true });
  await b.close();
  assert(fs.existsSync(path.join(dir, 'manual.pdf')), 'pdf dibuat dari HTML');

  // nomor halaman daftar isi (render dua kali)
  const p1 = buildPdfHtml({ db, bookId, scope: { type: 'all' }, userName: 'Penguji' });
  const { pages } = await findPages(fs.readFileSync(path.join(dir, 'manual.pdf')), p1.needles, 3);
  assert(Object.keys(pages).length === p1.needles.length && Object.values(pages).every((x) => x >= 3), 'halaman tiap judul ditemukan untuk daftar isi');
  assert(!p1.html.includes('class="wm"') && p1.headerTemplate.includes('Penguji'), 'tanda unduhan pindah ke header, tidak menimpa isi');

  // aturan mode aman & lewati replay
  assert(ditahan({ type: 'click', label: 'Simpan' }) && ditahan({ type: 'click', label: 'Delete' }) && ditahan({ type: 'click', label: 'link' }) && !ditahan({ type: 'click', label: 'New Request' }), 'tombol Simpan/Delete dan tombol tanpa nama ditahan, New Request ditekan');
  assert(!ditahan({ type: 'click', label: 'Simpan', danger: 0 }) && ditahan({ type: 'click', label: 'Lihat', danger: 1 }), 'tanda manual tombol berbahaya dihormati');
  assert(dilewati({ type: 'click', hidden: 1, skip_replay: 1 }) && !dilewati({ type: 'click', hidden: 1 }) && dilewati({ type: 'manual' }), 'langkah tersembunyi tetap jalan kecuali ditandai lewati');

  // hapus bisa diurungkan, urutan bisa diseret
  const ls = db.listSteps(recId).filter((s) => s.type !== 'section');
  db.deleteStep(ls[1].id, { soft: true });
  assert(!db.listSteps(recId).some((s) => s.id === ls[1].id), 'langkah terhapus hilang dari daftar');
  db.restoreStep(ls[1].id);
  assert(db.listSteps(recId).some((s) => s.id === ls[1].id) && fs.existsSync(ls[1].shot_path), 'urungkan hapus mengembalikan langkah dan gambarnya');
  db.moveStepBefore(ls[3].id, ls[0].id);
  assert(db.listSteps(recId)[0].id === ls[3].id, 'pindah langkah lewat seret');
  const mid = db.addManualStep(recId, ls[0].id, 'Unggah dokumen pendukung.');
  const after2 = db.listSteps(recId);
  assert(after2[after2.findIndex((s) => s.id === ls[0].id) + 1].id === mid, 'langkah manual masuk tepat setelah langkah terpilih');
  assert(db.searchSteps(bookId, 'dokumen pendukung').includes(part), 'pencarian menemukan isi langkah');

  // cadangan buku
  const bk = JSON.parse(JSON.stringify(backup.exportBook(db, bookId)));
  const nb = backup.importBook(db, bk, path.join(dir, 'shots'));
  const nPart = db.getTree(nb).find((n) => n.level === 3);
  const nSteps = db.listSteps(db.latestRecording(nPart.id).id);
  assert(nSteps.length === db.listSteps(recId).length && nSteps.filter((s) => s.shot_path).every((s) => fs.existsSync(s.shot_path)), 'cadangan buku bisa dipulihkan lengkap dengan gambar');
  db.saveNow();
  console.log('\nSEMUA TES LULUS. Output di', dir);
})().catch((e) => { console.error(e); process.exit(1); });
