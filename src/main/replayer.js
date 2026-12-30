// Replay: memutar ulang langkah hasil rekaman di browser bersih,
// lalu mengambil screenshot yang rapi (kotak merah + data sensitif ditutup).
// Dipakai setelah rekaman selesai dan saat "Perbarui screenshot".
const fs = require('fs');
const path = require('path');
const formContext = require('./inject/form-context');
const { chromium } = require('playwright');
const { decorate, undecorate } = require('./inject/page-helpers');
const Aturan = require('../shared/aturan');
const { siapkanProfil } = require('./profil');

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// kolom yang ditandai "selalu samarkan" diubah jadi selector CSS untuk ditutup di setiap gambar
function maskSelectors(steps) {
  const out = [];
  for (const s of steps) {
    if (!s.mask_field) continue;
    for (const sel of s.selectors || []) {
      if (sel.kind === 'id') out.push(`[id="${esc(sel.value)}"]`);
      else if (sel.kind === 'name') out.push(`${sel.tag || ''}[name="${esc(sel.value)}"]`);
      else if (sel.kind === 'testid') out.push(`[data-testid="${esc(sel.value)}"]`);
      else if (sel.kind === 'css') out.push(sel.value);
    }
  }
  return [...new Set(out)];
}

function locatorFor(page, s) {
  switch (s.kind) {
    case 'testid': return page.locator(`[data-testid="${esc(s.value)}"], [data-test="${esc(s.value)}"], [data-cy="${esc(s.value)}"]`);
    case 'id': return page.locator(`[id="${esc(s.value)}"]`);
    case 'name': return page.locator(`${s.tag || ''}[name="${esc(s.value)}"]`);
    case 'role': return page.getByRole(s.role, { name: s.name, exact: true });
    case 'text': return page.getByText(s.value, { exact: true });
    case 'css': return page.locator(s.value);
    default: return null;
  }
}

// Cari elemen dari beberapa kandidat selector. Kalau satu cara gagal (misal id berubah),
// cara berikutnya dicoba. Ini versi sederhana dari "self-healing locator".
async function resolve(page, selectors, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const s of selectors || []) {
      try {
        const loc = locatorFor(page, s);
        if (!loc) continue;
        const n = await loc.count();
        for (let i = 0; i < Math.min(n, 6); i++) {
          const c = loc.nth(i);
          if (await c.isVisible()) return { loc: c, via: s.kind };
        }
      } catch (_) { /* selector tidak valid, lanjut ke kandidat berikutnya */ }
    }
    await page.waitForTimeout(300);
  }
  return null;
}

async function settle(page) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(350);
}

// Foto hanya ditulis ke file kalau sensor terpasang dan masih ada sesudah difoto (halaman bisa saja
// berpindah di tengah jalan). Kalau tetap gagal setelah dicoba ulang, tidak ada foto yang disimpan.
async function shoot(page, file, box, opts) {
  let sebab = '';
  for (let n = 0; n < 3; n++) {
    if (n) await settle(page);
    try {
      await page.evaluate(undecorate);
      await page.evaluate(decorate, { box, maskPatterns: opts.maskPatterns, extraMasks: opts.extraMasks || [] });
      const buf = await page.screenshot({ type: 'png' });
      const utuh = await page.evaluate(() => !!document.getElementById('__langkah_layer'));
      await page.evaluate(undecorate).catch(() => {});
      if (utuh) { fs.writeFileSync(file, buf); return; }
      sebab = 'halaman berpindah saat difoto';
    } catch (e) { sebab = String(e.message || e).split('\n')[0]; await page.evaluate(undecorate).catch(() => {}); }
  }
  const err = new Error(`Sensor data tidak bisa dipasang, jadi foto tidak disimpan (${sebab}).`);
  err.code = 'SENSOR';
  throw err;
}

async function adaKolomSandi(page, sandi, ms) {
  const r = await resolve(page, sandi.selectors, ms);
  return !!r && (await r.loc.evaluate((el) => el.tagName === 'INPUT' && el.type === 'password').catch(() => false));
}

// Setelah tombol login ditekan: kalau kolom kata sandinya tetap tampil, login dianggap gagal.
async function pastikanMasuk(page, sandi, akun) {
  const batas = Date.now() + 10000;
  while (Date.now() < batas) {
    if (!(await adaKolomSandi(page, sandi, 400))) return;
    await page.waitForTimeout(300);
  }
  const err = new Error(`Login gagal${akun ? ` untuk akun “${akun}”` : ''}. Halaman login masih tampil, cek kata sandinya.`);
  err.code = 'LOGIN';
  throw err;
}

// Yang perlu diketahui dari tombolnya di halaman asli sebelum boleh ditekan (dinilai di shared/aturan.js).
function infoTombol(el) {
  const a = el.closest('a[href]');
  const b = el.closest('button, input');
  const naskah = (x) => [...x.attributes].some((t) => /^(on|@|x-on|v-on|wire:|ng-|hx-|data-(method|confirm|action|url|bs-|toggle|target|dismiss))/i.test(t.name));
  const murni = a && /^https?:$/.test(a.protocol) && !/^\s*#/.test(a.getAttribute('href')) && !naskah(a) && !naskah(el);
  const ket = [el, a, ...(a || el).querySelectorAll('*')].filter(Boolean).slice(0, 12)
    .map((x) => [x.getAttribute('class'), x.getAttribute('title'), x.getAttribute('aria-label'), x.getAttribute('alt')].join(' ')).join(' ');
  return { tautan: murni ? a.href : '', ket: murni ? `${ket} ${a.pathname} ${a.search}` : ket, kirim: !!(b && b.form && ['submit', 'image'].includes(b.type) && (b.formMethod || b.form.method) === 'post') };
}

// Menjalankan satu langkah. Mengembalikan struktur formulir di sekitar elemen (untuk teks panjang).
async function runStep(page, step, { i, file, secrets, shotOpts, safeMode, konteks, warnings, dangerSkipped, shoot: doShoot }) {
  if (step.type === 'navigate') {
    if (i === 0 || page.url() !== step.url) await page.goto(step.url, { waitUntil: 'domcontentloaded' });
    await settle(page);
    if (doShoot) await shoot(page, file, null, shotOpts);
    return null;
  }
  // setelah ada tombol yang ditahan, elemen yang hilang kemungkinan memang tidak akan muncul: jangan menunggu lama
  const r = await resolve(page, step.selectors, dangerSkipped.length ? 3000 : 8000);
  if (!r) throw new Error(`Elemen “${step.label}” tidak ditemukan. Mungkin tampilannya berubah.`);
  await r.loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const fctx = await r.loc.evaluate(formContext).catch(() => null);
  let note = '';
  if (step.type === 'click') {
    const bb = await r.loc.boundingBox();
    if (doShoot) await shoot(page, file, bb, shotOpts);
    if (safeMode && Aturan.ditahanDiHalaman(step, konteks, await r.loc.evaluate(infoTombol).catch(() => null))) {
      // mode aman: tombol yang mengubah data atau tidak jelas fungsinya hanya difoto
      dangerSkipped.push({ step: i + 1, id: step.id, label: step.label });
      return fctx;
    }
    await r.loc.click({ timeout: 6000 });
  } else {
    if (step.type === 'fill') {
      const v = step.masked ? (secrets[step.id] ?? secrets.default ?? '') : step.value;
      if (step.masked && !v) note = 'Kolom rahasia dilewati karena kata sandi tidak diisi saat replay.';
      else await r.loc.fill(v, { timeout: 6000 });
    } else if (step.type === 'select') {
      await r.loc.selectOption({ label: step.value }, { timeout: 6000 }).catch(() => r.loc.selectOption(step.value, { timeout: 6000 }));
    } else if (step.type === 'check') {
      if (safeMode && Aturan.ditahan(step, konteks)) dangerSkipped.push({ step: i + 1, id: step.id, label: step.label });
      else await r.loc.setChecked(step.value === '1', { timeout: 6000 });
    }
    if (doShoot) {
      // untuk centang/radio, kotak penanda melingkupi label-nya juga
      const bb = step.type === 'check'
        ? await r.loc.evaluate((el) => { const t = el.closest('label') || el; const b = t.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })
        : await r.loc.boundingBox();
      await shoot(page, file, bb, shotOpts);
    }
  }
  if (note) warnings.push({ step: i + 1, note });
  await settle(page);
  return fctx;
}

async function replay({ db, recordingId, profileDir, shotsDir, launchExtra = {}, headless = true, maskPatterns = true, secrets = {}, onProgress = () => {}, control = {}, safeMode = true, renderBlur = null }) {
  const rec = db.getRecording(recordingId);
  const prevStatus = rec ? rec.status : '';
  if (!rec) throw new Error('Rekaman tidak ditemukan.');
  const all = db.listSteps(recordingId);
  const steps = all.filter((s) => s.type !== 'section' && !Aturan.dilewati(s));
  const konteks = Aturan.konteks(all);
  const grupSemua = Aturan.grupLogin(all);
  const grup = grupSemua.filter((g) => g.yakin);
  const extraMasks = maskSelectors(all);
  const shotOpts = { maskPatterns, extraMasks };
  const dangerSkipped = [];   // tombol yang ditahan mode aman
  const bergantung = [];      // langkah yang tidak bisa jalan karena tombol sebelumnya ditahan
  const dir = path.join(shotsDir, `rec-${recordingId}`);
  fs.mkdirSync(dir, { recursive: true });
  db.updateRecording(recordingId, { status: 'processing', error: '', failed_step: null });

  // Rekaman yang berisi login diputar di profil kosong, supaya sesi login perekam tidak membuat halaman
  // login hilang. Rekaman tanpa login (atau tanpa kata sandi) tetap butuh sesi perekam.
  const bersih = grup.length > 0 && grup.every((g) => secrets[g.sandi] ?? secrets.default);
  const profil = bersih ? `${profileDir}-replay-${Date.now()}` : profileDir;
  const buangProfil = () => { if (bersih) { try { fs.rmSync(profil, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) {} } };
  let ctx;
  try {
    siapkanProfil(profil);
    ctx = await chromium.launchPersistentContext(profil, {
      headless,
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      ...launchExtra
    });
  } catch (e) {
    buangProfil();
    db.updateRecording(recordingId, { status: 'failed', error: 'Browser tidak bisa dibuka: ' + e.message });
    throw e;
  }
  control.ctx = ctx;
  if (control.cancelled) { await ctx.close().catch(() => {}); buangProfil(); db.updateRecording(recordingId, { status: prevStatus === 'processing' ? 'ready' : prevStatus, error: '' }); return { ok: false, cancelled: true, error: 'Dibatalkan', warnings: [] }; }
  const page = ctx.pages()[0] || (await ctx.newPage());
  const warnings = [];
  const sudahMasuk = new Set();
  // Dialog bawaan browser. Mode aman menjawab "Batal", sama seperti tombolnya tidak ditekan.
  let kini = { i: 0, step: null };
  ctx.on('dialog', async (d) => {
    const jenis = d.type();
    try {
      if (jenis === 'beforeunload' || jenis === 'alert' || !safeMode) { await d.accept(jenis === 'prompt' ? d.defaultValue() : undefined); return; }
      await d.dismiss();
      const pesan = d.message().slice(0, 80);
      warnings.push({ step: kini.i + 1, note: `Dialog “${pesan}” dijawab Batal karena mode aman.` });
      if (kini.step) dangerSkipped.push({ step: kini.i + 1, id: kini.step.id, label: `${kini.step.label} (dialog “${pesan}”)` });
    } catch (_) {}
  });

  try {
    if (!steps.length || steps[0].type !== 'navigate') {
      await page.goto(rec.start_url, { waitUntil: 'domcontentloaded' });
      await settle(page);
    }
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (control.cancelled) break;
      // sesi perekam masih aktif: halaman login tidak muncul, jadi langkah-langkah login dilewati
      if (!bersih && !sudahMasuk.has(step.id)) {
        const g = grupSemua.find((x) => x.ids[0] === step.id);
        if (g && !(await adaKolomSandi(page, all.find((x) => x.id === g.sandi), 3000))) {
          g.ids.forEach((id) => sudahMasuk.add(id));
          warnings.push({ step: i + 1, note: 'Langkah login dilewati karena sesi login masih aktif. Gambarnya belum diperbarui.' });
        }
      }
      if (sudahMasuk.has(step.id)) continue;
      kini = { i, step };
      onProgress({ index: i, total: steps.length, label: step.label, type: step.type });
      const file = path.join(dir, `s${step.id}-${Date.now()}.png`);
      let fctx = null;
      // gambar yang dipilih sendiri oleh pengguna tidak difoto ulang; langkahnya tetap dijalankan
      const foto = !step.hidden && !(step.custom_shot && step.shot_path && fs.existsSync(step.shot_path));
      try {
        let attempt = 0;
        // satu langkah dicoba maksimal 2 kali; percobaan kedua membuka ulang halaman langkah itu
        // (berguna setelah tombol berbahaya dilewati di mode aman, atau ada jendela yang masih terbuka)
        for (;;) {
          try {
            fctx = await runStep(page, step, { i, file, secrets, shotOpts, safeMode, konteks, warnings, dangerSkipped, shoot: foto });
            const g = grup.find((x) => x.tombol === step.id);
            if (g && !dangerSkipped.some((d) => d.id === step.id)) await pastikanMasuk(page, all.find((x) => x.id === g.sandi), g.akun);
            break;
          } catch (err) {
            // login yang gagal tidak diulang supaya akun tidak terkunci
            if (err.code === 'LOGIN' || attempt++ >= 1 || control.cancelled || !step.url || step.type === 'navigate') throw err;
            await page.goto(step.url, { waitUntil: 'domcontentloaded' }).catch(() => {});
            await settle(page);
          }
        }
        if (foto) {
          const old = db.getStep(step.id);
          // gambar sebelumnya disimpan satu versi untuk dibandingkan; versi yang lebih lama dihapus
          if (old && old.prev_shot_path && old.prev_shot_path !== old.shot_path && fs.existsSync(old.prev_shot_path)) fs.unlink(old.prev_shot_path, () => {});
          if (old && old.rendered_path && fs.existsSync(old.rendered_path)) fs.unlink(old.rendered_path, () => {});
          const prev = old && old.shot_path && old.shot_path !== file && fs.existsSync(old.shot_path) ? old.shot_path : '';
          const hasBlur = !!(old && old.redactions && old.redactions.length);
          db.updateStep(step.id, { shot_path: file, prev_shot_path: prev, prev_redactions: (old && old.redactions) || [], rendered_path: '', custom_shot: 0, blur_check: hasBlur ? 1 : 0, status: 'ok', error: '', ...(fctx ? { context: fctx } : {}) });
          // blur manual langsung dipasang ulang di gambar baru, supaya ekspor tidak pernah memakai gambar tanpa blur
          if (hasBlur && renderBlur) {
            try { await renderBlur(db.getStep(step.id)); } catch (err) { warnings.push({ step: i + 1, note: 'Blur manual belum bisa dipasang ulang: ' + err.message }); }
          }
        } else {
          db.updateStep(step.id, { status: 'ok', error: '' });
        }
      } catch (e) {
        if (control.cancelled) break;   // dibatalkan pengguna: jangan tandai langkah sebagai gagal
        const msg = (e && e.message ? e.message : String(e)).split('\n')[0];
        if (dangerSkipped.length && !['SENSOR', 'LOGIN'].includes(e.code)) {
          // butuh hasil tombol yang ditahan: bukan kesalahan rekaman, lanjut ke langkah berikutnya
          const t = dangerSkipped[dangerSkipped.length - 1];
          bergantung.push({ step: i + 1, id: step.id, label: step.label });
          db.updateStep(step.id, { status: 'dilewati', error: `Dilewati karena mode aman: tombol “${t.label}” (langkah ${t.step}) tidak ditekan, jadi langkah ini tidak bisa dijalankan. ${msg}` });
          continue;
        }
        await shoot(page, file, null, shotOpts).catch(() => {});   // tanpa sensor = tanpa foto
        // gambar saat gagal disimpan terpisah (sudah disensor), gambar di dokumen tetap yang lama
        const oldErr = db.getStep(step.id);
        if (oldErr && oldErr.error_shot && fs.existsSync(oldErr.error_shot)) fs.unlink(oldErr.error_shot, () => {});
        const hasFile = fs.existsSync(file);
        db.updateStep(step.id, { status: 'gagal', error: msg, error_shot: hasFile ? file : '', ...(!step.shot_path && hasFile ? { shot_path: file } : {}) });
        db.updateRecording(recordingId, { status: 'failed', error: msg, failed_step: step.id });
        return { ok: false, failedIndex: i, failedStepId: step.id, error: msg, warnings, dangerSkipped, bergantung, loginFailed: e.code === 'LOGIN' };
      }
    }
    if (control.cancelled) {
      db.updateRecording(recordingId, { status: prevStatus === 'processing' || prevStatus === 'recording' ? 'ready' : prevStatus, error: '' });
      return { ok: false, cancelled: true, error: 'Dibatalkan', warnings };
    }
    db.updateRecording(recordingId, { status: 'ready', error: '', failed_step: null, replayed_at: new Date().toISOString() });
    return { ok: true, count: steps.length - bergantung.length, warnings, dangerSkipped, bergantung };
  } finally {
    await ctx.close().catch(() => {});
    buangProfil();
  }
}

module.exports = { replay, resolve };
