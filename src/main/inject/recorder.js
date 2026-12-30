// Script ini disuntikkan ke setiap halaman saat merekam.
// Tugasnya: mendengarkan klik, isian, pilihan, lalu mengirim data langkah ke aplikasi
// lewat fungsi window.__langkahEvent yang dibuka oleh Playwright (exposeBinding).
module.exports = String.raw`
(() => {
  if (window.top !== window) {
    // isi iframe belum bisa direkam: cukup beri tahu sekali supaya langkahnya tidak hilang diam-diam
    if (window.__langkahFrame) return;
    window.__langkahFrame = true;
    let sudah = false;
    document.addEventListener('click', (e) => { if (sudah || !e.isTrusted) return; sudah = true; try { window.__langkahControl && window.__langkahControl({ type: 'iframe' }); } catch (_) {} }, true);
    return;
  }
  if (window.__langkahRecorder) return;
  window.__langkahRecorder = true;

  const send = (e) => { try { window.__langkahEvent && window.__langkahEvent(e); } catch (_) {} };
  const clean = (s, max = 80) => (s || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const noStar = (s) => (s || '').replace(/\s*\*\s*$/, '').replace(/\s*\*\s*/g, ' ').trim();
  const nice = (s) => (s || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();   // label tampil tanpa simbol di depan, mis. "+ New Request" jadi "New Request"
  const isDynamicId = (id) => !id || /\d{3,}|[a-f0-9]{8,}|^(ember|react|mui|rc|headlessui|radix)[-_:]/i.test(id) || id.includes(':');
  const cssEsc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\$&');

  function labelFor(el) {
    if (el.id) {
      const l = document.querySelector('label[for="' + cssEsc(el.id) + '"]');
      if (l) return clean(l.innerText);
    }
    const wrap = el.closest('label');
    if (wrap) return clean(wrap.innerText);
    const prev = el.parentElement && el.parentElement.querySelector('label');
    if (prev && prev !== el) return clean(prev.innerText);
    return '';
  }

  function textOf(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' && ['submit', 'button', 'reset'].includes(el.type)) return clean(el.value);
    return clean(el.getAttribute('aria-label')) || clean(el.innerText || el.textContent) ||
      clean(el.getAttribute('title')) || clean(el.getAttribute('alt')) ||
      clean(el.querySelector && el.querySelector('img[alt]') ? el.querySelector('img[alt]').alt : '');
  }

  // Kolom rahasia dicek per kata utuh, supaya "Shipping Address" atau "Pinjaman" tidak dikira PIN.
  // Nama seperti txtPassword, user_pin, otpCode dipecah dulu jadi kata.
  function isSecretName(s) {
    const words = String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.\[\]]+/g, ' ').toLowerCase();
    return /\b(password|passwd|pass|pwd|kata ?sandi|sandi|pin|otp|cvv|cvc|secret|token|one-time-code|current-password|new-password)\b/.test(words);
  }

  function fieldLabel(el) {
    return noStar(clean(el.getAttribute('aria-label')) || labelFor(el) || clean(el.getAttribute('placeholder')) ||
      clean(el.getAttribute('name')) || clean(el.id) || 'isian');
  }

  function roleOf(el) {
    const r = el.getAttribute('role');
    if (r) return r;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return el.closest('nav, aside, [role=navigation], .sidebar, .menu') ? 'menu' : 'link';
    if (tag === 'button') return 'button';
    if (tag === 'input') {
      if (['submit', 'button', 'reset'].includes(el.type)) return 'button';
      if (el.type === 'checkbox') return 'checkbox';
      if (el.type === 'radio') return 'radio';
      return 'textbox';
    }
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'li' && el.closest('nav, aside, .sidebar, .menu, [role=menu]')) return 'menu';
    if (tag === 'img' || el.querySelector && el.querySelector('svg') && !clean(el.innerText)) return 'icon';
    return 'generic';
  }

  function cssPath(el) {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 6) {
      let p = cur.tagName.toLowerCase();
      if (cur.id && !isDynamicId(cur.id)) { parts.unshift('#' + cssEsc(cur.id)); break; }
      const parent = cur.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) p += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(p);
      cur = parent;
    }
    return parts.join(' > ');
  }

  function selectorsOf(el, role, text) {
    const s = [];
    const tid = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-cy');
    if (tid) s.push({ kind: 'testid', value: tid });
    if (el.id && !isDynamicId(el.id)) s.push({ kind: 'id', value: el.id });
    const name = el.getAttribute('name');
    if (name) s.push({ kind: 'name', value: name, tag: el.tagName.toLowerCase() });
    const pwRole = { button: 'button', link: 'link', menu: 'link', checkbox: 'checkbox', radio: 'radio', textbox: 'textbox', combobox: 'combobox', tab: 'tab', menuitem: 'menuitem' }[role];
    if (pwRole && text) s.push({ kind: 'role', role: pwRole, name: text });
    if (text && text.length <= 40) s.push({ kind: 'text', value: text });
    s.push({ kind: 'css', value: cssPath(el) });
    return s;
  }

  const CLICKABLE = 'button, a, [role=button], [role=menuitem], [role=tab], [role=link], [role=option], [role=checkbox], input[type=submit], input[type=button], input[type=checkbox], input[type=radio], summary, label, li, [onclick], [tabindex]';
  const FIELD = 'input:not([type]), input[type=text], input[type=email], input[type=password], input[type=number], input[type=search], input[type=tel], input[type=url], input[type=date], input[type=time], input[type=datetime-local], textarea, select, [contenteditable=true]';

  function box(el) {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), dpr: window.devicePixelRatio || 1 };
  }

  let lastClick = { key: '', t: 0 };

  document.addEventListener('click', (ev) => {
    const raw = ev.target;
    if (!(raw instanceof Element)) return;
    if (raw.closest('#__langkah_badge')) return;
    if (raw.matches(FIELD) || raw.closest(FIELD)) return;               // klik untuk fokus ke kolom tidak dicatat
    const el = raw.closest(CLICKABLE) || raw;
    if (el.matches('label') && el.control && el.control.matches(FIELD)) return;
    const role = el.matches('input[type=checkbox]') ? 'checkbox' : roleOf(el);
    if (role === 'checkbox' || role === 'radio') return;              // dicatat lewat event change
    const text = textOf(el);
    const key = role + '|' + text + '|' + cssPath(el);
    const now = Date.now();
    if (key === lastClick.key && now - lastClick.t < 400) return;     // abaikan klik ganda
    lastClick = { key, t: now };
    send({ type: 'click', label: nice(text) || clean(el.getAttribute('name')) || role, role, selectors: selectorsOf(el, role, text),
      bbox: box(el), url: location.href, page_title: document.title });
  }, true);

  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (!(el instanceof Element)) return;
    const tag = el.tagName.toLowerCase();
    const label = fieldLabel(el);
    if (tag === 'select') {
      const opt = el.selectedOptions && el.selectedOptions[0];
      send({ type: 'select', label, role: 'combobox', value: opt ? clean(opt.text) : el.value,
        selectors: selectorsOf(el, 'combobox', label), bbox: box(el), url: location.href, page_title: document.title });
      return;
    }
    if (el.type === 'checkbox' || el.type === 'radio') {
      const l = noStar(labelFor(el)) || label;
      send({ type: 'check', label: l, role: el.type, value: el.checked ? '1' : '0',
        selectors: selectorsOf(el, el.type, l), bbox: box(el), url: location.href, page_title: document.title });
      return;
    }
    if (el.matches(FIELD)) {
      const sensitive = el.type === 'password' || isSecretName((el.name || '') + ' ' + (el.id || '') + ' ' + label + ' ' + (el.getAttribute('autocomplete') || ''));
      send({ type: 'fill', label, role: 'textbox', value: sensitive ? '' : String(el.value || '').slice(0, 500), masked: sensitive,
        selectors: selectorsOf(el, 'textbox', label), bbox: box(el), url: location.href, page_title: document.title });
    }
  }, true);

  // Kontrol rekam melayang (bar bawah + panel langkah). Ada di dalam shadow DOM supaya tidak
  // bentrok dengan CSS aplikasi, tidak ikut terekam, dan tidak muncul di screenshot hasil replay.
  const ctl = (c) => { try { return window.__langkahControl ? window.__langkahControl(c) : Promise.resolve(null); } catch (_) { return Promise.resolve(null); } };
  let ST = null; let root = null; let timer = null; let busy = false; let tutupWarn = false;
  // panel langkah tertutup secara default supaya tidak menutupi tombol aplikasi; posisi panel & bar
  // bisa digeser dan diingat selama tab terbuka
  const mem = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem('__jk_' + k)); sessionStorage.setItem('__jk_' + k, JSON.stringify(v)); } catch (_) { return null; } };
  let collapsed = mem('collapsed'); if (collapsed === null) collapsed = true;
  const pos = mem('pos') || {};
  const h = (tag, attrs, ...isi) => {
    const el = document.createElement(tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
    el.append(...isi.filter((x) => x !== false && x != null));
    return el;
  };
  const CSS = ':host{all:initial}*{box-sizing:border-box;font-family:Inter,"Segoe UI",system-ui,sans-serif}' +
    '.bar{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;background:#0A4A38;color:#fff;border-radius:18px;padding:10px 10px 10px 20px;box-shadow:0 12px 30px rgba(16,24,40,.35);z-index:2147483647}' +
    '.dot{width:12px;height:12px;border-radius:50%;background:#E5484D;animation:b 1.2s infinite;flex:none}.paused .dot{background:#F5A524;animation:none}@keyframes b{50%{opacity:.3}}' +
    '.who{min-width:150px;margin-right:6px}.who b{display:block;font-size:13px}.who span{font-size:11.5px;color:#98A2B3}' +
    'button{border:0;border-radius:12px;height:38px;padding:0 16px;font-size:13px;font-weight:600;cursor:pointer;background:#13644D;color:#fff}button:hover{filter:brightness(1.15)}button.go{background:#2FC98C;color:#0A4A38;padding:0 26px}' +
    'input{height:38px;border-radius:12px;border:0;padding:0 12px;font-size:13px;width:230px;outline:none;color:#101828}' +
    '.warn{position:fixed;left:50%;top:14px;transform:translateX(-50%);max-width:560px;background:#FFF4DF;color:#8A5300;border:1px solid #F5A524;border-radius:12px;padding:10px 14px;font-size:13px;line-height:1.45;display:flex;gap:12px;align-items:center;z-index:2147483647}.warn button{height:30px;padding:0 12px;flex:none}' +
    '.panel{position:fixed;right:18px;bottom:90px;width:330px;max-height:min(44vh,420px);display:flex;flex-direction:column;background:#fff;border:1px solid #EAECF0;border-radius:14px;box-shadow:0 10px 28px rgba(16,24,40,.18);z-index:2147483646;color:#101828;overflow:hidden}' +
    '.ph{display:flex;justify-content:space-between;align-items:center;padding:13px 16px;border-bottom:1px solid #EAECF0;font-size:13px;font-weight:700;cursor:grab;user-select:none}.who{cursor:grab;user-select:none}.grip{color:#98A2B3;margin-right:6px;font-size:12px}.ph span{color:#667085}.ph .jd{color:#101828}' +
    '.pl{overflow:auto;padding:6px 10px 10px}.it{display:flex;gap:10px;align-items:flex-start;padding:6px 4px;font-size:12.5px}.n{width:20px;height:20px;border-radius:50%;border:1px solid #D0D5DD;display:grid;place-items:center;font-size:10px;color:#667085;flex:none}' +
    '.it.last{font-weight:600}.it.last .n{background:#2FC98C;border-color:#2FC98C;color:#0A4A38}.sec{background:#E3F8EE;color:#0A4A38;font-size:11.5px;font-weight:700;padding:5px 10px;border-radius:6px;margin:4px 0}.emp{color:#98A2B3;font-size:12px;padding:10px 6px}';
  function desc(s) {
    if (s.type === 'navigate') return 'Buka ' + (s.page_title || 'halaman');
    if (s.type === 'fill') return s.masked ? 'Isi "' + s.label + '" (disembunyikan)' : 'Isi "' + s.label + '"';
    if (s.type === 'select') return 'Pilih "' + s.value + '"';
    if (s.type === 'check') return (s.value === '1' ? 'Centang "' : 'Hapus centang "') + s.label + '"';
    return 'Klik "' + s.label + '"';
  }
  function clock() {
    const el = root && root.getElementById('clk'); if (!el || !ST) return;
    const s = Math.max(0, Math.floor((Date.now() - ST.startedAt) / 1000));
    el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
  function draw(adding) {
    if (!root || !ST) return;
    const steps = ST.steps || []; let k = 0; let sec = 0; let lastIdx = -1;
    steps.forEach((s, i) => { if (s.type !== 'section') lastIdx = i; });
    // Semua elemen dibuat lewat createElement, bukan innerHTML: banyak situs (Google, YouTube, dll.)
    // melarang innerHTML dan tag <style> lewat aturan keamanannya, sehingga bar ini dulu tidak muncul di sana.
    const items = steps.map((s, i) => s.type === 'section'
      ? h('div', { class: 'sec' }, 'abcdefghijklmnopqrstuvwxyz'[sec++ % 26] + '. ' + s.section_title)
      : h('div', { class: 'it' + (i === lastIdx ? ' last' : '') }, h('span', { class: 'n' }, String(++k)), h('span', {}, desc(s))));
    root.replaceChildren(...[
      ST.iframe && !tutupWarn && h('div', { class: 'warn' }, h('span', {}, 'Bagian halaman ini ada di dalam iframe, jadi klik di sana tidak ikut terekam. Tambahkan nanti lewat “Tambah manual” di editor.'), h('button', { id: 'w-x' }, 'Mengerti')),
      h('div', { class: 'panel', id: 'pn' },
        h('div', { class: 'ph', id: 'tg' }, h('span', { class: 'jd' }, h('span', { class: 'grip' }, '⠿'), 'Langkah terekam'), h('span', {}, k + (collapsed ? ' ▴' : ' ▾'))),
        !collapsed && h('div', { class: 'pl', id: 'pl' }, ...(items.length ? items : [h('div', { class: 'emp' }, 'Belum ada langkah. Mulai klik di halaman ini.')]))),
      h('div', { class: 'bar' + (ST.paused ? ' paused' : ''), id: 'br' },
        h('span', { class: 'dot' }),
        h('div', { class: 'who', id: 'who', title: 'Seret untuk memindahkan' }, h('b', {}, (ST.paused ? 'Jeda ' : 'Merekam ') + ST.number), h('span', {}, ST.title + ' · ', h('span', { id: 'clk' }, '00:00'))),
        ...(adding
          ? [h('input', { id: 'sec-in', placeholder: 'Judul bagian, mis. Tools Manual Adjustment' }), h('button', { id: 'sec-ok' }, 'Tambah'), h('button', { id: 'sec-x' }, 'Batal')]
          : [h('button', { id: 'b-sec' }, '+ Bagian baru'), h('button', { id: 'b-pause' }, ST.paused ? 'Lanjut' : 'Jeda'), h('button', { class: 'go', id: 'b-stop' }, 'Selesai')]))
    ].filter(Boolean));
    const $ = (id) => root.getElementById(id);
    // geser panel/bar; klik tanpa geser pada judul panel = buka/tutup
    const place = () => {
      const pn = $('pn'), br = $('br');
      if (pos.p) Object.assign(pn.style, { left: pos.p[0] + 'px', top: pos.p[1] + 'px', right: 'auto', bottom: 'auto' });
      if (pos.b) Object.assign(br.style, { left: pos.b[0] + 'px', top: pos.b[1] + 'px', bottom: 'auto', transform: 'none' });
    };
    const drag = (handle, el, key, onTap) => {
      handle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,input')) return;
        e.preventDefault(); e.stopPropagation();
        const r = el.getBoundingClientRect(), sx = e.clientX, sy = e.clientY; let moved = false;
        const mv = (ev) => {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
          moved = true;
          const x = Math.min(Math.max(0, r.left + dx), innerWidth - 60), y = Math.min(Math.max(0, r.top + dy), innerHeight - 40);
          pos[key] = [Math.round(x), Math.round(y)]; place();
        };
        const up = () => { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); if (moved) mem('pos', pos); else if (onTap) onTap(); };
        addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
      }, true);
    };
    if ($('w-x')) $('w-x').onclick = () => { tutupWarn = true; draw(false); };
    place();
    drag($('tg'), $('pn'), 'p', () => { collapsed = !collapsed; mem('collapsed', collapsed); draw(false); });
    drag($('who'), $('br'), 'b');
    const pl = $('pl'); if (pl) pl.scrollTop = pl.scrollHeight;
    if (adding) {
      const inp = $('sec-in'); setTimeout(() => inp.focus(), 20);
      const ok = () => { const t = inp.value.trim(); if (t) ctl({ type: 'section', title: t }); draw(false); };
      $('sec-ok').onclick = ok; $('sec-x').onclick = () => draw(false);
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ok(); if (e.key === 'Escape') draw(false); };
    } else {
      // Pakai pointerdown (bukan click) supaya tombol tetap jalan walau halaman sibuk atau
      // panel digambar ulang di antara tekan dan lepas mouse.
      const tap = (id, fn) => { const b = $(id); b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (busy) return; busy = true; setTimeout(() => { busy = false; }, 500); fn(); }); };
      tap('b-sec', () => draw(true));
      tap('b-pause', () => { ST.paused = !ST.paused; draw(false); ctl({ type: 'pause' }); });
      tap('b-stop', () => { $('b-stop').textContent = 'Menyimpan…'; ctl({ type: 'stop' }); });
    }
    clock();
  }
  let lastSig = '';
  window.__langkahUpdate = (st) => { const sig = JSON.stringify([st.paused, (st.steps || []).length, st.iframe]); const adding = root && root.getElementById('sec-in'); ST = st; if (!adding && sig !== lastSig) { lastSig = sig; draw(false); } };
  function mount() {
    if (document.getElementById('__langkah_badge') || !document.body) return;
    const host = document.createElement('div');
    host.id = '__langkah_badge';
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: 'open' });
    const gaya = new CSSStyleSheet(); gaya.replaceSync(CSS); root.adoptedStyleSheets = [gaya];
    // jangan sampai event dari kontrol ikut dianggap aksi di halaman
    ['click', 'change', 'input', 'keydown', 'mousedown'].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
    ctl({ type: 'state' }).then((st) => { if (st) { ST = st; draw(false); } });
    // beberapa situs membuang elemen asing saat halamannya digambar ulang: pasang lagi kalau hilang
    timer = setInterval(() => { if (!host.isConnected && document.documentElement) document.documentElement.appendChild(host); clock(); }, 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
`;
