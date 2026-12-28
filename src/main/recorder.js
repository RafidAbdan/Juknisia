// Perekam: membuka browser Playwright, menyuntikkan script perekam,
// lalu menyimpan setiap langkah ke database secara langsung.
const { EventEmitter } = require('events');
const { chromium } = require('playwright');
const INJECT = require('./inject/recorder');
const { siapkanProfil } = require('./profil');

class Recorder extends EventEmitter {
  constructor({ db, profileDir, launchExtra }) {
    super();
    this.db = db;
    this.profileDir = profileDir;
    this.launchExtra = launchExtra || {};
    this.ctx = null;
    this.recordingId = null;
    this.paused = false;
    this.lastActionAt = 0;
    this.lastUrl = '';
    this.stopping = false;
  }

  get active() { return !!this.ctx; }

  async start({ recordingId, startUrl, headless = false, number = '', title = '' }) {
    if (this.ctx) throw new Error('Perekaman lain masih berjalan.');
    this.recordingId = recordingId;
    this.meta = { number, title, startedAt: Date.now() };
    this.paused = false;
    this.stopping = false;
    siapkanProfil(this.profileDir);
    this.ctx = await chromium.launchPersistentContext(this.profileDir, {
      headless,
      // viewport mengikuti ukuran jendela asli, supaya pas di layar dengan skala Windows 125%/150%.
      // (Ukuran screenshot hasil tetap diatur saat replay, bukan di sini.)
      viewport: headless ? { width: 1366, height: 768 } : null,
      ...this.launchExtra,
      args: ['--disable-infobars', '--start-maximized', ...(this.launchExtra.args || [])]
    });
    await this.ctx.exposeBinding('__langkahEvent', (_src, e) => this._onEvent(e));
    await this.ctx.exposeBinding('__langkahControl', (_src, c) => this._onControl(c));
    await this.ctx.addInitScript(INJECT);
    this.ctx.on('page', (p) => this._attach(p));
    // Tanpa listener, Playwright otomatis menjawab "Batal". Dibiarkan terbuka supaya pengguna yang menjawab.
    this.ctx.on('dialog', () => {});
    this.ctx.on('close', () => {
      const wasActive = !!this.ctx;
      this.ctx = null;
      if (wasActive && !this.stopping) this.emit('closed');
    });

    const page = this.ctx.pages()[0] || (await this.ctx.newPage());
    this._attach(page);
    this.booting = true;
    try {
      await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (e) {
      // alamat gagal dibuka: tutup browser supaya profilnya tidak terkunci untuk rekaman berikutnya
      this.stopping = true;
      const c = this.ctx; this.ctx = null;
      if (c) await c.close().catch(() => {});
      throw new Error('Alamat tidak bisa dibuka (' + String(e.message || e).split('\n')[0] + ')');
    }
    this.booting = false;
    this.lastUrl = page.url();
    const pt = await page.title().catch(() => '');
    this._save({ type: 'navigate', label: pt || startUrl, url: page.url(), page_title: pt });
    await page.bringToFront().catch(() => {});
  }

  _attach(page) {
    page.on('framenavigated', async (frame) => {
      if (frame !== page.mainFrame()) return;
      const url = frame.url();
      if (this.booting || !url || url === 'about:blank' || url === this.lastUrl) return;
      const userTyped = Date.now() - this.lastActionAt > 1500;   // pindah halaman tanpa klik = ketik alamat sendiri
      this.lastUrl = url;
      if (!userTyped || this.paused) return;
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      const title = await page.title().catch(() => '');
      this._save({ type: 'navigate', label: title || url, url, page_title: title });
    });
  }

  state() {
    const steps = this.recordingId ? this.db.listSteps(this.recordingId) : [];
    return { ...this.meta, paused: this.paused, steps: steps.slice(-40).map((s) => ({ type: s.type, label: s.label, value: s.value, masked: s.masked, page_title: s.page_title, section_title: s.section_title })) };
  }

  _push() {
    if (!this.ctx) return;
    const st = this.state();
    for (const p of this.ctx.pages()) p.evaluate((s) => window.__langkahUpdate && window.__langkahUpdate(s), st).catch(() => {});
  }

  _onControl(c) {
    if (!c) return null;
    if (c.type === 'state') return this.state();
    if (c.type === 'section' && c.title) this.addSection(String(c.title).slice(0, 120));
    if (c.type === 'pause') { this.setPaused(!this.paused); this.emit('paused', this.paused); }
    if (c.type === 'iframe' && !this.paused && !this.meta.iframe) { this.meta.iframe = true; this.emit('iframe'); this._push(); }
    if (c.type === 'stop') this.emit('stop-request');
    return true;
  }

  _onEvent(e) {
    if (this.paused || !this.recordingId || !e || !e.type) return;
    this.lastActionAt = Date.now();
    this._save(e);
  }

  _save(e) {
    const id = this.db.addStep(this.recordingId, {
      type: e.type,
      label: e.label || '',
      role: e.role || '',
      selectors: e.selectors || [],
      value: e.value || '',
      masked: e.masked ? 1 : 0,
      url: e.url || '',
      page_title: e.page_title || '',
      bbox: e.bbox || null
    });
    this.emit('step', this.db.getStep(id));
    this._push();
  }

  addSection(title) {
    if (!this.recordingId) return null;
    const id = this.db.addStep(this.recordingId, { type: 'section', section_title: title });
    const s = this.db.getStep(id);
    this.emit('step', s);
    this._push();
    return s;
  }

  setPaused(p) { this.paused = !!p; this._push(); return this.paused; }

  async stop() {
    this.stopping = true;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) await ctx.close().catch(() => {});
    const id = this.recordingId;
    this.recordingId = null;
    return id;
  }
}

module.exports = { Recorder };
