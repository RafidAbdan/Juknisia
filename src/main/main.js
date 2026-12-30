// Proses utama Electron: membuka jendela, menyediakan API (IPC) untuk tampilan,
// dan mengatur alur rekam → replay → tulis langkah → ekspor.
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const db = require('./db');
const { Recorder } = require('./recorder');
const { replay } = require('./replayer');
const { writeSteps, improveStep, checkOllama } = require('./writer');
const { exportDocx } = require('./export-docx');
const { buildDocModel, imageInfo } = require('./docmodel');
const { buildHtml, buildPdfHtml } = require('./export-html');
const { findPages } = require('./pdf-pages');
const backup = require('./backup');
const formats = require('./formats');
const { bacaFormat, bacaJudul } = require('./format-word');
const Kerangka = require('../shared/kerangka');
const Aturan = require('../shared/aturan');
const { renderCoverPdf, renderCoverPng } = require('./cover');
const { renderBlurFile, closeBlurWindow } = require('./blur');
const { PDFDocument } = require('pdf-lib');

// Catatan error ke file log-app.txt di folder aplikasi, supaya kalau aplikasi tertutup sendiri penyebabnya kelihatan.
const LOG = path.join(__dirname, '..', '..', 'log-app.txt');
function logErr(where, e) {
  const msg = `[${new Date().toISOString()}] ${where}: ${(e && e.stack) || e}\n`;
  try { fs.appendFileSync(LOG, msg); } catch (_) {}
}
process.on('uncaughtException', (e) => { logErr('uncaughtException', e); try { dialog.showErrorBox('Juknisia mengalami error', String((e && e.message) || e)); } catch (_) {} });
process.on('unhandledRejection', (e) => logErr('unhandledRejection', e));
try { fs.writeFileSync(LOG, `[${new Date().toISOString()}] mulai, electron ${process.versions.electron}, ${process.platform}\n`); } catch (_) {}

let win = null;
let recorder = null;
let busy = false;

// ID aplikasi sendiri supaya Windows memakai ikon Juknisia di taskbar (bukan ikon Electron)
const AUMID = 'id.cnplus.juknisia';
if (process.platform === 'win32') app.setAppUserModelId(AUMID);

// Windows: supaya ikon tetap benar saat jendela di-pin ke taskbar, jendela diberi tahu ikon dan
// perintah buka ulangnya, lalu shortcut Desktop & Start Menu dibuat dengan ID aplikasi yang sama.
function setupWindowsTaskbar(w) {
  if (process.platform !== 'win32') return;
  const root = app.getAppPath();
  const ico = path.join(root, 'src', 'renderer', 'assets', 'juknisia-app.ico');
  const cmd = `"${process.execPath}" "${root}"`;
  try { w.setAppDetails({ appId: AUMID, appIconPath: ico, appIconIndex: 0, relaunchCommand: cmd, relaunchDisplayName: 'Juknisia' }); } catch (e) { logErr('setAppDetails', e); }
  const opts = { target: process.execPath, args: `"${root}"`, cwd: root, icon: ico, iconIndex: 0, appUserModelId: AUMID, description: 'Juknisia - pembuat manual book otomatis' };
  const places = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Juknisia.lnk'), path.join(app.getPath('desktop'), 'Juknisia.lnk')];
  for (const lnk of places) {
    try {
      let same = false;
      if (fs.existsSync(lnk)) { try { const cur = shell.readShortcutLink(lnk); same = cur.target === opts.target && cur.appUserModelId === AUMID && cur.icon === ico; } catch (_) {} }
      if (!same) shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'replace' : 'create', opts);
    } catch (e) { logErr('shortcut ' + lnk, e); }
  }
}

// Aplikasi ini dulu bernama "Langkah". Data lama (buku, rekaman, screenshot, login browser)
// dipindahkan sekali ke folder Juknisia supaya tidak hilang setelah ganti nama.
let migratedFrom = '';
(function migrateOldData() {
  try {
    const appData = app.getPath('appData');
    const oldData = path.join(appData, 'langkah', 'data');
    const newRoot = path.join(appData, 'Juknisia');
    const newData = path.join(newRoot, 'data');
    if (fs.existsSync(oldData) && !fs.existsSync(newData)) {
      fs.mkdirSync(newRoot, { recursive: true });
      try { fs.renameSync(oldData, newData); migratedFrom = oldData; }
      catch (e) { app.setPath('userData', path.join(appData, 'langkah')); logErr('migrasi (pakai folder lama)', e); }
    }
  } catch (e) { logErr('migrasi', e); }
})();

const DATA = () => path.join(app.getPath('userData'), 'data');
const FMT = () => formats(DATA());
const PROFILE = () => path.join(DATA(), 'browser-profile-' + browserInfo().mode);
const SHOTS = () => path.join(DATA(), 'screenshots');

protocol.registerSchemesAsPrivileged([
  { scheme: 'lk', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

// Pakai Chromium bawaan Playwright kalau sudah di-install. Kalau belum, pakai Microsoft Edge
// yang sudah ada di Windows, jadi aplikasi tetap bisa dipakai.
// Cari lokasi Google Chrome yang terpasang (Windows / macOS / Linux)
function findChrome() {
  const env = process.env;
  const list = process.platform === 'win32'
    ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((b) => path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];
  return list.find((p) => { try { return fs.existsSync(p); } catch (_) { return false; } }) || '';
}

// Pilih browser rekaman/replay sesuai Pengaturan (default Chrome), dengan cadangan otomatis.
function browserInfo() {
  const extraArgs = process.env.LANGKAH_DEBUG_PORT ? { args: [`--remote-debugging-port=${process.env.LANGKAH_DEBUG_PORT}`] } : {};
  if (process.env.LANGKAH_CHROME_PATH) return { mode: 'custom', launchExtra: { executablePath: process.env.LANGKAH_CHROME_PATH, ...extraArgs }, label: 'Browser kustom' };
  let bundled = '';
  try { bundled = chromium.executablePath(); } catch (_) {}
  const opts = {
    chrome: findChrome() ? { mode: 'chrome', launchExtra: { channel: 'chrome' }, label: 'Google Chrome' } : null,
    chromium: bundled && fs.existsSync(bundled) ? { mode: 'chromium', launchExtra: {}, label: 'Chromium (Playwright)' } : null,
    msedge: process.platform === 'win32' ? { mode: 'msedge', launchExtra: { channel: 'msedge' }, label: 'Microsoft Edge' } : null
  };
  let want = 'chrome';
  try { want = (db.getSettings().browser || 'chrome'); } catch (_) {}
  const pick = opts[want] || opts.chrome || opts.chromium || opts.msedge || { mode: 'chromium', launchExtra: {}, label: 'Chromium (Playwright)' };
  return { ...pick, available: Object.keys(opts).filter((k) => opts[k]) };
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Ukuran tampilan. Desainnya dibuat untuk ruang 1440 x 900. Di layar luas (misalnya 16 inci berskala 100%)
// tampilan otomatis dibesarkan supaya tulisannya tidak kekecilan. Di layar sempit hanya dikecilkan sedikit,
// sisanya tata letak yang menyesuaikan (@media di styles.css). Pengguna bisa memilih ukuran sendiri.
// Jendela cetak dan blur memakai sesi "cetak" yang terpisah, jadi hasil ekspor tidak ikut mengecil.
const UKURAN = [70, 75, 80, 85, 90, 100, 110, 125, 140];
function ukuranOtomatis() {
  const { width, height } = win.getContentBounds();
  return Math.round(Math.min(1.3, Math.max(0.9, Math.min(width / 1440, height / (900 + TINGGI_BAR)))) * 100);
}
const TINGGI_BAR = 44;   // sama dengan .tb-app di styles.css
const BAR = (zoom) => ({ color: '#FFFFFF', symbolColor: '#344054', height: Math.round(TINGGI_BAR * zoom) - 1 });
function terapkanUkuran() {
  if (!win || win.isDestroyed()) return 100;
  const pilih = +db.getSettings().zoom;
  const persen = UKURAN.includes(pilih) ? pilih : ukuranOtomatis();
  win.webContents.setZoomFactor(persen / 100);
  // tinggi tombol jendela mengikuti tinggi bar yang ikut membesar/mengecil
  if (process.platform !== 'darwin') win.setTitleBarOverlay(BAR(persen / 100));
  return persen;
}
function ubahUkuran(arah) {
  const kini = Math.round(win.webContents.getZoomFactor() * 100);
  const baru = arah === 0 ? 'auto' : arah > 0 ? UKURAN.find((u) => u > kini) : [...UKURAN].reverse().find((u) => u < kini);
  if (!baru) return null;
  const settings = db.setSettings({ zoom: String(baru) });
  return { settings, persen: terapkanUkuran() };
}

function createWindow() {
  win = new BrowserWindow({
    icon: path.join(__dirname, '..', 'renderer', 'assets', process.platform === 'win32' ? 'juknisia-app.ico' : 'juknisia-ikon.png'),
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Juknisia',
    // title bar digambar aplikasi (src/renderer/index.html), tombol jendela tetap milik sistem
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: BAR(1) }),
    backgroundColor: '#F6F7F9',
    show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.on('closed', shutdown);
  win.removeMenu();
  setupWindowsTaskbar(win);
  // Selalu tampil di depan, walau dijalankan dari jendela CMD yang ter-minimize
  const bringFront = () => { if (!win || win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
  win.once('ready-to-show', bringFront);
  win.webContents.once('did-finish-load', () => setTimeout(bringFront, 300));
  win.webContents.on('did-finish-load', terapkanUkuran);
  win.on('resize', terapkanUkuran);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// Kalau aplikasi dibuka dua kali, cukup munculkan jendela yang sudah ada
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.on('render-process-gone', (_e, _w, d) => logErr('render-process-gone', JSON.stringify(d)));
app.on('child-process-gone', (_e, d) => logErr('child-process-gone', JSON.stringify(d)));

app.whenReady().then(async () => {
  try { await startApp(); } catch (e) { logErr('startApp', e); dialog.showErrorBox('Juknisia gagal dibuka', String(e.stack || e)); app.quit(); }
});

async function startApp() {
  await db.init(DATA());
  if (migratedFrom) { try { const n = db.rewritePaths(migratedFrom, DATA()); logErr('info', `data dipindah dari ${migratedFrom}, ${n} path diperbarui`); } catch (e) { logErr('rewritePaths', e); } }
  try { const n = db.resetStuck(); if (n) logErr('info', n + ' rekaman dengan status nyangkut dibereskan'); } catch (e) { logErr('resetStuck', e); }
  try { db.purgeDeletedSteps(); } catch (e) { logErr('purgeDeletedSteps', e); }
  try { const n = buangSampahLama(); if (n) logErr('info', n + ' isi sampah yang lewat batas hari dihapus permanen'); } catch (e) { logErr('sampah', e); }
  fs.mkdirSync(SHOTS(), { recursive: true });
  // profil replay sementara yang tertinggal kalau aplikasi dimatikan paksa (bisa berisi sesi login)
  for (const f of fs.readdirSync(DATA())) if (/-replay-\d+$/.test(f)) { try { fs.rmSync(path.join(DATA(), f), { recursive: true, force: true }); } catch (_) {} }
  protocol.handle('lk', async (req) => {
    const u = new URL(req.url);
    const p = decodeURIComponent(u.searchParams.get('p') || '');
    const resolved = path.resolve(p);
    if (!resolved.startsWith(path.resolve(DATA())) || !fs.existsSync(resolved)) return new Response('not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(resolved).href);
    const headers = new Headers(res.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'no-cache');
    return new Response(res.body, { status: res.status, headers });
  });
  createWindow();
  logErr('info', 'jendela dibuat, data di ' + DATA() + ', browser ' + browserInfo().label);
}

// Jendela utama ditutup = aplikasi selesai, walau masih ada jendela tersembunyi (blur, PDF, sampul).
// Kalau pembersihan macet, proses tetap diakhiri supaya aplikasi bisa dibuka lagi.
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  const paksa = setTimeout(() => { try { db.saveNow(); } catch (_) {} app.exit(0); }, 5000);
  try {
    if (job) { job.cancelled = true; try { job.abort.abort(); } catch (_) {} if (job.ctx) await job.ctx.close().catch(() => {}); }
    if (recorder && recorder.active) await recorder.stop().catch(() => {});
    closeBlurWindow();
    for (const w of BrowserWindow.getAllWindows()) w.destroy();
    db.purgeDeletedSteps();   // hapus sementara berakhir di sini, gambarnya ikut dibuang
    db.saveNow();
  } catch (e) { logErr('shutdown', e); }
  clearTimeout(paksa);
  app.exit(0);
}
app.on('window-all-closed', shutdown);

const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; }
  catch (err) { console.error(ch, err); return { ok: false, error: err && err.message ? err.message : String(err) }; }
});

// ---------- umum ----------
handle('app:info', () => ({
  browser: browserInfo(),
  platform: process.platform, dataDir: DATA(),
  demoUrl: pathToFileURL(path.join(__dirname, '..', '..', 'demo', 'sinersia', 'login.html')).href,
  version: app.getVersion()
}));
handle('settings:get', () => db.getSettings());
handle('settings:set', (obj) => db.setSettings(obj));
handle('ui:zoomStep', (arah) => ubahUkuran(arah));
handle('ui:zoom', (zoom) => { const settings = db.setSettings({ zoom: String(zoom) }); return { settings, persen: terapkanUkuran() }; });
// alamat dan model yang sedang diketik di Pengaturan bisa dicek tanpa menyimpannya dulu
handle('ai:check', (coba = {}) => { const s = db.getSettings(); return checkOllama({ ...s, ollama_url: coba.ollama_url || s.ollama_url, ollama_model: coba.ollama_model || s.ollama_model }); });
handle('shell:open', (p) => shell.openPath(p));
handle('shell:show', (p) => shell.showItemInFolder(p));

// ---------- buku & kerangka ----------
handle('books:list', () => db.listBooks());
handle('books:dash', () => db.bookSummaries());
handle('books:open', (id) => db.openBook(id));
handle('books:create', (title, subtitle, appUrl) => {
  const id = db.createBook(title, subtitle, appUrl);
  return db.listBooks().find((b) => b.id === id);
});
handle('books:update', (id, { title, subtitle, app_url }) => db.updateBook(id, { title, subtitle, app_url }));

// ---------- sampah: proyek di dashboard, bab/sub bab di dalam proyek ----------
const hapusProyek = (id) => FMT().hapus(db.purgeBook(id));
function buangSampahLama() {
  const t = db.overdueTrash();
  t.books.forEach(hapusProyek);
  t.nodes.forEach((id) => db.purgeNode(id));
  return t.books.length + t.nodes.length;
}
handle('books:delete', (id) => db.trashBook(id));
handle('node:delete', (id) => db.trashNode(id));
handle('trash:list', (bookId) => (bookId ? db.listTrashNodes(bookId) : db.listTrashBooks()));
handle('trash:restore', (bookId, id) => (bookId ? db.restoreNode(id) : db.restoreBook(id)));
handle('trash:purge', (bookId, id) => { if (bookId) db.purgeNode(id); else hapusProyek(id); });
handle('trash:empty', (bookId) => { if (bookId) db.listTrashNodes(bookId).forEach((n) => db.purgeNode(n.id)); else db.listTrashBooks().forEach((b) => hapusProyek(b.id)); });
handle('trash:overdue', (hari) => { const t = db.overdueTrash(hari); return t.books.length + t.nodes.length; });

// ---------- format dokumen dari file Word ----------
const bacaWord = (nama, isi) => {
  if (!/\.(docx|dotx|docm|dotm)$/i.test(nama)) throw new Error('Pakai file Word .docx. Kalau filenya .doc, buka di Word lalu Save As .docx.');
  if (isi.length > 50 * 1024 * 1024) throw new Error('File Word ini lebih dari 50 MB. Pakai template yang lebih kecil.');
  return bacaFormat(isi, path.basename(nama));
};
handle('format:read', (nama, isi) => bacaWord(nama, Buffer.from(isi)));
handle('format:pick', async () => {
  const pick = await dialog.showOpenDialog(win, { title: 'Pilih template Word', properties: ['openFile'], filters: [{ name: 'Word', extensions: ['docx', 'dotx', 'docm', 'dotm'] }] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  return bacaWord(pick.filePaths[0], fs.readFileSync(pick.filePaths[0]));
});
handle('format:get', (bookId) => FMT().ringkas(FMT().muat(db.getBook(bookId))));
// pilihan: null = format Juknisia, { salin: id } = dari proyek lain, { opts } = ubah saklar, selain itu format baru
handle('format:set', (bookId, f) => {
  const F = FMT();
  if (f && f.salin) f = F.muat(db.getBook(f.salin));
  else if (f && !f.style) { const lama = F.muat(db.getBook(bookId)); if (!lama) return null; f = { ...lama, opts: { ...lama.opts, ...f.opts } }; }
  F.simpan(db, bookId, f);
  return F.ringkas(F.muat(db.getBook(bookId)));
});
handle('tree:get', (bookId) => db.getTree(bookId));
handle('node:add', (bookId, parentId, level, title) => db.addNode(bookId, parentId, level, title));
handle('node:update', (id, fields) => db.updateNode(id, fields));
handle('node:move', (id, dir) => db.moveNode(id, dir));
// Kerangka dari teks (diketik, ditempel, atau diambil dari file). Aturan bacanya ada di shared/kerangka.js
handle('tree:import', (bookId, text) => {
  const induk = {}; const list = Kerangka.baca(text);
  for (const n of list) induk[n.level] = db.addNode(bookId, n.level === 1 ? null : induk[n.level - 1], n.level, n.title);
  return list.length;
});
const bacaDaftarBab = (nama, isi) => {
  if (isi.length > 50 * 1024 * 1024) throw new Error('File ini lebih dari 50 MB.');
  if (/\.(docx|dotx|docm|dotm)$/i.test(nama)) return { nama: path.basename(nama), teks: Kerangka.tulis(bacaJudul(isi)) };
  if (!/\.(txt|md)$/i.test(nama)) throw new Error('Pakai file Word (.docx) atau teks (.txt). Kalau dokumennya PDF atau .doc, simpan dulu sebagai .docx.');
  const teks = isi.length > 1 && isi[0] === 0xff && isi[1] === 0xfe ? isi.toString('utf16le') : isi.toString('utf8');
  if (!Kerangka.baca(teks).length) throw new Error('Tidak ada judul yang terbaca di file ini.');
  return { nama: path.basename(nama), teks: teks.replace(/^\uFEFF/, '').trimEnd() };
};
handle('outline:read', (nama, isi) => bacaDaftarBab(nama, Buffer.from(isi)));
handle('outline:pick', async () => {
  const pick = await dialog.showOpenDialog(win, { title: 'Pilih file daftar bab', properties: ['openFile'], filters: [{ name: 'Word atau teks', extensions: ['docx', 'dotx', 'docm', 'dotm', 'txt', 'md'] }] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  return bacaDaftarBab(pick.filePaths[0], fs.readFileSync(pick.filePaths[0]));
});

// ---------- rekam ----------
handle('rec:start', async (nodeId, startUrl) => {
  if (busy) throw new Error('Masih ada proses lain yang berjalan.');
  if (recorder && recorder.active) throw new Error('Perekaman lain masih berjalan.');
  if (!/^(https?|file):/i.test(startUrl)) throw new Error('Alamat awal harus diawali http://, https://, atau file://');
  db.setSettings({ last_url: startUrl });
  // rekaman baru berstatus "recording" dan belum menggantikan isi lama di buku sampai selesai diproses
  const recId = db.createRecording(nodeId, startUrl);
  recorder = new Recorder({ db, profileDir: PROFILE(), launchExtra: browserInfo().launchExtra });
  recorder.on('step', (s) => send('rec:step', s));
  recorder.on('closed', () => send('rec:closed', { recordingId: recId }));
  recorder.on('paused', (p) => send('rec:paused', p));
  recorder.on('iframe', () => send('rec:iframe', {}));
  recorder.on('stop-request', () => { send('rec:stop-request', {}); if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
  const node = db.findNode(nodeId) || {};
  try {
    await recorder.start({ recordingId: recId, startUrl, number: node.number || '', title: node.title || '' });
  } catch (e) {
    try { await recorder.stop(); } catch (_) {}
    db.deleteRecordingData(recId);
    recorder = null;
    throw new Error('Browser gagal dibuka: ' + e.message.split('\n')[0]);
  }
  return { recordingId: recId, steps: db.listSteps(recId) };
});
handle('rec:section', (title) => (recorder ? recorder.addSection(title) : null));
handle('rec:pause', (p) => (recorder ? recorder.setPaused(p) : false));
handle('rec:stop', async () => {
  if (!recorder) return null;
  const id = await recorder.stop();
  recorder = null;
  if (id) db.finishRecording(id);
  return id;
});
handle('rec:cancel', async (recordingId) => {
  if (recorder) { await recorder.stop(); recorder = null; }
  // rekaman yang dibatalkan dibuang seluruhnya; isi lama bagian itu tetap tampil di buku
  if (recordingId) db.deleteRecordingData(recordingId);
  db.saveNow();
  return true;
});
handle('rec:use', (recordingId) => db.promoteRecording(recordingId));
handle('rec:discard', (nodeId) => db.discardPending(nodeId));
// kolom rahasia yang perlu ditanyakan sebelum replay, per akun
handle('rec:masked', (recordingId) => Aturan.kelompokSandi(db.listSteps(recordingId)));

// ---------- proses: replay bersih + tulis langkah ----------
// status proses yang sedang berjalan, supaya bisa dibatalkan dari tampilan
let job = null;
function newJob() { job = { cancelled: false, ctx: null, abort: new AbortController() }; return job; }

async function runReplay(recordingId, secrets) {
  const st = db.getSettings();
  return replay({
    control: job || newJob(),
    db, recordingId, profileDir: PROFILE(), shotsDir: SHOTS(),
    launchExtra: browserInfo().launchExtra,
    headless: st.replay_headless !== '0',
    maskPatterns: st.mask_patterns !== '0',
    secrets: secrets || {},
    safeMode: st.safe_replay !== '0',
    renderBlur: (step) => renderBlurFile(BrowserWindow, db, step),
    onProgress: (p) => send('proc:progress', { phase: 'replay', ...p })
  });
}

// Sebelum ekspor: pastikan semua blur manual sudah terpasang di gambar terbaru
async function ensureBlurred(bookId) {
  for (const n of db.getTree(bookId)) {
    if (!n.recording) continue;
    for (const s of db.listSteps(n.recording.id)) {
      if (s.hidden || !s.redactions || !s.redactions.length) continue;
      if (s.rendered_path && fs.existsSync(s.rendered_path)) continue;
      await renderBlurFile(BrowserWindow, db, s).catch((e) => logErr('blur sebelum ekspor', e));
    }
  }
}

handle('process:cancel', async () => {
  if (!job) return false;
  job.cancelled = true;
  try { job.abort.abort(); } catch (_) {}
  if (job.ctx) await job.ctx.close().catch(() => {});   // hentikan browser replay saat itu juga
  return true;
});

handle('process:run', async (recordingId, opts = {}) => {
  if (busy) throw new Error('Masih ada proses lain yang berjalan.');
  busy = true;
  const j = newJob();
  try {
    const rec = db.getRecording(recordingId);
    const node = db.findNode(rec.node_id);
    const rp = await runReplay(recordingId, opts.secrets);
    if (j.cancelled) return { replay: rp, writer: null, nodeId: node.id, cancelled: true };
    // hanya replay yang sukses yang menggantikan isi lama; yang gagal tetap menunggu dan bisa dicoba lagi
    // kalau ada langkah yang terlewat karena mode aman, pengguna yang memutuskan (rec:use)
    const kurang = !!(rp.ok && rec.pending && rp.bergantung.length);
    if (rp.ok && !kurang) db.promoteRecording(recordingId);
    send('proc:progress', { phase: 'write', label: 'Menulis kalimat langkah…' });
    const w = await writeSteps({ db, settings: db.getSettings(), recordingId, nodeTitle: node.title, keepEdited: true, signal: j.abort.signal, onProgress: (m) => send('proc:progress', { phase: 'write', label: m }) });
    if (!node.intro) db.updateNode(node.id, { intro: w.intro });
    return { replay: rp, writer: w, nodeId: node.id, cancelled: j.cancelled, kurang };
  } finally {
    busy = false;
    job = null;
  }
});

handle('replay:update', async (nodeId, opts = {}) => {
  if (busy) throw new Error('Masih ada proses lain yang berjalan.');
  const rec = db.latestRecording(nodeId);
  if (!rec) throw new Error('Bagian ini belum pernah direkam.');
  busy = true;
  const j = newJob();
  try {
    const rp = await runReplay(rec.id, opts.secrets);
    if (j.cancelled) return rp;
    if (rp.ok && !rp.bergantung.length) db.updateNode(nodeId, { needs_update: 0 });
    // langkah yang belum punya teks (misal hasil rekam ulang) ditulis ulang
    const missing = db.listSteps(rec.id).some((s) => s.type !== 'section' && !s.hidden && !s.text);
    if (rp.ok && missing) {
      const node = db.findNode(nodeId);
      await writeSteps({ db, settings: db.getSettings(), recordingId: rec.id, nodeTitle: node.title, keepEdited: true });
    }
    return rp;
  } finally {
    busy = false;
    job = null;
  }
});

handle('ai:improve', async (stepId) => {
  const s = db.getStep(stepId);
  if (!s) throw new Error('Langkah tidak ditemukan.');
  const rec = db.getRecording(s.recording_id);
  const node = rec ? db.findNode(rec.node_id) : null;
  return improveStep({ db, settings: db.getSettings(), recordingId: s.recording_id, stepId, nodeTitle: node ? node.title : '' });
});
handle('ai:rewrite', async (recordingId, nodeTitle, overwriteEdited) => {
  if (busy) throw new Error('Masih ada proses lain yang berjalan.');
  busy = true;
  try {
    return await writeSteps({ db, settings: db.getSettings(), recordingId, nodeTitle, keepEdited: !overwriteEdited, onProgress: (m) => send('proc:progress', { phase: 'write', label: m }) });
  } finally {
    busy = false;
  }
});

// ---------- langkah (editor) ----------
handle('steps:list', (recordingId) => db.listSteps(recordingId));
handle('step:update', (id, fields) => db.updateStep(id, fields));
handle('step:move', (id, dir) => db.moveStep(id, dir));
handle('step:delete', (id) => db.deleteStep(id, { soft: true }));
handle('step:restore', (id) => db.restoreStep(id));
handle('step:moveBefore', (id, beforeId) => db.moveStepBefore(id, beforeId));
handle('step:addSection', (beforeStepId, title) => db.insertSectionBefore(beforeStepId, title));
handle('step:saveRendered', (id, dataUrl) => {
  const s = db.getStep(id);
  if (!s || !s.shot_path) throw new Error('Gambar asli tidak ada.');
  const out = s.shot_path.replace(/\.png$/i, '') + `-r${Date.now()}.png`;
  fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  if (s.rendered_path && fs.existsSync(s.rendered_path)) fs.unlink(s.rendered_path, () => {});
  return db.updateStep(id, { rendered_path: out });
});
// blur dipasang dulu, lalu pengguna diberi tahu isi cadangannya sebelum disimpan
handle('backup:info', async (bookId) => { await ensureBlurred(bookId); return backup.ringkas(db, bookId); });
handle('backup:save', async (bookId) => {
  await ensureBlurred(bookId);
  const data = backup.exportBook(db, bookId, FMT());
  const safe = data.book.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'buku';
  const pick = await dialog.showSaveDialog(win, { title: 'Simpan cadangan buku', defaultPath: path.join(app.getPath('documents'), `${safe}.juknisia`), filters: [{ name: 'Cadangan Juknisia', extensions: ['juknisia'] }] });
  if (pick.canceled || !pick.filePath) return null;
  fs.writeFileSync(pick.filePath, JSON.stringify(data));
  return { filePath: pick.filePath, steps: data.recordings.reduce((k, r) => k + r.steps.length, 0), images: Object.keys(data.images).length };
});
handle('backup:load', async () => {
  const pick = await dialog.showOpenDialog(win, { title: 'Pulihkan cadangan', properties: ['openFile'], filters: [{ name: 'Cadangan Juknisia', extensions: ['juknisia'] }] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  let data;
  try { data = JSON.parse(fs.readFileSync(pick.filePaths[0], 'utf8')); } catch (_) { throw new Error('File cadangan rusak atau bukan file Juknisia.'); }
  return backup.importBook(db, data, SHOTS(), FMT());
});
handle('step:addManual', (recId, afterId, text) => db.addManualStep(recId, afterId, text));
handle('search:steps', (bookId, q) => (String(q || '').trim().length < 2 ? [] : db.searchSteps(bookId, q.trim())));
// ganti gambar langkah dengan file sendiri; gambar lama disimpan untuk perbandingan
handle('step:replaceImage', async (id) => {
  const s = db.getStep(id);
  if (!s) throw new Error('Langkah tidak ditemukan.');
  const pick = await dialog.showOpenDialog(win, { title: 'Pilih gambar', properties: ['openFile'], filters: [{ name: 'Gambar', extensions: ['png', 'jpg', 'jpeg'] }] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  imageInfo(pick.filePaths[0]);   // tolak file yang bukan PNG/JPG sejak awal
  const dir = path.join(SHOTS(), 'rec' + s.recording_id);
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `manual-${id}-${Date.now()}${path.extname(pick.filePaths[0]).toLowerCase()}`);
  fs.copyFileSync(pick.filePaths[0], out);
  if (s.prev_shot_path && fs.existsSync(s.prev_shot_path)) fs.unlink(s.prev_shot_path, () => {});
  if (s.rendered_path && fs.existsSync(s.rendered_path)) fs.unlink(s.rendered_path, () => {});
  return db.updateStep(id, { shot_path: out, prev_shot_path: s.shot_path || '', custom_shot: s.type === 'manual' ? 0 : 1, prev_redactions: s.redactions, rendered_path: '', redactions: [], blur_check: 0, status: 'ok', error: '' });
});
handle('step:swapImage', async (id) => {
  const s = db.swapShot(id);
  if (s.redactions.length) await renderBlurFile(BrowserWindow, db, s);
  return db.getStep(id);
});
handle('step:clearRendered', (id) => {
  const s = db.getStep(id);
  if (s && s.rendered_path && fs.existsSync(s.rendered_path)) fs.unlink(s.rendered_path, () => {});
  return db.updateStep(id, { rendered_path: '', redactions: [] });
});

// ---------- ekspor ----------
handle('export:run', async ({ bookId, format, scope, watermark, toc }) => {
  const st = db.getSettings();
  const book = db.listBooks().find((b) => b.id === bookId);
  const fmt = FMT().muat(book);
  if (book.format && !fmt) throw new Error('Format dari file Word proyek ini tidak terbaca. Pasang lagi filenya di Pengaturan proyek, atau pilih format Juknisia.');
  const safe = book.title.replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) || 'Manual Book';
  const ext = format === 'pdf' ? 'pdf' : 'docx';
  // periksa blur dulu, sebelum pengguna memilih lokasi simpan
  await ensureBlurred(bookId);
  buildDocModel(db, bookId, scope);
  const pick = await dialog.showSaveDialog(win, {
    title: 'Simpan manual book',
    defaultPath: path.join(app.getPath('documents'), `${safe}.${ext}`),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  if (pick.canceled || !pick.filePath) return null;
  const scopeLabel = scope.type === 'bab' ? `Bab terpilih` : scope.type === 'final' ? 'Bagian final saja' : 'Seluruh buku';
  if (format === 'pdf') {
    let coverPdf = null;
    try { coverPdf = await renderCoverPdf({ BrowserWindow, title: book.title, subtitle: book.subtitle }); } catch (e) { logErr('sampul PDF', e); }
    // render dua kali: pertama untuk mencari halaman tiap judul, kedua dengan nomor halaman di daftar isi
    const tmp = path.join(os.tmpdir(), `juknisia-${Date.now()}.html`);
    const pw = new BrowserWindow({ show: false, webPreferences: { offscreen: true, partition: 'cetak' } });
    const printOnce = async (pageNums) => {
      const part = buildPdfHtml({ db, bookId, scope, userName: st.user_name, watermark, withCover: !coverPdf, toc: toc !== false, pageNums, format: fmt });
      fs.writeFileSync(tmp, part.html, 'utf8');
      await pw.loadFile(tmp);
      const buf = await pw.webContents.printToPDF({ printBackground: true, displayHeaderFooter: true, headerTemplate: part.headerTemplate, footerTemplate: part.footerTemplate, pageSize: part.cetak.pageSize, margins: { marginType: 'custom', ...part.cetak.margins } });
      return { buf, needles: part.needles };
    };
    let pdf;
    try {
      const first = await printOnce(null);
      pdf = first.buf;
      try {
        if (toc !== false && first.needles.length) {
          const { pages } = await findPages(pdf, first.needles, coverPdf ? 2 : 3);
          if (Object.keys(pages).length) pdf = (await printOnce(pages)).buf;
        }
      } catch (e) { logErr('toc-pages', e); }
    } finally {
      if (!pw.isDestroyed()) pw.destroy();
      fs.unlink(tmp, () => {});
    }
    let out = pdf;
    if (coverPdf) {
      // gabungkan: halaman sampul + isi
      const merged = await PDFDocument.create();
      for (const src of [coverPdf, pdf]) {
        const d = await PDFDocument.load(src);
        const pages = await merged.copyPages(d, d.getPageIndices());
        pages.forEach((pg) => merged.addPage(pg));
      }
      merged.setTitle(book.title); merged.setCreator('Juknisia'); merged.setAuthor(st.user_name || '');
      out = Buffer.from(await merged.save());
    }
    fs.writeFileSync(pick.filePath, out);
  } else {
    let coverPng = null;
    try { coverPng = await renderCoverPng({ BrowserWindow, title: book.title, subtitle: book.subtitle }); } catch (e) { logErr('sampul docx', e); }
    await exportDocx({ db, bookId, scope, filePath: pick.filePath, userName: st.user_name, watermark, toc, coverPng, format: fmt });
  }
  db.logExport(bookId, ext, scopeLabel, st.user_name, pick.filePath);
  return { filePath: pick.filePath };
});
handle('export:list', (bookId) => db.listExports(bookId));
