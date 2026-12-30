// Memeriksa kerapian tampilan di banyak ukuran layar laptop: teks yang menempel ke tombol/saklar,
// teks yang bertabrakan, teks atau tombol yang terpotong, dan isi yang keluar dari kartunya.
// Linux: xvfb-run -a -s "-screen 0 2700x1700x24" node test/presisi.test.js   · butuh LANGKAH_CHROME_PATH
const fs = require('fs'); const os = require('os'); const path = require('path');
const { _electron: electron } = require('playwright');
const { templat } = require('./templat-word');

// ruang jendela (piksel CSS) = resolusi layar dibagi skala Windows, dikurangi taskbar. zoom = ukuran tampilan di Pengaturan
const LAYAR = [
  [1100, 700, 'auto', 'jendela terkecil'], [1280, 672, 'auto', '13-15 inci 1920x1080 skala 150%'], [1280, 752, 'auto', '14-16 inci 2560x1600 skala 200%'],
  [1366, 720, 'auto', '14 inci 1366x768'], [1440, 852, 'auto', '14 inci 2880x1800 skala 200%'], [1536, 816, 'auto', '14-16 inci 1920x1080 skala 125%'],
  [1536, 912, 'auto', '16 inci 1920x1200 skala 125%'], [1707, 1019, 'auto', '16 inci 2560x1600 skala 150%'], [1920, 1032, 'auto', '15-17 inci 1920x1080 skala 100%'],
  [1920, 1152, 'auto', '16 inci 1920x1200 skala 100%'], [2560, 1392, 'auto', 'monitor 27 inci 2560x1440'],
  [1280, 672, '125', 'diperbesar manual 125%'], [1536, 816, '140', 'diperbesar manual 140%'], [1536, 816, '70', 'diperkecil manual 70%']
];
const OUT = process.env.UI_OUT || '';

// dijalankan di dalam halaman; mengembalikan daftar masalah
function periksa() {
  const out = []; const JARAK = 7;
  const akar = document.querySelector('#modal-root .bg') ? [document.querySelector('#modal-root')] : [document.querySelector('.tb-app'), document.querySelector('.app')];
  const semua = akar.flatMap((a) => [...a.querySelectorAll('*')]);
  const tampak = (e) => { const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && +c.opacity > 0.05 && c.display !== 'none'; };
  const nama = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : ''}`;
  const kutip = (t) => '“' + t.trim().replace(/\s+/g, ' ').slice(0, 40) + '”';
  // bagian yang benar-benar terlihat, setelah dipotong wadah yang bergulir
  const potong = (r, e) => { let b = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (/hidden|auto|scroll|clip/.test(c.overflowX + c.overflowY)) { const q = p.getBoundingClientRect(); b = { left: Math.max(b.left, q.left), top: Math.max(b.top, q.top), right: Math.min(b.right, q.right), bottom: Math.min(b.bottom, q.bottom) }; } } return b.right - b.left > 1 && b.bottom - b.top > 1 ? b : null; };
  const melayang = (e) => !!e.closest('.simpan-bar, #toast');
  const teks = []; const benda = [];
  for (const e of semua) {
    if (!tampak(e) || e.closest('svg') && e.tagName !== 'svg') continue;
    if (e.matches('button, input, select, textarea, .pill, svg, img')) { const b = potong(e.getBoundingClientRect(), e.parentElement); if (b) benda.push({ e, b }); }
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.nodeValue.trim() || e.matches('option, textarea, select')) continue;
      const g = document.createRange(); g.selectNodeContents(n);
      const baris = [...g.getClientRects()].filter((r) => r.width > 1);
      for (const r of baris) { const b = potong(r, e); if (b) teks.push({ e, n, b, t: n.nodeValue }); }
      const c = getComputedStyle(e); const k = e.getBoundingClientRect();
      if (/hidden|clip/.test(c.overflowX) && c.textOverflow !== 'ellipsis' && e.scrollWidth > e.clientWidth + 1) out.push(`terpotong: ${kutip(n.nodeValue)} di ${nama(e)}`);
      const btn = e.closest('button'); if (btn && btn.matches('.btn, .link') && new Set(baris.map((r) => Math.round(r.top / 6))).size > 1) out.push(`teks tombol jadi beberapa baris: ${kutip(n.nodeValue)}`);
      if (btn && c.textOverflow !== 'ellipsis') { const q = btn.getBoundingClientRect(); for (const r of baris) if (r.right > q.right + 1 || r.left < q.left - 1 || r.bottom > q.bottom + 1 || r.top < q.top - 1) { out.push(`teks keluar dari tombol: ${kutip(n.nodeValue)} di ${nama(btn)}`); break; } }
    }
  }
  const celah = (a, b) => ({ x: Math.max(a.left, b.left) - Math.min(a.right, b.right), y: Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom) });
  const kerabat = (a, b) => a === b || a.contains(b) || b.contains(a);
  for (const t of teks) {
    for (const o of benda) {
      if (kerabat(t.e, o.e) || (melayang(t.e) !== melayang(o.e))) continue;
      const satu = t.e.closest('button'); if (satu && satu.contains(o.e)) { const c = celah(t.b, o.b); if (c.x < 3 && c.y < -2) out.push(`ikon menempel ke teks: ${kutip(t.t)}`); continue; }
      const c = celah(t.b, o.b);
      if (c.x < 0 && c.y < -1) out.push(`bertabrakan: ${kutip(t.t)} dengan ${nama(o.e)}`);
      else if (c.y < -2 && c.x >= 0 && c.x < JARAK && !o.e.matches('.icon-btn, svg, #jejak button')) out.push(`terlalu dekat (${Math.round(c.x)}px): ${kutip(t.t)} dan ${nama(o.e)}`);
    }
  }
  for (let i = 0; i < teks.length; i++) for (let j = i + 1; j < teks.length; j++) {
    const a = teks[i], b = teks[j]; if (a.n === b.n || a.e === b.e || melayang(a.e) !== melayang(b.e)) continue;
    const c = celah(a.b, b.b); if (c.x < -1 && c.y < -4) out.push(`teks bertabrakan: ${kutip(a.t)} dan ${kutip(b.t)}`);
  }
  for (let i = 0; i < benda.length; i++) for (let j = i + 1; j < benda.length; j++) {
    const a = benda[i], b = benda[j]; if (kerabat(a.e, b.e) || a.e.closest('button') === b.e.closest('button') && a.e.closest('button') || melayang(a.e) !== melayang(b.e)) continue;
    const c = celah(a.b, b.b); if (c.x < -1 && c.y < -1) out.push(`tombol bertabrakan: ${nama(a.e)} dan ${nama(b.e)}`);
  }
  // isi kartu dan jendela tidak boleh keluar ke samping
  for (const k of semua.filter((e) => tampak(e) && e.matches('.card, .modal, .hero, .info, .proyek, .hint, .fwd, .drop, .page-head, .bar, .opsi, .ed-kiri, .ed-kanan'))) {
    const q = k.getBoundingClientRect();
    for (const a of k.querySelectorAll('*')) { if (!tampak(a) || a.closest('svg') && a.tagName !== 'svg' || a.matches('.hero > img')) continue; const r = potong(a.getBoundingClientRect(), a.parentElement); if (r && (r.right > q.right + 1.5 || r.left < q.left - 1.5)) { out.push(`keluar dari ${nama(k)}: ${nama(a)}`); break; } }
  }
  // saklar sejajar tengah dengan baris pertamanya atau seluruh teksnya, dan rapat ke kanan
  for (const s of semua.filter((e) => e.matches('.sw-row') && tampak(e))) {
    const w = s.querySelector('.sw'); if (!w) continue; const a = w.getBoundingClientRect(); const b = s.getBoundingClientRect();
    if (Math.abs(b.right - parseFloat(getComputedStyle(s).paddingRight) - a.right) > 1.5) out.push('saklar tidak rata kanan: ' + kutip(s.textContent));
    if (Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) > 2) out.push('saklar tidak di tengah barisnya: ' + kutip(s.textContent));
  }
  // tombol gepeng, teks terjepit di kolom sempit, tombol berjajar yang turun sendirian, dan scroll ganda
  for (const e of semua.filter((x) => tampak(x))) {
    if (e.matches('.btn, .link') && e.textContent.trim()) { const h = e.getBoundingClientRect().height; const f = parseFloat(getComputedStyle(e).fontSize); if (h < f * (e.matches('.btn') ? 1.9 : 1.1)) out.push(`tombol gepeng (${Math.round(h)}px): ${kutip(e.textContent)}`); }
    if (e.matches('.tools')) { const y = new Set([...e.querySelectorAll('button')].filter(tampak).map((b) => Math.round(b.getBoundingClientRect().top))); if (y.size > 1) out.push('tombol alat turun ke baris kedua'); if (e.scrollWidth > e.clientWidth + 1) out.push('tombol alat tidak muat'); }
  }
  const barisTeks = new Map(); for (const t of teks) { const x = barisTeks.get(t.n) || { t, n: 0, w: 0 }; x.n++; x.w = Math.max(x.w, t.b.right - t.b.left); barisTeks.set(t.n, x); }
  for (const x of barisTeks.values()) if (x.n >= 5 && x.w < 130) out.push(`teks terjepit ${x.n} baris: ${kutip(x.t.t)}`);
  if (document.querySelector('.ed') && document.querySelector('#view').scrollHeight > document.querySelector('#view').clientHeight + 1) out.push('scroll ganda di editor');
  // tanggal dan jumlah tidak boleh pecah; sampul punya jarak ke tepi panelnya
  for (const x of barisTeks.values()) if (x.n > 1 && x.t.e.matches('td.utuh, .ed-kiri h2, .pill, .lg')) out.push(`teks pendek pecah baris: ${kutip(x.t.t)}`);
  const sp = document.querySelector('.exp .sampul'); if (sp && tampak(sp)) { const a = sp.getBoundingClientRect(); const b = sp.parentElement.getBoundingClientRect(); if (a.left - b.left < 14 || b.right - a.right < 14) out.push('sampul mepet ke tepi panel'); }
  const v = document.querySelector('#view'); if (v.scrollWidth > v.clientWidth + 1) out.push(`halaman bisa digeser ke samping ${v.scrollWidth - v.clientWidth}px`);
  return [...new Set(out)];
}

(async () => {
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'juknisia-presisi-'));
  const app = await electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox', ...(process.env.CI ? ['--disable-gpu'] : []), `--user-data-dir=${ud}`], env: { ...process.env } });
  const win = await app.firstWindow(); await win.waitForSelector('#h-new');
  const call = (c, ...a) => win.evaluate(([c, a]) => window.langkah.call(c, ...a), [c, a]);
  const png = path.join(__dirname, '..', 'src', 'renderer', 'assets', 'juknisia-ikon.png');
  const tpl = path.join(ud, 'Template perusahaan dengan nama file yang cukup panjang.docx'); fs.writeFileSync(tpl, await templat());
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, tpl);
  // isi contoh: judul pendek dan panjang, semua status
  const id = await app.evaluate(({ app: ap }, png) => {
    const req = process.mainModule.require; const p = req('path'); const f = req('fs'); const db = req(p.join(ap.getAppPath(), 'src/main/db.js'));
    const b = db.createBook('Manual Book Modul Human Resource Management', 'Sinersia ERP', 'http://192.168.1.100/pbtaxand/');
    const bab = db.addNode(b, null, 1, 'Menu HR Management'); const s1 = db.addNode(b, bab, 2, 'Persiapan'); const s2 = db.addNode(b, bab, 2, 'Attendance dan pengajuan perubahan data kehadiran pegawai');
    const k = ['Attendance Data', 'Manual Adjustment untuk data kehadiran yang belum tercatat di mesin absensi', 'Sick Leave', 'Leave Request'].map((t) => db.addNode(b, s2, 3, t));
    db.addNode(b, db.addNode(b, null, 1, 'Payroll'), 2, 'Generate Payroll'); const d = p.join(ap.getPath('userData'), 'data', 'screenshots', 'uji'); f.mkdirSync(d, { recursive: true }); let n = 0;
    const rekam = (node, x = {}, r = {}) => { const rec = db.createRecording(node, 'http://192.168.1.100/'); for (const label of ['New Request', 'Simpan perubahan data kehadiran pegawai', 'link']) { const g = p.join(d, ++n + '.png'); f.copyFileSync(png, g); db.addStep(rec, { type: 'click', role: 'button', label, text: `Klik tombol “${label}” untuk membuka formulir pengajuan.`, caption: 'Tombol ' + label, shot_path: g, url: 'http://192.168.1.100/', ...x }); } db.finishRecording(rec); if (r.status) db.updateRecording(rec, r); };
    rekam(s1); rekam(k[0], { redactions: [{ x: 5, y: 5, w: 40, h: 30 }], blur_check: 1 }); rekam(k[1], { status: 'gagal', error: 'Elemen “New Request” tidak ditemukan. Mungkin tampilannya berubah.' }, { status: 'failed', error: 'Elemen “New Request” tidak ditemukan. Mungkin tampilannya berubah.' }); rekam(k[2]); db.updateNode(k[2], { is_final: 1 });
    db.createBook('POS'); db.createBook('Modul Penggunaan Youtube', '', 'https://www.youtube.com'); db.trashBook(db.createBook('Panduan lama yang sudah tidak dipakai lagi oleh tim implementasi')); db.trashNode(k[3]); db.logExport && db.logExport(b, 'docx', 'Seluruh buku', 'Rafid', 'C:\\Users\\rafid\\Documents\\Manual Book Modul Human Resource Management.docx');
    return b;
  }, png);
  await call('format:set', id, await call('format:pick'));
  await win.reload(); await win.waitForSelector('.proyek');
  const klik = (s) => win.locator(s).first().click();
  const proyek = async () => { await klik('#logo'); await win.waitForSelector('.proyek'); await win.locator('.proyek', { hasText: 'Human Resource' }).first().click(); await win.waitForSelector('.kerangka'); };
  const tutup = () => win.evaluate(() => { document.querySelector('#modal-root').innerHTML = ''; });
  const editor = async (i) => { await proyek(); await win.locator('.tr.l2 .t, .tr.l3 .t').nth(i).click(); await win.waitForSelector('#d-edit'); await klik('#d-edit'); await win.waitForSelector('.ed'); await win.locator('.ed-list .it').nth(2).click(); await win.waitForTimeout(150); };
  const KE = {
    dashboard: async () => { await klik('#logo'); await win.waitForSelector('.proyek'); },
    'pengaturan umum': async () => { await klik('[data-nav=settings]'); await win.waitForSelector('#s-bar'); },
    'pengaturan belum disimpan': async () => { await win.fill('#s-name', 'x'); await win.waitForSelector('#s-bar.ada'); },
    'tanya simpan': async () => { await klik('[data-nav=trash]'); await win.waitForSelector('#g-buang'); },
    'sampah proyek': async () => { await klik('#g-buang'); await win.waitForSelector('.sb'); },
    'proyek baru': async () => { await klik('#logo'); await klik('#h-new'); await win.waitForSelector('#wf'); await win.fill('#db-teks', 'BAB I Menu HR\n1.1 Attendance\n1.1.1 Data'); },
    'proyek baru import': async () => { await klik('[data-cara=file]'); await win.waitForSelector('#db-drop'); },
    'proyek baru Word': async () => { await klik('[data-src=word]'); if (await win.locator('#f-pick').count()) { await win.waitForTimeout(50); } },
    'proyek baru Word terpasang': async () => { if (await win.locator('#f-pick').count()) await klik('#f-pick'); await win.waitForSelector('.fwd'); },
    'ganti Word': async () => { await klik('#f-ganti'); await win.waitForSelector('#w-ok'); },
    'buku panduan': async () => { await tutup(); await proyek(); },
    'impor kerangka': async () => { await klik('#b-import'); await win.fill('#db-teks', 'Bab 3 Izin\n  Cuti'); },
    'tambah bagian': async () => { await tutup(); await klik('#b-add'); await win.waitForSelector('.modal'); },
    'mulai rekam': async () => { await tutup(); await klik('[data-rek]'); await win.waitForSelector('.modal'); },
    rekaman: async () => { await tutup(); await klik('[data-nav=recs]'); await win.waitForSelector('table.list'); },
    ekspor: async () => { await klik('[data-nav=export]'); await win.waitForSelector('#x-go'); },
    'pengaturan proyek': async () => { await klik('[data-nav=settings]'); await win.waitForSelector('#pf-card .fwd'); },
    'pengaturan salin': async () => { await klik('[data-src=salin]'); await win.waitForSelector('.contoh .ket'); await klik('#s-batal'); await win.waitForSelector('.fwd'); await klik('[data-src=salin]'); await win.waitForSelector('.contoh .ket'); },
    'sampah bagian': async () => { await klik('#s-batal'); await win.waitForSelector('.fwd'); await klik('[data-nav=trash]'); await win.waitForSelector('.sb'); },
    editor: async () => editor(0),
    'editor replay': async () => { await klik('[data-tab=replay]'); await win.waitForSelector('#i-run'); },
    'editor dokumen': async () => { await klik('[data-tab=dok]'); await win.waitForSelector('.sheet'); },
    'editor blur': async () => editor(2),
    'editor gagal': async () => editor(3),
    // layar merekam dan memproses ditampilkan dengan isi contoh, tanpa membuka browser
    merekam: async () => { await proyek(); await win.evaluate(() => { const n = S.tree.filter((x) => x.level === 3)[1]; S.rec = { recordingId: 0, nodeId: n.id, paused: false, startedAt: Date.now(), steps: ['New Request', 'Simpan perubahan data kehadiran pegawai yang belum tercatat', 'Attendance'].map((label, i) => ({ id: i + 1, type: 'click', role: 'button', label, page_title: 'Manual Adjustment | Sinersia ERP' })) }; go('record'); }); },
    memproses: async () => { await win.evaluate(() => { S.rec = null; S.proc = { title: 'Memperbarui gambar Manual Adjustment untuk data kehadiran yang belum tercatat', label: 'Memutar langkah 2 dari 3: Simpan perubahan data kehadiran', index: 1, total: 3 }; go('process'); }); await win.waitForSelector('.proc'); },
    selesai: async () => { await win.evaluate(() => { S.proc = null; go('book'); }); await win.waitForSelector('.kerangka'); }
  };
  let jumlah = 0; let cek = 0; const rekap = {};
  const hanya = process.argv[2];
  // SAPU=1100-2300-60: periksa juga semua lebar di antaranya (dipakai saat pengembangan)
  if (process.env.SAPU) { const [a, b, c] = process.env.SAPU.split('-').map(Number); LAYAR.length = 0; for (let w = a; w <= b; w += c) LAYAR.push([w, Math.round(w * (w % 120 ? 0.6 : 0.53)), 'auto', 'sapuan']); }
  for (const [w, h, zoom, ket] of LAYAR) {
    if (hanya && !`${w}x${h}`.includes(hanya)) continue;
    await app.evaluate(({ BrowserWindow }, [w, h]) => { const x = BrowserWindow.getAllWindows().find((y) => y.isVisible()); x.setMinimumSize(400, 300); x.setContentSize(w, h); }, [w, h]);
    await call('ui:zoom', zoom); await win.waitForTimeout(400); let buruk = 0;
    for (const [n, ke] of Object.entries(KE)) {
      await ke(); await win.waitForTimeout(120);
      // layar yang bergulir diperiksa dari atas sampai bawah
      const tinggi = await win.evaluate(() => { const v = document.querySelector('#view'); v.scrollTop = 0; return document.querySelector('#modal-root .bg') ? 1 : Math.min(5, Math.ceil(v.scrollHeight / Math.max(1, v.clientHeight * 0.8))); });
      for (let g = 0; g < tinggi; g++) {
        if (g) { await win.evaluate((g) => { const v = document.querySelector('#view'); v.scrollTop = g * v.clientHeight * 0.8; }, g); await win.waitForTimeout(40); }
        cek++;
        for (const m of await win.evaluate(periksa)) { jumlah++; buruk++; ((rekap[`${n}: ${m.replace(/\(\d+px\)/, '')}`]) ||= new Set()).add(`${w}x${h}@${zoom}`); }
      }
      await win.evaluate(() => { document.querySelector('#view').scrollTop = 0; });
      if (OUT) await app.evaluate(async ({ BrowserWindow }, f) => { const x = BrowserWindow.getAllWindows().find((y) => y.isVisible()); const g = await x.webContents.capturePage(); process.mainModule.require('fs').writeFileSync(f, g.toPNG()); }, path.join(OUT, `${w}x${h}-${zoom}-${n.replace(/ /g, '_')}.png`)).catch(() => {});
    }
    await tutup(); console.log(`  ${buruk ? '✗' : '✓'} ${w}x${h} ukuran ${zoom} (${ket})${buruk ? `: ${buruk} masalah` : ''}`);
  }
  for (const [m, u] of Object.entries(rekap)) console.log(`      ${m}   [${u.size > 4 ? u.size + ' ukuran' : [...u].join(', ')}]`);
  console.log(jumlah ? `\n${jumlah} MASALAH TAMPILAN` : `\nSEMUA TAMPILAN RAPI (${cek} pemeriksaan)`);
  app.process().kill('SIGKILL'); process.exit(jumlah ? 1 : 0);
})().catch((e) => { console.error('GAGAL:', String(e.message).slice(0, 600)); process.exit(1); });
