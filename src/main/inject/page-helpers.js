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
      /(^|[^\d.,])\d{1,3}([.,]\d{3})+(,\d{2})?(?![\d.,]*\d)/,             // nominal berpemisah ribuan tanpa "Rp", mis. 500.000
      /\b\d{2}\.\d{3}\.\d{3}\.\d[-.]\d{3}\.\d{3}\b/,                   // NPWP format lama 15 digit
      /\b\d{15,16}\b/,                                               // NIK / NPWP 16 digit
      /\b\d{4}[\s.-]\d{4}[\s.-]\d{4}[\s.-]\d{4}\b/,                  // nomor kartu, atau NIK yang ditulis per 4 angka
      /\b\d{2}[\s.-]?\d{2}[\s.-]?\d{2}[\s.-]?\d{6}[\s.-]?\d{4}\b/,       // NIK dengan pemisah
      /\b\d{10,14}\b/                                                // nomor rekening
    ];
    // Angka polos (7500000) tidak bisa dibedakan dari nomor dokumen, jadi dilihat dari nama kolomnya.
    const NAMA_UANG = /\b(gaji|salary|salaries|upah|wage|wages|honor|tunjangan|allowance|bonus|thr|lembur|overtime pay|potongan|deduction|pinjaman|loan|saldo|balance|nominal|amount|harga|price|biaya|fee|cost|pajak|tax|pph|bpjs|bayar|payment|payroll|thp|take home pay|penghasilan|income|subtotal|grand total|plafon|limit kredit|rp|idr|rekening|account number|nik|ktp|npwp)\b/i;
    const kata = (s) => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.[\]:*]+/g, ' ').replace(/\s+/g, ' ').trim();
    const angkaPolos = (t) => { const v = t.trim(); return /^\d{4,}([.,]\d{1,2})?$/.test(v) && !/^(19|20)\d\d$/.test(v); };
    const teksPendek = (el) => { const t = el ? kata(el.innerText || el.textContent) : ''; return t.length <= 40 ? t : ''; };
    const sebelum = (el) => teksPendek(el.previousElementSibling) || (el.parentElement && el.parentElement !== document.body ? teksPendek(el.parentElement.previousElementSibling) : '');
    const namaKolom = (el) => {
      const isian = el.matches('input, textarea, select');
      const nama = [];
      if (isian) {
        for (const l of el.labels || []) nama.push(kata(l.innerText));
        nama.push(...['aria-label', 'placeholder', 'name', 'id', 'title'].map((a) => kata(el.getAttribute(a))));
      }
      const sel = el.closest('td, [role=cell], [role=gridcell]');
      const tabel = sel && sel.closest('table');
      if (sel && tabel) {
        const baris = Array.from(tabel.rows).find((r) => r !== sel.parentElement && r.cells.length > 1 && Array.from(r.cells).every((c) => c.tagName === 'TH'));
        const judul = baris && baris.cells[sel.cellIndex];
        nama.push(teksPendek(judul || sel.previousElementSibling));
      } else if (!isian || !nama.some(Boolean)) nama.push(sebelum(el));
      return nama.join(' | ');
    };
    const sensitif = (el, t) => patterns.some((p) => p.test(t)) || (angkaPolos(t) && NAMA_UANG.test(namaKolom(el)));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const t = node.nodeValue;
      if (!t || t.trim().length < 4) continue;
      const el = node.parentElement;
      if (!el || el.closest('#__langkah_layer, script, style')) continue;
      if (!sensitif(el, t)) continue;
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
      if (val && sensitif(inp, val)) { maskBox(r); masked++; }
    });
  }
  for (const sel of extraMasks || []) {
    // selector yang rusak sengaja dibiarkan error: lebih baik tidak ada foto daripada foto tanpa sensor
    document.querySelectorAll(sel).forEach((el) => { const r = el.getBoundingClientRect(); if (visibleAt(el, r)) { maskBox(r); masked++; } });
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
