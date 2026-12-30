// Tes regresi temuan review yang butuh aplikasi Electron asli (jendela, dialog, ekspor).
// Linux: xvfb-run -a node test/review-ui.test.js [nomor]   · butuh LANGKAH_CHROME_PATH
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('playwright');
const { server, langkah: L } = require('./bantuan');

const PNG = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'assets', 'juknisia-ikon.png')).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { if (!c) throw new Error(m); };
const tests = [];
const tes = (no, nama, fn) => tests.push({ no, nama, fn });

async function buka() {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'juknisia-ui-'));
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox', ...(process.env.CI ? ['--disable-gpu'] : []), `--user-data-dir=${ud}`], env: { ...process.env } });
  const win = await app.firstWindow();
  await win.click('#h-new');
  await win.fill('#n-title', 'Manual Book Modul HR');
  await win.fill('#wf [name=outline]', 'BAB I Menu HR Management\n1.1 Attendance\n1.1.1 Manual Adjustment');
  await win.click('#wf button[type=submit]');
  await win.waitForSelector('.tree .tr.l3');
  const proc = app.process();
  const h = {
    app, win, ud, proc,
    call: (ch, ...a) => win.evaluate(([c, x]) => window.langkah.call(c, ...x), [ch, a]),
    // menaruh rekaman jadi langsung di database aplikasi
    isi: (steps, ke = 0) => app.evaluate(({ app: ap }, { steps, png, ke }) => {
      const req = process.mainModule.require; const f = req('fs'); const p = req('path'); const db = req(p.join(ap.getAppPath(), 'src/main/db.js'));
      const node = db.getTree(db.listBooks()[0].id).filter((n) => n.level === 3)[ke];
      const rec = db.createRecording(node.id, 'http://127.0.0.1/');
      const d = p.join(ap.getPath('userData'), 'data', 'screenshots', 'uji' + rec); f.mkdirSync(d, { recursive: true });
      const ids = steps.map((s, i) => { let shot = ''; if (s.gambar) { shot = p.join(d, i + '.png'); f.writeFileSync(shot, Buffer.from(png, 'base64')); } const { gambar, ...x } = s; return db.addStep(rec, { ...x, shot_path: shot }); });
      db.finishRecording(rec);
      return { book: node.book_id, node: node.id, rec, ids };
    }, { steps, png: PNG, ke }),
    simpanKe: (file) => app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, file),
    segarkan: async () => { await win.reload(); await win.click('#h-open'); await win.waitForSelector('.tree .tr.l3'); await win.locator('.tree .tr.l3').first().click(); },
    // menutup jendela utama seperti pengguna; true kalau prosesnya benar-benar berakhir
    tutup: async () => {
      const selesai = new Promise((r) => (proc.exitCode !== null ? r(true) : proc.once('exit', () => r(true))));
      await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Juknisia' && w.isVisible()).close(), 50); }).catch(() => {});
      return Promise.race([selesai, sleep(9000).then(() => false)]);
    }
  };
  return h;
}
const denganApp = (fn) => async () => { const h = await buka(); try { await fn(h); } finally { if (h.proc.exitCode === null) h.proc.kill('SIGKILL'); } };
const BLUR = [{ x: 5, y: 5, w: 40, h: 30 }];

// ---------------------------------------------------------------- 2
tes(2, 'rekaman baru yang gagal bisa dicoba lagi atau dibuang, status Final isi lama tetap', denganApp(async (h) => {
  const s = await server({ '/': '<button id="a">Lihat</button>' });
  try {
    const lama = await h.isi([{ ...L.buka(s.url + '/'), gambar: 1 }]);
    await h.call('node:update', lama.node, { is_final: 1 });
    const baru = await h.isi([L.buka(s.url + '/'), L.klik('tidakada', 'Lihat', { danger: 0 })]);
    const cek = async () => { const n = (await h.call('tree:get', lama.book)).find((x) => x.id === lama.node); ok(n.status === 'final' && n.recording.id === lama.rec, `isi lama berubah: ${n.status}`); return n.pending; };
    await h.segarkan(); await h.win.click('#d-ptry');
    await h.win.waitForSelector('.modal', { timeout: 60000 }); await h.win.click('.modal button[type=submit]');
    ok((await cek()).id === baru.rec, 'rekaman baru harus masih ada');
    await h.win.waitForSelector('#d-pdrop');
    if (process.env.UI_OUT) await h.win.screenshot({ path: path.join(process.env.UI_OUT, 'r2-rekaman-baru.png') });
    await h.win.click('#d-pedit'); await h.win.waitForSelector('.ed'); ok(!(await h.win.locator('#e-final').count()), 'rekaman baru belum bisa ditandai final');
    await h.win.click('[data-nav=book]'); await h.win.click('#d-pdrop'); await h.win.click('.modal button[type=submit]');
    await h.win.waitForSelector('#d-pdrop', { state: 'detached' }); ok(!(await cek()), 'rekaman baru harus terbuang');
  } finally { await s.close(); }
}));

// ---------------------------------------------------------------- 3
tes(3, 'menutup jendela mengakhiri proses setelah blur dipasang', denganApp(async (h) => {
  const d = await h.isi([{ type: 'click', label: 'Lihat', redactions: BLUR, gambar: 1 }]);
  await h.simpanKe(path.join(h.ud, 'a.docx'));
  await h.call('export:run', { bookId: d.book, format: 'docx', scope: { type: 'all' }, watermark: false, toc: false });
  ok(await h.tutup(), 'proses masih hidup setelah jendela ditutup');
}));
tes(3, 'menutup jendela mengakhiri proses setelah ekspor PDF gagal', denganApp(async (h) => {
  const d = await h.isi([{ type: 'click', label: 'Lihat', gambar: 1 }]);
  await h.simpanKe(path.join(h.ud, 'a.pdf'));
  await h.app.evaluate(({ app }) => { app.on('web-contents-created', (_e, wc) => { wc.printToPDF = async () => { throw new Error('render rusak'); }; }); });
  const gagal = await h.call('export:run', { bookId: d.book, format: 'pdf', scope: { type: 'all' }, watermark: false, toc: true }).then(() => false, () => true);
  ok(gagal, 'ekspor seharusnya gagal');
  ok(await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length) === 1, 'jendela PDF tertinggal');
  ok(await h.tutup(), 'proses masih hidup setelah jendela ditutup');
}));

// ---------------------------------------------------------------- 13
tes(13, 'Perbarui semua berhenti setelah login gagal dan menampilkan ringkasan', denganApp(async (h) => {
  const s = await server({ '/login': { title: 'Login', html: '<form id="f"><input id="u"><input id="p" type="password"><button id="s">Masuk</button></form><script>f.onsubmit=(e)=>{e.preventDefault();hit("login")}</script>' } });
  try {
    const u = s.url + '/login';
    const langkah = [L.buka(u), L.isi('u', 'Username', 'staf', { url: u }), L.isi('p', 'Password', '', { masked: 1, url: u }), L.klik('s', 'Masuk', { url: u, danger: 0 })];
    const a = await h.isi(langkah);
    await h.call('tree:import', a.book, 'BAB II Lain\n2.1 Sub\n2.1.1 Kedua');
    await h.isi(langkah, 1);
    await h.segarkan();
    await h.win.click('[data-nav=export]'); await h.win.click('#u-go');
    await h.win.waitForSelector('.modal input[type=password]');
    ok(await h.win.locator('.modal input[type=password]').count() === 1, 'akun yang sama cukup ditanya sekali');
    ok(/staf/.test(await h.win.locator('.modal').innerText()), 'nama akun harus tampil');
    await h.win.fill('.modal input[type=password]', 'salah'); await h.win.click('.modal button[type=submit]');
    await h.win.waitForSelector('.modal.plan', { timeout: 60000 });
    const t = await h.win.locator('.modal.plan').innerText();
    ok(/login gagal/i.test(t) && /1 gagal, 1 tidak diputar/.test(t), 'ringkasan: ' + t);
    ok(s.hits.length === 1, `login dicoba ${s.hits.length} kali`);
  } finally { await s.close(); }
}));

// ---------------------------------------------------------------- 17
tes(17, 'langkah yang dihapus dibersihkan saat aplikasi ditutup', denganApp(async (h) => {
  const d = await h.isi([{ type: 'click', label: 'Lihat', gambar: 1 }, { type: 'click', label: 'Cari', gambar: 1 }]);
  const f = path.join(h.ud, 'data', 'screenshots', 'uji' + d.rec);
  await h.call('step:delete', d.ids[0]);
  ok(fs.readdirSync(f).length === 2, 'sebelum ditutup masih bisa diurungkan');
  ok(await h.tutup(), 'proses masih hidup');
  ok(fs.readdirSync(f).join() === '1.png', 'gambar langkah terhapus masih ada: ' + fs.readdirSync(f));
}));

// ---------------------------------------------------------------- 18
tes(18, 'tombol "Pakai gambar lama" menukar gambar dan memasang ulang blurnya', denganApp(async (h) => {
  const d = await h.isi([{ type: 'click', label: 'Lihat', gambar: 1, redactions: BLUR }]);
  const ganti = path.join(h.ud, 'pengganti.png'); fs.writeFileSync(ganti, Buffer.from(PNG, 'base64'));
  await h.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, ganti);
  const awal = (await h.call('steps:list', d.rec))[0].shot_path;
  await h.segarkan(); await h.win.click('#d-edit'); await h.win.waitForSelector('.ed');
  await h.win.click('#i-img'); await h.win.waitForSelector('#i-cmp'); await h.win.click('#i-cmp'); await h.win.click('#i-old');
  await h.win.waitForSelector('#i-blurok');
  const s = (await h.call('steps:list', d.rec))[0];
  ok(s.shot_path === awal, 'gambar lama harus dipakai lagi');
  ok(s.redactions.length === 1 && s.rendered_path && fs.existsSync(s.rendered_path) && s.blur_check === 1, 'gambar lama yang punya blur tidak boleh tampil tanpa blur');
  ok(s.prev_shot_path && fs.existsSync(s.prev_shot_path), 'gambar yang ditukar masih tersimpan');
}));

// ---------------------------------------------------------------- 21: proyek, sampah, format Word
const foto = (h, n) => (process.env.UI_OUT ? h.win.screenshot({ path: path.join(process.env.UI_OUT, n + '.png') }) : null);
tes(21, 'dua sampah terpisah: bagian di dalam proyek, proyek di dashboard', denganApp(async (h) => {
  const { win } = h; const d = await h.isi([{ type: 'click', label: 'Lihat', gambar: 1 }]); await h.segarkan();
  await win.locator('.tr.l3').first().hover(); await win.click('.tr.l3 [data-act=del]');
  await win.waitForSelector('.tr.l3', { state: 'detached' });
  await win.click('[data-nav=trash]'); await win.waitForSelector('.sb'); await foto(h, 'p1-sampah-proyek');
  ok(/1\.1\.1/.test(await win.locator('.sb').innerText()) && /30 hari lagi/.test(await win.locator('.sb').innerText()), 'bagian harus ada di sampah proyek');
  await win.click('[data-back]'); await win.waitForSelector('.sb', { state: 'detached' });
  await win.click('[data-nav=book]'); await win.waitForSelector('.tr.l3');
  await win.click('[data-nav=home]'); await win.click('.proyek [data-del]'); await win.waitForSelector('.proyek', { state: 'detached' });
  await win.click('[data-nav=trash]'); await win.waitForSelector('.sb'); await foto(h, 'p2-sampah-dashboard');
  ok(/Manual Book Modul HR/.test(await win.locator('.sb').innerText()), 'proyek harus ada di sampah dashboard');
  await win.click('[data-hari="10"]'); await win.waitForSelector('[data-hari="10"].on'); ok(/10 hari lagi/.test(await win.locator('.sb').innerText()), 'batas 10 hari dipakai');
  await win.click('[data-purge]'); await win.click('.modal button[type=submit]'); await win.waitForSelector('.sb', { state: 'detached' });
  ok(!fs.existsSync(path.join(h.ud, 'data', 'screenshots', 'uji' + d.rec, '0.png')), 'gambar harus ikut terhapus');
}));
tes(21, 'sampah yang lewat 30 hari dihapus saat aplikasi dibuka', async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'juknisia-ui-')); const db = require('../src/main/db');
  await db.init(path.join(ud, 'data')); const a = db.createBook('Lama'); const b = db.createBook('Baru saja'); const c = db.createBook('Aktif');
  db.trashBook(a); db.trashBook(b); db.run("UPDATE books SET deleted_at = datetime('now','localtime','-31 days') WHERE id = ?", [a]); db.saveNow();
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox', ...(process.env.CI ? ['--disable-gpu'] : []), `--user-data-dir=${ud}`], env: { ...process.env } });
  try { const win = await app.firstWindow(); await win.waitForSelector('.proyek'); const t = await win.evaluate(() => window.langkah.call('trash:list', null)); ok(t.length === 1 && t[0].id === b, 'isi sampah: ' + JSON.stringify(t.map((x) => x.title))); ok((await win.evaluate(() => window.langkah.call('books:list'))).map((x) => x.id).join() === String(c), 'proyek aktif tidak tersentuh'); }
  finally { app.process().kill('SIGKILL'); }
});
tes(21, 'format dari file Word: seret file, ganti lewat pop-up, dipakai saat ekspor', denganApp(async (h) => {
  const { win } = h; const { templat } = require('./templat-word'); const { bacaZip } = require('../src/main/zip');
  const isi = await templat(); const f1 = path.join(h.ud, 'Template perusahaan.docx'); fs.writeFileSync(f1, isi); const f2 = path.join(h.ud, 'Template kedua.docx'); fs.writeFileSync(f2, isi);
  const pilih = (f) => h.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: !f, filePaths: f ? [f] : [] }); }, f);
  await win.click('[data-nav=home]'); await win.click('#h-new'); await win.fill('#n-title', 'Modul Finance'); await win.fill('#n-url', '192.168.1.5/erp');
  await win.click('[data-src=word]'); await win.waitForSelector('#f-drop'); await foto(h, 'p3-pilih-file');
  await win.evaluate((b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([u], 'Template perusahaan.docx')); document.querySelector('#f-drop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); }, isi.toString('base64'));
  await win.waitForSelector('.fwd'); ok(/Template perusahaan/.test(await win.locator('.fwd').innerText()), 'nama file tampil'); ok(await win.inputValue('#n-title') === 'Modul Finance', 'isian tidak hilang'); await foto(h, 'p4-format-dipakai');
  await win.click('#f-ganti'); ok(await win.locator('#w-ok').isDisabled(), 'tombol pakai belum aktif'); await foto(h, 'p5-popup');
  await pilih(f2); await win.click('#w-pick'); await win.waitForSelector('#w-ok:not([disabled])'); await win.click('#w-ok');
  ok(/Template kedua/.test(await win.locator('.fwd').innerText()), 'template diganti');
  await win.click('[data-fopt=caption]'); await win.click('#wf button[type=submit]'); await win.waitForSelector('.perhatian'); await foto(h, 'p6-proyek-kosong');
  const b = (await h.call('books:list')).find((x) => x.title === 'Modul Finance'); ok(b.app_url === 'http://192.168.1.5/erp', 'alamat dilengkapi http://: ' + b.app_url);
  await h.call('tree:import', b.id, 'BAB I Uji\n1.1 Sub\n1.1.1 Bagian'); const out = path.join(h.ud, 'f.docx'); await h.simpanKe(out);
  await h.call('export:run', { bookId: b.id, format: 'docx', scope: { type: 'all' }, watermark: true, toc: true });
  const z = bacaZip(fs.readFileSync(out)); ok(Object.keys(z).some((k) => /tpl_header/.test(k)) && /1\. Uji/.test(z['word/document.xml'].toString().replace(/<[^>]+>/g, '')), 'ekspor memakai template');
  const pdf = path.join(h.ud, 'f.pdf'); await h.simpanKe(pdf); await h.call('export:run', { bookId: b.id, format: 'pdf', scope: { type: 'all' }, watermark: true, toc: true }); ok(fs.statSync(pdf).size > 5000, 'PDF jadi'); if (process.env.UI_OUT) fs.copyFileSync(pdf, path.join(process.env.UI_OUT, 'format.pdf'));
  await win.click('[data-nav=settings]'); await win.waitForSelector('#pf-card .fwd'); ok(!(await win.locator('[data-fopt=caption].on').count()), 'saklar tersimpan'); await foto(h, 'p7-pengaturan-proyek');
  await win.click('[data-src=juknisia]'); await win.click('#s-save'); ok(/Lepas template Word/.test(await win.locator('.modal').innerText()), 'harus tanya sebelum template dilepas'); await win.click('.modal button[type=submit]'); await win.waitForFunction(() => /Pengaturan disimpan/.test(document.querySelector('#toast').textContent)); ok(await h.call('format:get', b.id) === null, 'kembali ke format Juknisia');
}));
tes(22, 'daftar bab: diketik santai, atau diambil dari file lalu masih bisa diubah', denganApp(async (h) => {
  const { win } = h; await win.click('[data-nav=home]'); await win.click('#h-new'); await win.fill('#n-title', 'Uji daftar');
  await win.fill('#db-teks', 'bab1 pendahuluan\nlatar belakang'); ok(/BAB I\s*pendahuluan\s*1\.1\s*latar belakang/.test(await win.locator('.hasil ul').innerText()), 'pratinjau langsung tampil'); await foto(h, 'q1-ketik');
  await win.click('[data-cara=file]'); await win.waitForSelector('#db-drop'); await foto(h, 'q2-import');
  const f = path.join(h.ud, 'Daftar.docx'); fs.writeFileSync(f, await require('./templat-word').templat());
  await h.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
  await win.click('#db-pick'); await win.waitForSelector('#db-teks'); ok(await win.inputValue('#db-teks') === 'BAB I Pendahuluan', 'isi: ' + await win.inputValue('#db-teks')); ok(await win.inputValue('#n-title') === 'Uji daftar', 'nama proyek tidak hilang');
  await win.click('#toast-act'); ok(/latar belakang/.test(await win.inputValue('#db-teks')), 'ketikan lama bisa dikembalikan');
  await win.click('[data-cara=file]');
  await win.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['Menu HR\n  Attendance\n    Data'], 'bab.txt')); document.querySelector('#db-drop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); });
  await win.waitForSelector('#db-teks'); await win.locator('#db-teks').press('Control+End'); await win.keyboard.type('\n    Sick Leave'); await foto(h, 'q3-dari-file');
  await win.click('#wf button[type=submit]'); await win.waitForSelector('.tr.l3'); ok((await win.locator('.tr.l3 .t').allInnerTexts()).join() === '1.1.1 Data,1.1.2 Sick Leave', 'kerangka jadi: ' + await win.locator('.tr.l3 .t').allInnerTexts());
  await win.click('#b-import'); await win.fill('#db-teks', 'Bab 2 Payroll'); ok(/BAB II/.test(await win.locator('.hasil').innerText()), 'nomor melanjutkan bab yang ada'); await foto(h, 'q4-impor'); await win.click('#ik-ok'); await win.waitForFunction(() => /BAB II Payroll/.test(document.querySelector('#tree').innerText));
}));
tes(23, 'ukuran tampilan menyesuaikan layar, bisa diatur, dan tidak mengubah hasil ekspor', denganApp(async (h) => {
  const { win } = h; const atur = (w, t) => h.app.evaluate(({ BrowserWindow }, [w, t]) => { const x = BrowserWindow.getAllWindows().find((y) => y.isVisible()); x.setMinimumSize(400, 300); x.setContentSize(w, t); }, [w, t]);
  const persen = () => h.app.evaluate(({ BrowserWindow }) => Math.round(BrowserWindow.getAllWindows().find((y) => y.isVisible()).webContents.getZoomFactor() * 100));
  const tunggu = async (n) => { for (let i = 0; i < 40; i++) { if (await persen() === n) return; await win.waitForTimeout(100); } throw new Error(`ukuran ${await persen()}%, seharusnya ${n}%`); };
  await atur(1920, 1040); await tunggu(110); await atur(2560, 1500); await tunggu(130); await atur(1280, 735); await tunggu(90); await win.waitForTimeout(400);
  ok(await win.evaluate(() => window.innerWidth) >= 1400, 'ruang tampilan bertambah'); await win.click('[data-nav=home]'); await foto(h, 'z1-dashboard'); await win.click('#h-new'); await win.waitForSelector('#wf'); await foto(h, 'z2-proyek-baru');
  const d = await h.isi([{ type: 'click', label: 'Lihat', gambar: 1 }]); const id = (await h.call('books:list'))[0].id;
  const sampul = async (n) => { const f = path.join(h.ud, n); await h.simpanKe(f); await h.call('export:run', { bookId: id, format: 'docx', scope: { type: 'all' }, watermark: true, toc: true }); const z = require('../src/main/zip').bacaZip(fs.readFileSync(f)); return Math.max(...Object.keys(z).filter((k) => /media\/.*png$/.test(k)).map((k) => z[k].readUInt32BE(16))); };
  const kecil = await sampul('a.docx'); await h.call('ui:zoom', '100'); await tunggu(100); ok(kecil === await sampul('b.docx') && kecil > 1000, 'lebar sampul berubah: ' + kecil);
  await win.keyboard.press('Control+-'); await tunggu(90); await win.keyboard.press('Control+-'); await tunggu(85); await win.keyboard.press('Control+0'); await tunggu(90);
  ok((await h.call('settings:get')).zoom === 'auto', 'kembali otomatis');
  // title bar: petunjuk lokasi bisa diklik
  const jejak = () => win.locator('#jejak').innerText().then((t) => t.replace(/\s+/g, ' ').trim());
  ok(await jejak() === 'Proyek / Proyek baru', 'jejak: ' + await jejak()); await win.click('#jejak [data-ke=home]'); await win.waitForSelector('.proyek');
  await win.click('.proyek h3'); await win.waitForSelector('.tree'); await win.click('[data-nav=export]'); await win.waitForSelector('#x-go'); ok(/^Proyek \/ Manual Book Modul HR \/ Ekspor$/.test(await jejak()), 'jejak: ' + await jejak()); await foto(h, 'z3-bar');
  await win.click('#jejak [data-ke=book]'); await win.waitForSelector('.tree'); ok(d.rec, 'rekaman uji ada');
}));
tes(21, 'ekspor dikunci sampai posisi blur dicek, dan tombolnya langsung membuka langkah itu', denganApp(async (h) => {
  const { win } = h; await h.isi([{ type: 'click', label: 'Lihat', gambar: 1 }, { type: 'click', label: 'Cari', gambar: 1, redactions: BLUR, blur_check: 1 }]); await h.segarkan(); await foto(h, 'p8-buku');
  await win.click('[data-nav=export]'); await win.waitForSelector('#x-cek'); ok(await win.locator('#x-go').isDisabled(), 'ekspor harus dikunci'); await foto(h, 'p9-ekspor');
  await win.click('#x-cek'); await win.waitForSelector('#i-blurok'); await foto(h, 'p10-editor'); await win.click('[data-tab=replay]'); await win.waitForSelector('#i-run'); await win.click('[data-tab=dok]'); await win.waitForSelector('.sheet'); await foto(h, 'p11-dokumen');
  await win.click('#i-blurok'); await win.waitForSelector('#i-blurok', { state: 'detached' }); await win.click('[data-nav=book]'); await win.waitForSelector('.tree'); await win.click('[data-nav=export]'); await win.waitForSelector('#x-go:not([disabled])');
}));

// ---------------------------------------------------------------- 25
tes(25, 'sub bab bisa dipilih dan direkam langsung dari kerangka', denganApp(async (h) => {
  const { win } = h; const s = await server({ '/': '<button id="a">Lihat</button>' });
  try {
    const l2 = win.locator('.tr.l2').first();
    await l2.locator('.t').click(); await win.waitForSelector('.tr.l2.sel'); ok(/Rekam sub bab ini/.test(await win.locator('#d-rec').innerText()), 'tombol rekam di panel');
    await l2.locator('[data-rek]').click(); await win.fill('.modal input[name=url]', s.url + '/'); await win.click('.modal button[type=submit]');
    await win.waitForFunction(() => /Buka halaman/.test(document.body.innerText), null, { timeout: 30000 });
    await sleep(1500); await win.click('#r-stop'); await win.waitForSelector('.ed', { timeout: 60000 });
    ok(/1\.1 Attendance/.test(await win.locator('.ed-head h1').innerText()), 'editor sub bab'); await foto(h, 'p20-editor-sub');
    await win.click('[data-nav=book]'); await win.waitForSelector('.tree');
    ok(/1 langkah/.test(await win.locator('.tr.l2').first().innerText()) && await win.locator('.tr.l3 [data-rek]').count() === 1, 'status di kerangka'); await foto(h, 'p21-buku-sub');
  } finally { await s.close(); }
}));

// ---------------------------------------------------------------- 26
tes(26, 'pengaturan tidak hilang diam-diam: satu tombol simpan, tanya sebelum pindah, isian dicek', denganApp(async (h) => {
  const { win } = h; const { templat } = require('./templat-word'); const id = (await h.call('books:list'))[0].id;
  const s = await server({ '/api/tags': '{}' });
  const buku = async () => (await h.call('books:list')).find((x) => x.id === id); const set = () => h.call('settings:get');
  const modal = () => win.locator('.modal').innerText(); const toast = (t) => win.waitForFunction((t) => document.querySelector('#toast').textContent.includes(t), t);
  try {
    await win.click('[data-nav=settings]'); await win.waitForSelector('#s-bar'); ok(await win.locator('#s-save').isDisabled(), 'tombol simpan mati kalau belum ada perubahan');
    // 1: pindah menu tanpa simpan
    await win.fill('#s-name', 'Andi'); await win.waitForSelector('#s-bar.ada'); await foto(h, 'r1-belum-disimpan');
    await win.click('[data-nav=book]'); ok(/belum disimpan/.test(await modal()), 'harus tanya'); await foto(h, 'r2-tanya'); await win.click('#g-batal'); ok(await win.inputValue('#s-name') === 'Andi', 'isian tetap ada');
    // 2 dan 3: satu tombol menyimpan kartu proyek dan kartu bawah
    await win.fill('#pf-url', '192.168.1.5/erp'); await win.locator('[data-sw=mask_patterns]').click(); await win.click('#s-save'); await toast('Pengaturan disimpan');
    ok((await buku()).app_url === 'http://192.168.1.5/erp' && (await set()).user_name === 'Andi' && (await set()).mask_patterns === '0', 'semua kartu tersimpan');
    ok(await win.inputValue('#pf-url') === 'http://192.168.1.5/erp' && await win.locator('#s-save').isDisabled(), 'tampilan sesudah simpan');
    // simpan / jangan simpan dari pertanyaan
    await win.fill('#s-name', 'Lain'); await win.click('[data-nav=book]'); await win.click('#g-buang'); await win.waitForSelector('.tree'); ok((await set()).user_name === 'Andi', 'dibuang');
    await win.click('[data-nav=settings]'); await win.fill('#s-name', 'Baru'); await win.click('#logo'); await win.click('#g-simpan'); await win.waitForSelector('.proyek'); ok((await set()).user_name === 'Baru', 'disimpan lalu pindah');
    await win.locator('.proyek').first().click(); await win.waitForSelector('.tree'); await win.click('[data-nav=settings]'); await win.waitForSelector('#s-bar');
    // 5: Word tanpa file ditolak, tidak ada yang tersimpan
    await win.click('[data-src=word]'); await win.fill('#s-name', 'Setengah'); await win.click('#s-save'); await toast('File Word belum dipilih'); ok((await set()).user_name === 'Baru', 'tidak boleh tersimpan sebagian'); await win.click('#s-batal'); await win.waitForSelector('#s-bar:not(.ada)');
    // 6: cek koneksi tidak menyimpan
    await win.locator('[data-sw=safe_replay]').click(); await win.fill('#s-url', s.url); await win.click('#s-check'); await win.waitForFunction(() => /belum disimpan/.test(document.querySelector('#s-ai').textContent)); ok((await set()).safe_replay === '1' && (await set()).ollama_url !== s.url, 'cek koneksi ikut menyimpan');
    // 7: alamat ngawur
    for (const x of ['asdf', 'ftp://127.0.0.1', 'http://a b', 'http://999.1.1.1']) { await win.fill('#s-url', x); await win.click('#s-save'); await toast('Alamat Ollama tidak dikenali'); await win.evaluate(() => { document.querySelector('#toast').textContent = ''; }); }
    for (const [x, y] of [['127.0.0.1:11434/', 'http://127.0.0.1:11434'], ['server:11434', 'http://server:11434'], ['', 'http://127.0.0.1:11434']]) { await win.fill('#s-url', x); await win.fill('#s-name', 'N' + y + x); await win.click('#s-save'); await toast('Pengaturan disimpan'); ok((await set()).ollama_url === y, `${x} jadi ${(await set()).ollama_url}`); await win.evaluate(() => { document.querySelector('#toast').textContent = ''; }); }
    // 4: melepas template Word, 8: salin dari proyek
    const f = path.join(h.ud, 'Template perusahaan.docx'); fs.writeFileSync(f, await templat()); await h.app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
    await win.click('[data-src=word]'); await win.click('#f-pick'); await win.waitForSelector('.fwd'); await win.click('#s-save'); await toast('Pengaturan disimpan');
    await win.click('[data-src=juknisia]'); await win.click('#s-save'); await win.click('.modal [data-x]'); ok(await h.call('format:get', id), 'batal = template tetap ada'); await win.click('#s-batal'); await win.waitForSelector('.fwd');
    const b2 = await h.call('books:create', 'Proyek kedua', '', ''); await win.click('#logo'); await win.locator('.proyek', { hasText: 'Proyek kedua' }).click(); await win.waitForSelector('.kerangka'); await win.click('[data-nav=settings]'); await win.click('[data-src=salin]');
    await win.waitForSelector('.contoh .ket'); ok(/Contoh dengan format Manual Book Modul HR/.test(await win.locator('.contoh').innerText()) && /disalin sekali/.test(await win.locator('#pf-card').innerText()), 'contoh format salinan'); await foto(h, 'r3-salin');
    await win.click('#s-save'); await toast('Pengaturan disimpan'); ok((await h.call('format:get', typeof b2 === 'object' ? b2.id : b2)).name === 'Template perusahaan.docx', 'format tersalin');
    // menutup jendela
    await win.fill('#s-name', 'Tutup'); ok(!(await h.tutup()), 'jendela harus menunggu jawaban'); ok(/belum disimpan/.test(await modal()), 'tanya sebelum ditutup');
    const habis = new Promise((ya) => h.proc.once('exit', () => ya(true))); await win.click('#g-simpan').catch(() => {}); ok(await Promise.race([habis, sleep(9000).then(() => false)]), 'jendela tertutup setelah dijawab');
  } finally { await s.close(); }
}));

// ---------------------------------------------------------------- pelaksana
(async () => {
  const only = process.argv[2] ? +process.argv[2] : 0;
  let gagal = 0;
  for (const t of tests) {
    if (only && t.no !== only) continue;
    try { await t.fn(); console.log(`  ✓ #${t.no} ${t.nama}`); }
    catch (e) { gagal++; console.log(`  ✗ #${t.no} ${t.nama}\n      ${String(e.message).split('\n').slice(0, 3).join(' ')}`); }
  }
  console.log(gagal ? `\n${gagal} TES GAGAL` : '\nSEMUA TES REVIEW UI LULUS');
  process.exit(gagal ? 1 : 0);
})();
