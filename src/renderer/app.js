'use strict';
// Tampilan aplikasi Juknisia (vanilla JS, tanpa build step) · desain versi 2.
// Dashboard proyek, Proyek baru, Sampah; di dalam proyek: Buku panduan, Rekaman, Editor, Ekspor, Pengaturan, Sampah.

const api = window.langkah;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lk = (p) => (p ? `lk://f/?p=${encodeURIComponent(p)}&t=${Date.now()}` : '');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const STATUS_LABEL = { final: 'Final', draf: 'Draf', belum: 'Belum direkam', update: 'Perlu update', gagal: 'Gagal diputar', proses: 'Diproses' };

const S = {
  view: 'home', inProject: false, info: null, settings: {}, books: [], dash: [], trash: [], bookId: null,
  nw: null,             // isian Proyek baru
  pf: null,             // format dokumen di Pengaturan proyek
  tree: [], q: '', closed: new Set(),
  selectedId: null, detailSteps: [],
  rec: null,            // { recordingId, nodeId, steps, paused, startedAt }
  proc: null,           // { title, label, index, total }
  ed: null,             // { nodeId, recId, steps, selId ('intro' | step id), drawing }
  exp: { format: 'docx', scope: 'all', babId: null, watermark: true, toc: true, fmtDok: null, result: null, history: [] },
  upd: null,            // { running, paused, items: [{ id, status, msg }] }
  aiStatus: null
};

// ---------- utilitas ----------
async function call(ch, ...args) {
  try { return await api.call(ch, ...args); }
  catch (e) { toast(e.message, true); throw e; }
}
let toastT;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), Math.max(err ? 5000 : 2600, String(msg).length * 55));
}
function modal({ title, text = '', fields = [], ok = 'Simpan', cancel = 'Batal', danger = false, html = '', cls = '' }) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    root.innerHTML = `<div class="bg"><form class="modal ${cls}">
      <h3>${esc(title)}</h3>${text ? `<p class="muted">${esc(text)}</p>` : ''}${html}
      ${fields.map((f, i) => f.type === 'checkbox'
        ? `<label class="row" style="margin-top:14px;font-weight:500"><input type="checkbox" name="${f.name}" ${f.checked ? 'checked' : ''}> ${esc(f.label)}</label>`
        : `<label class="f" for="mf${i}">${esc(f.label)}</label>${f.type === 'textarea'
          ? `<textarea class="input" id="mf${i}" name="${f.name}" rows="${f.rows || 6}" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`
          : `<input class="input" id="mf${i}" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`}`).join('')}
      <div class="acts">${cancel ? `<button type="button" class="btn" data-x>${esc(cancel)}</button>` : ''}<button class="btn ${danger ? 'dan' : 'pri'}" type="submit">${esc(ok)}</button></div>
    </form></div>`;
    const form = $('form', root);
    const done = (v) => { root.innerHTML = ''; resolve(v); };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const o = {};
      for (const f of fields) o[f.name] = f.type === 'checkbox' ? (form.elements[f.name].checked ? '1' : '') : form.elements[f.name].value;
      done(o);
    });
    const x = $('[data-x]', root); if (x) x.onclick = () => done(null);
    root.firstElementChild.addEventListener('mousedown', (e) => { if (e.target === root.firstElementChild) done(null); });
    const first = $('input, textarea', form); if (first) setTimeout(() => first.focus(), 30);
    form.querySelectorAll('[data-fill]').forEach((b) => (b.onclick = () => { form.elements[b.dataset.fill].value = b.dataset.val; }));
  });
}
const confirmBox = (title, text, ok = 'Ya, lanjutkan') => modal({ title, text, ok, danger: true }).then((v) => v !== null);

function byId(id) { return S.tree.find((n) => n.id === id); }
function partsOf(tree) { return tree.filter((n) => n.bagian); }
function counts(tree) {
  const c = { final: 0, draf: 0, update: 0, belum: 0, gagal: 0, proses: 0 };
  for (const n of partsOf(tree)) c[n.status] = (c[n.status] || 0) + 1;
  return c;
}
function toastAction(msg, label, fn) {
  const t = $('#toast');
  t.innerHTML = `${esc(msg)} <button id="toast-act">${esc(label)}</button>`;
  t.className = 'show act';
  $('#toast-act').onclick = () => { t.className = ''; fn(); };
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), 7000);
}

function describe(s) {
  const l = s.label || '';
  switch (s.type) {
    case 'navigate': return `Buka halaman ${s.page_title || s.url}`;
    case 'fill': return s.masked ? `Isi “${l}” (disembunyikan)` : `Isi “${l}”`;
    case 'select': return `Pilih “${s.value}” di ${l}`;
    case 'check': return `${s.value === '1' ? 'Centang' : 'Hapus centang'} “${l}”`;
    case 'manual': return l || 'Langkah manual';
    default: return `Klik “${l}”`;
  }
}
function fmtDate(s) {
  if (!s) return '-';
  // waktu dari database sudah berupa jam lokal (tanpa zona); jangan ditambah zona lagi
  const d = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? new Date(s) : new Date(s.replace(' ', 'T'));
  if (isNaN(d)) return s;
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ---------- ikon ----------
const IK = {
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  atur: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  sampah: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  buku: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 21H20v-3"/>',
  rekam: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
  ekspor: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 14v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  kembali: '<path d="M19 12H5M11 6l-6 6 6 6"/>', tambah: '<path d="M12 5v14M5 12h14"/>', silang: '<path d="M6 6l12 12M18 6 6 18"/>',
  blur: '<rect x="4" y="5" width="16" height="14" rx="2" stroke-dasharray="3 3"/>', gambar: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m4 16 5-5 4 4 3-3 4 4"/>',
  banding: '<rect x="3.5" y="5" width="7" height="14" rx="1.5"/><rect x="13.5" y="5" width="7" height="14" rx="1.5"/>', klik: '<path d="M8 4v6M4 8h4M5 5l2 2M11 11l3 9 2-4 4-2z"/>'
};
const ik = (n, s = 20) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IK[n]}</svg>`;
const segmen = (n, dari, cls = '') => (dari > 14 ? `<div class="seg satu ${cls}"><i class="on" style="width:${dari ? (n / dari) * 100 : 0}%"></i></div>` : `<div class="seg ${cls}">${Array.from({ length: Math.max(1, dari) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`);
function hariIni(s, jam = false) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T')); const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const beda = Math.floor((t0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  const tgl = beda <= 0 ? 'Hari ini' : beda === 1 ? 'Kemarin' : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  return jam ? `${tgl} ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : tgl;
}
function namaApp(b) {
  if (b.subtitle) return b.subtitle;
  try { const u = new URL(b.app_url); return u.protocol === 'file:' ? 'Situs demo' : u.host; } catch (_) { return 'Alamat aplikasi belum diisi'; }
}
// alamat tanpa http:// dilengkapi, supaya "192.168.1.100/hris" langsung bisa dipakai
const rapikanUrl = (u) => { u = u.trim(); return u && !/^[a-z][a-z\d+.-]*:/i.test(u) || /^[\w.-]+:\d+/.test(u) ? 'http://' + u : u; };

// ---------- data ----------
async function loadBooks() {
  S.books = await call('books:list');
  if (!S.books.find((b) => b.id === S.bookId)) { S.bookId = null; S.inProject = false; }
  await refreshTree();
}
async function refreshTree() {
  S.tree = S.bookId ? await call('tree:get', S.bookId) : [];
  if (S.selectedId && !byId(S.selectedId)) S.selectedId = null;
  await loadDetail();
}
async function loadDetail() {
  const n = S.selectedId && byId(S.selectedId);
  S.detailSteps = n && n.recording ? await call('steps:list', n.recording.id) : [];
}

// ---------- kerangka aplikasi ----------
const PENUH = ['new', 'editor'];   // layar tanpa sidebar
function render() {
  renderChrome();
  const v = $('#view');
  const views = { home: viewHome, new: viewNew, trash: viewTrash, book: viewBook, recs: viewRecordings, record: viewRecord, process: viewProcess, editor: viewEditor, export: viewExport, settings: viewSettings };
  v.innerHTML = '';
  (views[S.view] || viewHome)(v);
  $$('[data-nav]').forEach((b) => (b.onclick = () => buka(b.dataset.nav)));
}
function go(view) { S.view = view; $('#view').scrollTop = 0; render(); }
const terkunci = () => ['record', 'process'].includes(S.view) || !!(S.upd && S.upd.running);
// pindah menu: data yang dibutuhkan layar itu dimuat dulu
async function buka(nav) {
  if (terkunci() || (nav === 'settings' && S.view === 'settings')) return;
  if (!(await bolehPindah())) return;
  if (nav === 'home') { S.inProject = false; S.dash = await call('books:dash'); }
  if (nav === 'trash') S.trash = await call('trash:list', S.inProject ? S.bookId : null);
  if (nav === 'export') await loadExports();
  if (nav === 'settings') S.pf = S.inProject ? { src: null, cur: await call('format:get', S.bookId) } : null;
  if (nav === 'book') await refreshTree();
  go(nav);
}
async function openProject(id) {
  await call('books:open', id);
  S.bookId = id; S.inProject = true; S.selectedId = null; S.ed = null; S.upd = null; S.q = ''; S.qHits = null; S.closed = new Set(); S.exp = { ...S.exp, scope: 'all', babId: null, result: null };
  await loadBooks();
  S.selectedId = (partsOf(S.tree)[0] || {}).id || null; await loadDetail();
  go('book');
}

// petunjuk lokasi di title bar: Proyek / nama buku / layar atau bagian yang sedang dibuka
function jejak() {
  const buku = S.inProject && S.books.find((b) => b.id === S.bookId);
  const bagian = (id) => { const n = byId(id); return n ? `${n.number} ${n.title}` : ''; };
  const L = [['Proyek', 'home']];
  if (buku) L.push([buku.title, 'book']);
  const layar = { new: 'Proyek baru', trash: 'Sampah', settings: 'Pengaturan', recs: 'Rekaman', export: 'Ekspor', editor: S.ed && bagian(S.ed.nodeId), record: S.rec && `Merekam ${bagian(S.rec.nodeId)}`, process: 'Memutar ulang' }[S.view];
  if (layar) L.push([layar]);
  return L;
}

function renderChrome() {
  const locked = terkunci();
  document.body.classList.toggle('penuh', PENUH.includes(S.view));
  const nav = S.inProject
    ? [['book', 'Buku panduan', 'buku'], ['recs', 'Rekaman', 'rekam'], ['export', 'Ekspor', 'ekspor'], ['settings', 'Pengaturan', 'atur'], ['trash', 'Sampah', 'sampah']]
    : [['home', 'Proyek', 'grid'], ['settings', 'Pengaturan', 'atur'], ['trash', 'Sampah', 'sampah']];
  const active = S.view === 'record' || S.view === 'process' ? 'recs' : S.view;
  $('#nav').innerHTML = PENUH.includes(S.view) ? '' : nav.map(([k, l, i]) => `<button data-nav="${k}" class="${active === k ? 'on' : ''}" ${active === k ? 'aria-current="page"' : ''} ${locked ? 'disabled' : ''}>${ik(i)}${l}</button>`).join('');
  $('#logo').disabled = locked;
  const J = jejak();
  $('#jejak').innerHTML = J.map(([t, ke], i) => (i === J.length - 1 ? `<b aria-current="page"><span>${esc(t)}</span></b>` : `<button data-ke="${ke}" ${locked ? 'disabled' : ''}><span>${esc(t)}</span></button><i>/</i>`)).join('');
  $$('#jejak [data-ke]').forEach((b) => (b.onclick = () => buka(b.dataset.ke)));
  const aman = S.settings.safe_replay !== '0';
  $('#side-foot').className = 'side-foot' + (aman ? '' : ' mati');
  $('#side-foot').innerHTML = `<b>Mode aman ${aman ? 'menyala' : 'mati'}</b><span>Data tetap di laptop ini</span>`;
}

// =====================================================================
// DASHBOARD PROYEK
// =====================================================================
function viewHome(v) {
  const L = S.dash || [];
  const akhir = [...L].filter((b) => b.opened_at).sort((a, b) => (a.opened_at < b.opened_at ? 1 : -1))[0] || L[0];
  const info = (b) => (b.cek ? ['am', `${b.cek} perlu dicek`] : b.update ? ['am', `${b.update} perlu update`] : !b.parts ? ['', 'Kerangka kosong'] : b.belum ? ['', `${b.belum} belum direkam`] : b.final === b.parts ? ['ok', 'Semua final'] : ['', `${b.parts - b.final} masih draf`]);
  const nama = String(S.settings.user_name || '').trim().split(/\s+/)[0];
  const kartu = () => {
    const q = (S.qp || '').trim().toLowerCase();
    const cocok = L.filter((b) => !q || (b.title + ' ' + namaApp(b)).toLowerCase().includes(q));
    return cocok.map((b) => { const [c, t] = info(b); return `<article class="proyek" data-open="${b.id}" tabindex="0" role="button" aria-label="Buka proyek ${esc(b.title)}">
      <div class="cov c${(b.id - 1) % 3}">Buku<br>Panduan<button class="hps" data-del="${b.id}" title="Pindahkan ke Sampah" aria-label="Pindahkan ${esc(b.title)} ke Sampah">${ik('sampah', 18)}</button></div>
      <div class="isi"><div><h3>${esc(b.title)}</h3><p>${esc(namaApp(b))}</p></div>${segmen(b.final, b.parts)}<div class="bawah"><b class="${c}">${t}</b><span>${hariIni(b.opened_at || b.created_at)}</span></div></div></article>`; }).join('')
      + (q ? (cocok.length ? '' : '<p class="muted">Tidak ada proyek yang cocok.</p>') : `<button class="proyek baru" data-new>${ik('tambah', 28)}<span>Proyek baru</span></button>`);
  };
  v.innerHTML = `<div class="page-head"><div class="t"><div class="kecil">Halo, ${esc(nama || 'selamat datang')}</div><h1>${L.length ? 'Mau lanjut proyek yang mana?' : 'Mulai dari proyek pertamamu'}</h1></div>
      <button class="btn" id="h-load">Pulihkan cadangan</button><button class="btn pri" data-new id="h-new">Proyek baru</button></div>
    <section class="hero">${akhir ? `<div><div class="lb">${akhir.opened_at ? 'Terakhir dibuka, ' + hariIni(akhir.opened_at, true).replace(/^[HK]/, (c) => c.toLowerCase()) : 'Siap dilanjutkan'}</div><h2>${esc(akhir.title)}</h2><p>${esc(namaApp(akhir))}${akhir.cek ? `, ${akhir.cek} gambar perlu dicek blurnya` : ''}</p></div>
      <div class="kaki"><button class="btn putih" id="h-open">Buka proyek</button><div class="maju"><div>${akhir.parts ? `${akhir.final} dari ${akhir.parts} bagian final` : 'Kerangka masih kosong'}</div>${segmen(akhir.final, akhir.parts, 'gelap')}</div></div>`
      : `<div><div class="lb">Belum ada proyek</div><h2>Rekam sekali, jadi buku panduan</h2><p>Satu proyek berisi satu buku panduan untuk satu aplikasi.</p></div><div class="kaki"><button class="btn putih" data-new>Buat proyek</button></div>`}
      <img src="assets/juknisia-simbol-gelap.svg" alt=""></section>
    ${L.length ? `<div class="row between"><h2 class="sub">Semua proyek</h2><input class="input" id="h-q" style="width:240px" placeholder="Cari proyek" aria-label="Cari proyek" value="${esc(S.qp || '')}"></div><div class="grid-p" id="h-grid">${kartu()}</div>` : ''}`;
  const pasang = () => {
    $$('[data-new]', v).forEach((b) => (b.onclick = () => { S.nw = { title: '', url: '', outline: '', k: 'tempel', cara: 'ketik', src: 'juknisia', word: null }; go('new'); }));
    $$('[data-open]', v).forEach((c) => { c.onclick = (e) => { if (!e.target.closest('[data-del]')) openProject(+c.dataset.open); }; c.onkeydown = (e) => { if (e.key === 'Enter' && e.target === c) openProject(+c.dataset.open); }; });
    $$('[data-del]', v).forEach((b) => (b.onclick = async () => {
      const id = +b.dataset.del; await call('books:delete', id); await loadBooks(); await buka('home');
      toastAction('Proyek dipindahkan ke Sampah.', 'Urungkan', async () => { await call('trash:restore', null, id); await loadBooks(); await buka('home'); });
    }));
  };
  pasang();
  if ($('#h-q')) $('#h-q').oninput = (e) => { S.qp = e.target.value; $('#h-grid').innerHTML = kartu(); pasang(); };
  if ($('#h-open')) $('#h-open').onclick = () => openProject(akhir.id);
  $('#h-load').onclick = pulihkan;
}
async function pulihkan() {
  const id = await call('backup:load');
  if (!id) return null;
  await openProject(id); toast('Cadangan dipulihkan sebagai proyek baru.');
  return id;
}

// =====================================================================
// PROYEK BARU
// =====================================================================
const pilihan = (nama, isi, aktif) => `<div class="opsi" role="radiogroup" aria-label="${nama}">${isi.map(([k, j, t, mati]) => `<button type="button" role="radio" aria-checked="${k === aktif}" class="${k === aktif ? 'on' : ''}" data-${nama}="${k}" ${mati ? 'disabled' : ''}><b>${j}</b><span>${t}</span></button>`).join('')}</div>`;
const SAKLAR = [['font', 'Font dan ukuran teks'], ['heading', 'Judul dan penomoran'], ['margin', 'Margin halaman'], ['hf', 'Header, footer, logo'], ['caption', 'Caption gambar'], ['cover', 'Sampul']];

// Pemilih format dokumen, dipakai di Proyek baru dan Pengaturan proyek.
// st = { src: 'juknisia' | 'word' | 'salin', word: format terbaca, salin: id proyek }
function formatHtml(st) {
  const lain = S.books.filter((b) => !S.inProject || b.id !== S.bookId);
  let h = pilihan('src', [['juknisia', 'Format Juknisia', 'Bawaan aplikasi'], ['word', 'Dari file Word', 'Template .docx'], ['salin', 'Salin dari proyek', lain.length ? 'Pakai format yang ada' : 'Belum ada proyek lain', !lain.length]], st.src);
  if (st.src === 'salin') h += `<select class="input" id="f-salin" aria-label="Proyek yang formatnya disalin" style="margin-top:10px">${lain.map((b) => `<option value="${b.id}" ${b.id === st.salin ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}</select><p class="small muted" style="margin-top:8px">Formatnya disalin sekali saat disimpan. Kalau format proyek itu diubah nanti, proyek ini tidak ikut berubah.</p>`;
  if (st.src === 'word' && !st.word) h += `<div class="drop" id="f-drop"><div class="row">${ik('ekspor', 26)}<b>Seret file .docx ke sini</b><span class="muted">atau</span><button type="button" class="btn pri" id="f-pick">Pilih file</button></div><p>Pakai Google Docs? Buka File, Download, lalu pilih Microsoft Word (.docx).</p></div><p class="small muted" style="margin-top:8px">File dibaca di laptop ini saja.${S.inProject ? '' : ' Kalau belum ada file, format bawaan dipakai dulu.'}</p>`;
  if (st.src === 'word' && st.word) {
    const w = st.word;
    h += `<div class="fwd"><div class="row between"><div><b>${esc(w.name)}</b><div class="small muted">Hanya gayanya yang diambil, isi dokumennya tidak ikut.</div></div><button type="button" class="link" id="f-ganti">Ganti file</button></div>
      <div class="sak">${SAKLAR.map(([k, l]) => `<div class="sw-row ${w.punya[k] ? '' : 'mati'}"><span>${l}${w.punya[k] ? '' : '<small>tidak ditemukan</small>'}</span><button type="button" role="switch" aria-label="${l}" aria-checked="${!!w.opts[k]}" class="sw ${w.opts[k] ? 'on' : ''}" data-fopt="${k}" ${w.punya[k] ? '' : 'disabled'}></button></div>`).join('')}</div>
      ${w.opts.cover ? '<p class="small muted">Judul di sampul diganti nama proyek, teks lainnya ikut apa adanya. Cek hasilnya di Word. Di PDF tetap dipakai sampul Juknisia.</p>' : ''}</div>`;
  }
  return h;
}
function bindFormat(root, st, ulang) {
  $$('[data-src]', root).forEach((b) => (b.onclick = () => { st.src = b.dataset.src; if (st.src === 'salin' && !st.salin) st.salin = +(S.books.find((x) => !S.inProject || x.id !== S.bookId) || {}).id; ulang(); }));
  // contoh halaman proyek yang disalin dimuat sekali per proyek
  if (st.src === 'salin' && st.salin && st.salinId !== st.salin) {
    const id = st.salin;
    call('format:get', id).catch(() => null).then((f) => { if (st.src !== 'salin' || st.salin !== id || !root.isConnected) return; st.salinId = id; st.salinFmt = f; ulang(); });
  }
  if ($('#f-salin')) $('#f-salin').onchange = (e) => { st.salin = +e.target.value; ulang(); };
  const pakai = (f) => { if (f) { st.word = f; ulang(); } };
  if ($('#f-pick')) $('#f-pick').onclick = async () => pakai(await call('format:pick').catch(() => null));
  if ($('#f-drop')) bindDrop($('#f-drop'), async (f) => pakai(await bacaFile(f)));
  if ($('#f-ganti')) $('#f-ganti').onclick = async () => pakai(await popupWord(st.word.name));
  $$('[data-fopt]', root).forEach((b) => (b.onclick = () => { st.word.opts[b.dataset.fopt] = !st.word.opts[b.dataset.fopt]; ulang(); }));
}
function bindDrop(el, fn) {
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('di-atas'); };
  el.ondragleave = () => el.classList.remove('di-atas');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('di-atas'); if (e.dataTransfer.files[0]) fn(e.dataTransfer.files[0]); };
}
const bacaFile = async (f) => call('format:read', f.name, new Uint8Array(await f.arrayBuffer())).catch(() => null);
// pop-up ganti template; mengembalikan format baru, atau null kalau dibatalkan
function popupWord(sekarang) {
  return new Promise((resolve) => {
    const root = $('#modal-root'); let baru = null;
    const selesai = (x) => { root.innerHTML = ''; resolve(x); };
    const gambar = () => {
      root.innerHTML = `<div class="bg"><div class="modal lebar" role="dialog" aria-modal="true" aria-label="Ganti template Word"><div class="row between"><h3>Ganti template Word</h3><button class="icon-btn" id="w-x" aria-label="Tutup">${ik('silang', 22)}</button></div><p class="muted">Sekarang dipakai: ${esc(sekarang)}</p>
        <div class="drop tinggi" id="w-drop">${ik('ekspor', 34)}<b>${baru ? esc(baru.name) : 'Seret file .docx ke sini'}</b><button class="btn" id="w-pick">${baru ? 'Pilih file lain' : 'Pilih dari laptop'}</button></div>
        <p class="small muted">Pakai Google Docs? Buka File, Download, lalu pilih Microsoft Word (.docx). File hanya dibaca di laptop ini.</p>
        <div class="acts"><button class="btn" id="w-batal">Batal</button><button class="btn pri" id="w-ok" ${baru ? '' : 'disabled'}>Pakai file ini</button></div></div></div>`;
      const isi = (f) => { if (f) { baru = f; gambar(); } };
      $('#w-x').onclick = $('#w-batal').onclick = () => selesai(null);
      $('#w-ok').onclick = () => selesai(baru);
      $('#w-pick').onclick = async () => isi(await call('format:pick').catch(() => null));
      bindDrop($('#w-drop'), async (f) => isi(await bacaFile(f)));
    };
    gambar();
  });
}
// contoh satu halaman dengan format yang dipilih
function contohHalaman(st) {
  const w = st.src === 'word' ? st.word : st.src === 'salin' ? st.salinFmt : null;
  const asal = st.src === 'salin' ? (S.books.find((b) => b.id === st.salin) || {}).title || 'proyek lain' : '';
  if (st.src === 'word' && !w) return '<div class="hal kosong">Contoh halaman muncul di sini setelah file dipilih</div>';
  if (asal && st.salinId !== st.salin) return '<div class="hal kosong">Memuat contoh…</div>';
  const on = (k) => w && w.opts[k] && w.punya[k]; const s = w && w.style;
  const css = (o, uk) => `font-family:'${esc(String(o.font).replace(/['\\;]/g, ''))}',serif;font-size:${Math.max(9, Math.min(17, o.size * uk))}px;font-weight:${o.bold ? 700 : 400};font-style:${o.italic ? 'italic' : 'normal'};color:#${o.color};text-align:${o.align === 'justify' ? 'left' : o.align};text-transform:${o.caps ? 'uppercase' : 'none'}`;
  const tnr = { font: on('font') ? s.body.font : 'Times New Roman', bold: true, color: '000000' };
  const h = (i) => (on('heading') && s.h[i] ? s.h[i] : { ...tnr, size: i ? 12 : 14, align: i ? 'left' : 'center' });
  const no = (i, d) => { const f = on('heading') && s.nomor[i]; return f ? f.teks.replace(/%\d/g, f.fmt === 'upperRoman' ? 'I' : f.fmt === 'upperLetter' ? 'A' : '1') : d; };
  const cp = on('caption') ? s.caption : { ...tnr, size: 11, align: 'center', label: 'Gambar', perBab: true, sep: '' };
  const g = (p) => `<i class="ln" style="width:${p}%"></i>`;
  const kepala = on('hf') && (s.header || s.logo) ? `<div class="kop">${s.logo ? `<img src="${s.logo}" alt="">` : ''}<span>${esc(s.header.slice(0, 60))}</span></div>` : '';
  return `<div class="hal">${kepala}<div style="${css(h(0), 0.95)}">${esc(no(0, 'BAB I'))} Menu HR Management</div>${g(100)}${g(86)}<div style="${css(h(1), 0.95)}">${esc(no(1, '1.1'))} Attendance</div>${g(100)}${g(64)}<div class="gb"></div><div style="${css(cp, 0.95)}">${esc(cp.label)} ${cp.perBab ? '1.1' : '1'}${cp.sep} Tampilan menu</div>${g(100)}${g(92)}${g(48)}</div><div class="ket">${asal ? (w ? `Contoh dengan format ${esc(asal)}` : `${esc(asal)} memakai format bawaan Juknisia`) : w ? `Contoh dengan ${esc(w.name)}` : 'Contoh format bawaan'}</div>`;
}

// Pengisi daftar bab: diketik/ditempel, atau diambil dari file lalu masih bisa diubah.
// D = { outline, cara: 'ketik' | 'file', dari: nama file }. Dipakai di Proyek baru dan Impor kerangka.
function daftarBabHtml(D) {
  return `<div class="db"><div class="dua-p" role="tablist" aria-label="Cara mengisi daftar bab">${[['ketik', 'Ketik atau tempel'], ['file', 'Import file']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${D.cara === k}" class="${D.cara === k ? 'on foto' : ''}" data-cara="${k}">${l}</button>`).join('')}</div>
    ${D.cara === 'file' ? `<div class="drop" id="db-drop"><div class="row">${ik('ekspor', 26)}<b>Seret file ke sini</b><span class="muted">atau</span><button type="button" class="btn pri" id="db-pick">Pilih file</button></div><p>Word (.docx) atau teks (.txt). Yang diambil hanya judul babnya, dan masih bisa kamu ubah sebelum dipakai.</p></div>`
    : `${D.dari ? `<p class="small muted">Diambil dari <b>${esc(D.dari)}</b>. Cek dulu, lalu ubah kalau ada yang kurang pas.</p>` : ''}<textarea class="input" name="outline" id="db-teks" rows="${D.dari ? 7 : 4}" aria-label="Daftar bab" placeholder="Bab 1 Menu HR Management&#10;1.1 Attendance&#10;1.1.1 Manual Adjustment">${esc(D.outline)}</textarea><div id="db-hasil" aria-live="polite">${hasilBab(D.outline)}</div>`}</div>`;
}
function hasilBab(teks) {
  if (!teks.trim()) return '<p class="small muted">Satu baris satu judul. Nomornya boleh ditulis, boleh juga tidak.</p>';
  const L = Kerangka.nomori(Kerangka.baca(teks), S.inProject ? S.tree.filter((n) => n.level === 1).length : 0);
  if (!L.length) return '<p class="small muted">Belum ada judul yang terbaca.</p>';
  const j = (l) => L.filter((n) => n.level === l).length;
  return `<div class="hasil"><div class="small"><b>Hasilnya:</b> ${j(1)} bab, ${j(2)} sub bab, ${j(3)} bagian</div><ul>${L.map((n) => `<li class="t${n.level}"><b>${n.nomor}</b> ${esc(n.title)}</li>`).join('')}</ul></div>${j(3) ? '' : '<p class="small muted">Sub bab (1.1) bisa langsung direkam. Kalau isinya banyak, pecah jadi bagian (1.1.1), bisa ditulis di sini atau ditambah belakangan.</p>'}`;
}
function bindDaftarBab(root, D, ulang) {
  $$('[data-cara]', root).forEach((b) => (b.onclick = () => { D.cara = b.dataset.cara; ulang(); }));
  if ($('#db-teks')) $('#db-teks').oninput = (e) => { D.outline = e.target.value; $('#db-hasil').innerHTML = hasilBab(D.outline); };
  const pakai = async (r) => {
    if (!r) return;
    const lama = { outline: D.outline, dari: D.dari };
    Object.assign(D, { outline: r.teks, dari: r.nama, cara: 'ketik' }); ulang();
    if (lama.outline.trim()) toastAction('Daftar sebelumnya diganti isi file.', 'Urungkan', () => { Object.assign(D, lama); if ($('#db-teks')) ulang(); });
  };
  if ($('#db-pick')) $('#db-pick').onclick = async () => pakai(await call('outline:pick').catch(() => null));
  if ($('#db-drop')) bindDrop($('#db-drop'), async (f) => pakai(await call('outline:read', f.name, new Uint8Array(await f.arrayBuffer())).catch(() => null)));
}

function viewNew(v) {
  const N = S.nw;
  v.innerHTML = `<div class="baru-p"><div class="atas"><button class="kotak" id="n-back" aria-label="Kembali ke semua proyek">${ik('kembali')}</button><h1>Proyek baru</h1></div>
    <form id="wf" class="dua"><section class="card pad">
      <div><label class="f" for="n-title">Nama proyek</label><input class="input" id="n-title" name="title" value="${esc(N.title)}" placeholder="Manual Book Modul Finance"></div>
      <div><label class="f" for="n-url">Alamat aplikasi yang direkam</label><input class="input" id="n-url" name="url" value="${esc(N.url)}" placeholder="http://alamat-aplikasi"></div>
      <div><div class="f">Kerangka buku</div>${pilihan('k', [['kosong', 'Kosong', 'Susun bab sendiri'], ['tempel', 'Isi daftar bab', 'Ketik atau import file'], ['cadangan', 'Dari cadangan', 'File .juknisia']], N.k)}
        ${N.k === 'tempel' ? daftarBabHtml(N) : ''}
        ${N.k === 'cadangan' ? '<p class="small muted" style="margin-top:8px">File cadangan dipilih setelah kamu klik Buat proyek. Nama, alamat, dan format yang kamu isi di sini menggantikan yang ada di cadangan.</p>' : ''}</div>
      <div class="garis"><div class="row" style="margin-bottom:4px"><div class="f" style="margin:0">Format dokumen</div><span class="pill p-belum">Opsional</span></div><p class="small muted" style="margin-bottom:10px">Boleh dilewati, bisa diganti kapan saja di Pengaturan proyek.</p>${formatHtml(N)}</div>
      <div class="acts"><button type="button" class="btn" id="n-batal">Batal</button><button class="btn pri" type="submit">Buat proyek</button></div></section>
      <aside class="contoh" aria-label="Contoh format">${contohHalaman(N)}</aside></form></div>`;
  const f = $('#wf');
  f.oninput = (e) => { if (['title', 'url'].includes(e.target.name)) N[e.target.name] = e.target.value; };
  bindDaftarBab(v, N, render);
  $('#n-back').onclick = $('#n-batal').onclick = () => buka('home');
  $$('[data-k]', v).forEach((b) => (b.onclick = () => { N.k = b.dataset.k; render(); }));
  bindFormat(v, N, render);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const nama = N.title.trim(); const url = rapikanUrl(N.url);
    if (!nama && N.k !== 'cadangan') { toast('Isi nama proyeknya dulu.', true); return $('#n-title').focus(); }
    if (url && !/^(https?|file):\/\/./i.test(url)) { toast('Alamat aplikasi harus diawali http:// atau https://', true); return $('#n-url').focus(); }
    let id;
    if (N.k === 'cadangan') {
      id = await call('backup:load'); if (!id) return;
      if (nama || url) await call('books:update', id, { title: nama || undefined, app_url: url || undefined });
    } else {
      id = (await call('books:create', nama, '', url)).id;
      if (N.k === 'tempel' && N.outline.trim() && !(await call('tree:import', id, N.outline))) toast('Daftar babnya belum terbaca. Tambah babnya lewat Impor kerangka.', true);
    }
    if (N.src === 'word' && N.word) await call('format:set', id, N.word);
    if (N.src === 'salin' && N.salin) await call('format:set', id, { salin: N.salin });
    S.nw = null; await openProject(id);
  };
}

// =====================================================================
// SAMPAH (dashboard: proyek, di dalam proyek: bab dan sub bab)
// =====================================================================
function viewTrash(v) {
  const id = S.inProject ? S.bookId : null; const L = S.trash || [];
  const hari = S.settings.trash_days === '10' ? 10 : 30;
  const buku = id && S.books.find((b) => b.id === id);
  const baris = (x) => {
    const muka = id ? `<div class="no">${esc(x.deleted_no || ['', 'Bab', 'Sub bab', 'Bagian'][x.level])}</div>` : `<div class="cov c${(x.id - 1) % 3}">Buku<br>Panduan</div>`;
    const asal = !id ? `Proyek, ${x.parts} bagian` : x.level === 1 ? `Bab, berisi ${x.isi} sub bab` : x.level === 2 ? `Sub bab dari ${x.induk}, berisi ${[x.langkah ? x.langkah + ' langkah' : '', x.isi || !x.langkah ? x.isi + ' bagian' : ''].filter(Boolean).join(' dan ')}` : `Bagian dari ${x.induk}, ${x.langkah ? x.langkah + ' langkah' : 'belum direkam'}`;
    return `<div class="sb">${muka}<div class="t"><b>${esc(x.title)}</b><span>${esc(asal)}</span></div><div class="w">Dihapus ${hariIni(x.deleted_at).replace(/^[HK]/, (c) => c.toLowerCase())}</div><div class="w sisa ${x.sisa <= 3 ? 'dkt' : ''}">${x.sisa ? x.sisa + ' hari lagi' : 'Dihapus saat aplikasi dibuka lagi'}</div><button class="btn" data-back="${x.id}">Pulihkan</button><button class="link merah" data-purge="${x.id}">Hapus permanen</button></div>`;
  };
  v.innerHTML = `<div class="page-head"><div class="t">${buku ? `<div class="kecil">${esc(buku.title)}</div>` : ''}<h1>${id ? 'Sampah bab dan subbab' : 'Sampah proyek'}</h1><p>${id ? 'Hanya berisi yang dihapus dari proyek ini. Pulihkan untuk mengembalikan ke tempat semula.' : 'Proyek yang dihapus masih bisa dipulihkan sebelum waktunya habis.'}</p></div>
      ${L.length ? '<button class="btn dan" id="t-empty">Kosongkan sampah</button>' : ''}</div>
    <section class="card"><div class="sb-h"><b>${L.length} ${id ? 'item' : 'proyek'}</b>${id ? `<span class="muted">Terhapus otomatis setelah ${hari} hari</span>` : `<div class="row"><span class="muted">Hapus otomatis setelah</span><div class="dua-p" role="radiogroup" aria-label="Hapus otomatis setelah">${[10, 30].map((h) => `<button role="radio" aria-checked="${h === hari}" class="${h === hari ? 'on' : ''}" data-hari="${h}">${h} hari</button>`).join('')}</div></div>`}</div>
      ${L.map(baris).join('') || `<div class="empty"><h3>Sampah kosong</h3><p class="muted">${id ? 'Bab atau bagian yang kamu hapus dari proyek ini muncul di sini.' : 'Proyek yang kamu hapus muncul di sini.'}</p></div>`}</section>
    ${L.length ? `<p class="small muted" style="margin-top:20px">${id ? 'Langkah dan gambar rekaman di dalamnya ikut terhapus.' : 'Bab, subbab, dan gambar rekaman di dalamnya ikut terhapus.'} Kalau berisi data sensitif, pakai Hapus permanen supaya tidak menunggu.</p>` : ''}`;
  const muat = async () => { await loadBooks(); await buka('trash'); };
  const punya = (el) => L.find((x) => x.id === +(el.dataset.back || el.dataset.purge));
  $$('[data-back]', v).forEach((b) => (b.onclick = async () => {
    const x = punya(b); const ikut = await call('trash:restore', id, x.id); await muat();
    toast(`“${x.title}” dipulihkan.${ikut && ikut.length ? ` Induknya (${ikut.join(', ')}) ikut dipulihkan.` : ''}`);
  }));
  $$('[data-purge]', v).forEach((b) => (b.onclick = async () => {
    const x = punya(b);
    if (!(await confirmBox(`Hapus permanen “${x.title}”?`, 'Semua isi dan gambar rekamannya dihapus dari laptop ini dan tidak bisa dikembalikan.', 'Hapus permanen'))) return;
    await call('trash:purge', id, x.id); await muat();
  }));
  if ($('#t-empty')) $('#t-empty').onclick = async () => {
    if (!(await confirmBox('Kosongkan sampah?', `${L.length} ${id ? 'item' : 'proyek'} beserta gambar rekamannya dihapus dan tidak bisa dikembalikan.`, 'Kosongkan'))) return;
    await call('trash:empty', id); await muat();
  };
  $$('[data-hari]', v).forEach((b) => (b.onclick = async () => {
    const h = +b.dataset.hari; if (h === hari) return;
    const n = h < hari ? await call('trash:overdue', h) : 0;
    if (n && !(await confirmBox(`Ubah jadi ${h} hari?`, `${n} isi sampah (termasuk di dalam proyek) sudah lebih dari ${h} hari, jadi akan dihapus permanen saat Juknisia dibuka lagi.`, `Pakai ${h} hari`))) return;
    S.settings = await call('settings:set', { trash_days: h }); await muat();
  }));
}

// =====================================================================
// BUKU PANDUAN (KERANGKA)
// =====================================================================
function viewBook(v) {
  const book = S.books.find((b) => b.id === S.bookId);
  if (!book) return buka('home');
  const parts = partsOf(S.tree);
  const c = counts(S.tree);
  const cek = parts.filter((n) => n.cek); const tunda = parts.filter((n) => n.pending); const lama = parts.filter((n) => n.status === 'update' || n.status === 'gagal'); const belum = parts.filter((n) => n.status === 'belum');
  const kartu = [];
  if (cek.length) kartu.push(['am', 'Cek posisi blur', `${cek.reduce((k, n) => k + n.cek, 0)} gambar di ${cek[0].number} ${cek[0].title}${cek.length > 1 ? ` dan ${cek.length - 1} bagian lain` : ''}. Ekspor ditahan sampai ini dicek.`, 'Buka langkahnya', () => cekBlur(cek[0].id)]);
  if (tunda.length) kartu.push(['', 'Rekaman baru belum dipakai', `${tunda[0].number} ${tunda[0].title}${tunda[0].pending.error ? ' gagal diputar' : ' belum selesai diputar'}. Isi lama masih tampil di buku.`, 'Coba lagi', () => processRecording(tunda[0].pending.id, tunda[0].id)]);
  if (lama.length) kartu.push(['', `${lama.length} bagian perlu diperbarui`, `Mulai dari ${lama[0].number} ${lama[0].title}.`, 'Lihat bagiannya', () => pilihBagian(lama[0].id)]);
  if (belum.length) kartu.push(['', 'Lanjut merekam', `${belum[0].number} ${belum[0].title} belum direkam${belum.length > 1 ? `, begitu juga ${belum.length - 1} bagian lain` : ''}.`, 'Rekam sekarang', () => startRecording(belum[0].id)]);
  if (parts.length && c.final === parts.length) kartu.push(['', 'Semua bagian sudah final', 'Buku ini siap diekspor ke Word atau PDF.', 'Ekspor buku', () => buka('export')]);
  if (!parts.length) kartu.push(['', 'Susun kerangka dulu', 'Tempel daftar heading dari dokumen yang sudah ada, atau tambah bab satu per satu.', 'Impor kerangka', importFlow]);

  v.innerHTML = `
  <div class="page-head">
    <div class="t"><button class="balik" data-nav="home">${ik('kembali', 16)}Semua proyek</button>
      <h1>${esc(book.title)} <button class="icon-btn" id="b-rename" title="Ubah nama proyek" aria-label="Ubah nama proyek">✎</button></h1></div>
    <input class="input" id="search" style="width:240px" placeholder="Cari bagian atau langkah" aria-label="Cari bagian atau langkah" value="${esc(S.q)}">
    <button class="btn" id="b-add">Tambah bagian</button>
  </div>
  <section class="perhatian" aria-label="Perlu perhatian">
    <div class="maju-b"><div class="row between"><b>Kemajuan buku</b><strong>${c.final} dari ${parts.length}</strong></div>${segmen(c.final, parts.length, 'gelap')}<span>bagian sudah final</span></div>
    ${kartu.slice(0, 2).map(([w, j, t, a], i) => `<button class="info ${w}" data-info="${i}"><b>${esc(j)}</b><span>${esc(t)}</span><u>${esc(a)}</u></button>`).join('')}
  </section>
  <div class="book-grid">
    <section class="card kerangka"><div class="card-h polos">Kerangka <div class="row"><button class="link" id="b-import">Impor kerangka</button><button class="link" id="b-addbab">Tambah bab</button></div></div><div class="tree" id="tree"></div></section>
    <section class="card detail" id="detail"></section>
  </div>`;
  $$('[data-info]', v).forEach((b) => (b.onclick = () => kartu[+b.dataset.info][4]()));

  $('#b-rename').onclick = async () => {
    const r = await modal({ title: 'Ubah proyek', fields: [{ name: 'title', label: 'Nama proyek', value: book.title }, { name: 'subtitle', label: 'Keterangan (tampil di sampul)', value: book.subtitle, placeholder: 'mis. Sinersia ERP · Ver.01' }] });
    if (!r || !r.title.trim()) return;
    await call('books:update', S.bookId, { title: r.title.trim(), subtitle: r.subtitle.trim() });
    await loadBooks(); render();
  };
  let qT;
  $('#search').oninput = (e) => {
    S.q = e.target.value; renderTree($('#tree'));
    // cari juga di isi langkah (teks, caption, nama tombol), bukan hanya judul
    clearTimeout(qT);
    qT = setTimeout(async () => {
      const q = S.q; S.qHits = null;
      if (S.bookId && q.trim().length >= 2) S.qHits = new Set(await call('search:steps', S.bookId, q));
      if (q === S.q && S.view === 'book') renderTree($('#tree'));
    }, 250);
  };
  $('#b-import').onclick = importFlow;
  $('#b-addbab').onclick = async () => {
    const r = await modal({ title: 'Bab baru', fields: [{ name: 't', label: 'Judul bab', placeholder: 'mis. Menu HR Management' }] });
    if (r && r.t.trim()) { await call('node:add', S.bookId, null, 1, r.t.trim()); await refreshTree(); render(); }
  };
  $('#b-add').onclick = async () => {
    const subs = S.tree.filter((n) => n.level === 2);
    if (!subs.length) return toast('Buat bab dan sub bab dulu, atau pakai Impor kerangka.', true);
    const sel = S.selectedId && byId(S.selectedId);
    const def = sel ? (sel.level === 3 ? sel.parent_id : sel.level === 2 ? sel.id : subs[0].id) : subs[subs.length - 1].id;
    const r = await modal({
      title: 'Tambah bagian', text: 'Satu bagian = satu submenu yang nanti direkam, misal “Manual Adjustment”.',
      html: `<label class="f">Masuk ke sub bab</label><select class="input" id="m-sub">${subs.map((s) => `<option value="${s.id}" ${s.id === def ? 'selected' : ''}>${esc(s.number)} ${esc(s.title)}</option>`).join('')}</select>`,
      fields: [{ name: 't', label: 'Judul bagian' }], ok: 'Tambah'
    });
    if (!r || !r.t.trim()) return;
    const subId = +($('#m-sub') ? $('#m-sub').value : def);
    S.selectedId = await call('node:add', S.bookId, subId, 3, r.t.trim());
    S.closed.delete(subId);
    await refreshTree(); render();
  };
  renderTree($('#tree'));
  renderDetail($('#detail'));
}

async function pilihBagian(id) { S.selectedId = id; await loadDetail(); render(); const el = $('.tree .sel'); if (el) el.scrollIntoView({ block: 'center' }); }
// langsung ke langkah pertama yang posisi blurnya belum dicek
async function cekBlur(nodeId) {
  await openEditor(nodeId);
  const s = S.ed && S.ed.steps.find((x) => x.blur_check && !x.hidden);
  if (s) { S.ed.selId = s.id; render(); }
}

function treeVisible() {
  const q = S.q.trim().toLowerCase();
  if (!q) return null;
  const keep = new Set();
  for (const n of S.tree) {
    if (n.title.toLowerCase().includes(q) || n.number.includes(q) || (S.qHits && S.qHits.has(n.id))) {
      keep.add(n.id);
      let p = n.parent_id; while (p) { keep.add(p); p = (byId(p) || {}).parent_id; }
      if (n.level < 3) for (const k of S.tree) if (k.parent_id === n.id || (byId(k.parent_id) || {}).parent_id === n.id) keep.add(k.id);
    }
  }
  return keep;
}

function renderTree(el) {
  const babs = S.tree.filter((n) => n.level === 1);
  if (!babs.length) {
    el.innerHTML = `<div class="empty"><h3>Kerangka masih kosong</h3><p class="muted">Tambah bab lewat tombol <b>Tambah bab</b>, atau tempel daftar heading dokumen lewat <b>Impor kerangka</b>.</p></div>`;
    return;
  }
  const vis = treeVisible();
  const show = (n) => !vis || vis.has(n.id);
  const caret = (n) => `<span class="car ${S.closed.has(n.id) && !vis ? 'closed' : ''}" data-tog="${n.id}">▼</span>`;
  const acts = (n) => `<span class="acts"><button class="icon-btn" data-act="rename" data-id="${n.id}" title="Ubah nama">✎</button><button class="icon-btn" data-act="up" data-id="${n.id}" title="Naikkan">↑</button><button class="icon-btn" data-act="down" data-id="${n.id}" title="Turunkan">↓</button><button class="icon-btn" data-act="del" data-id="${n.id}" title="Pindahkan ke Sampah" aria-label="Pindahkan ke Sampah">${ik('sampah', 15)}</button></span>`;
  // sub bab dan bagian sama-sama bisa dipilih dan direkam
  const ujung = (n) => (!n.recording ? `<button class="link" data-rek="${n.id}">Rekam sekarang</button>` : `<span class="lg">${n.step_count} langkah</span><span class="pill p-${n.cek ? 'update' : n.status}">${n.cek ? 'Cek blur' : STATUS_LABEL[n.status]}</span>`);
  let h = '';
  for (const b of babs) {
    if (!show(b)) continue;
    h += `<div class="tr l1">${caret(b)}<span class="t">${esc(b.label)} ${esc(b.title)}</span>${acts(b)}</div>`;
    if (S.closed.has(b.id) && !vis) continue;
    for (const s of S.tree.filter((n) => n.parent_id === b.id)) {
      if (!show(s)) continue;
      h += `<div class="tr l2 ${S.selectedId === s.id ? 'sel' : ''}" data-node="${s.id}">${caret(s)}<span class="t">${esc(s.number)} ${esc(s.title)}</span>${acts(s)}${ujung(s)}</div>`;
      if (S.closed.has(s.id) && !vis) continue;
      for (const k of S.tree.filter((n) => n.parent_id === s.id)) {
        if (!show(k)) continue;
        h += `<div class="tr l3 ${S.selectedId === k.id ? 'sel' : ''}" data-node="${k.id}"><span class="t">${esc(k.number)} ${esc(k.title)}</span>${acts(k)}${ujung(k)}</div>`;
      }
      if (!vis) h += `<div class="add-row"><button data-add-part="${s.id}">+ Bagian</button></div>`;
    }
    if (!vis) h += `<div class="add-row l2"><button data-add-sub="${b.id}">+ Sub bab</button></div>`;
  }
  el.innerHTML = h || '<p class="muted" style="padding:20px">Tidak ada yang cocok dengan pencarian.</p>';

  $$('[data-tog]', el).forEach((c) => (c.onclick = () => { const id = +c.dataset.tog; S.closed.has(id) ? S.closed.delete(id) : S.closed.add(id); renderTree(el); }));
  $$('[data-node]', el).forEach((n) => (n.onclick = async (e) => {
    if (e.target.closest('[data-act], [data-rek], [data-tog]')) return;
    S.selectedId = +n.dataset.node; await loadDetail(); renderTree(el); renderDetail($('#detail'));
  }));
  $$('[data-rek]', el).forEach((b) => (b.onclick = () => startRecording(+b.dataset.rek)));
  $$('[data-add-sub]', el).forEach((b) => (b.onclick = async () => {
    const r = await modal({ title: 'Sub bab baru', fields: [{ name: 't', label: 'Judul sub bab', placeholder: 'mis. Attendance' }] });
    if (r && r.t.trim()) { await call('node:add', S.bookId, +b.dataset.addSub, 2, r.t.trim()); await refreshTree(); render(); }
  }));
  $$('[data-add-part]', el).forEach((b) => (b.onclick = async () => {
    const r = await modal({ title: 'Bagian baru', text: 'Satu bagian = satu submenu yang nanti direkam, misal “Manual Adjustment”.', fields: [{ name: 't', label: 'Judul bagian' }], ok: 'Tambah' });
    if (r && r.t.trim()) { S.selectedId = await call('node:add', S.bookId, +b.dataset.addPart, 3, r.t.trim()); await refreshTree(); render(); }
  }));
  $$('[data-act]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); nodeAction(+b.dataset.id, b.dataset.act); }));
}

async function nodeAction(id, act) {
  const n = byId(id);
  if (act === 'rename') {
    const r = await modal({ title: 'Ubah nama', fields: [{ name: 't', label: 'Judul', value: n.title }] });
    if (r && r.t.trim()) await call('node:update', id, { title: r.t.trim() });
  } else if (act === 'up' || act === 'down') {
    await call('node:move', id, act === 'up' ? -1 : 1);
  } else if (act === 'del') {
    await call('node:delete', id);
    toastAction(`“${n.title}” dipindahkan ke Sampah.`, 'Urungkan', async () => { await call('trash:restore', S.bookId, id); await refreshTree(); if (S.view === 'book') render(); });
    if (S.selectedId === id) S.selectedId = null;
  }
  await refreshTree(); render();
}

function renderDetail(el) {
  const n = S.selectedId && byId(S.selectedId);
  if (!n || n.level === 1) {
    el.innerHTML = `<div class="sec"><div class="num">CARA PAKAI</div><h2>Mulai dari satu sub bab atau bagian</h2>
      <ol class="muted small" style="padding-left:18px;line-height:1.9">
        <li>Susun kerangka: Bab → Sub bab → Bagian (bagian boleh tidak ada).</li>
        <li>Pilih satu sub bab atau bagian di kerangka.</li>
        <li>Klik <b>Rekam</b>, kerjakan menunya seperti biasa.</li>
        <li>Klik <b>Selesai</b>. Juknisia memutar ulang, ambil gambar, dan menulis kalimatnya.</li>
        <li>Cek di editor, lalu ekspor ke Word atau PDF.</li>
      </ol></div>
      <div class="sec"><div class="hint"><b>Belum punya data asli?</b>Pakai situs demo saat memulai rekaman.</div></div>`;
    return;
  }
  const steps = S.detailSteps;
  const sections = steps.filter((s) => s.type === 'section');
  const real = steps.filter((s) => s.type !== 'section' && !s.hidden);
  const shots = real.filter((s) => s.shot_path).length;
  const rec = n.recording;
  const has = rec && real.length;
  // gambar contoh: langkah pertama setelah pindah dari halaman awal (biasanya login). Yang diblur hanya versi blurnya.
  const aman = real.filter((s) => s.rendered_path || (s.shot_path && !(s.redactions || []).length));
  const contoh = aman.find((s) => s.url !== real[0].url && s.type !== 'navigate') || aman[0];
  el.innerHTML = `
    ${contoh ? `<div class="gbr-d" style="background-image:url('${lk(contoh.rendered_path || contoh.shot_path)}')"></div>` : ''}
    <div class="sec"><div class="num">${esc(n.number)}</div><h2>${esc(n.title)}</h2>
      <p class="muted small">${has ? `${real.length} langkah, ${shots} gambar. Direkam ${hariIni(rec.created_at).replace(/^[HK]/, (c) => c.toLowerCase())}.` : 'Belum direkam.'}</p>
      ${rec && rec.status === 'failed' && rec.error ? `<div class="err-box"><b>Replay terakhir gagal.</b><br>${esc(rec.error)}</div>` : ''}
    </div>
    ${n.pending ? `<div class="sec"><div class="hint warn-box"><b>Ada rekaman baru yang belum dipakai</b>${n.pending.error ? 'Replay gagal: ' + esc(n.pending.error) : 'Rekaman ini belum selesai diputar ulang.'} Isi lama tetap dipakai di buku.</div>
      <div class="stack" style="margin-top:10px"><button class="btn sm blk" id="d-ptry">Coba lagi</button>${n.pending.status === 'ready' && n.pending.replayed_at ? '<button class="btn sm blk" id="d-puse">Pakai rekaman baru</button>' : ''}<button class="btn sm blk" id="d-pedit">Buka rekaman baru</button><button class="btn sm blk" id="d-pdrop">Buang rekaman baru</button></div></div>` : ''}
    ${sections.length ? `<div class="sec"><div class="small muted" style="font-weight:600">Isi bagian</div><div class="chip-list">${sections.map((s, i) => `<div>${LETTERS[i]}. ${esc(s.section_title)}</div>`).join('')}</div></div>` : ''}
    <div class="sec stack">
      ${has ? '<button class="btn pri blk" id="d-edit">Buka editor</button><div class="dua-b"><button class="btn" id="d-replay">Perbarui gambar</button><button class="btn" id="d-rec">Rekam ulang</button></div>'
        : '<button class="btn pri blk" id="d-rec">Rekam ' + (n.level === 2 ? 'sub bab' : 'bagian') + ' ini</button>'}
      ${has ? `<button class="link mut" id="d-flag">${n.needs_update ? 'Hapus tanda “perlu update”' : 'Tandai perlu update'}</button>` : ''}
      ${has ? '<div class="small muted" style="text-align:center">Perbarui gambar memutar ulang langkahnya, teks tidak berubah.</div>' : ''}
    </div>`;
  const ed = $('#d-edit'); if (ed) ed.onclick = () => openEditor(n.id);
  $('#d-rec').onclick = () => startRecording(n.id);
  const rp = $('#d-replay'); if (rp) rp.onclick = () => updateScreens(n.id);
  if (n.pending) {
    $('#d-ptry').onclick = () => processRecording(n.pending.id, n.id);
    if ($('#d-puse')) $('#d-puse').onclick = async () => {
      if (!(await confirmBox('Pakai rekaman baru?', 'Isi lama bagian ini diganti dan tidak bisa dikembalikan.', 'Pakai rekaman baru'))) return;
      await call('rec:use', n.pending.id); await refreshTree(); render();
    };
    $('#d-pedit').onclick = () => openEditor(n.id, true);
    $('#d-pdrop').onclick = async () => {
      if (!(await confirmBox('Buang rekaman baru?', 'Rekaman yang belum dipakai ini dihapus. Isi lama tidak berubah.', 'Buang'))) return;
      await call('rec:discard', n.id); await refreshTree(); render();
    };
  }
  const fl = $('#d-flag'); if (fl) fl.onclick = async () => { await call('node:update', n.id, { needs_update: n.needs_update ? 0 : 1 }); await refreshTree(); render(); };
}

async function importFlow() {
  const D = { outline: '', cara: 'ketik' }; const root = $('#modal-root');
  const lanjut = await new Promise((selesai) => {
    const gambar = () => {
      root.innerHTML = `<div class="bg"><div class="modal lebar" role="dialog" aria-modal="true" aria-label="Impor kerangka"><h3>Impor kerangka</h3><p class="muted">Ditambahkan di bawah bab yang sudah ada.</p>${daftarBabHtml(D)}
        <div class="acts"><button class="btn" id="ik-batal">Batal</button><button class="btn pri" id="ik-ok">Tambahkan</button></div></div></div>`;
      bindDaftarBab(root, D, gambar);
      $('#ik-batal').onclick = () => selesai(false);
      $('#ik-ok').onclick = () => (Kerangka.baca(D.outline).length ? selesai(true) : toast('Isi daftar babnya dulu, atau pilih file.', true));
      if ($('#db-teks')) $('#db-teks').focus();
    };
    gambar();
  });
  root.innerHTML = '';
  if (!lanjut) return;
  const n = await call('tree:import', S.bookId, D.outline);
  toast(`${n} judul ditambahkan ke kerangka.`);
  await refreshTree(); render();
}

// =====================================================================
// REKAMAN (daftar semua bagian yang sudah direkam)
// =====================================================================
function viewRecordings(v) {
  const rows = partsOf(S.tree).filter((n) => n.recording);
  v.innerHTML = `<div class="page-head"><div class="t"><h1>Rekaman</h1><p>Semua bagian yang sudah direkam di buku ini. Klik satu baris untuk membuka editornya.</p></div></div>
  <section class="card">${rows.length ? `<table class="list"><tr><th>Bagian</th><th>Langkah</th><th>Direkam</th><th>Status</th><th></th></tr>
    ${rows.map((n) => `<tr class="click" data-open="${n.id}"><td><b>${esc(n.number)}</b> ${esc(n.title)}</td><td>${n.step_count || 0}</td><td class="muted utuh">${fmtDate(n.recording.created_at)}</td><td><span class="pill p-${n.status}">${STATUS_LABEL[n.status]}</span></td><td style="text-align:right"><button class="btn sm" data-rerec="${n.id}">Rekam ulang</button></td></tr>`).join('')}</table>`
    : '<div class="empty"><h3>Belum ada rekaman</h3><p class="muted">Pilih satu sub bab atau bagian di Buku panduan lalu klik Rekam.</p></div>'}</section>`;
  $$('[data-open]', v).forEach((r) => (r.onclick = (e) => { if (e.target.closest('[data-rerec]')) return; openEditor(+r.dataset.open); }));
  $$('[data-rerec]', v).forEach((b) => (b.onclick = () => startRecording(+b.dataset.rerec)));
}

// =====================================================================
// MODE REKAM
// =====================================================================
async function startRecording(nodeId) {
  const n = byId(nodeId);
  const demo = S.info.demoUrl;
  const r = await modal({
    title: `Rekam ${n.number} ${n.title}`,
    text: 'Browser akan terbuka di alamat ini. Login cukup sekali, sesi disimpan untuk rekaman berikutnya. Kontrol rekam (Bagian baru, Jeda, Selesai) muncul melayang di bawah halaman.',
    html: `<div class="row wrap" style="margin-top:12px"><button type="button" class="btn sm" data-fill="url" data-val="${esc(demo)}">Pakai situs demo</button></div>`,
    fields: [{ name: 'url', label: 'Alamat awal', value: (S.books.find((b) => b.id === S.bookId) || {}).app_url || S.settings.last_url || demo, placeholder: 'https://sinersia.cnplus.lan/…' }],
    ok: 'Mulai rekam'
  });
  if (!r) return;
  const url = r.url.trim();
  try {
    const res = await call('rec:start', nodeId, url);
    S.rec = { recordingId: res.recordingId, nodeId, steps: res.steps, paused: false, startedAt: Date.now() };
    S.settings.last_url = url;
    go('record');
  } catch (_) { /* pesan sudah tampil */ }
}

function viewRecord(v) {
  const n = byId(S.rec.nodeId);
  const steps = S.rec.steps;
  const real = steps.filter((s) => s.type !== 'section');
  let lastIdx = -1; steps.forEach((s, i) => { if (s.type !== 'section') lastIdx = i; });
  let k = 0; let sec = 0;
  v.innerHTML = `<div class="rec-grid">
    <section class="card rec-hero">
      <span class="rec-badge ${S.rec.paused ? 'paused' : ''}"><span class="dot"></span>${S.rec.paused ? 'JEDA' : 'MEREKAM'} · <span id="clock">00:00</span></span>
      <h1>${esc(n.number)} ${esc(n.title)}</h1>
      <p class="muted" style="max-width:600px;line-height:1.6">Browser rekaman sudah terbuka. Kerjakan submenu ini seperti biasa: klik menu, isi formulir, simpan. Kontrol rekam ada di bawah halaman browser, jadi kamu tidak perlu bolak-balik ke jendela ini.</p>
      ${S.rec.iframe ? '<div class="hint warn-box" style="margin-bottom:14px"><b>Ada klik di dalam iframe</b>Klik itu tidak ikut terekam. Tambahkan nanti lewat “+ Langkah manual” di editor.</div>' : ''}
      <div class="tips">
        <div><b>+ Bagian baru</b>Klik setiap pindah fitur, jadi poin a, b, c di dokumen.</div>
        <div><b>Password aman</b>Isinya tidak pernah disimpan, diminta lagi saat replay.</div>
        <div><b>Salah klik?</b>Tidak masalah, bisa disembunyikan dan dilewati di editor.</div>
      </div>
    </section>
    <section class="card">
      <div class="card-h">Langkah terekam <small>${real.length}</small></div>
      <div class="steps-list" id="tl">
        ${steps.map((s, i) => s.type === 'section'
          ? `<div class="st-sec">${LETTERS[sec++]}. ${esc(s.section_title)}</div>`
          : `<div class="st ${i === lastIdx ? 'last' : ''}"><span class="n">${++k}</span><div><div>${esc(describe(s))}</div><div class="k">${esc(s.page_title || '')}</div></div></div>`).join('') || '<p class="muted small" style="padding:10px 4px">Belum ada langkah.</p>'}
      </div>
      <div class="rec-actions">
        <div class="row"><button class="btn" style="flex:1" id="r-sec">+ Bagian baru</button><button class="btn" style="flex:1" id="r-pause">${S.rec.paused ? 'Lanjutkan' : 'Jeda'}</button></div>
        <button class="btn pri blk" id="r-stop">Selesai & susun modul</button>
        <button class="btn sm blk" style="border:0;color:var(--mut)" id="r-cancel">Batalkan rekaman</button>
      </div>
    </section></div>`;
  const tl = $('#tl'); tl.scrollTop = tl.scrollHeight;
  $('#r-sec').onclick = async () => {
    const r = await modal({ title: 'Bagian baru', text: 'Jadi poin a, b, c di dokumen.', fields: [{ name: 't', label: 'Judul bagian', placeholder: 'mis. Menambahkan data absensi' }], ok: 'Tambah' });
    if (r && r.t.trim()) await call('rec:section', r.t.trim());
  };
  $('#r-pause').onclick = async () => { S.rec.paused = await call('rec:pause', !S.rec.paused); render(); };
  $('#r-stop').onclick = finishRecording;
  $('#r-cancel').onclick = async () => {
    if (!(await confirmBox('Batalkan rekaman?', 'Semua langkah yang sudah terekam akan dibuang.', 'Batalkan'))) return;
    await call('rec:cancel', S.rec.recordingId);
    S.rec = null; await refreshTree(); go('book');
  };
  tickClock();
}
let clockT;
function tickClock() {
  clearInterval(clockT);
  const tick = () => {
    const c = $('#clock'); if (!c || !S.rec) return clearInterval(clockT);
    const s = Math.floor((Date.now() - S.rec.startedAt) / 1000);
    c.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  tick(); clockT = setInterval(tick, 1000);
}

// Sebelum replay: hanya menanyakan kata sandi. Tombol mana yang ditekan ditentukan otomatis (shared/aturan.js)
// dan bisa diubah per langkah di editor. Kalau mode aman mati, pengguna diminta memastikan dulu.
// Mengembalikan kata sandi per langkah, atau null kalau pengguna membatalkan.
async function siapkanReplay(recordings) {
  if (S.settings.safe_replay === '0') {
    const semua = [];
    for (const r of recordings) semua.push(...(await call('steps:list', r.id)).filter((s) => s.type === 'click' && !Aturan.dilewati(s)));
    if (semua.length && !(await confirmBox('Mode aman sedang mati', `Semua tombol di rekaman akan benar-benar diklik (${semua.length} tombol): ${semua.map((s) => `“${s.label}”`).join(', ')}. Lanjutkan hanya kalau ini server testing.`, 'Klik semua'))) return null;
  }
  const grup = {};
  for (const r of recordings) for (const g of await call('rec:masked', r.id)) (grup[g.kunci] ||= { ...g, ids: [] }).ids.push(...g.ids);
  return askSecrets(Object.values(grup));
}

// Kata sandi untuk replay ditanya per akun (akun yang sama cukup sekali, walau dipakai di banyak bagian)
async function askSecrets(list) {
  if (!list.length) return {};
  const r = await modal({
    title: 'Kata sandi untuk putar ulang',
    text: 'Rekaman mengisi kolom rahasia. Isi sekali per akun supaya Juknisia bisa memutar ulang. Isinya hanya dipakai di memori dan tidak disimpan. Kolom yang dikosongkan akan dilewati.',
    fields: list.map((g, i) => ({ name: 'pw' + i, label: `${g.label || 'Kata sandi'}${g.akun ? ` untuk akun “${g.akun}”` : ''}`, type: 'password' })), ok: 'Lanjut', cancel: 'Lewati semua'
  });
  if (!r) return {};
  const out = {};
  list.forEach((g, i) => { if (r['pw' + i]) for (const id of g.ids) out[id] = r['pw' + i]; });
  return out;
}

let finishing = false;
async function finishRecording() {
  if (!S.rec || finishing) return;
  finishing = true;
  try {
    const { recordingId, nodeId } = S.rec;
    await call('rec:stop');
    const real = S.rec.steps.filter((s) => s.type !== 'section');
    S.rec = null;
    if (!real.length) { toast('Belum ada langkah yang terekam.', true); await call('rec:cancel', recordingId); await refreshTree(); return go('book'); }
    await processRecording(recordingId, nodeId);
  } finally { finishing = false; }
}

// memutar ulang rekaman baru lalu menulis kalimatnya; dipakai setelah merekam dan saat "Coba lagi"
async function processRecording(recordingId, nodeId) {
  await refreshTree();
  const n = byId(nodeId);
  const secrets = await siapkanReplay([{ id: recordingId, nama: `${n.number} ${n.title}` }]);
  if (!secrets) { toast('Rekaman tersimpan dan belum diputar ulang.'); S.selectedId = nodeId; await loadDetail(); return go('book'); }
  await runProcess(`Menyusun modul ${byId(nodeId).title}`, () => call('process:run', recordingId, { secrets }), nodeId, true);
}

async function updateScreens(nodeId) {
  const n = byId(nodeId);
  const secrets = await siapkanReplay([{ id: n.recording.id, nama: `${n.number} ${n.title}` }]);
  if (!secrets) return;
  await runProcess(`Memperbarui gambar ${n.title}`, () => call('replay:update', nodeId, { secrets }), nodeId, false);
}

async function runProcess(title, fn, nodeId, isNew) {
  S.proc = { title, label: 'Menyiapkan browser…', index: 0, total: 0 };
  go('process');
  let res;
  try { res = await fn(); } catch (_) { S.proc = null; await refreshTree(); return go('book'); }
  S.proc = null;
  S.selectedId = nodeId;
  await refreshTree();
  const rp = isNew ? res.replay : res;
  if ((isNew && res.cancelled) || (rp && rp.cancelled)) {
    const n = byId(nodeId);
    toast(isNew ? (n && n.pending ? 'Dibatalkan. Rekaman baru tetap tersimpan, isi lama tetap dipakai.' : 'Dibatalkan. Rekaman tetap tersimpan, klik Perbarui gambar kapan saja untuk melanjutkan.') : 'Pembaruan gambar dibatalkan. Gambar lama yang belum terganti tetap dipakai.');
    if (n && n.recording && n.step_count && !n.pending) return openEditor(nodeId);
    return go('book');
  }
  if (isNew && res.writer) toast(res.writer.used === 'ollama' ? 'Kalimat ditulis oleh AI lokal (Ollama).' : (res.writer.note || 'Kalimat dibuat dari template.'));
  if (rp && rp.ok) {
    const ds = rp.dangerSkipped || [];
    const lw = rp.bergantung || [];
    if (isNew && res.kurang) {
      const pakai = await confirmBox('Pakai rekaman baru?', `${lw.length} langkah (${lw.map((x) => x.step).join(', ')}) dilewati karena bergantung pada tombol yang tidak diklik di mode aman, jadi belum punya gambar. Kalau dipakai, isi lama bagian ini diganti dan tidak bisa dikembalikan.`, 'Pakai rekaman baru');
      if (!pakai) return go('book');
      await call('rec:use', byId(nodeId).pending.id); await refreshTree();
    }
    if (lw.length) toast(`${lw.length} langkah dilewati karena bergantung pada tombol yang ditahan mode aman. Gambarnya belum diperbarui.`);
    else if (ds.length) toast(`Mode aman: ${ds.length} tombol (${ds.map((d) => d.label).slice(0, 3).join(', ')}${ds.length > 3 ? ', …' : ''}) hanya difoto, tidak diklik, jadi data di aplikasi asli tidak berubah.`);
    else if (!isNew) toast('Gambar diperbarui.');
    return openEditor(nodeId);
  }
  go('book');
  await modal({ title: 'Putar ulang berhenti di tengah jalan', text: `${rp ? rp.error : ''} Buka editor untuk memperbaiki langkah yang salah, atau rekam ulang bagian ini.${isNew && byId(nodeId).pending ? ' Isi lama bagian ini tetap dipakai.' : ''}`, ok: 'Mengerti', cancel: '' });
}

function viewProcess(v) {
  const p = S.proc || {};
  const pct = p.total ? Math.round(((p.index + 1) / p.total) * 100) : 6;
  v.innerHTML = `<div class="card proc">
    <div class="spinner"></div>
    <h2 style="margin-top:20px;font-size:20px">${esc(p.title || 'Memproses…')}</h2>
    <div class="progress"><i style="width:${pct}%"></i></div>
    <div class="muted">${esc(p.label || '')}</div>
    <button class="btn" style="margin-top:18px" id="p-cancel" ${p.cancelling ? 'disabled' : ''}>${p.cancelling ? 'Membatalkan…' : 'Batalkan'}</button>
    <div class="hint" style="margin-top:22px;text-align:left"><b>Yang sedang terjadi</b>Juknisia membuka browser bersih, mengulang setiap langkah, memberi kotak merah pada elemen yang diklik, menyamarkan data sensitif (email, nomor HP, nominal, NIK), lalu menulis kalimat penjelasannya.</div>
  </div>`;
  $('#p-cancel').onclick = async () => {
    if (!S.proc) return;
    S.proc.cancelling = true; S.proc.label = 'Menghentikan proses…'; render();
    try { await api.call('process:cancel'); } catch (_) {}
  };
}

// =====================================================================
// EDITOR REVIEW
// =====================================================================
async function openEditor(nodeId, pending = false) {
  const n = byId(nodeId);
  if (!n || !n.recording) return;
  const recId = pending && n.pending ? n.pending.id : n.recording.id;
  const steps = await call('steps:list', recId);
  const first = steps.find((s) => s.type !== 'section');
  const keep = S.ed && S.ed.recId === recId && S.ed.selId;
  S.ed = { nodeId, recId, pending: recId !== n.recording.id, steps, selId: keep || (first ? first.id : 'intro'), drawing: null };
  S.selectedId = nodeId;
  go('editor');
  for (const s of steps) if (s.redactions && s.redactions.length && !s.rendered_path && s.shot_path) await renderRedactions(s);
}
async function reloadSteps() { S.ed.steps = await call('steps:list', S.ed.recId); }
function patchStep(id, f) { const s = S.ed.steps.find((x) => x.id === id); if (s) Object.assign(s, f); }

// nomor urut langkah di dalam bagiannya, dan nomor gambar per bab
function numbering() {
  const n = byId(S.ed.nodeId);
  let fig = 0;
  for (const x of S.tree) { if (x.id === n.id) break; if (x.bagian && x.bab_index === n.bab_index) fig += x.step_count || 0; }
  const map = {}; let sec = -1; let k = 0;
  for (const s of S.ed.steps) {
    if (s.type === 'section') { sec++; k = 0; map[s.id] = { letter: LETTERS[sec] }; continue; }
    if (s.hidden) { map[s.id] = { hidden: true, sec }; continue; }
    k++; if (s.shot_path) fig++;
    map[s.id] = { k, fig: s.shot_path ? `${n.bab_index}.${fig}` : '', sec };
  }
  return map;
}

function viewEditor(v) {
  const n = byId(S.ed.nodeId);
  const steps = S.ed.steps;
  const num = numbering();
  const realCount = steps.filter((s) => s.type !== 'section' && !s.hidden).length;
  const ktx = Aturan.konteks(steps); const aman = S.settings.safe_replay !== '0';
  const sub = byId(n.parent_id); const bab = S.tree.find((x) => x.level === 1 && x.bab_index === n.bab_index);
  const sembunyi = steps.filter((s) => s.type !== 'section' && s.hidden);
  const buka_ = S.ed.showHidden || sembunyi.some((s) => s.id === S.ed.selId);

  let list = `<div class="it intro ${S.ed.selId === 'intro' ? 'on' : ''}" data-sel="intro"><div class="th">¶</div><div class="tx"><span>Paragraf pembuka</span></div></div>`;
  for (const s of steps) {
    if (s.type === 'section') { list += `<div class="g">${num[s.id].letter}. <input value="${esc(s.section_title)}" data-sec-title="${s.id}" aria-label="Judul bagian"><button class="icon-btn" data-sec-del="${s.id}" title="Hapus judul bagian (langkah tetap ada)">✕</button></div>`; continue; }
    if (s.hidden && !buka_) continue;
    const img = s.rendered_path || s.shot_path;
    const cat = s.hidden ? ['', 'Disembunyikan'] : s.status === 'gagal' ? ['merah', 'Gagal diputar'] : s.blur_check ? ['am', 'Cek posisi blur'] : s.status === 'dilewati' ? ['am', 'Dilewati, gambar lama'] : aman && !Aturan.dilewati(s) && Aturan.ditahan(s, ktx) && !(Aturan.jenis(s, ktx) === 'ragu' && s.role === 'link') ? ['', 'Difoto saja'] : null;
    list += `<div class="it ${S.ed.selId === s.id ? 'on' : ''} ${s.hidden ? 'hid' : ''}" data-sel="${s.id}"><div class="th" style="${img ? `background-image:url('${lk(img)}')` : ''}"></div><div class="tx"><span>${s.hidden ? '' : num[s.id].k + '. '}${esc(describe(s).replace(/[“”]/g, ''))}</span>${cat ? `<small class="${cat[0]}">${cat[1]}</small>` : ''}</div></div>`;
  }
  if (sembunyi.length) list += `<div class="semb"><span>${sembunyi.length} langkah disembunyikan</span><button class="link" id="e-hid">${buka_ ? 'Tutup' : 'Tampilkan'}</button></div>`;

  v.innerHTML = `
  <header class="bar ed-head">
    <button class="kotak" data-nav="book" aria-label="Kembali ke buku panduan">${ik('kembali')}</button>
    <div class="t"><small>${bab ? esc(bab.label) : ''}${sub && sub.level === 2 ? `, ${esc(sub.number)} ${esc(sub.title)}` : ''}</small><h1 title="${esc(n.number)} ${esc(n.title)}"><span class="satu">${esc(n.number)} ${esc(n.title)}</span> <span class="pill p-${S.ed.pending ? 'update' : n.status}">${S.ed.pending ? 'Rekaman baru, belum dipakai' : STATUS_LABEL[n.status]}</span></h1></div>
    <button class="link" id="e-ai">Tulis ulang teks</button>
    <button class="btn ${S.ed.pending ? 'pri' : ''}" id="e-replay">${S.ed.pending ? 'Coba putar ulang lagi' : 'Perbarui gambar'}</button>
    ${S.ed.pending ? '' : `<button class="btn pri" id="e-final">${n.is_final ? 'Batalkan final' : 'Tandai final'}</button>`}
  </header>
  <div class="ed">
    <aside class="ed-kiri" aria-label="Daftar langkah"><div class="row between"><h2>${realCount} langkah</h2><button class="link" id="e-manual">Tambah manual</button></div><div class="ed-list">${list}</div></aside>
    <section class="ed-tengah" id="ed-main"></section>
    <aside class="ed-kanan" id="ed-kanan" aria-label="Isi langkah"></aside>
  </div>`;
  if ($('#e-hid')) $('#e-hid').onclick = () => { S.ed.showHidden = !buka_; if (buka_ && sembunyi.some((s) => s.id === S.ed.selId)) S.ed.selId = 'intro'; render(); };
  $('#e-replay').onclick = () => (S.ed.pending ? processRecording(S.ed.recId, n.id) : updateScreens(n.id));
  $('#e-manual').onclick = async () => {
    const after = typeof S.ed.selId === 'number' ? S.ed.selId : null;
    const r = await modal({ title: 'Tambah langkah manual', text: 'Untuk langkah yang tidak bisa direkam (misalnya upload file atau pindah tab). Langkah ini tidak diputar ulang saat replay.', fields: [{ name: 't', label: 'Teks langkah', type: 'textarea', rows: 3, placeholder: 'mis. Unggah dokumen pendukung pada kolom Attachment.' }, { name: 'img', label: 'Pilih gambar sekarang', type: 'checkbox', checked: true }], ok: 'Tambah' });
    if (!r || !r.t.trim()) return;
    const id = await call('step:addManual', S.ed.recId, after, r.t.trim());
    if (r.img === '1') await call('step:replaceImage', id);
    S.ed.selId = id; await reloadSteps(); await refreshTree(); render();
  };
  $('#e-ai').onclick = async () => {
    const r = await modal({ title: 'Tulis ulang teks', text: 'Langkah yang sudah kamu edit tidak akan ditimpa, kecuali kamu centang pilihan di bawah.', fields: [{ name: 'all', label: 'Timpa juga langkah yang sudah diedit', type: 'checkbox' }], ok: 'Tulis ulang' });
    if (r === null) return;
    toast('Sedang menulis…');
    const w = await call('ai:rewrite', S.ed.recId, n.title, r.all === '1');
    toast(w.used === 'ollama' ? 'Ditulis ulang oleh AI lokal.' : (w.note || 'Ditulis ulang dengan template.'));
    await reloadSteps(); render();
  };
  if ($('#e-final')) $('#e-final').onclick = async () => {
    await call('node:update', n.id, { is_final: n.is_final ? 0 : 1, needs_update: 0 });
    await refreshTree();
    if (!n.is_final) { toast('Bagian ditandai final dan masuk ke buku.'); return go('book'); }
    render();
  };
  $$('.ed-list [data-sel]', v).forEach((it) => (it.onclick = (e) => {
    if (e.target.closest('input, button')) return;
    const id = it.dataset.sel === 'intro' ? 'intro' : +it.dataset.sel;
    if (id === S.ed.selId) return;
    S.ed.selId = id; S.ed.drawing = null; S.ed.view = 'now'; render();
  }));
  // seret langkah untuk mengubah urutan (dilepas di atas langkah lain = pindah ke atasnya)
  $$('.ed-list [data-sel]', v).forEach((it) => {
    if (it.dataset.sel === 'intro') return;
    it.draggable = true;
    it.ondragstart = (e) => { e.dataTransfer.setData('text/plain', it.dataset.sel); e.dataTransfer.effectAllowed = 'move'; };
    it.ondragover = (e) => { e.preventDefault(); it.classList.add('drag-over'); };
    it.ondragleave = () => it.classList.remove('drag-over');
    it.ondrop = async (e) => {
      e.preventDefault(); it.classList.remove('drag-over');
      const from = +e.dataTransfer.getData('text/plain'), to = +it.dataset.sel;
      if (!from || from === to) return;
      await call('step:moveBefore', from, to); await reloadSteps(); render();
    };
  });
  $$('[data-sec-title]', v).forEach((c) => (c.onchange = async () => { await call('step:update', +c.dataset.secTitle, { section_title: c.value }); patchStep(+c.dataset.secTitle, { section_title: c.value }); render(); }));
  $$('[data-sec-del]', v).forEach((b) => (b.onclick = async () => {
    const id = +b.dataset.secDel;
    await call('step:delete', id); await reloadSteps(); render();
    toastAction('Judul bagian dihapus.', 'Urungkan', async () => { await call('step:restore', id); await reloadSteps(); render(); });
  }));
  const on = $('.ed-list .it.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  renderStepPanel(num);
}

// pratinjau memakai teks asli supaya terlihat seperti dokumen jadinya
function lembar(num) {
  const n = byId(S.ed.nodeId);
  let h = `<div class="h">${esc(n.number)} ${esc(n.title)}</div>${n.intro ? `<p class="pt">${esc(n.intro)}</p>` : ''}`;
  for (const s of S.ed.steps) {
    if (s.type === 'section') { h += `<div class="sg">${num[s.id].letter}. ${esc(s.section_title)}</div>`; continue; }
    if (s.hidden) continue;
    const img = s.rendered_path || s.shot_path;
    h += `<p class="pt">${num[s.id].k}) ${esc(s.text || describe(s))}</p>${img ? `<div class="fig ${S.ed.selId === s.id ? 'on' : ''}"><img src="${lk(img)}" alt=""><div>Gambar ${num[s.id].fig} ${esc(s.caption)}</div></div>` : ''}`;
  }
  return `<div class="sheet">${h}</div>`;
}

function renderStepPanel(num) {
  const el = $('#ed-main'); const kn = $('#ed-kanan');
  const n = byId(S.ed.nodeId);
  const intro = S.ed.selId === 'intro';
  const tab = S.ed.tab === 'replay' && intro ? 'teks' : S.ed.tab || 'teks';
  const tabs = `<div class="tabs" role="tablist">${[['teks', 'Teks'], ['replay', 'Replay'], ['dok', 'Dokumen']].map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-tab="${k}" ${k === 'replay' && intro ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  const bindTabs = () => { $$('[data-tab]', kn).forEach((b) => (b.onclick = () => { S.ed.tab = b.dataset.tab; renderStepPanel(num); })); const f = $('.sheet .fig.on', kn); if (f) f.scrollIntoView({ block: 'center' }); };
  if (intro) {
    el.innerHTML = `<div class="hint"><b>Paragraf pembuka</b>Muncul tepat di bawah judul ${esc(n.number)} ${esc(n.title)}, sebelum langkah pertama. Jelaskan fungsi menu dalam satu sampai dua kalimat, lalu tutup dengan “Berikut langkah-langkah penggunaannya.”</div>`;
    kn.innerHTML = tabs + (tab === 'dok' ? lembar(num) : `<div><label class="f" for="intro">Paragraf pembuka</label><textarea class="input" id="intro" rows="6" placeholder="Menu ${esc(n.title)} digunakan untuk…">${esc(n.intro || '')}</textarea></div>`);
    bindTabs();
    const t = $('#intro'); if (t) t.onchange = async () => { await call('node:update', n.id, { intro: t.value }); await refreshTree(); };
    return;
  }
  const s = S.ed.steps.find((x) => x.id === S.ed.selId);
  if (!s) { el.innerHTML = '<p class="muted">Pilih satu langkah di daftar.</p>'; kn.innerHTML = ''; return; }
  const info = num[s.id] || {};
  const img = s.rendered_path || s.shot_path;
  const skipped = Aturan.dilewati(s);
  const ktx = Aturan.konteks(S.ed.steps); const danger = Aturan.ditahan(s, ktx);
  const safeOn = S.settings.safe_replay !== '0';
  const view = S.ed.view || 'now';   // now | compare | error
  const imgBox = (src, label) => `<div class="cmp-col"><div class="small muted" style="margin:8px">${label}</div><div class="shot"><img src="${lk(src)}" alt=""></div></div>`;
  let shotHtml;
  if (view === 'compare' && s.prev_shot_path) shotHtml = `<div class="cmp">${imgBox(s.prev_shot_path, 'Sebelum putar ulang terakhir')}${imgBox(img, 'Sekarang')}</div>`;
  else if (view === 'error' && s.error_shot) shotHtml = imgBox(s.error_shot, 'Tampilan saat putar ulang gagal (tidak dipakai di dokumen)');
  else shotHtml = `<div class="shot ${S.ed.drawing === s.id ? 'drawing' : ''}" id="shot">${img ? `<img src="${lk(img)}" draggable="false" alt="">` : '<div class="noimg">Belum ada gambar. Klik “Perbarui gambar” untuk memutar ulang, atau “Ganti gambar” untuk memakai gambar sendiri.</div>'}</div>`;
  el.innerHTML = `
    ${s.status === 'gagal' ? `<div class="pita merah"><div><b>Putar ulang gagal di langkah ini.</b> ${esc(s.error)}</div>${s.error_shot ? `<button class="btn" id="i-errshot">${view === 'error' ? 'Lihat gambar dokumen' : 'Lihat tampilan saat gagal'}</button>` : ''}</div>` : ''}
    ${s.status === 'dilewati' ? `<div class="pita"><div><b>Dilewati karena mode aman.</b> ${esc(s.error)} Gambar di bawah belum diperbarui.</div></div>` : ''}
    ${s.blur_check ? `<div class="pita" role="status"><div><b>Gambar ini baru diganti.</b> Pastikan blur masih menutup data yang benar. Ekspor ditahan sampai ini dicek.</div><button class="btn coklat" id="i-blurok">Blur sudah benar</button></div>` : ''}
    ${s.hidden ? `<div class="pita netral"><div><b>Langkah ini disembunyikan dari dokumen.</b> ${skipped ? 'Langkah ini juga dilewati saat putar ulang.' : 'Saat putar ulang langkah ini tetap dijalankan, hanya tidak difoto. Kalau ini salah klik, matikan “Jalankan langkah ini” di tab Replay.'}</div></div>` : ''}
    <div class="card kotak-g"><div class="tools" role="toolbar" aria-label="Alat gambar">
      <button id="i-blur" ${s.shot_path && !s.hidden ? '' : 'disabled'}>${ik('blur', 18)}${S.ed.drawing === s.id ? 'Seret di gambar… (batal)' : 'Tambah blur'}</button>
      <button id="i-img">${ik('gambar', 18)}Ganti gambar</button>
      ${s.prev_shot_path ? `<button id="i-cmp">${ik('banding', 18)}${view === 'compare' ? 'Tutup perbandingan' : 'Bandingkan'}</button>${view === 'compare' ? '<button id="i-old">Pakai gambar lama</button>' : ''}` : ''}
      <span class="sp"></span><button id="i-hide" class="mut">${s.hidden ? 'Tampilkan lagi' : 'Sembunyikan'}</button><button class="x" id="i-del" title="Hapus langkah" aria-label="Hapus langkah">${ik('sampah', 18)}</button>
    </div>${shotHtml}</div>
    ${(s.redactions || []).length ? `<div class="red-list">${s.redactions.map((r, i) => `<span>Blur ${i + 1}<button class="icon-btn" data-red-del="${i}" aria-label="Hapus blur ${i + 1}">✕</button></span>`).join('')}</div>` : ''}
    <p class="cap-b"><b>${info.fig ? `Gambar ${info.fig}` : s.type === 'manual' ? 'Langkah manual' : 'Tanpa gambar'}</b> ${esc(s.caption)}</p>
    <div class="row" style="justify-content:center"><button class="link" id="i-up">↑ Naikkan</button><button class="link" id="i-down">↓ Turunkan</button><button class="link" id="i-sec">Tambah judul bagian di atas</button></div>`;
  const opsi = (id, on, judul, ket) => `<div class="opsi-r"><button class="sw ${on ? 'on' : ''}" role="switch" aria-checked="${!!on}" aria-label="${judul}" id="${id}"></button><div><b>${judul}</b><span>${ket}</span></div></div>`;
  kn.innerHTML = tabs + (tab === 'dok' ? lembar(num) : tab === 'replay' ? (s.type === 'manual' ? '<p class="muted">Langkah manual tidak diputar ulang.</p>' : `<div>
      ${opsi('i-run', !skipped, 'Jalankan langkah ini', 'Matikan kalau ini salah klik.')}
      ${s.type === 'click' || s.type === 'check' ? opsi('i-danger', !danger, 'Klik otomatis', (danger ? (Aturan.jenis(s, ktx) === 'ragu' ? (s.role === 'link' ? 'Hanya diklik kalau jelas membuka halaman lain. Nyalakan supaya selalu diklik.' : 'Fungsi tombol ini tidak jelas, jadi hanya difoto. Nyalakan kalau tombolnya cuma membuka halaman atau form.') : 'Tombol ini mengubah data, jadi hanya difoto dan tidak diklik.') : 'Tombol ini benar-benar diklik saat putar ulang. Kalau dimatikan, tombolnya hanya difoto.') + (safeOn ? '' : ' Mode aman sedang mati, jadi semua tombol tetap diklik.')) : ''}
      ${s.custom_shot ? opsi('i-custom', true, 'Pertahankan gambar pilihanku', 'Putar ulang tidak akan mengganti gambar ini.') : ''}
      ${s.type === 'fill' || s.type === 'select' ? opsi('i-maskf', s.mask_field, 'Selalu samarkan isi kolom ini', 'Berlaku di semua gambar mulai putar ulang berikutnya.') : ''}</div>`)
    : `<div><label class="f" for="txt">Teks langkah</label><textarea class="input" id="txt" rows="5">${esc(s.text || describe(s))}</textarea></div>
      <button class="btn ai-btn blk" id="i-improve">Perpanjang dengan AI lokal</button>
      <div><label class="f" for="cap">Caption gambar</label><textarea class="input" id="cap" rows="2">${esc(s.caption)}</textarea></div>
      <p class="small muted">${s.edited ? 'Teks ini sudah kamu ubah, jadi tidak ditimpa saat tulis ulang.' : s.ai ? 'Teks ini ditulis AI lokal.' : 'Teks ini dibuat dari template.'} Nomor gambar diatur otomatis per bab.</p>`);
  bindTabs();

  const setView = (v) => { S.ed.view = v; S.ed.drawing = null; render(); };
  if ($('#i-cmp')) $('#i-cmp').onclick = () => setView(view === 'compare' ? 'now' : 'compare');
  if ($('#i-old')) $('#i-old').onclick = async () => {
    await call('step:swapImage', s.id); await reloadSteps(); setView('now');
    toast('Gambar lama dipakai lagi dan tidak akan ditimpa replay. Gambar tadi masih bisa dibandingkan.');
  };
  if ($('#i-errshot')) $('#i-errshot').onclick = () => setView(view === 'error' ? 'now' : 'error');
  if ($('#i-blurok')) $('#i-blurok').onclick = async () => { await call('step:update', s.id, { blur_check: 0 }); patchStep(s.id, { blur_check: 0 }); render(); };
  $('#i-img').onclick = async () => {
    const r = await call('step:replaceImage', s.id);
    if (!r) return;
    await reloadSteps(); render(); toast('Gambar diganti. Gambar sebelumnya bisa dibandingkan lewat “Bandingkan gambar lama”.');
  };
  if ($('#i-run')) $('#i-run').onclick = async () => { const v = skipped ? 0 : 1; await call('step:update', s.id, { skip_replay: v }); patchStep(s.id, { skip_replay: v }); render(); };
  if ($('#i-danger')) $('#i-danger').onclick = async () => { const v = danger ? 0 : 1; await call('step:update', s.id, { danger: v }); patchStep(s.id, { danger: v }); render(); };
  if ($('#i-custom')) $('#i-custom').onclick = async () => {
    if (!(await confirmBox('Izinkan gambar ini diganti?', 'Gambar pilihanmu akan diganti gambar baru saat “Perbarui gambar” berikutnya.', 'Izinkan'))) return;
    await call('step:update', s.id, { custom_shot: 0 }); patchStep(s.id, { custom_shot: 0 }); render();
  };
  if ($('#i-maskf')) $('#i-maskf').onclick = async () => {
    const v = s.mask_field ? 0 : 1;
    await call('step:update', s.id, { mask_field: v }); patchStep(s.id, { mask_field: v }); render();
    if (v) toast('Kolom ini akan disamarkan di semua gambar mulai replay berikutnya. Klik “Perbarui gambar” untuk menerapkan sekarang.');
  };
  const t = $('#txt');
  if (t) t.onchange = async () => { await call('step:update', s.id, { text: t.value, edited: 1 }); patchStep(s.id, { text: t.value, edited: 1 }); render(); };
  if ($('#i-improve')) $('#i-improve').onclick = () => improveFlow(s);
  if ($('#cap')) $('#cap').onchange = async (e) => { await call('step:update', s.id, { caption: e.target.value, edited: 1 }); patchStep(s.id, { caption: e.target.value }); render(); };
  $('#i-up').onclick = async () => { await call('step:move', s.id, -1); await reloadSteps(); render(); };
  $('#i-down').onclick = async () => { await call('step:move', s.id, 1); await reloadSteps(); render(); };
  $('#i-sec').onclick = async () => {
    const r = await modal({ title: 'Judul bagian di atas langkah ini', text: 'Jadi poin a, b, c di dokumen.', fields: [{ name: 't', label: 'Judul bagian', placeholder: 'mis. Tools Manual Adjustment' }], ok: 'Tambah' });
    if (r && r.t.trim()) { await call('step:addSection', s.id, r.t.trim()); await reloadSteps(); render(); }
  };
  $('#i-hide').onclick = async () => { await call('step:update', s.id, { hidden: s.hidden ? 0 : 1 }); await reloadSteps(); await refreshTree(); render();
    if (!s.hidden && !skipped && (s.type === 'click' || s.type === 'navigate')) toastAction('Disembunyikan dari dokumen, tapi tetap dijalankan saat replay.', 'Salah klik, lewati juga', async () => { await call('step:update', s.id, { skip_replay: 1 }); await reloadSteps(); render(); });
  };
  $('#i-blur').onclick = () => { S.ed.drawing = S.ed.drawing === s.id ? null : s.id; render(); };
  $$('[data-red-del]', el).forEach((b) => (b.onclick = async () => {
    const reds = (s.redactions || []).filter((_, i) => i !== +b.dataset.redDel);
    await call('step:update', s.id, { redactions: reds });
    patchStep(s.id, { redactions: reds });
    if (reds.length) await renderRedactions(S.ed.steps.find((x) => x.id === s.id)); else await call('step:clearRendered', s.id);
    await reloadSteps(); render();
  }));
  $('#i-del').onclick = async () => {
    const idx = S.ed.steps.findIndex((x) => x.id === s.id);
    await call('step:delete', s.id); await reloadSteps(); await refreshTree();
    toastAction('Langkah dihapus.', 'Urungkan', async () => { await call('step:restore', s.id); S.ed.selId = s.id; await reloadSteps(); await refreshTree(); render(); });
    const next = S.ed.steps.slice(idx).find((x) => x.type !== 'section') || S.ed.steps.filter((x) => x.type !== 'section').pop();
    S.ed.selId = next ? next.id : 'intro';
    render();
  };
  if (S.ed.drawing === s.id) bindDrawing(s.id);
}

// Perpanjang satu langkah jadi paragraf (gaya manual book), dirangkum dari langkah isian di sekitarnya
async function improveFlow(s) {
  const btn = $('#i-improve');
  btn.disabled = true; btn.textContent = 'Menulis…';
  let r;
  try { r = await call('ai:improve', s.id); } catch (_) { btn.disabled = false; btn.textContent = 'Perpanjang dengan AI lokal'; return; }
  btn.disabled = false; btn.textContent = 'Perpanjang dengan AI lokal';
  const cov = r.covered || [];
  const covText = cov.map((c) => `“${String(c.label).replace(/\s*\*/g, '')}”`).join(', ');
  const res = await modal({
    title: 'Perpanjang teks langkah',
    text: (cov.length ? `Dirangkum dari ${cov.length} langkah isian ${r.dir === 'before' ? 'sebelumnya' : 'sesudahnya'}: ${covText}. ` : 'Tidak ada langkah isian di sekitarnya, jadi kalimatnya hanya diperjelas. ') + (r.used === 'ollama' ? 'Ditulis AI lokal.' : (r.note || 'Disusun dari template.')) + (r.needsReplay ? ' Catatan: isi formulir (judul, kolom wajib, tombol batal) belum terbaca. Klik “Perbarui gambar” sekali, lalu coba lagi supaya paragrafnya lebih lengkap.' : '') + ' Teks masih bisa kamu ubah sebelum dipakai.',
    fields: [{ name: 'text', label: 'Hasil', type: 'textarea', rows: 6, value: r.text }].concat(cov.length ? [{ name: 'hide', label: `Sembunyikan ${cov.length} langkah isian itu, supaya cukup satu gambar seperti di manual book`, type: 'checkbox', checked: true }] : []),
    ok: 'Pakai teks ini'
  });
  if (!res || !res.text.trim()) return;
  await call('step:update', s.id, { text: res.text.trim(), edited: 1 });
  if (res.hide === '1') for (const c of cov) await call('step:update', c.id, { hidden: 1 });
  await reloadSteps(); await refreshTree(); render();
  toast(res.hide === '1' ? `Teks diperpanjang, ${cov.length} langkah isian disembunyikan.` : 'Teks langkah diperpanjang.');
}

// menggambar area blur manual di screenshot
function bindDrawing(stepId) {
  const wrap = $('#shot'); if (!wrap) return;
  const img = $('img', wrap); if (!img) return;
  let start = null; let draft = null;
  const pos = (e) => { const r = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)), r }; };
  wrap.onmousedown = (e) => {
    e.preventDefault();
    start = pos(e);
    draft = document.createElement('div'); draft.className = 'draft'; wrap.appendChild(draft);
  };
  window.onmousemove = (e) => {
    if (!start) return;
    const p = pos(e);
    Object.assign(draft.style, { left: Math.min(p.x, start.x) + 'px', top: Math.min(p.y, start.y) + 'px', width: Math.abs(p.x - start.x) + 'px', height: Math.abs(p.y - start.y) + 'px' });
  };
  window.onmouseup = async (e) => {
    if (!start) return;
    const p = pos(e);
    const sx = img.naturalWidth / p.r.width; const sy = img.naturalHeight / p.r.height;
    const rect = { x: Math.round(Math.min(p.x, start.x) * sx), y: Math.round(Math.min(p.y, start.y) * sy), w: Math.round(Math.abs(p.x - start.x) * sx), h: Math.round(Math.abs(p.y - start.y) * sy) };
    start = null; window.onmousemove = null; window.onmouseup = null;
    if (rect.w < 6 || rect.h < 6) { if (draft) draft.remove(); return; }
    const s = S.ed.steps.find((x) => x.id === stepId);
    const reds = [...(s.redactions || []), rect];
    await call('step:update', stepId, { redactions: reds });
    patchStep(stepId, { redactions: reds });
    await renderRedactions(S.ed.steps.find((x) => x.id === stepId));
    S.ed.drawing = null;
    await reloadSteps(); render();
    toast('Area blur ditambahkan.');
  };
}

// membuat versi gambar dengan area blur (pixelate) di canvas, lalu disimpan
function renderRedactions(step) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      for (const r of step.redactions || []) {
        const k = 12;
        const tw = Math.max(1, Math.round(r.w / k)); const th = Math.max(1, Math.round(r.h / k));
        const t = document.createElement('canvas'); t.width = tw; t.height = th;
        t.getContext('2d').drawImage(c, r.x, r.y, r.w, r.h, 0, 0, tw, th);
        g.imageSmoothingEnabled = false;
        g.drawImage(t, 0, 0, tw, th, r.x, r.y, r.w, r.h);
        g.imageSmoothingEnabled = true;
        g.fillStyle = 'rgba(200,204,212,.35)'; g.fillRect(r.x, r.y, r.w, r.h);
      }
      try { await call('step:saveRendered', step.id, c.toDataURL('image/png')); } catch (_) {}
      resolve();
    };
    img.onerror = () => resolve();
    img.src = lk(step.shot_path);
  });
}

// =====================================================================
// EKSPOR
// =====================================================================
async function loadExports() { if (S.bookId) { S.exp.history = await call('export:list', S.bookId); S.exp.fmtDok = await call('format:get', S.bookId); } }

function viewExport(v) {
  const book = S.books.find((b) => b.id === S.bookId); if (!book) return buka('home');
  const E = S.exp;
  const babs = S.tree.filter((n) => n.level === 1);
  if (!babs.find((b) => b.id === E.babId)) E.babId = babs[0] ? babs[0].id : null;
  const bab = babs.find((b) => b.id === E.babId);
  const parts = partsOf(S.tree);
  const inScope = parts.filter((n) => E.scope === 'all' || (E.scope === 'final' && n.status === 'final') || (E.scope === 'bab' && bab && n.bab_index === bab.bab_index));
  const drafts = inScope.filter((n) => n.status !== 'final').length;
  const cek = inScope.filter((n) => n.cek); const nCek = cek.reduce((k, n) => k + n.cek, 0);
  const rekam = parts.filter((n) => n.recording && n.step_count);
  const F = E.fmtDok; const sampulTpl = F && F.opts.cover && F.punya.cover && E.format === 'docx';
  v.innerHTML = `
  <div class="page-head"><div class="t"><div class="kecil">${esc(book.title)}</div><h1>Ekspor buku</h1></div></div>
  <div class="dua exp"><section class="card pad">
      <div class="opsi dua-k" role="radiogroup" aria-label="Format">${[['docx', 'Word', 'Bisa diedit lagi'], ['pdf', 'PDF', 'Siap dibagikan']].map(([k, j, t]) => `<button role="radio" aria-checked="${E.format === k}" class="${E.format === k ? 'on' : ''}" data-fmt="${k}"><b>${j}</b><span>${t}</span></button>`).join('')}</div>
      <div><label class="f" for="x-scope">Yang diekspor</label><select class="input" id="x-scope"><option value="all" ${E.scope === 'all' ? 'selected' : ''}>Seluruh buku (${parts.length} bagian)</option>${babs.map((b) => `<option value="${b.id}" ${E.scope === 'bab' && b.id === E.babId ? 'selected' : ''}>${esc(b.label)} ${esc(b.title)}</option>`).join('')}<option value="final" ${E.scope === 'final' ? 'selected' : ''}>Hanya bagian yang sudah final (${counts(S.tree).final})</option></select></div>
      <div class="saklar"><div class="sw-row">Nama pengunduh di setiap halaman<button class="sw ${E.watermark ? 'on' : ''}" role="switch" aria-checked="${E.watermark}" aria-label="Nama pengunduh di setiap halaman" data-opt="watermark"></button></div>
        <div class="sw-row">Daftar isi otomatis<button class="sw ${E.toc ? 'on' : ''}" role="switch" aria-checked="${E.toc}" aria-label="Daftar isi otomatis" data-opt="toc"></button></div>
        <div class="sw-row"><span>Format dokumen: <b>${F ? esc(F.name) : 'Juknisia'}</b></span><button class="link" data-nav="settings">Ubah</button></div></div>
      ${nCek ? `<div class="pita"><div><b>${nCek} gambar harus dicek dulu.</b> Posisi blur di ${esc(cek[0].number)} ${esc(cek[0].title)}${cek.length > 1 ? ` dan ${cek.length - 1} bagian lain` : ''} belum kamu konfirmasi.</div><button class="btn coklat" id="x-cek">Cek sekarang</button></div>` : drafts ? `<p class="small muted">${drafts} bagian belum final dan tetap ikut diekspor apa adanya.</p>` : ''}
      ${E.result ? `<div class="ok-box"><b>Berhasil diekspor.</b><br>${esc(E.result)}<div class="row" style="margin-top:10px"><button class="btn" id="x-open">Buka file</button><button class="btn" id="x-show">Tampilkan di folder</button></div></div>` : ''}
      <button class="btn pri blk besar" id="x-go" ${inScope.length && !nCek ? '' : 'disabled'}>Ekspor ke ${E.format === 'pdf' ? 'PDF' : 'Word'}</button></section>
    <aside class="contoh" aria-label="Pratinjau sampul">${sampulTpl ? `<div class="hal kosong">Sampul diambil dari ${esc(F.name)}</div>` : `<div class="sampul"><b>Buku<br>Panduan</b><span>${esc(book.title)}</span><small>${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</small><img src="assets/juknisia-simbol-gelap.svg" alt=""></div>`}</aside></div>
  <div class="lain">
    <section class="card pad-k"><div><h2>Perbarui semua gambar</h2><p>Putar ulang ${rekam.length} bagian yang sudah direkam. Teks tidak berubah.</p></div><button class="btn" id="u-go" ${!rekam.length || (S.upd && S.upd.running) ? 'disabled' : ''}>${S.upd && !S.upd.running ? 'Ulangi' : 'Mulai'}</button></section>
    <section class="card pad-k"><div><h2>Cadangan buku</h2><p>Satu file .juknisia. Isian formulir ikut tersimpan, kata sandi tidak.</p></div><div class="row"><button class="btn" id="bk-save">Simpan</button><button class="link" id="bk-load">Pulihkan</button></div></section>
  </div>
  <section class="card" id="upd-card" style="margin-top:14px" ${S.upd ? '' : 'hidden'}></section>
  ${E.history.length ? `<section class="card" style="margin-top:14px"><div class="card-h">Riwayat ekspor</div><table class="hist"><tr><th>Waktu</th><th>Format</th><th>Cakupan</th><th>Oleh</th><th>File</th></tr>${E.history.map((h) => `<tr><td class="utuh">${fmtDate(h.created_at)}</td><td>${esc(h.format)}</td><td class="utuh">${esc(h.scope)}</td><td>${esc(h.exported_by)}</td><td class="small muted">${esc(h.file_path)}</td></tr>`).join('')}</table></section>` : ''}`;

  $$('[data-fmt]').forEach((o) => (o.onclick = () => { E.format = o.dataset.fmt; E.result = null; render(); }));
  $('#x-scope').onchange = (e) => { const x = e.target.value; if (x === 'all' || x === 'final') E.scope = x; else { E.scope = 'bab'; E.babId = +x; } E.result = null; render(); };
  $$('[data-opt]').forEach((o) => (o.onclick = () => { E[o.dataset.opt] = !E[o.dataset.opt]; render(); }));
  if ($('#x-cek')) $('#x-cek').onclick = () => cekBlur(cek[0].id);
  $('#u-go').onclick = () => runUpdateAll(rekam.map((n) => n.id));
  $('#x-go').onclick = async () => {
    const btn = $('#x-go'); btn.disabled = true; btn.textContent = 'Mengekspor…';
    try {
      const r = await call('export:run', { bookId: S.bookId, format: E.format, scope: { type: E.scope, babId: E.babId }, watermark: E.watermark, toc: E.toc });
      if (r) { E.result = r.filePath; await loadExports(); toast('Dokumen berhasil diekspor.'); }
    } catch (_) {}
    render();
  };
  if ($('#x-open')) $('#x-open').onclick = () => call('shell:open', E.result);
  $('#bk-save').onclick = async () => {
    const i = await call('backup:info', S.bookId);
    const lanjut = await modal({
      title: 'Isi file cadangan',
      text: `${i.isian ? `${i.isian} isian formulir (misalnya nama atau gaji yang kamu ketik saat merekam) ikut tersimpan apa adanya di file ini. ` : ''}Gambar yang punya blur manual disimpan dalam versi yang sudah diblur, gambar aslinya tidak ikut.${i.tanpaBlur ? ` ${i.tanpaBlur} gambar tidak ikut karena blurnya belum bisa dipasang.` : ''}${i.belumDicek ? ` ${i.belumDicek} gambar belum kamu cek posisi blurnya, jadi bisa saja masih memperlihatkan data.` : ''} Simpan dan bagikan file ini seperti data asli.`,
      ok: 'Simpan cadangan'
    });
    if (!lanjut) return;
    const r = await call('backup:save', S.bookId); if (r) toast(`Cadangan tersimpan (${r.steps} langkah, ${r.images} gambar).`);
  };
  $('#bk-load').onclick = async () => {
    const id = await call('backup:load');
    if (!id) return;
    await openProject(id); toast('Cadangan dipulihkan sebagai proyek baru.');
  };
  if ($('#x-show')) $('#x-show').onclick = () => call('shell:show', E.result);
  if (S.upd) renderUpdateCard($('#upd-card'));
}

// panel "Perbarui gambar": memutar ulang rekaman semua bagian satu per satu
function renderUpdateCard(el) {
  const U = S.upd; const items = U.items;
  const done = items.filter((i) => ['ok', 'fail', 'skip'].includes(i.status)).length;
  const cur = items.find((i) => i.status === 'run');
  const pill = { ok: ['p-final', 'Berhasil'], fail: ['p-gagal', 'Gagal'], skip: ['p-belum', 'Dilewati'], run: ['p-run', 'Berjalan'], wait: ['p-wait', 'Antre'] };
  el.innerHTML = `<div class="pad"><div class="row between"><b>${cur ? `Memutar ${esc(byId(cur.id).number)} ${esc(byId(cur.id).title)}` : U.running ? 'Menyiapkan…' : 'Pembaruan selesai'}</b><span class="muted">${done} dari ${items.length} bagian</span></div>
      ${segmen(done, items.length)}
      <div class="upd">${items.map((it) => {
        const n = byId(it.id); if (!n) return '';
        const p = pill[it.status];
        return `<div class="upd-row"><div class="t"><b>${esc(n.number)} ${esc(n.title)}</b><small class="${it.status === 'fail' ? 'e' : ''}">${esc(it.msg || (it.status === 'wait' ? 'Menunggu' : it.status === 'run' ? 'Sedang diputar…' : ''))}</small></div>${it.status === 'fail' && !U.running ? `<button class="link" data-rerec="${n.id}">Rekam ulang</button>` : ''}<span class="pill ${p[0]}">${p[1]}</span></div>`;
      }).join('')}</div>
      <div class="acts">${U.running ? `<button class="btn" id="u-pause">${U.paused ? 'Lanjutkan' : 'Jeda'}</button><button class="btn dan" id="u-stop" ${U.stopping ? 'disabled' : ''}>${U.stopping ? 'Menghentikan…' : 'Hentikan'}</button>` : '<button class="btn" id="u-reset">Tutup hasil</button>'}</div></div>`;
  const pz = $('#u-pause', el); if (pz) pz.onclick = () => { S.upd.paused = !S.upd.paused; render(); };
  const st = $('#u-stop', el); if (st) st.onclick = async () => { S.upd.stopping = true; S.upd.paused = false; render(); try { await api.call('process:cancel'); } catch (_) {} };
  const rs = $('#u-reset', el); if (rs) rs.onclick = () => { S.upd = null; render(); };
  $$('[data-rerec]', el).forEach((b) => (b.onclick = () => startRecording(+b.dataset.rerec)));
}

async function runUpdateAll(ids) {
  const secrets = await siapkanReplay(ids.map((id) => ({ id: byId(id).recording.id, nama: byId(id).number })));
  if (!secrets) return;
  let loginGagal = false;
  S.upd = { running: true, paused: false, items: ids.map((id) => ({ id, status: 'wait', msg: '' })) };
  render();
  for (const it of S.upd.items) {
    while (S.upd.paused && !S.upd.stopping) await new Promise((r) => setTimeout(r, 400));
    if (S.upd.stopping) { it.status = 'skip'; it.msg = 'Dihentikan'; continue; }
    if (loginGagal) { it.status = 'skip'; it.msg = 'Tidak diputar karena login gagal'; continue; }
    it.status = 'run'; if (S.view === 'export') render();
    try {
      const r = await api.call('replay:update', it.id, { secrets });
      if (r && r.cancelled) { it.status = 'skip'; it.msg = 'Dihentikan di tengah jalan'; }
      else if (r && r.ok) {
        const lw = r.bergantung || []; const ds = r.dangerSkipped || [];
        it.status = 'ok';
        it.msg = [`${r.count || 0} langkah diputar`, lw.length ? `${lw.length} langkah dilewati karena mode aman` : ''].filter(Boolean).join(', ');
        it.catatan = [
          ds.length ? `Tidak diklik: ${ds.map((d) => `“${d.label}” (langkah ${d.step})`).join(', ')}` : '',
          lw.length ? `Dilewati karena mode aman, gambar belum diperbarui: ${lw.map((d) => `“${d.label}” (langkah ${d.step})`).join(', ')}` : '',
          ...(r.warnings || []).map((w) => `Langkah ${w.step}: ${w.note}`)
        ].filter(Boolean);
      } else if (r && r.loginFailed) { it.status = 'fail'; it.msg = r.error; loginGagal = true; }
      else { it.status = 'fail'; it.msg = r ? `Langkah ${(r.failedIndex ?? 0) + 1} gagal: ${r.error}` : 'Gagal'; }
    } catch (e) { it.status = 'fail'; it.msg = e.message; }
    await refreshTree();
    if (S.view === 'export') render();
  }
  S.upd.running = false;
  S.upd.stopping = false;
  render();
  const its = S.upd.items; const jml = (s) => its.filter((i) => i.status === s).length;
  const baris = its.filter((i) => i.status !== 'ok' || (i.catatan || []).length).map((i) => { const n = byId(i.id) || {}; return `<div class="rk"><b>${esc(n.number)} ${esc(n.title)}</b>${[i.status === 'ok' ? '' : i.msg, ...(i.catatan || [])].filter(Boolean).map((x) => `<div class="small muted">${esc(x)}</div>`).join('')}</div>`; }).join('');
  await modal({ title: 'Ringkasan pembaruan', cls: 'plan', text: `${loginGagal ? 'Dihentikan karena login gagal. ' : ''}${jml('ok')} bagian berhasil, ${jml('fail')} gagal, ${jml('skip')} tidak diputar.`, html: baris, ok: 'Mengerti', cancel: '' });
}

// =====================================================================
// PENGATURAN
// =====================================================================
function viewSettings(v) {
  const st = S.settings;
  const book = S.inProject && S.books.find((b) => b.id === S.bookId);
  S.awal = null;
  v.innerHTML = `<div class="atur-p"><div class="page-head"><div class="t">${book ? `<div class="kecil">${esc(book.title)}</div>` : ''}<h1>Pengaturan</h1><p>Semua pengaturan disimpan di laptop ini.</p></div></div>
  ${book ? `<section class="card" id="pf-card" style="margin-bottom:20px"></section>` : ''}
  <div class="set">
    <section class="card"><div class="card-h">Profil & keamanan</div><div style="padding:6px 24px 22px">
      <label class="f">Nama pengguna (untuk watermark & riwayat ekspor)</label><input class="input" id="s-name" value="${esc(st.user_name)}">
      <label class="f" for="s-zoom">Ukuran tampilan</label><select class="input" id="s-zoom"><option value="auto">Otomatis, menyesuaikan layar</option>${[70, 75, 80, 85, 90, 100, 110, 125, 140].map((u) => `<option value="${u}" ${st.zoom === String(u) ? 'selected' : ''}>${u}%</option>`).join('')}</select>
      <p class="small muted" style="margin-top:6px">Langsung berubah. Pintasannya Ctrl + dan Ctrl -, lalu Ctrl 0 untuk kembali otomatis.</p>
      <hr>
      <div class="sw-row">Putar ulang tanpa menampilkan jendela browser<button class="sw ${st.replay_headless !== '0' ? 'on' : ''}" data-sw="replay_headless"></button></div>
      <div class="sw-row">Samarkan otomatis email, nomor HP, nominal, NIK, NPWP, rekening<button class="sw ${st.mask_patterns !== '0' ? 'on' : ''}" data-sw="mask_patterns"></button></div>
      <div class="sw-row"><span>Mode aman: tombol yang mengubah data (Simpan, Kirim, Hapus) hanya difoto, tidak diklik saat putar ulang</span><button class="sw ${st.safe_replay !== '0' ? 'on' : ''}" data-sw="safe_replay"></button></div>
      <div class="small muted" style="line-height:1.5">Mode aman mencegah “Perbarui gambar” membuat data dobel di aplikasi asli. Matikan hanya kalau putar ulang diarahkan ke server testing.</div>
      <div class="hint" style="margin-top:14px"><b>Lokasi data</b><span style="word-break:break-all">${esc(S.info.dataDir)}</span></div>
    </div></section>
    <section class="card"><div class="card-h">Penulis AI & browser</div><div style="padding:6px 24px 22px">
      <label class="f">Mode</label>
      <select class="input" id="s-mode"><option value="auto" ${st.ai_mode !== 'template' ? 'selected' : ''}>Ollama lokal, cadangan template (disarankan)</option><option value="template" ${st.ai_mode === 'template' ? 'selected' : ''}>Template saja (tanpa AI)</option></select>
      <label class="f">Alamat Ollama</label><input class="input" id="s-url" value="${esc(st.ollama_url)}">
      <label class="f">Model</label>
      <div id="s-model-wrap">${modelPicker(st.ollama_model)}</div>
      <div class="row" style="margin-top:14px"><button class="btn sm" id="s-check">Cek koneksi & muat daftar model</button></div>
      <div class="hint" style="margin-top:12px" id="s-ai">${S.aiStatus ? esc(S.aiStatus) : 'Ollama berjalan di laptop sendiri, jadi teks langkah tidak dikirim ke internet. Pasang dari ollama.com lalu jalankan: ollama pull qwen2.5:7b'}</div>
      <label class="f">Browser rekaman & replay</label>
      <select class="input" id="s-browser">${[['chrome', 'Google Chrome'], ['msedge', 'Microsoft Edge'], ['chromium', 'Chromium (Playwright)']].map(([k, l]) => `<option value="${k}" ${(st.browser || 'chrome') === k ? 'selected' : ''} ${(S.info.browser.available || []).includes(k) ? '' : 'disabled'}>${l}${(S.info.browser.available || []).includes(k) ? '' : ' (tidak terpasang)'}</option>`).join('')}</select>
      <div class="muted small" style="line-height:1.6;margin-top:6px">Sekarang dipakai: <b>${esc(S.info.browser.label)}</b>. Browser rekaman memakai profil terpisah dari Chrome harianmu, jadi login ke aplikasi cukup sekali di sana.</div>
    </div></section>
  </div>
  <div class="simpan-bar" id="s-bar"><span id="s-ket" role="status"></span><button class="btn" id="s-batal">Batalkan perubahan</button><button class="btn pri" id="s-save">Simpan perubahan</button></div></div>`;
  if (book) kartuFormat(book);
  $('#s-zoom').onchange = async (e) => { S.settings = (await call('ui:zoom', e.target.value)).settings; };
  $$('[data-sw]').forEach((b) => (b.onclick = () => b.classList.toggle('on')));
  bindModelPicker();
  $('#s-check').onclick = loadModels;   // hanya mengecek, tidak menyimpan apa pun
  $('#s-save').onclick = () => simpanPengaturan();
  $('#s-batal').onclick = async () => { S.awal = null; await muatPengaturan(); };
  S.awal = sidikPengaturan(); segarBar();
  for (const ev of ['input', 'change', 'click']) $('.atur-p', v).addEventListener(ev, () => setTimeout(segarBar));
  if (!S.models) loadModels();
}

// Pengaturan khusus satu proyek: alamat aplikasi dan format dokumen. Disimpan bersama pengaturan lain.
function kartuFormat(book) {
  const P = S.pf; const el = $('#pf-card');
  if (!P.src) Object.assign(P, { src: P.cur ? 'word' : 'juknisia', word: P.cur, url: book.app_url || '' });
  el.innerHTML = `<div class="card-h">Proyek ini</div><div class="pf"><div class="pad"><div><label class="f" for="pf-url">Alamat aplikasi yang direkam</label><input class="input" id="pf-url" value="${esc(P.url)}" placeholder="http://alamat-aplikasi"></div>
      <div><div class="f">Format dokumen</div>${formatHtml(P)}</div></div><aside class="contoh">${contohHalaman(P)}</aside></div>`;
  $('#pf-url').oninput = (e) => { P.url = e.target.value; };
  bindFormat(el, P, () => { kartuFormat(book); segarBar(); });
}

// ---- satu tombol simpan untuk seluruh halaman, dan peringatan kalau pindah sebelum disimpan ----
const isiForm = () => ({ user_name: $('#s-name').value.trim() || 'Pengguna', ai_mode: $('#s-mode').value, ollama_url: $('#s-url').value.trim(), ollama_model: $('#s-model').value.trim(), browser: $('#s-browser').value, ...Object.fromEntries($$('[data-sw]').map((b) => [b.dataset.sw, b.classList.contains('on') ? '1' : '0'])) });
function sidikPengaturan() {
  const P = S.pf;
  return JSON.stringify([isiForm(), P && P.src ? [rapikanUrl(P.url), P.src, P.src === 'word' && P.word ? [P.word.name, P.word.opts, !!P.word.bagian] : 0, P.src === 'salin' ? P.salin : 0] : 0]);
}
const adaPerubahan = () => S.view === 'settings' && !!S.awal && !!$('#s-name') && sidikPengaturan() !== S.awal;
function segarBar() {
  if (!$('#s-bar')) return;
  const x = adaPerubahan();
  $('#s-bar').classList.toggle('ada', x); $('#s-ket').textContent = x ? 'Ada perubahan yang belum disimpan.' : 'Semua perubahan sudah disimpan.';
  $('#s-save').disabled = !x; $('#s-batal').hidden = !x;
}
async function bolehPindah() {
  if (!adaPerubahan()) return true;
  const r = await new Promise((selesai) => {
    const root = $('#modal-root');
    root.innerHTML = `<div class="bg"><div class="modal" role="dialog" aria-modal="true" aria-label="Simpan perubahan dulu?"><h3>Simpan perubahan dulu?</h3><p class="muted">Ada pengaturan yang sudah kamu ubah tapi belum disimpan.</p>
      <div class="acts"><button class="btn" id="g-batal">Tetap di sini</button><button class="btn" id="g-buang">Jangan simpan</button><button class="btn pri" id="g-simpan">Simpan</button></div></div></div>`;
    for (const k of ['batal', 'buang', 'simpan']) $('#g-' + k).onclick = () => { root.innerHTML = ''; selesai(k); };
    $('#g-simpan').focus();
  });
  if (r === 'simpan') return simpanPengaturan();
  if (r === 'buang') S.awal = null;
  return r === 'buang';
}
// Alamat Ollama yang sudah dirapikan, atau '' kalau tidak masuk akal. Yang diterima: localhost, IP, nama
// berdomain (server.kantor.lan), atau nama komputer yang ditulis dengan portnya (server:11434).
function alamatOllama(teks) {
  const t = rapikanUrl(teks || ''); if (!t) return 'http://127.0.0.1:11434';
  if (/\s/.test(t)) return '';
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || u.username || u.search || u.hash) return '';
    if (!u.port && u.hostname !== 'localhost' && !u.hostname.startsWith('[') && !/[^.]\.[^.]/.test(u.hostname)) return '';
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch (_) { return ''; }
}
const CONTOH_OLLAMA = 'Alamat Ollama tidak dikenali. Contoh yang benar: http://127.0.0.1:11434';
async function muatPengaturan() {
  const y = $('#view').scrollTop;
  await loadBooks(); S.pf = S.inProject ? { src: null, cur: await call('format:get', S.bookId) } : null;
  render(); $('#view').scrollTop = y;
}
// Semua isian diperiksa dulu, baru disimpan. true kalau tersimpan.
async function simpanPengaturan() {
  const f = isiForm(); const P = S.pf; let url = '';
  const salah = (id, pesan) => { toast(pesan, true); const e = $(id); if (e) { e.scrollIntoView({ block: 'center' }); e.focus(); } return false; };
  if (P) {
    url = rapikanUrl(P.url);
    if (url && !/^(https?|file):\/\/./i.test(url)) return salah('#pf-url', 'Alamat aplikasi harus diawali http:// atau https://');
    if (P.src === 'word' && !P.word) return salah('#f-pick', 'File Word belum dipilih. Pilih filenya dulu, atau kembali ke Format Juknisia.');
  }
  f.ollama_url = alamatOllama(f.ollama_url); if (!f.ollama_url) return salah('#s-url', CONTOH_OLLAMA);
  f.ollama_model ||= S.settings.ollama_model;
  if (P && P.cur && P.src !== 'word') {
    const ganti = P.src === 'salin' ? 'format dari proyek lain' : 'Format Juknisia';
    if (!(await confirmBox('Lepas template Word?', `“${P.cur.name}” tidak dipakai lagi di proyek ini dan diganti ${ganti}. File aslinya di laptopmu tidak terhapus, tapi harus dipilih ulang kalau mau dipakai lagi.`, 'Ya, ganti'))) return false;
  }
  try {
    S.settings = await call('settings:set', f);
    if (P) {
      await call('books:update', S.bookId, { app_url: url });
      // format yang baru dipilih dikirim utuh; kalau hanya saklarnya berubah cukup saklarnya
      await call('format:set', S.bookId, P.src === 'salin' ? { salin: P.salin } : P.src === 'word' ? (P.word.bagian ? P.word : { opts: P.word.opts }) : null);
    }
    S.info = await call('app:info'); S.awal = null; await muatPengaturan();
  } catch (_) { return false; }   // pesan salahnya sudah tampil
  toast('Pengaturan disimpan.');
  return true;
}

// ---- pilihan model Ollama (daftar diambil dari model yang sudah terpasang) ----
function fmtSize(b) { return b ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : ''; }
function modelPicker(current) {
  const list = (S.models && S.models.modelInfo) || [];
  const known = list.some((m) => m.name === current);
  const other = !list.length || !known;
  const opts = list.map((m) => {
    const meta = [m.params, m.remote ? '' : fmtSize(m.size)].filter(Boolean).join(' · ');
    const tag = m.remote ? ' · CLOUD (data keluar dari laptop)' : /qwen/i.test(m.name) ? ' · disarankan untuk bahasa Indonesia' : '';
    return `<option value="${esc(m.name)}" ${m.name === current ? 'selected' : ''}>${esc(m.name)}${meta ? ' (' + esc(meta) + ')' : ''}${tag}</option>`;
  }).join('');
  return `${list.length ? `<select class="input" id="s-model-sel">${opts}<option value="__other" ${other ? 'selected' : ''}>Ketik nama model lain…</option></select>` : ''}
    <input class="input" id="s-model" value="${esc(current)}" placeholder="mis. qwen2.5:7b" style="${list.length && !other ? 'display:none;' : ''}${list.length ? 'margin-top:8px' : ''}">
    <div class="small muted" id="s-model-note" style="margin-top:6px;line-height:1.5">${S.models ? (list.length ? `${list.length} model terpasang di Ollama.` : 'Belum ada model yang terbaca. Pastikan Ollama jalan, lalu klik tombol di bawah.') : 'Memuat daftar model…'}</div>`;
}
function bindModelPicker() {
  const sel = $('#s-model-sel'); const inp = $('#s-model');
  if (!sel) return;
  const sync = () => {
    const isOther = sel.value === '__other';
    inp.style.display = isOther ? '' : 'none';
    if (!isOther) inp.value = sel.value;
    const m = ((S.models && S.models.modelInfo) || []).find((x) => x.name === sel.value);
    const note = $('#s-model-note');
    if (m && m.remote) note.innerHTML = '<b style="color:var(--rd)">Model cloud:</b> teks langkah akan dikirim ke internet. Pilih model lokal kalau data aplikasinya rahasia.';
    else if (m && m.size > 9e9) note.textContent = 'Model ini besar, butuh RAM/VRAM sekitar ' + Math.ceil(m.size / 1e9 + 2) + ' GB. Kalau laptop terasa berat, pilih model 7–8B.';
    else note.textContent = `${(S.models.modelInfo || []).length} model terpasang di Ollama.`;
  };
  sel.onchange = sync;
  sync();
}
async function loadModels() {
  const ai = $('#s-ai'); const url = alamatOllama($('#s-url') ? $('#s-url').value : S.settings.ollama_url);
  if (!url) { if (ai) ai.textContent = CONTOH_OLLAMA; return; }
  if (ai) ai.textContent = 'Mengecek Ollama…';
  let r;
  try { r = await call('ai:check', { ollama_url: url, ollama_model: $('#s-model') ? $('#s-model').value.trim() : '' }); } catch (_) { r = { ok: false, models: [], modelInfo: [], message: 'Gagal mengecek Ollama.' }; }
  S.models = r;
  S.aiStatus = r.message;
  if (S.view !== 'settings' || !$('#s-model')) return;
  $('#s-model-wrap').innerHTML = modelPicker($('#s-model').value.trim() || S.settings.ollama_model);
  bindModelPicker();
  $('#s-ai').textContent = S.aiStatus + (url !== S.settings.ollama_url.replace(/\/+$/, '') ? ' Alamat ini baru dicek, belum disimpan.' : '');
  segarBar();
}

// =====================================================================
// INIT
// =====================================================================
async function init() {
  S.info = await call('app:info');
  S.settings = await call('settings:get');
  await loadBooks();
  S.dash = await call('books:dash');
  // file yang dijatuhkan di luar kotak unggah tidak boleh membuka halaman lain
  for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => { if ([...((e.dataTransfer && e.dataTransfer.types) || [])].includes('Files')) e.preventDefault(); });
  document.body.classList.toggle('mac', S.info.platform === 'darwin');
  $('#logo').onclick = () => buka('home');
  // menutup jendela saat ada pengaturan yang belum disimpan: tanya dulu
  window.addEventListener('beforeunload', (e) => {
    if (!adaPerubahan()) return;
    e.preventDefault(); e.returnValue = '';
    bolehPindah().then((ya) => { if (ya) window.close(); });
  });
  // Ctrl + / Ctrl - mengubah ukuran tampilan, Ctrl 0 kembali ke otomatis
  window.addEventListener('keydown', async (e) => {
    const arah = { '+': 1, '=': 1, '-': -1, _: -1, 0: 0 }[e.key];
    if (arah === undefined || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    e.preventDefault();
    const r = await call('ui:zoomStep', arah); if (!r) return;
    S.settings = r.settings; if ($('#s-zoom')) $('#s-zoom').value = r.settings.zoom;
    toast(`Ukuran tampilan ${r.persen}%${r.settings.zoom === 'auto' ? ' (otomatis)' : ''}`);
  });
  api.on('rec:step', (s) => { if (!S.rec) return; S.rec.steps.push(s); if (S.view === 'record') render(); });
  api.on('rec:paused', (p) => { if (!S.rec) return; S.rec.paused = p; if (S.view === 'record') render(); });
  api.on('rec:iframe', () => { if (!S.rec) return; S.rec.iframe = true; if (S.view === 'record') render(); });
  api.on('rec:stop-request', () => finishRecording());
  api.on('rec:closed', () => { if (S.rec) { toast('Browser ditutup, rekaman diselesaikan.'); finishRecording(); } });
  api.on('proc:progress', (p) => {
    if (!S.proc) return;
    if (p.phase === 'replay') S.proc.label = `Memutar langkah ${p.index + 1} dari ${p.total}: ${p.label}`;
    else S.proc.label = p.label;
    if (p.total) { S.proc.index = p.index; S.proc.total = p.total; }
    if (S.view === 'process') render();
  });
  render();
}
init();
