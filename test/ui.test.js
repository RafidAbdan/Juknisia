// Tes end-to-end aplikasi Electron asli (dipakai saat pengembangan).
// Linux: xvfb-run -a node test/ui.test.js   · butuh LANGKAH_CHROME_PATH ke Chrome/Chromium
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron, chromium } = require('playwright');

const OUT = process.env.UI_OUT || path.join(os.tmpdir(), 'langkah-ui');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// di server CI jendela kadang belum selesai digambar; coba ulang beberapa kali sebelum dianggap gagal
const shot = async (page, name) => {
  for (let i = 0; ; i++) {
    try { return await page.screenshot({ path: path.join(OUT, name + '.png') }); }
    catch (e) { if (i >= 5) throw e; await sleep(800); }
  }
};

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'langkah-ud-'));
  const app = await electron.launch({
    args: [path.join(__dirname, '..'), '--no-sandbox', ...(process.env.CI ? ['--disable-gpu'] : []), `--user-data-dir=${userData}`],
    env: { ...process.env, LANGKAH_DEBUG_PORT: '9333' }
  });
  const errors = [];
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await win.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  await win.waitForSelector('#h-new');
  await shot(win, '01-dashboard-kosong');
  await win.click('#h-new');
  await win.waitForSelector('#wf');
  if (await win.locator('.side').isVisible()) throw new Error('Proyek baru harus tanpa sidebar');
  await win.fill('#n-title', 'Manual Book Modul HR');
  await win.fill('#wf [name=outline]', 'BAB I Menu HR Management\n1.1 Attendance\n1.1.1 Manual Adjustment\n1.1.2 Attendance Data\n1.2 Permission\n1.2.1 Leave Request');
  await shot(win, '01b-proyek-baru');
  await win.click('#wf button[type=submit]');
  await win.waitForSelector('.tree .tr.l3');
  await shot(win, '02-kerangka');

  // rekam
  await win.click('#d-rec');
  await win.click('[data-fill=url]');
  await win.click('.modal button[type=submit]');
  await win.waitForSelector('.rec-grid', { timeout: 30000 });
  let browser;
  for (let i = 0; i < 20 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:9333'); } catch { await sleep(500); } }
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => p.url().includes('login.html')) || ctx.pages()[0];
  await page.fill('#username', 'rafid');
  await page.fill('#password', 'rahasia123');
  await page.click('[data-testid=btn-login]');
  await page.waitForURL(/attendance/);
  await sleep(500);
  // tambah bagian lewat kontrol melayang di browser
  await page.click('#b-sec');
  await page.fill('#sec-in', 'Menambahkan data absensi');
  await page.click('#sec-ok');
  await sleep(500);
  await page.click('#btn-new');
  await page.fill('#employee', 'Rina Wulandari');
  await page.selectOption('#type', { label: 'Half Day' });
  await page.check('#agree');
  await page.click('button[type=submit]');
  await sleep(800);
  await shot(win, '03-rekam');
  await page.screenshot({ path: path.join(OUT, '03b-overlay-browser.png') });

  await page.click('#b-stop');
  // sebelum replay pertama: daftar tombol yang akan ditekan
  await win.waitForSelector('.plan-list');
  const baris = win.locator('.tb', { hasText: 'New Request' });
  if (!/Tombol baru/.test(await baris.innerText())) throw new Error('daftar tombol tidak lengkap');
  if (!/Mengirim data/.test(await win.locator('.tb').last().innerText())) throw new Error('tombol Request harus diberi peringatan');
  await baris.locator('[data-klik]').click();
  await win.fill('#k-form input[type=password]', 'rahasia123');
  await shot(win, '03c-daftar-tombol');
  await win.click('#k-go');
  await win.waitForSelector('.proc', { timeout: 10000 }).catch(() => {});
  await shot(win, '04-proses');
  await win.waitForSelector('.ed', { timeout: 120000 });
  await sleep(800);
  await shot(win, '05-editor');

  // edit teks langkah pertama + blur manual di langkah New Request
  await win.locator('.ed-list .it').nth(2).click();
  await win.fill('#txt', 'Isi kolom “Username” dengan nama pengguna Anda.');
  await win.locator('#txt').dispatchEvent('change');
  await sleep(300);
  await win.locator('.ed-list .it', { hasText: 'New Request' }).first().click();
  await win.click('#i-blur');
  const img = win.locator('#shot.drawing img');
  await img.scrollIntoViewIfNeeded();
  const bb = await img.boundingBox();
  await win.mouse.move(bb.x + 30, bb.y + 30); await win.mouse.down(); await win.mouse.move(bb.x + 140, bb.y + 70, { steps: 5 }); await win.mouse.up();
  await sleep(1200);
  await shot(win, '06-editor-blur');

  // perpanjang teks langkah "Request" (dirangkum dari isian sebelumnya)
  await win.locator('.ed-list .it', { hasText: 'Request' }).last().click();
  await win.click('#i-improve');
  await win.waitForSelector('.modal textarea');
  await shot(win, '06b-perpanjang');
  await win.click('.modal button[type=submit]');
  await sleep(800);
  await shot(win, '06c-setelah-perpanjang');
  await win.click('#e-final');
  await win.waitForSelector('.tree');
  await shot(win, '07-final');

  // batalkan "Perbarui screenshot" di tengah jalan
  await win.click('#d-replay');
  await win.waitForSelector('.modal input[type=password]');
  await win.fill('.modal input[type=password]', 'rahasia123');
  await win.click('.modal button[type=submit]');
  await win.waitForSelector('#p-cancel');
  await sleep(1500);
  await shot(win, '07b-proses-batal');
  await win.click('#p-cancel');
  await win.waitForSelector('.ed', { timeout: 30000 });
  await shot(win, '07c-setelah-batal');
  const st = await win.locator('.ed-head .pill').first().innerText();
  console.log('status setelah batal:', st);
  await win.click('[data-nav=book]');
  await win.waitForSelector('.tree');

  // ekspor (dialog simpan diganti otomatis)
  await app.evaluate(({ dialog }, out) => { let n = 0; dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: `${out}/ekspor-${n++}.${o.filters[0].extensions[0]}` }); }, OUT);
  await win.click('[data-nav=export]');
  await win.waitForSelector('#x-go');
  await win.click('#x-go');
  await win.waitForSelector('#x-open', { timeout: 60000 });
  await win.click('[data-fmt=pdf]');
  await win.click('#x-go');
  await win.waitForSelector('#x-open', { timeout: 60000 });
  await shot(win, '08-ekspor');
  await win.click('#u-go');
  await win.waitForSelector('.modal input[type=password]');
  await win.fill('.modal input[type=password]', 'rahasia123');
  await win.click('.modal button[type=submit]');
  await win.waitForSelector('#u-reset', { timeout: 120000 });
  await win.waitForSelector('.modal.plan');
  await shot(win, '08b-perbarui');
  if (!/Request/.test(await win.locator('.modal.plan').innerText())) throw new Error('ringkasan harus menyebut tombol yang tidak ditekan');
  await win.click('.modal button[type=submit]');
  await win.click('[data-nav=settings]');
  await shot(win, '09-pengaturan');
  await win.click('[data-nav=book]');
  await shot(win, '10-buku');
  await win.click('[data-nav=home]');
  await win.waitForSelector('.proyek');
  await shot(win, '11-dashboard');

  await browser.close().catch(() => {});
  await app.close();
  console.log('error di halaman:', errors.length ? errors : 'tidak ada');
  console.log('file:', fs.readdirSync(OUT).join(', '));
})().catch((e) => { console.error(e); process.exit(1); });
