// Replay: memutar ulang langkah hasil rekaman di browser bersih,
// lalu mengambil screenshot yang rapi (kotak merah + data sensitif ditutup).
// Dipakai setelah rekaman selesai dan saat "Perbarui screenshot".
const fs = require('fs');
const path = require('path');
const formContext = require('./inject/form-context');
const { chromium } = require('playwright');
const { decorate, undecorate } = require('./inject/page-helpers');

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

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

async function shoot(page, file, box, opts) {
  await page.evaluate(decorate, { box, maskPatterns: opts.maskPatterns, extraMasks: opts.extraMasks || [] }).catch(() => 0);
  await page.screenshot({ path: file, type: 'png' });
  await page.evaluate(undecorate).catch(() => {});
}

async function replay({ db, recordingId, profileDir, shotsDir, launchExtra = {}, headless = true, maskPatterns = true, secrets = {}, onProgress = () => {}, control = {} }) {
  const rec = db.getRecording(recordingId);
  const prevStatus = rec ? rec.status : '';
  if (!rec) throw new Error('Rekaman tidak ditemukan.');
  const steps = db.listSteps(recordingId).filter((s) => s.type !== 'section' && !s.hidden);
  const dir = path.join(shotsDir, `rec-${recordingId}`);
  fs.mkdirSync(dir, { recursive: true });
  db.updateRecording(recordingId, { status: 'processing', error: '', failed_step: null });

  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(profileDir, {
      headless,
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      ...launchExtra
    });
  } catch (e) {
    db.updateRecording(recordingId, { status: 'failed', error: 'Browser tidak bisa dibuka: ' + e.message });
    throw e;
  }
  control.ctx = ctx;
  if (control.cancelled) { await ctx.close().catch(() => {}); db.updateRecording(recordingId, { status: prevStatus === 'processing' ? 'ready' : prevStatus, error: '' }); return { ok: false, cancelled: true, error: 'Dibatalkan', warnings: [] }; }
  const page = ctx.pages()[0] || (await ctx.newPage());
  const warnings = [];

  try {
    if (!steps.length || steps[0].type !== 'navigate') {
      await page.goto(rec.start_url, { waitUntil: 'domcontentloaded' });
      await settle(page);
    }
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (control.cancelled) break;
      onProgress({ index: i, total: steps.length, label: step.label, type: step.type });
      const file = path.join(dir, `s${step.id}-${Date.now()}.png`);
      let fctx = null;
      try {
        if (step.type === 'navigate') {
          if (i === 0 || page.url() !== step.url) await page.goto(step.url, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await shoot(page, file, null, { maskPatterns });
        } else {
          const r = await resolve(page, step.selectors);
          if (!r) throw new Error(`Elemen “${step.label}” tidak ditemukan. Mungkin tampilannya berubah.`);
          await r.loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
          // baca struktur formulir di sekitar elemen (judul, kolom, tanda wajib, tombol)
          fctx = await r.loc.evaluate(formContext).catch(() => null);
          let note = '';
          if (step.type === 'click') {
            const bb = await r.loc.boundingBox();
            await shoot(page, file, bb, { maskPatterns });
            await r.loc.click({ timeout: 6000 });
          } else {
            if (step.type === 'fill') {
              const v = step.masked ? (secrets[step.id] ?? secrets.default ?? '') : step.value;
              if (step.masked && !v) note = 'Kolom rahasia dilewati karena kata sandi tidak diisi saat replay.';
              else await r.loc.fill(v, { timeout: 6000 });
            } else if (step.type === 'select') {
              await r.loc.selectOption({ label: step.value }, { timeout: 6000 }).catch(() => r.loc.selectOption(step.value, { timeout: 6000 }));
            } else if (step.type === 'check') {
              await r.loc.setChecked(step.value === '1', { timeout: 6000 });
            }
            // untuk centang/radio, kotak penanda melingkupi label-nya juga
            const bb = step.type === 'check'
              ? await r.loc.evaluate((el) => { const t = el.closest('label') || el; const b = t.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })
              : await r.loc.boundingBox();
            await shoot(page, file, bb, { maskPatterns });
          }
          if (note) warnings.push({ step: i + 1, note });
          await settle(page);
        }
        const old = db.getStep(step.id);
        if (old && old.shot_path && old.shot_path !== file && fs.existsSync(old.shot_path)) fs.unlink(old.shot_path, () => {});
        if (old && old.rendered_path && fs.existsSync(old.rendered_path)) fs.unlink(old.rendered_path, () => {});
        db.updateStep(step.id, { shot_path: file, rendered_path: '', status: 'ok', error: '', ...(fctx ? { context: fctx } : {}) });
      } catch (e) {
        if (control.cancelled) break;   // dibatalkan pengguna: jangan tandai langkah sebagai gagal
        const msg = (e && e.message ? e.message : String(e)).split('\n')[0];
        await page.screenshot({ path: file }).catch(() => {});
        db.updateStep(step.id, { status: 'gagal', error: msg, shot_path: fs.existsSync(file) ? file : step.shot_path });
        db.updateRecording(recordingId, { status: 'failed', error: msg, failed_step: step.id });
        return { ok: false, failedIndex: i, failedStepId: step.id, error: msg, warnings };
      }
    }
    if (control.cancelled) {
      db.updateRecording(recordingId, { status: prevStatus === 'processing' || prevStatus === 'recording' ? 'ready' : prevStatus, error: '' });
      return { ok: false, cancelled: true, error: 'Dibatalkan', warnings };
    }
    db.updateRecording(recordingId, { status: 'ready', error: '', failed_step: null, replayed_at: new Date().toISOString() });
    return { ok: true, count: steps.length, warnings };
  } finally {
    await ctx.close().catch(() => {});
  }
}

module.exports = { replay, resolve };
