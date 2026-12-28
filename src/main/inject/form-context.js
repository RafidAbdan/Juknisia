// Dijalankan di halaman saat replay: membaca struktur formulir di sekitar elemen yang diklik/diisi.
// Hasilnya dipakai untuk menyusun paragraf panjang, misalnya
// "Sistem menampilkan jendela Add Bank Account. Isi kolom ... Kolom bertanda bintang (*) wajib diisi. Klik Save ..., atau Cancel ..."
module.exports = function formContext(el) {
  const txt = (n) => (n ? (n.innerText || n.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const visible = (n) => !!(n && (n.offsetWidth || n.offsetHeight || n.getClientRects().length)) && getComputedStyle(n).visibility !== 'hidden';
  const modal = el.closest('[role=dialog], .modal-dialog, .modal-content, .modal, .swal2-popup, dialog');
  const form = el.closest('form');
  const container = modal || form || el.closest('.card, .panel, .box, .content, main') || document.body;

  // judul: judul jendela (modal) atau judul halaman/kartu terdekat
  let title = '';
  if (modal) title = txt(modal.querySelector('.modal-title, .modal-header h1, .modal-header h2, .modal-header h3, .modal-header h4, .modal-header h5, h1, h2, h3, h4, h5'));
  let heading = '';
  if (!modal) {
    const hs = Array.from(document.querySelectorAll('.content-header h1, .page-title, .page-header h1, h1, h2, h3, .card-title, .panel-title, .box-title, legend'))
      .filter((h) => visible(h) && txt(h).length > 2 && txt(h).length < 80 && !h.closest('nav, aside, .sidebar, .main-sidebar, .navbar, header.main-header'));
    // utamakan judul yang posisinya di atas formulir dan paling dekat
    const top = container.getBoundingClientRect().top;
    const above = hs.filter((h) => h.getBoundingClientRect().top <= top + 40);
    heading = txt(above.length ? above[0] : hs[0]);
    const inner = container.querySelector('.card-title, .panel-title, .box-title, legend, .card-header');
    title = heading || txt(inner);
  }

  const labelOf = (f) => {
    let t = '';
    if (f.id) { const l = document.querySelector(`label[for="${CSS.escape(f.id)}"]`); if (l) t = txt(l); }
    if (!t && f.closest('label')) t = txt(f.closest('label'));
    if (!t) { const g = f.closest('.form-group, .mb-3, .form-row, .row, td, .field'); const l = g && g.querySelector('label, .control-label, .col-form-label'); if (l) t = txt(l); }
    if (!t) t = f.getAttribute('aria-label') || f.getAttribute('placeholder') || f.getAttribute('name') || '';
    return t.replace(/\s+/g, ' ').trim();
  };
  const fields = [];
  const seen = new Set();
  for (const f of container.querySelectorAll('input, select, textarea')) {
    const type = (f.getAttribute('type') || f.tagName).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type) || !visible(f)) continue;
    const raw = labelOf(f);
    const required = !!(f.required || f.getAttribute('aria-required') === 'true' || /\*/.test(raw));
    const label = raw.replace(/\*/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    const kind = f.tagName === 'SELECT' ? 'select' : f.tagName === 'TEXTAREA' ? 'textarea' : type === 'file' ? 'file' : (type === 'checkbox' || type === 'radio') ? 'check' : 'text';
    fields.push({ label, required, kind });
    if (fields.length >= 25) break;
  }
  const buttons = [];
  for (const b of container.querySelectorAll('button, input[type=submit], input[type=button], a.btn')) {
    if (!visible(b)) continue;
    const t = (b.tagName === 'INPUT' ? b.value : txt(b)).replace(/[×✕]/g, '').trim();
    if (t && t.length < 40 && !buttons.includes(t)) buttons.push(t);
    if (buttons.length >= 8) break;
  }
  return { kind: modal ? 'jendela' : 'halaman', title: title.slice(0, 80), fields, buttons };
};
