'use strict';
// Tampilan aplikasi Juknisia (vanilla JS, tanpa build step) · desain versi 1.
// Halaman: Buku panduan (kerangka), Rekaman, Editor, Ekspor & perbarui, Pengaturan.

const api = window.langkah;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lk = (p) => (p ? `lk://f/?p=${encodeURIComponent(p)}&t=${Date.now()}` : '');
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const STATUS_LABEL = { final: 'Final', draf: 'Draf', belum: 'Belum direkam', update: 'Perlu update', gagal: 'Replay gagal', proses: 'Diproses' };

const S = {
  view: 'book', info: null, settings: {}, books: [], bookId: null, tree: [], q: '', closed: new Set(),
  selectedId: null, detailSteps: [],
  rec: null,            // { recordingId, nodeId, steps, paused, startedAt }
  proc: null,           // { title, label, index, total }
  ed: null,             // { nodeId, recId, steps, selId ('intro' | step id), drawing }
  exp: { format: 'docx', scope: 'all', babId: null, watermark: true, toc: true, log: true, result: null, history: [] },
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
function partsOf(tree) { return tree.filter((n) => n.level === 3); }
function counts(tree) {
  const c = { final: 0, draf: 0, update: 0, belum: 0, gagal: 0, proses: 0 };
  for (const n of partsOf(tree)) c[n.status] = (c[n.status] || 0) + 1;
  return c;
}
function autosize(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }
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

// ---------- data ----------
async function loadBooks() {
  S.books = await call('books:list');
  if (!S.books.find((b) => b.id === S.bookId)) S.bookId = S.books.length ? S.books[0].id : null;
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
function render() {
  renderChrome();
  const v = $('#view');
  const views = { book: viewBook, recs: viewRecordings, record: viewRecord, process: viewProcess, editor: viewEditor, export: viewExport, settings: viewSettings };
  v.innerHTML = '';
  (views[S.view] || viewBook)(v);
}
function go(view) { S.view = view; render(); }

function renderChrome() {
  const locked = S.view === 'record' || S.view === 'process' || (S.upd && S.upd.running);
  const nav = [['book', 'Buku panduan'], ['recs', 'Rekaman'], ['export', 'Ekspor & perbarui'], ['settings', 'Pengaturan']];
  const active = S.view === 'editor' ? 'book' : S.view === 'record' || S.view === 'process' ? 'recs' : S.view;
  $('#nav').innerHTML = nav.map(([k, l]) => `<button data-nav="${k}" class="${active === k ? 'on' : ''}" ${locked ? 'disabled' : ''}><i></i>${l}</button>`).join('');
  $$('#nav button').forEach((b) => (b.onclick = async () => { if (b.dataset.nav === 'export') await loadExports(); go(b.dataset.nav); }));

  const book = S.books.find((b) => b.id === S.bookId);
  const parts = [];
  if (S.view === 'book' || S.view === 'editor') parts.push('<a data-go="book">Buku panduan</a>');
  if (book && S.view !== 'settings') parts.push(`<a data-go="book">${esc(book.title)}</a>`);
  if (S.view === 'editor' && S.ed) {
    const n = byId(S.ed.nodeId);
    if (n) { const bab = S.tree.find((x) => x.level === 1 && x.bab_index === n.bab_index); const sub = byId(n.parent_id); if (bab) parts.push(esc(bab.label)); if (sub) parts.push(`${esc(sub.number)} ${esc(sub.title)}`); parts.push(`${esc(n.number)} ${esc(n.title)}`); }
  }
  const tail = { recs: 'Rekaman', record: 'Mode rekam', process: 'Menyusun modul', export: 'Ekspor', settings: 'Pengaturan' }[S.view];
  if (tail) parts.push(tail);
  $('#crumb').innerHTML = parts.join(' / ');
  $$('#crumb [data-go]').forEach((a) => (a.onclick = () => { if (!locked) go(a.dataset.go); }));

  const s = $('#search');
  s.value = S.q;
  s.style.visibility = S.view === 'book' ? 'visible' : 'hidden';
  const br = S.info ? S.info.browser.label : '';
  $('#side-foot').innerHTML = `<b>Data tersimpan lokal</b><span>${esc(br)} · ${S.settings.ai_mode === 'template' ? 'tanpa AI' : 'AI lokal'}</span>`;
  const name = S.settings.user_name || 'RA';
  const w = name.trim().split(/\s+/);
  $('#avatar').textContent = (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase();
}

// =====================================================================
// BUKU PANDUAN (KERANGKA)
// =====================================================================
function viewBook(v) {
  if (!S.bookId) return viewWelcome(v);
  const book = S.books.find((b) => b.id === S.bookId);
  const parts = partsOf(S.tree);
  const c = counts(S.tree);
  const pct = parts.length ? Math.round((c.final / parts.length) * 100) : 0;

  v.innerHTML = `
  <div class="page-head">
    <div class="t">
      <h1>${esc(book.title)} <button class="icon-btn" id="b-rename" title="Ubah judul">✎</button></h1>
      <p>${esc(book.subtitle || 'Tanpa keterangan')}</p>
    </div>
    ${S.books.length > 1 ? `<select class="input" id="b-switch" style="width:220px;height:40px">${S.books.map((b) => `<option value="${b.id}" ${b.id === S.bookId ? 'selected' : ''}>${esc(b.title)}</option>`).join('')}</select>` : ''}
    <button class="btn" id="b-more">Buku baru</button>
    <button class="btn" id="b-export">Ekspor dokumen</button>
    <button class="btn pri" id="b-add">+ Tambah bagian</button>
  </div>
  <div class="progress"><i style="width:${pct}%"></i></div>
  <div class="small muted" style="margin-top:8px">${c.final} dari ${parts.length} bagian selesai${c.update + c.gagal ? ` · ${c.update + c.gagal} perlu update` : ''}</div>
  <div class="book-grid">
    <section class="card">
      <div class="card-h">Kerangka <div class="row"><button class="btn sm" id="b-import">Impor kerangka</button><button class="btn sm" id="b-addbab">+ Bab</button><small style="margin-left:8px">Status</small></div></div>
      <div class="tree" id="tree"></div>
    </section>
    <section class="card detail" id="detail"></section>
  </div>`;

  $('#b-rename').onclick = async () => {
    const r = await modal({ title: 'Ubah buku', fields: [{ name: 'title', label: 'Judul buku', value: book.title }, { name: 'subtitle', label: 'Keterangan', value: book.subtitle, placeholder: 'mis. Sinersia ERP · Ver.01' }] });
    if (!r || !r.title.trim()) return;
    await call('books:update', S.bookId, { title: r.title.trim(), subtitle: r.subtitle.trim() });
    await loadBooks(); render();
  };
  if ($('#b-switch')) $('#b-switch').onchange = async (e) => { S.bookId = +e.target.value; S.selectedId = null; await refreshTree(); render(); };
  $('#b-more').onclick = newBookFlow;
  $('#b-export').onclick = async () => { await loadExports(); go('export'); };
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
    el.innerHTML = `<div class="empty"><h3>Kerangka masih kosong</h3><p class="muted">Tambah bab lewat tombol <b>+ Bab</b>, atau tempel daftar heading dokumen lewat <b>Impor kerangka</b>.</p></div>`;
    return;
  }
  const vis = treeVisible();
  const show = (n) => !vis || vis.has(n.id);
  const caret = (n) => `<span class="car ${S.closed.has(n.id) && !vis ? 'closed' : ''}" data-tog="${n.id}">▼</span>`;
  const acts = (n) => `<span class="acts"><button class="icon-btn" data-act="rename" data-id="${n.id}" title="Ubah nama">✎</button><button class="icon-btn" data-act="up" data-id="${n.id}" title="Naikkan">↑</button><button class="icon-btn" data-act="down" data-id="${n.id}" title="Turunkan">↓</button><button class="icon-btn" data-act="del" data-id="${n.id}" title="Hapus">✕</button></span>`;
  let h = '';
  for (const b of babs) {
    if (!show(b)) continue;
    h += `<div class="tr l1">${caret(b)}<span class="t">${esc(b.label)} ${esc(b.title)}</span>${acts(b)}</div>`;
    if (S.closed.has(b.id) && !vis) continue;
    for (const s of S.tree.filter((n) => n.parent_id === b.id)) {
      if (!show(s)) continue;
      h += `<div class="tr l2">${caret(s)}<span class="t">${esc(s.number)} ${esc(s.title)}</span>${acts(s)}</div>`;
      if (S.closed.has(s.id) && !vis) continue;
      for (const k of S.tree.filter((n) => n.parent_id === s.id)) {
        if (!show(k)) continue;
        h += `<div class="tr l3 ${S.selectedId === k.id ? 'sel' : ''}" data-node="${k.id}"><span class="bul"></span><span class="t">${esc(k.number)} ${esc(k.title)}</span>${acts(k)}<span class="pill p-${k.status}">${STATUS_LABEL[k.status]}</span></div>`;
      }
      if (!vis) h += `<div class="add-row"><button data-add-part="${s.id}">+ Bagian</button></div>`;
    }
    if (!vis) h += `<div class="add-row l2"><button data-add-sub="${b.id}">+ Sub bab</button></div>`;
  }
  el.innerHTML = h || '<p class="muted" style="padding:20px">Tidak ada yang cocok dengan pencarian.</p>';

  $$('[data-tog]', el).forEach((c) => (c.onclick = () => { const id = +c.dataset.tog; S.closed.has(id) ? S.closed.delete(id) : S.closed.add(id); renderTree(el); }));
  $$('[data-node]', el).forEach((n) => (n.onclick = async (e) => {
    if (e.target.closest('[data-act]')) return;
    S.selectedId = +n.dataset.node; await loadDetail(); renderTree(el); renderDetail($('#detail'));
  }));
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
    const what = n.level === 3 ? 'bagian ini beserta rekaman dan screenshot-nya' : 'bab/sub bab ini beserta semua isinya';
    if (!(await confirmBox(`Hapus “${n.title}”?`, `Yang dihapus: ${what}. Tindakan ini tidak bisa dibatalkan.`, 'Hapus'))) return;
    await call('node:delete', id);
    if (S.selectedId === id) S.selectedId = null;
  }
  await refreshTree(); render();
}

function renderDetail(el) {
  const n = S.selectedId && byId(S.selectedId);
  if (!n || n.level !== 3) {
    el.innerHTML = `<div class="sec"><div class="num">CARA PAKAI</div><h2>Mulai dari satu bagian</h2>
      <ol class="muted small" style="padding-left:18px;line-height:1.9">
        <li>Susun kerangka: Bab → Sub bab → Bagian.</li>
        <li>Pilih satu bagian di kerangka.</li>
        <li>Klik <b>Rekam bagian ini</b>, kerjakan menunya seperti biasa.</li>
        <li>Klik <b>Selesai</b>. Juknisia memutar ulang, ambil screenshot, dan menulis kalimatnya.</li>
        <li>Cek di editor, lalu ekspor ke .docx atau PDF.</li>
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
  el.innerHTML = `
    <div class="sec"><div class="num">${esc(n.number)}</div><h2>${esc(n.title)}</h2><span class="pill p-${n.status}">${STATUS_LABEL[n.status]}</span></div>
    <div class="sec">
      <div class="kv">Langkah <b>${real.length}</b></div>
      <div class="kv">Gambar <b>${shots}</b></div>
      <div class="kv">Bagian (a, b, c) <b>${sections.length}</b></div>
      <div class="kv">Direkam <b>${rec ? fmtDate(rec.created_at) : '-'}</b></div>
      <div class="kv">Oleh <b>${esc(S.settings.user_name)}</b></div>
      ${rec && rec.status === 'failed' && rec.error ? `<div class="err-box"><b>Replay terakhir gagal.</b><br>${esc(rec.error)}</div>` : ''}
    </div>
    ${n.pending ? `<div class="sec"><div class="hint warn-box"><b>Ada rekaman baru yang belum dipakai</b>${n.pending.error ? 'Replay gagal: ' + esc(n.pending.error) : 'Rekaman ini belum selesai diputar ulang.'} Isi lama tetap dipakai di buku.</div>
      <div class="stack" style="margin-top:10px"><button class="btn sm blk" id="d-ptry">Coba lagi</button>${n.pending.status === 'ready' && n.pending.replayed_at ? '<button class="btn sm blk" id="d-puse">Pakai rekaman baru</button>' : ''}<button class="btn sm blk" id="d-pedit">Buka rekaman baru</button><button class="btn sm blk" id="d-pdrop">Buang rekaman baru</button></div></div>` : ''}
    ${sections.length ? `<div class="sec"><div class="small muted" style="font-weight:600">Bagian</div><div class="chip-list">${sections.map((s, i) => `<div>${LETTERS[i]}. ${esc(s.section_title)}</div>`).join('')}</div></div>` : ''}
    <div class="sec stack">
      ${has ? '<button class="btn pri blk" id="d-edit">Buka editor</button><button class="btn blk" id="d-rec">Rekam ulang bagian ini</button><button class="btn blk" id="d-replay">Perbarui screenshot</button>'
        : '<button class="btn pri blk" id="d-rec">● Rekam bagian ini</button>'}
      ${has ? `<button class="btn sm blk" id="d-flag" style="border:0;color:var(--mut)">${n.needs_update ? 'Hapus tanda “perlu update”' : 'Tandai perlu update'}</button>` : ''}
      <div class="small muted" style="text-align:center">Perbarui screenshot = putar ulang langkah, teks tetap</div>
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

function viewWelcome(v) {
  v.innerHTML = `<div class="card" style="max-width:720px;margin:20px auto;padding:34px 38px">
    <div class="small" style="color:var(--g2);font-weight:700">SELAMAT DATANG</div>
    <h1 style="font-size:26px;margin:8px 0 6px">Buat buku panduan pertamamu</h1>
    <p class="muted">Satu buku = satu manual book, misal “Manual Book Modul HR”. Kerangkanya bisa ditempel langsung dari daftar heading dokumen yang sudah ada.</p>
    <form id="wf">
      <label class="f">Judul buku</label><input class="input" name="title" value="Manual Book Modul HR" required>
      <label class="f">Keterangan (opsional)</label><input class="input" name="subtitle" placeholder="mis. Sinersia ERP · Ver.01">
      <label class="f">Kerangka (opsional, satu baris satu heading)</label>
      <textarea class="input" name="outline" rows="7">BAB I Menu HR Management
1.1 Attendance
1.1.1 Manual Adjustment</textarea>
      <div class="row" style="justify-content:flex-end;margin-top:18px"><button class="btn pri" type="submit">Buat buku</button></div>
    </form></div>`;
  $('#wf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = await call('books:create', f.title.value.trim() || 'Manual Book', f.subtitle.value.trim());
    if (f.outline.value.trim()) await call('tree:import', b.id, f.outline.value);
    S.bookId = b.id; await loadBooks();
    S.selectedId = (partsOf(S.tree)[0] || {}).id || null; await loadDetail();
    render();
  };
}

async function newBookFlow() {
  const r = await modal({ title: 'Buku baru', fields: [{ name: 'title', label: 'Judul buku', placeholder: 'mis. Manual Book Modul Inventori' }, { name: 'subtitle', label: 'Keterangan' }] });
  if (!r || !r.title.trim()) return;
  const b = await call('books:create', r.title.trim(), r.subtitle.trim());
  S.bookId = b.id; S.selectedId = null; await loadBooks(); render();
}

async function importFlow() {
  const r = await modal({
    title: 'Impor kerangka', text: 'Tempel daftar heading, satu baris satu judul. Format yang dikenali: “BAB II Judul”, “2.1 Judul”, “2.1.2 Judul”. Kerangka ditambahkan di bawah yang sudah ada.',
    fields: [{ name: 'text', label: 'Daftar heading', type: 'textarea', rows: 10, placeholder: 'BAB II Menu HR Management\n2.1 Attendance\n2.1.1 Attendance Data\n2.1.2 Manual Adjustment' }], ok: 'Impor'
  });
  if (!r || !r.text.trim()) return;
  const n = await call('tree:import', S.bookId, r.text);
  toast(`${n} heading ditambahkan ke kerangka`);
  await refreshTree(); render();
}

// =====================================================================
// REKAMAN (daftar semua bagian yang sudah direkam)
// =====================================================================
function viewRecordings(v) {
  const rows = partsOf(S.tree).filter((n) => n.recording);
  v.innerHTML = `<div class="page-head"><div class="t"><h1>Rekaman</h1><p>Semua bagian yang sudah direkam di buku ini. Klik satu baris untuk membuka editornya.</p></div></div>
  <section class="card">${rows.length ? `<table class="list"><tr><th>Bagian</th><th>Langkah</th><th>Direkam</th><th>Status</th><th></th></tr>
    ${rows.map((n) => `<tr class="click" data-open="${n.id}"><td><b>${esc(n.number)}</b> ${esc(n.title)}</td><td>${n.step_count || 0}</td><td class="muted">${fmtDate(n.recording.created_at)}</td><td><span class="pill p-${n.status}">${STATUS_LABEL[n.status]}</span></td><td style="text-align:right"><button class="btn sm" data-rerec="${n.id}">Rekam ulang</button></td></tr>`).join('')}</table>`
    : '<div class="empty"><h3>Belum ada rekaman</h3><p class="muted">Pilih satu bagian di Buku panduan lalu klik Rekam bagian ini.</p></div>'}</section>`;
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
    fields: [{ name: 'url', label: 'Alamat awal', value: S.settings.last_url || demo, placeholder: 'https://sinersia.cnplus.lan/…' }],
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

// Sebelum replay: tunjukkan tombol yang akan ditekan. Pilihan disimpan per langkah, jadi hanya
// ditanyakan lagi kalau ada tombol baru. Mengembalikan false kalau pengguna membatalkan.
async function askPlan(recordings) {
  const semua = [];
  for (const r of recordings) {
    const rows = Aturan.rencana(await call('steps:list', r.id));
    if (rows.length && (S.settings.safe_replay === '0' || rows.some((x) => x.baru))) semua.push(...rows.map((x) => ({ ...x, bagian: r.nama })));
  }
  if (!semua.length) return true;
  const nama = (x) => `${recordings.length > 1 ? x.bagian + ' · ' : ''}Langkah ${x.no} · “${x.label}”`;
  if (S.settings.safe_replay === '0') {
    return confirmBox('Mode aman sedang mati', `Semua tombol di rekaman akan benar-benar ditekan (${semua.length} tombol): ${semua.map(nama).join(', ')}. Lanjutkan hanya kalau ini server testing.`, 'Tekan semua');
  }
  const ket = { data: 'mengubah data', asing: 'belum dikenal', aman: 'membuka atau mencari' };
  const r = await modal({
    title: 'Tombol yang akan ditekan', cls: 'plan',
    text: 'Yang dicentang akan ditekan di aplikasi asli saat replay. Yang tidak dicentang hanya difoto. Centang tombol yang belum dikenal hanya kalau tombol itu sekadar membuka halaman atau formulir.',
    fields: semua.map((x) => ({ name: 'k' + x.id, label: `${nama(x)} (${ket[x.jenis]})`, type: 'checkbox', checked: x.tekan })), ok: 'Lanjut'
  });
  if (!r) return false;
  for (const x of semua) await call('step:update', x.id, { danger: r['k' + x.id] === '1' ? 0 : 1 });
  return true;
}

// Kata sandi untuk replay ditanya per akun (akun yang sama cukup sekali, walau dipakai di banyak bagian)
async function askSecrets(recordingIds) {
  const ids = Array.isArray(recordingIds) ? recordingIds : [recordingIds];
  const groups = {};
  for (const id of ids) for (const g of await call('rec:masked', id)) (groups[g.kunci] ||= { ...g, ids: [] }).ids.push(...g.ids);
  const list = Object.values(groups);
  if (!list.length) return {};
  const r = await modal({
    title: 'Kata sandi untuk replay',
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
  if (!(await askPlan([{ id: recordingId, nama: byId(nodeId).title }]))) { toast('Rekaman tersimpan dan belum diputar ulang.'); S.selectedId = nodeId; await loadDetail(); return go('book'); }
  const secrets = await askSecrets(recordingId);
  await runProcess(`Menyusun modul ${byId(nodeId).title}`, () => call('process:run', recordingId, { secrets }), nodeId, true);
}

async function updateScreens(nodeId) {
  const n = byId(nodeId);
  if (!(await askPlan([{ id: n.recording.id, nama: n.title }]))) return;
  const secrets = await askSecrets(n.recording.id);
  await runProcess(`Memperbarui screenshot ${n.title}`, () => call('replay:update', nodeId, { secrets }), nodeId, false);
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
    toast(isNew ? (n && n.pending ? 'Dibatalkan. Rekaman baru tetap tersimpan, isi lama tetap dipakai.' : 'Dibatalkan. Rekaman tetap tersimpan, klik Perbarui screenshot kapan saja untuk melanjutkan.') : 'Pembaruan screenshot dibatalkan. Gambar lama yang belum terganti tetap dipakai.');
    if (n && n.recording && n.step_count && !n.pending) return openEditor(nodeId);
    return go('book');
  }
  if (isNew && res.writer) toast(res.writer.used === 'ollama' ? 'Kalimat ditulis oleh AI lokal (Ollama).' : (res.writer.note || 'Kalimat dibuat dari template.'));
  if (rp && rp.ok) {
    const ds = rp.dangerSkipped || [];
    const lw = rp.bergantung || [];
    if (isNew && res.kurang) {
      const pakai = await confirmBox('Pakai rekaman baru?', `${lw.length} langkah (${lw.map((x) => x.step).join(', ')}) dilewati karena bergantung pada tombol yang tidak ditekan di mode aman, jadi belum punya gambar. Kalau dipakai, isi lama bagian ini diganti dan tidak bisa dikembalikan.`, 'Pakai rekaman baru');
      if (!pakai) return go('book');
      await call('rec:use', byId(nodeId).pending.id); await refreshTree();
    }
    if (lw.length) toast(`${lw.length} langkah dilewati karena bergantung pada tombol yang ditahan mode aman. Gambarnya belum diperbarui.`);
    else if (ds.length) toast(`Mode aman: ${ds.length} tombol (${ds.map((d) => d.label).slice(0, 3).join(', ')}${ds.length > 3 ? ', …' : ''}) hanya difoto, tidak ditekan, jadi data di aplikasi asli tidak berubah.`);
    else if (!isNew) toast('Screenshot diperbarui.');
    return openEditor(nodeId);
  }
  go('book');
  await modal({ title: 'Replay berhenti di tengah jalan', text: `${rp ? rp.error : ''} Buka editor untuk memperbaiki langkah yang salah, atau rekam ulang bagian ini.${isNew && byId(nodeId).pending ? ' Isi lama bagian ini tetap dipakai.' : ''}`, ok: 'Mengerti', cancel: '' });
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
  for (const x of S.tree) { if (x.id === n.id) break; if (x.level === 3 && x.bab_index === n.bab_index) fig += x.step_count || 0; }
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
  const anyAi = steps.some((s) => s.ai);

  let list = `<div class="it intro ${S.ed.selId === 'intro' ? 'on' : ''}" data-sel="intro"><div class="th">¶</div><div class="tx"><small>Pembuka</small><span>${esc(n.intro || 'Paragraf pembuka')}</span></div></div>`;
  for (const s of steps) {
    if (s.type === 'section') { list += `<div class="g">${num[s.id].letter}. <input value="${esc(s.section_title)}" data-sec-title="${s.id}"><button class="icon-btn" data-sec-del="${s.id}" title="Hapus judul bagian (langkah tetap ada)">✕</button></div>`; continue; }
    const img = s.rendered_path || s.shot_path;
    list += `<div class="it ${S.ed.selId === s.id ? 'on' : ''} ${s.hidden ? 'hid' : ''}" data-sel="${s.id}"><div class="th" style="${img ? `background-image:url('${lk(img)}')` : ''}"></div><div class="tx"><small>${s.hidden ? 'Disembunyikan' : 'Langkah ' + num[s.id].k}</small><span>${esc(s.text || describe(s))}</span></div></div>`;
  }

  // pratinjau A4 memakai teks asli supaya terlihat seperti dokumen jadinya
  let sheet = `<div class="h">${esc(n.number)} ${esc(n.title)}</div>${n.intro ? `<p class="pt">${esc(n.intro)}</p>` : ''}`;
  for (const s of steps) {
    if (s.type === 'section') { sheet += `<div class="sg">${num[s.id].letter}. ${esc(s.section_title)}</div>`; continue; }
    if (s.hidden) continue;
    const img = s.rendered_path || s.shot_path;
    sheet += `<p class="pt"><b>${num[s.id].k}.</b> ${esc(s.text || describe(s))}</p>${img ? `<div class="fig ${S.ed.selId === s.id ? 'on' : ''}" data-sel="${s.id}"><img src="${lk(img)}" alt=""><div>Gambar ${num[s.id].fig} ${esc(s.caption)}</div></div>` : ''}`;
  }

  v.innerHTML = `
  <div class="page-head">
    <div class="t"><h1>${esc(n.number)} ${esc(n.title)} <span class="pill p-${S.ed.pending ? 'update' : n.status}">${S.ed.pending ? 'Rekaman baru, belum dipakai' : STATUS_LABEL[n.status]}</span></h1>
      <p>${anyAi ? 'Ditulis AI lokal' : 'Ditulis dari template'} dari ${realCount} langkah rekaman. Cek teks dan gambar sebelum dimasukkan ke buku.</p></div>
    <button class="btn" id="e-manual">+ Langkah manual</button>
    <button class="btn ${S.ed.pending ? 'pri' : ''}" id="e-replay">${S.ed.pending ? 'Coba putar ulang lagi' : 'Perbarui screenshot'}</button>
    <button class="btn" id="e-ai">Tulis ulang</button>
    ${S.ed.pending ? '' : `<button class="btn pri" id="e-final">${n.is_final ? 'Batalkan final' : 'Masukkan ke buku'}</button>`}
  </div>
  <div class="ed">
    <section class="card"><div class="card-h">Langkah <small>${realCount} langkah</small></div><div class="ed-list">${list}</div></section>
    <section class="card ed-main" id="ed-main"></section>
    <section class="card ed-prev"><div class="hd">Pratinjau di dokumen</div><div class="sheet">${sheet}</div></section>
  </div>`;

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
    const r = await modal({ title: 'Tulis ulang kalimat', text: 'Langkah yang sudah kamu edit tidak akan ditimpa, kecuali kamu centang pilihan di bawah.', fields: [{ name: 'all', label: 'Timpa juga langkah yang sudah diedit', type: 'checkbox' }], ok: 'Tulis ulang' });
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
  $$('[data-sel]', v).forEach((it) => (it.onclick = (e) => {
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

function renderStepPanel(num) {
  const el = $('#ed-main');
  const n = byId(S.ed.nodeId);
  if (S.ed.selId === 'intro') {
    el.innerHTML = `<h3>Paragraf pembuka</h3><p class="muted small" style="margin-bottom:10px">Muncul tepat di bawah judul ${esc(n.number)} ${esc(n.title)}, sebelum langkah pertama.</p>
      <textarea class="input" id="intro" rows="4" placeholder="Menu ${esc(n.title)} digunakan untuk…">${esc(n.intro || '')}</textarea>
      <div class="hint" style="margin-top:16px"><b>Tips</b>Jelaskan fungsi menu dalam satu sampai dua kalimat, lalu tutup dengan “Berikut langkah-langkah penggunaannya.”</div>`;
    const t = $('#intro'); requestAnimationFrame(() => autosize(t));
    t.oninput = () => autosize(t);
    t.onchange = async () => { await call('node:update', n.id, { intro: t.value }); await refreshTree(); };
    return;
  }
  const s = S.ed.steps.find((x) => x.id === S.ed.selId);
  if (!s) { el.innerHTML = '<p class="muted">Pilih satu langkah di daftar.</p>'; return; }
  const info = num[s.id] || {};
  const secTitle = info.sec >= 0 ? (S.ed.steps.filter((x) => x.type === 'section')[info.sec] || {}).section_title : '';
  const img = s.rendered_path || s.shot_path;
  const skipped = Aturan.dilewati(s);
  const danger = Aturan.ditahan(s, Aturan.tombolLogin(S.ed.steps));
  const safeOn = S.settings.safe_replay !== '0';
  const view = S.ed.view || 'now';   // now | compare | error
  const imgBox = (src, label) => `<div class="cmp-col"><div class="small muted" style="margin-bottom:4px">${label}</div><div class="shot"><img src="${lk(src)}" alt=""></div></div>`;
  let shotHtml;
  if (view === 'compare' && s.prev_shot_path) shotHtml = `<div class="cmp">${imgBox(s.prev_shot_path, 'Sebelum replay terakhir')}${imgBox(img, 'Sekarang')}</div>`;
  else if (view === 'error' && s.error_shot) shotHtml = imgBox(s.error_shot, 'Tampilan saat replay gagal (tidak dipakai di dokumen)');
  else shotHtml = `<div class="shot ${S.ed.drawing === s.id ? 'drawing' : ''}" id="shot">${img ? `<img src="${lk(img)}" draggable="false" alt="">` : '<div class="noimg">Belum ada gambar. Klik “Perbarui screenshot” untuk memutar ulang, atau “Ganti gambar” untuk memakai gambar sendiri.</div>'}</div>`;
  el.innerHTML = `
    <h3>${secTitle ? `${LETTERS[info.sec]}. ${esc(secTitle)} · ` : ''}${s.hidden ? 'Disembunyikan' : 'Langkah ' + info.k}${s.type === 'manual' ? ' <span class="pill p-belum">manual</span>' : ''}</h3>
    ${s.status === 'gagal' ? `<div class="err-step">Replay gagal di langkah ini: ${esc(s.error)} ${s.error_shot ? `<button class="btn sm" id="i-errshot" style="margin-left:6px">${view === 'error' ? 'Lihat gambar dokumen' : 'Lihat tampilan saat gagal'}</button>` : ''}</div>` : ''}
    ${s.status === 'dilewati' ? `<div class="hint warn-box" style="margin-bottom:12px"><b>Dilewati karena mode aman</b>${esc(s.error)} Gambar di bawah belum diperbarui.</div>` : ''}
    ${s.blur_check ? `<div class="hint warn-box" style="margin-bottom:12px"><b>Cek posisi blur manual</b>Gambar ini baru diganti. Blur lama sudah dipasang ulang otomatis, tapi pastikan masih menutup data yang benar. Ekspor ditahan sampai ini dicek. <button class="btn sm" id="i-blurok" style="margin-top:8px">Posisi blur sudah benar</button></div>` : ''}
    <div class="tools">
      <button class="btn sm" id="i-up">↑ Naik</button><button class="btn sm" id="i-down">↓ Turun</button>
      <button class="btn sm" id="i-blur" ${s.shot_path && !s.hidden ? '' : 'disabled'}>${S.ed.drawing === s.id ? 'Seret di gambar… (batal)' : '+ Blur manual'}</button>
      <button class="btn sm" id="i-img">Ganti gambar</button>
      ${s.prev_shot_path ? `<button class="btn sm" id="i-cmp">${view === 'compare' ? 'Tutup perbandingan' : 'Bandingkan gambar lama'}</button>${view === 'compare' ? '<button class="btn sm" id="i-old">Pakai gambar lama</button>' : ''}` : ''}
      <button class="btn sm" id="i-sec">+ Judul bagian di atas</button>
      <button class="btn sm" id="i-hide">${s.hidden ? 'Tampilkan lagi' : 'Sembunyikan'}</button>
      <span class="sp"></span><button class="x" id="i-del" title="Hapus langkah">✕</button>
    </div>
    ${s.hidden ? `<div class="hint" style="margin-bottom:14px"><b>Langkah ini disembunyikan dari dokumen</b>${skipped ? 'Langkah ini juga dilewati saat replay.' : 'Saat replay langkah ini tetap dijalankan, hanya tidak difoto. Kalau ini salah klik, matikan “Jalankan langkah ini saat replay” di bawah.'}</div>` : ''}
    ${shotHtml}
    ${(s.redactions || []).length ? `<div class="red-list">${s.redactions.map((r, i) => `<span>Blur manual ${i + 1}<button class="icon-btn" data-red-del="${i}">✕</button></span>`).join('')}</div>` : ''}
    <div class="row between" style="margin:16px 0 6px"><label class="f" style="margin:0">Teks langkah</label><button class="btn sm ai-btn" id="i-improve">✦ Perpanjang dengan AI</button></div>
    <textarea class="input" id="txt" rows="2">${esc(s.text || describe(s))}</textarea>
    <label class="f">Caption gambar</label>
    <div class="cap-wrap"><b>Gambar ${info.fig || '–'}</b><input class="input" id="cap" value="${esc(s.caption)}"></div>
    ${s.type !== 'manual' && s.type !== 'section' ? `<div class="opts">
      <div class="small muted" style="font-weight:600;margin-bottom:4px">Saat replay</div>
      <div class="sw-row">Jalankan langkah ini saat replay<button class="sw ${skipped ? '' : 'on'}" id="i-run"></button></div>
      ${s.type === 'click' || s.type === 'check' ? `<div class="sw-row"><span>Jangan tekan di mode aman${Aturan.jenis(s) === 'asing' ? ' (belum dikenal, matikan kalau hanya membuka halaman atau formulir)' : ' (mengubah data)'}${safeOn ? '' : ' · mode aman sedang mati'}</span><button class="sw ${danger ? 'on' : ''}" id="i-danger"></button></div>` : ''}
      ${s.custom_shot ? `<div class="sw-row"><span>Pertahankan gambar pilihanku (jangan ditimpa replay)</span><button class="sw on" id="i-custom"></button></div>` : ''}
      ${s.type === 'fill' || s.type === 'select' ? `<div class="sw-row"><span>Selalu samarkan isi kolom ini di semua gambar</span><button class="sw ${s.mask_field ? 'on' : ''}" id="i-maskf"></button></div>` : ''}
    </div>` : ''}
    <div class="hint" style="margin-top:16px"><b>Nomor gambar diatur otomatis per bab.</b>${s.edited ? 'Teks ini sudah kamu edit, tidak akan ditimpa saat tulis ulang.' : s.ai ? 'Teks ini ditulis AI lokal.' : 'Teks ini dibuat dari template.'} Rekaman: ${esc(describe(s))}${s.page_title ? ' · ' + esc(s.page_title) : ''}</div>`;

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
    if (!(await confirmBox('Izinkan replay mengganti gambar ini?', 'Gambar pilihanmu akan diganti screenshot baru saat “Perbarui screenshot” berikutnya.', 'Izinkan'))) return;
    await call('step:update', s.id, { custom_shot: 0 }); patchStep(s.id, { custom_shot: 0 }); render();
  };
  if ($('#i-maskf')) $('#i-maskf').onclick = async () => {
    const v = s.mask_field ? 0 : 1;
    await call('step:update', s.id, { mask_field: v }); patchStep(s.id, { mask_field: v }); render();
    if (v) toast('Kolom ini akan disamarkan di semua gambar mulai replay berikutnya. Klik “Perbarui screenshot” untuk menerapkan sekarang.');
  };
  const t = $('#txt'); requestAnimationFrame(() => autosize(t));
  t.oninput = () => autosize(t);
  t.onchange = async () => { await call('step:update', s.id, { text: t.value, edited: 1 }); patchStep(s.id, { text: t.value, edited: 1 }); render(); };
  $('#i-improve').onclick = () => improveFlow(s);
  $('#cap').onchange = async (e) => { await call('step:update', s.id, { caption: e.target.value, edited: 1 }); patchStep(s.id, { caption: e.target.value }); render(); };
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
  try { r = await call('ai:improve', s.id); } catch (_) { btn.disabled = false; btn.textContent = '✦ Perpanjang dengan AI'; return; }
  btn.disabled = false; btn.textContent = '✦ Perpanjang dengan AI';
  const cov = r.covered || [];
  const covText = cov.map((c) => `“${String(c.label).replace(/\s*\*/g, '')}”`).join(', ');
  const res = await modal({
    title: 'Perpanjang teks langkah',
    text: (cov.length ? `Dirangkum dari ${cov.length} langkah isian ${r.dir === 'before' ? 'sebelumnya' : 'sesudahnya'}: ${covText}. ` : 'Tidak ada langkah isian di sekitarnya, jadi kalimatnya hanya diperjelas. ') + (r.used === 'ollama' ? 'Ditulis AI lokal.' : (r.note || 'Disusun dari template.')) + (r.needsReplay ? ' Catatan: isi formulir (judul, kolom wajib, tombol batal) belum terbaca. Klik “Perbarui screenshot” sekali, lalu coba lagi supaya paragrafnya lebih lengkap.' : '') + ' Teks masih bisa kamu ubah sebelum dipakai.',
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
// EKSPOR & PERBARUI
// =====================================================================
async function loadExports() { if (S.bookId) S.exp.history = await call('export:list', S.bookId); }

function viewExport(v) {
  if (!S.bookId) { v.innerHTML = '<div class="card empty">Buat buku dulu di Buku panduan.</div>'; return; }
  const E = S.exp;
  const babs = S.tree.filter((n) => n.level === 1);
  if (!babs.find((b) => b.id === E.babId)) E.babId = babs[0] ? babs[0].id : null;
  const bab = babs.find((b) => b.id === E.babId);
  const parts = partsOf(S.tree);
  const inScope = parts.filter((n) => E.scope === 'all' || (E.scope === 'final' && n.status === 'final') || (E.scope === 'bab' && bab && n.bab_index === bab.bab_index));
  const drafts = inScope.filter((n) => n.status !== 'final').length;
  const fmtName = E.format === 'pdf' ? 'PDF' : '.docx';
  const btnLabel = E.scope === 'bab' && bab ? `Ekspor ${bab.label} ke ${fmtName}` : E.scope === 'final' ? `Ekspor bagian final ke ${fmtName}` : `Ekspor seluruh buku ke ${fmtName}`;

  v.innerHTML = `
  <div class="page-head"><div class="t"><h1>Ekspor dan perbarui</h1><p>Pilih format dokumen, atau putar ulang rekaman untuk memperbarui screenshot.</p></div></div>
  <div class="exp">
    <section class="card"><div class="card-h">Ekspor dokumen</div><div class="body">
      <label class="f">Format</label>
      <div class="fmt">
        <button class="${E.format === 'docx' ? 'on' : ''}" data-fmt="docx"><b>Word (.docx)</b><span>Pakai format manual book, bisa diedit lagi</span></button>
        <button class="${E.format === 'pdf' ? 'on' : ''}" data-fmt="pdf"><b>PDF</b><span>Siap dibagikan ke klien, dengan watermark</span></button>
      </div>
      <label class="f">Cakupan</label>
      <div class="radio ${E.scope === 'all' ? 'on' : ''}" data-scope="all"><i></i>Seluruh buku (${parts.length} bagian)</div>
      <div class="radio ${E.scope === 'bab' ? 'on' : ''}" data-scope="bab"><i></i>Satu bab saja
        <select class="input" id="x-bab">${babs.map((b) => `<option value="${b.id}" ${b.id === E.babId ? 'selected' : ''}>${esc(b.label)} ${esc(b.title)}</option>`).join('')}</select></div>
      <div class="radio ${E.scope === 'final' ? 'on' : ''}" data-scope="final"><i></i>Bagian yang sudah Final saja (${counts(S.tree).final})</div>
      <hr>
      <div class="sw-row">Watermark nama pengunduh<button class="sw ${E.watermark ? 'on' : ''}" data-opt="watermark"></button></div>
      <div class="sw-row">Daftar isi otomatis<button class="sw ${E.toc ? 'on' : ''}" data-opt="toc"></button></div>
      ${drafts ? `<div class="hint" style="background:var(--ams);color:var(--am);margin-top:8px"><b>${drafts} bagian belum final</b>Tetap ikut diekspor apa adanya.</div>` : ''}
      ${E.result ? `<div class="ok-box"><b>Berhasil diekspor.</b><br>${esc(E.result)}</div><div class="row" style="margin-top:10px"><button class="btn sm" style="flex:1" id="x-open">Buka file</button><button class="btn sm" style="flex:1" id="x-show">Tampilkan di folder</button></div>` : ''}
      <button class="btn pri blk" style="margin-top:18px;height:44px" id="x-go" ${inScope.length ? '' : 'disabled'}>${btnLabel}</button>
    </div></section>
    <section class="card" id="upd-card"></section>
  </div>
  <section class="card" style="margin-top:20px"><div class="card-h">Cadangan buku</div><div class="body">
    <p class="muted small" style="margin:0 0 12px">Simpan kerangka, langkah, dan gambar buku ini ke satu file <b>.juknisia</b>. File ini bisa dipulihkan di laptop lain atau kalau data hilang. Kata sandi tidak ikut tersimpan, tapi isian formulir lain ikut.</p>
    <div class="row"><button class="btn" id="bk-save">Simpan cadangan</button><button class="btn" id="bk-load">Pulihkan dari cadangan</button></div>
  </div></section>
  <section class="card" style="margin-top:20px"><div class="card-h">Riwayat ekspor</div>
    ${E.history.length ? `<table class="hist"><tr><th>Waktu</th><th>Format</th><th>Cakupan</th><th>Oleh</th><th>File</th></tr>${E.history.map((h) => `<tr><td>${fmtDate(h.created_at)}</td><td>${esc(h.format)}</td><td>${esc(h.scope)}</td><td>${esc(h.exported_by)}</td><td class="small muted">${esc(h.file_path)}</td></tr>`).join('')}</table>` : '<p class="muted small" style="padding:16px 22px">Belum ada ekspor.</p>'}
  </section>`;

  $$('[data-fmt]').forEach((o) => (o.onclick = () => { E.format = o.dataset.fmt; E.result = null; render(); }));
  $$('[data-scope]').forEach((o) => (o.onclick = (e) => { if (e.target.id === 'x-bab') return; E.scope = o.dataset.scope; E.result = null; render(); }));
  $$('[data-opt]').forEach((o) => (o.onclick = () => { E[o.dataset.opt] = !E[o.dataset.opt]; render(); }));
  $('#x-bab').onchange = (e) => { E.babId = +e.target.value; E.scope = 'bab'; render(); };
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
    S.bookId = id; await loadBooks();
    toast('Buku dipulihkan sebagai buku baru.'); go('book');
  };
  if ($('#x-show')) $('#x-show').onclick = () => call('shell:show', E.result);
  renderUpdateCard($('#upd-card'));
}

// panel "Perbarui screenshot": memutar ulang rekaman semua bagian satu per satu
function renderUpdateCard(el) {
  const recorded = partsOf(S.tree).filter((n) => n.recording && n.step_count);
  const U = S.upd;
  const items = U ? U.items : recorded.map((n) => ({ id: n.id, status: 'idle', msg: '' }));
  const done = U ? U.items.filter((i) => ['ok', 'fail', 'skip'].includes(i.status)).length : 0;
  const pct = U && U.items.length ? Math.round((done / U.items.length) * 100) : 0;
  const cur = U && U.items.find((i) => i.status === 'run');
  const pill = { ok: ['p-final', 'Berhasil'], fail: ['p-gagal', 'Gagal'], skip: ['p-belum', 'Dilewati'], run: ['p-run', 'Berjalan'], wait: ['p-wait', 'Antre'] };
  el.innerHTML = `<div class="card-h" style="display:block"><div>Perbarui screenshot</div><div class="small muted" style="font-weight:400;margin-top:4px">Juknisia memutar ulang rekaman di aplikasi versi terbaru. Teks tidak berubah.</div>
      ${U ? `<div class="progress" style="margin-top:14px"><i style="width:${pct}%"></i></div><div class="row between small" style="margin-top:8px;font-weight:600"><span>${cur ? `Memutar ${esc(byId(cur.id).number)} ${esc(byId(cur.id).title)} · ` : U.running ? '' : 'Selesai · '}${done} dari ${U.items.length} bagian</span><span>${pct}%</span></div>` : ''}
    </div>
    <div class="upd">${items.length ? items.map((it) => {
      const n = byId(it.id); if (!n) return '';
      const p = pill[it.status];
      const sub = it.msg || (it.status === 'idle' ? `${n.step_count} langkah · direkam ${fmtDate(n.recording.created_at)}` : it.status === 'wait' ? 'Menunggu' : it.status === 'run' ? 'Sedang diputar…' : '');
      return `<div class="upd-row"><div class="t"><b>${esc(n.number)} ${esc(n.title)}</b><small class="${it.status === 'fail' ? 'e' : ''}">${esc(sub)}</small>
        ${it.status === 'fail' ? `<button class="btn sm" style="margin-top:8px;color:var(--rd)" data-rerec="${n.id}">Rekam ulang bagian ini</button>` : ''}</div>${p ? `<span class="pill ${p[0]}">${p[1]}</span>` : `<span class="pill p-${n.status}">${STATUS_LABEL[n.status]}</span>`}</div>`;
    }).join('') : '<p class="muted small" style="padding:18px 0">Belum ada bagian yang direkam.</p>'}</div>
    <div class="row" style="padding:16px 24px 22px">
      ${U && U.running ? `<button class="btn" style="flex:1" id="u-pause">${U.paused ? 'Lanjutkan' : 'Jeda pemutaran'}</button><button class="btn dan" style="flex:1" id="u-stop" ${U.stopping ? 'disabled' : ''}>${U.stopping ? 'Menghentikan…' : 'Hentikan'}</button>` : ''}
      ${U && !U.running ? '<button class="btn" style="flex:1" id="u-reset">Tutup hasil</button>' : ''}
      <button class="btn pri" style="flex:1" id="u-go" ${!recorded.length || (U && U.running) ? 'disabled' : ''}>${U && !U.running ? 'Putar ulang lagi' : 'Perbarui semua screenshot'}</button>
    </div>`;
  const go_ = $('#u-go', el); if (go_) go_.onclick = () => runUpdateAll(recorded.map((n) => n.id));
  const pz = $('#u-pause', el); if (pz) pz.onclick = () => { S.upd.paused = !S.upd.paused; render(); };
  const st = $('#u-stop', el); if (st) st.onclick = async () => { S.upd.stopping = true; S.upd.paused = false; render(); try { await api.call('process:cancel'); } catch (_) {} };
  const rs = $('#u-reset', el); if (rs) rs.onclick = () => { S.upd = null; render(); };
  $$('[data-rerec]', el).forEach((b) => (b.onclick = () => startRecording(+b.dataset.rerec)));
}

async function runUpdateAll(ids) {
  if (!(await askPlan(ids.map((id) => ({ id: byId(id).recording.id, nama: byId(id).number }))))) return;
  const secrets = await askSecrets(ids.map((id) => byId(id).recording.id));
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
          ds.length ? `Tidak ditekan: ${ds.map((d) => `“${d.label}” (langkah ${d.step})`).join(', ')}` : '',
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
  v.innerHTML = `<div class="page-head"><div class="t"><h1>Pengaturan</h1><p>Semua pengaturan disimpan di laptop ini.</p></div></div>
  <div class="exp" style="max-width:1100px">
    <section class="card"><div class="card-h">Profil & keamanan</div><div style="padding:6px 24px 22px">
      <label class="f">Nama pengguna (untuk watermark & riwayat ekspor)</label><input class="input" id="s-name" value="${esc(st.user_name)}">
      <hr>
      <div class="sw-row">Replay tanpa menampilkan jendela browser<button class="sw ${st.replay_headless !== '0' ? 'on' : ''}" data-sw="replay_headless"></button></div>
      <div class="sw-row">Samarkan otomatis email, nomor HP, nominal, NIK, NPWP, rekening<button class="sw ${st.mask_patterns !== '0' ? 'on' : ''}" data-sw="mask_patterns"></button></div>
      <div class="sw-row"><span>Mode aman: tombol yang mengubah data atau belum dikenal tidak ditekan saat replay sampai kamu setujui</span><button class="sw ${st.safe_replay !== '0' ? 'on' : ''}" data-sw="safe_replay"></button></div>
      <div class="small muted" style="line-height:1.5">Mode aman mencegah “Perbarui screenshot” membuat data dobel di aplikasi asli. Matikan hanya kalau replay diarahkan ke server testing.</div>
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
  <div class="row" style="max-width:1100px;justify-content:flex-end;margin-top:18px"><button class="btn pri" id="s-save">Simpan pengaturan</button></div>`;
  $$('[data-sw]').forEach((b) => (b.onclick = () => b.classList.toggle('on')));
  bindModelPicker();
  $('#s-check').onclick = async () => {
    await saveSettings(false);
    await loadModels();
  };
  $('#s-save').onclick = () => saveSettings(true);
  if (!S.models) loadModels();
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
  const ai = $('#s-ai'); if (ai) ai.textContent = 'Mengecek Ollama…';
  let r;
  try { r = await call('ai:check'); } catch (_) { r = { ok: false, models: [], modelInfo: [], message: 'Gagal mengecek Ollama.' }; }
  S.models = r;
  S.aiStatus = r.message;
  if (S.view !== 'settings') return;
  const cur = ($('#s-model') && $('#s-model').value.trim()) || S.settings.ollama_model;
  $('#s-model-wrap').innerHTML = modelPicker(cur);
  bindModelPicker();
  $('#s-ai').textContent = S.aiStatus;
}
async function saveSettings(notify) {
  const sw = {}; $$('[data-sw]').forEach((b) => (sw[b.dataset.sw] = b.classList.contains('on') ? '1' : '0'));
  S.settings = await call('settings:set', { user_name: $('#s-name').value.trim() || 'Pengguna', ai_mode: $('#s-mode').value, ollama_url: $('#s-url').value.trim(), ollama_model: $('#s-model').value.trim(), browser: $('#s-browser').value, ...sw });
  S.info = await call('app:info');
  if (notify) { toast('Pengaturan disimpan.'); render(); }
}

// =====================================================================
// INIT
// =====================================================================
async function init() {
  S.info = await call('app:info');
  S.settings = await call('settings:get');
  await loadBooks();
  if (!S.selectedId) { const p = partsOf(S.tree)[0]; if (p) { S.selectedId = p.id; await loadDetail(); } }
  let qT;
  $('#search').oninput = (e) => {
    S.q = e.target.value; if (S.view === 'book') renderTree($('#tree'));
    // cari juga di isi langkah (teks, caption, nama tombol), bukan hanya judul
    clearTimeout(qT);
    qT = setTimeout(async () => {
      const q = S.q; S.qHits = null;
      if (S.bookId && q.trim().length >= 2) S.qHits = new Set(await call('search:steps', S.bookId, q));
      if (q === S.q && S.view === 'book') renderTree($('#tree'));
    }, 250);
  };
  api.on('rec:step', (s) => { if (!S.rec) return; S.rec.steps.push(s); if (S.view === 'record') render(); });
  api.on('rec:paused', (p) => { if (!S.rec) return; S.rec.paused = p; if (S.view === 'record') render(); });
  api.on('rec:iframe', () => { if (!S.rec) return; S.rec.iframe = true; if (S.view === 'record') render(); });
  api.on('rec:stop-request', () => finishRecording());
  api.on('rec:closed', () => { if (S.rec) { toast('Browser ditutup, rekaman diselesaikan.'); finishRecording(); } });
  api.on('proc:progress', (p) => {
    if (!S.proc) return;
    if (p.phase === 'replay') S.proc.label = `Replay langkah ${p.index + 1} dari ${p.total}: ${p.label}`;
    else S.proc.label = p.label;
    if (p.total) { S.proc.index = p.index; S.proc.total = p.total; }
    if (S.view === 'process') render();
  });
  render();
}
init();
