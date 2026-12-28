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
  await win.waitForSelector('#wf');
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
    segarkan: async () => { await win.reload(); await win.waitForSelector('.tree .tr.l3'); await win.locator('.tree .tr.l3').first().click(); },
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
