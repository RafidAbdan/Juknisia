// Fungsi yang dijalankan di dalam halaman saat replay (lewat page.evaluate).
// Dibuat sebagai fungsi biasa supaya bisa dikirim Playwright ke browser.

// Menggambar kotak penanda di elemen yang akan diklik + menutup data sensitif.
function decorate(opts) {
  const { box, maskPatterns, extraMasks } = opts;
  const layer = document.createElement('div');
  layer.id = '__langkah_layer';
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  document.documentElement.appendChild(layer);

  const badge = document.getElementById('__langkah_badge');
  if (badge) badge.style.display = 'none';

  // hanya tutup teks yang benar-benar terlihat (tidak tertutup modal/elemen lain)
  const visibleAt = (el, r) => {
    const cx = Math.min(window.innerWidth - 1, Math.max(0, r.left + r.width / 2));
    const cy = Math.min(window.innerHeight - 1, Math.max(0, r.top + r.height / 2));
    if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return false;
    const top = document.elementFromPoint(cx, cy);
    return !!top && (top === el || el.contains(top) || top.contains(el));
  };
  const maskBox = (r) => {
    if (r.width < 2 || r.height < 2) return;
    const m = document.createElement('div');
    m.className = '__langkah_mask';
    m.style.cssText = `position:fixed;left:${r.left - 3}px;top:${r.top - 2}px;width:${r.width + 6}px;height:${r.height + 4}px;` +
      'background:rgba(200,204,212,.55);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);border-radius:4px;';
    layer.appendChild(m);
  };

  let masked = 0;
  if (maskPatterns) {
    const patterns = [
      /[\w.+-]+@[\w-]+\.[\w.-]+/,                                   // email
      /(\+62|62|0)[\s.-]?8\d{1,3}[\s.-]?\d{3,4}[\s.-]?\d{2,5}/,        // nomor HP Indonesia (boleh pakai spasi/strip/titik)
      /\b(Rp|IDR)\.?\s?\d[\d.,]{2,}/i,                               // nominal rupiah, dengan atau tanpa pemisah ribuan
      /\b\d{1,3}([.,]\d{3}){2,}(,\d{2})?\b/,                           // nominal besar tanpa "Rp", mis. 12.500.000
      /\b\d{2}\.\d{3}\.\d{3}\.\d[-.]\d{3}\.\d{3}\b/,                   // NPWP format lama 15 digit
      /\b\d{15,16}\b/,                                               // NIK / NPWP 16 digit
      /\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}\b/,                     // nomor kartu
      /\b\d{10,14}\b/                                                // nomor rekening
    ];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const t = node.nodeValue;
      if (!t || t.trim().length < 6) continue;
      if (!patterns.some((p) => p.test(t))) continue;
      const el = node.parentElement;
      if (!el || el.closest('#__langkah_layer')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) { if (visibleAt(el, r)) { maskBox(r); masked++; } }
    }
    // isi kolom formulir: input, textarea, dan pilihan dropdown juga dicek
    document.querySelectorAll('input, textarea, select').forEach((inp) => {
      const r = inp.getBoundingClientRect();
      if (!visibleAt(inp, r)) return;
      if (inp.type === 'password' && inp.value) { maskBox(r); masked++; return; }
      const val = inp.tagName === 'SELECT' ? (inp.selectedOptions && inp.selectedOptions[0] ? inp.selectedOptions[0].text : '') : inp.value;
      if (val && patterns.some((p) => p.test(val))) { maskBox(r); masked++; }
    });
  }
  for (const sel of extraMasks || []) {
    try { document.querySelectorAll(sel).forEach((el) => { const r = el.getBoundingClientRect(); if (visibleAt(el, r)) { maskBox(r); masked++; } }); } catch (_) {}
  }

  if (box) {
    const pad = 5;
    const h = document.createElement('div');
    h.style.cssText = `position:fixed;left:${box.x - pad}px;top:${box.y - pad}px;width:${box.width + pad * 2}px;height:${box.height + pad * 2}px;` +
      'border:3px solid #E5484D;border-radius:8px;box-shadow:0 0 0 3px rgba(229,72,77,.18);';
    layer.appendChild(h);
  }
  return masked;
}

function undecorate() {
  const l = document.getElementById('__langkah_layer');
  if (l) l.remove();
  const badge = document.getElementById('__langkah_badge');
  if (badge) badge.style.display = '';
}

module.exports = { decorate, undecorate };
