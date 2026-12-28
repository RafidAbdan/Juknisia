// Penulis langkah: mengubah data mentah rekaman menjadi kalimat manual book.
// Urutannya: coba Ollama (AI lokal). Kalau Ollama tidak jalan atau jawabannya rusak,
// pakai template sehingga draf tetap jadi.

const q = (s) => `“${String(s || '').trim()}”`;

function titleCase(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').split(' ')
    .map((w) => (w.length <= 3 && /^(di|ke|dan|pada|untuk|yang|atau|dari)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function pageName(step) {
  const t = (step.page_title || '').split(/[|\-–·]/)[0].trim();
  return t || 'Aplikasi';
}

function templateText(step) {
  const label = step.label || 'elemen';
  switch (step.type) {
    case 'navigate': return `Buka halaman ${pageName(step)} melalui browser.`;
    case 'fill': return step.masked ? `Isi kolom ${q(label)} dengan kata sandi akun Anda.` : `Isi kolom ${q(label)} dengan data yang sesuai.`;
    case 'select': return `Pilih ${q(step.value)} pada kolom ${q(label)}.`;
    case 'check': return step.value === '1' ? `Centang pilihan ${q(label)}.` : `Hilangkan centang pada pilihan ${q(label)}.`;
    case 'click':
    default: {
      const role = step.role;
      if (role === 'menu' || role === 'menuitem') return `Klik menu ${q(label)}.`;
      if (role === 'link') return `Klik tautan ${q(label)}.`;
      if (role === 'tab') return `Klik tab ${q(label)}.`;
      if (role === 'icon') return `Klik ikon ${q(label)}.`;
      return `Klik tombol ${q(label)}.`;
    }
  }
}

function templateCaption(step) {
  const label = titleCase(step.label);
  const pg = titleCase(pageName(step));
  switch (step.type) {
    case 'navigate': return `Tampilan Halaman ${pg}`;
    case 'fill': return `Kolom ${label} pada Halaman ${pg}`;
    case 'select': return `Pilihan ${label} pada Halaman ${pg}`;
    case 'check': return `Pilihan ${label} pada Halaman ${pg}`;
    default: {
      const kind = { menu: 'Menu', menuitem: 'Menu', link: 'Tautan', tab: 'Tab', icon: 'Ikon' }[step.role] || 'Tombol';
      return `${kind} ${label} pada Halaman ${pg}`;
    }
  }
}

function templateIntro(nodeTitle) {
  return `Menu ${nodeTitle} digunakan untuk mengelola data terkait ${nodeTitle.toLowerCase()}. Berikut langkah-langkah penggunaannya.`;
}

function buildFacts(steps) {
  return steps.filter((s) => s.type !== 'section' && !s.hidden).map((s, i) => ({
    n: i + 1,
    id: s.id,
    aksi: s.type,
    jenis_elemen: s.role,
    label: s.label,
    nilai: s.masked ? '(disembunyikan)' : s.value,
    halaman: pageName(s)
  }));
}

function buildPrompt(nodeTitle, facts, sections) {
  return `Kamu menulis manual book aplikasi ERP berbahasa Indonesia yang formal, ringkas, dan mudah diikuti.
Tulis ulang langkah-langkah mentah berikut menjadi kalimat instruksi.

Aturan:
- Satu kalimat instruksi per langkah, diawali kata kerja perintah (Klik, Isi, Pilih, Centang, Buka).
- Nama tombol, menu, atau kolom ditulis dalam tanda kutip “...”.
- Boleh tambahkan tujuan singkat, misal: Klik tombol “New Request” untuk menambahkan data absensi baru.
- Jangan menulis kalimat rujukan seperti "seperti pada Gambar".
- Jangan menyebut nilai yang ditandai (disembunyikan).
- Caption gambar ditulis Title Case tanpa nomor, maksimal 8 kata, contoh: Tombol New Request pada Halaman Manual Adjustment.
- "intro" berisi 1 sampai 2 kalimat yang menjelaskan fungsi menu ${q(nodeTitle)}.

Bagian (sub poin) yang ada: ${sections.length ? sections.join('; ') : '(tidak ada)'}

Langkah mentah (JSON):
${JSON.stringify(facts)}

Jawab HANYA dengan JSON valid berbentuk:
{"intro": "...", "steps": [{"n": 1, "text": "...", "caption": "..."}]}`;
}

async function callOllama(settings, prompt, timeoutMs = 180000, signal) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', () => ctrl.abort(), { once: true }); }
  try {
    const res = await fetch(`${settings.ollama_url.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: settings.ollama_model, prompt, stream: false, format: 'json', options: { temperature: 0.2 } }),
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`Ollama menjawab ${res.status}`);
    const data = await res.json();
    return JSON.parse(data.response);
  } finally {
    clearTimeout(t);
  }
}

async function checkOllama(settings) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(`${settings.ollama_url.replace(/\/$/, '')}/api/tags`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return { ok: false, message: `Ollama menjawab ${res.status}` };
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    const modelInfo = (data.models || []).map((m) => ({ name: m.name, size: m.size || 0, params: (m.details && m.details.parameter_size) || '', family: (m.details && m.details.family) || '', remote: !!m.remote_host || /(^|[-:])cloud$/i.test(m.name) }));
    const has = models.some((m) => m === settings.ollama_model || m.startsWith(settings.ollama_model + ':') || settings.ollama_model.startsWith(m));
    return { ok: has, models, modelInfo, message: has ? 'Ollama siap dipakai.' : `Ollama jalan, tapi model ${settings.ollama_model} belum ada. Jalankan: ollama pull ${settings.ollama_model}` };
  } catch (e) {
    return { ok: false, models: [], modelInfo: [], message: 'Ollama tidak terdeteksi di ' + settings.ollama_url + '. Draf akan memakai template.' };
  }
}

// Menulis teks untuk semua langkah sebuah rekaman.
// keepEdited = true: langkah yang sudah diedit manusia tidak ditimpa.
async function writeSteps({ db, settings, recordingId, nodeTitle, keepEdited = true, onProgress = () => {}, signal }) {
  const steps = db.listSteps(recordingId);
  const sections = steps.filter((s) => s.type === 'section').map((s) => s.section_title);
  const facts = buildFacts(steps);
  let ai = null;
  let used = 'template';
  let note = '';

  if (settings.ai_mode !== 'template' && facts.length) {
    onProgress('Meminta Ollama menulis kalimat langkah…');
    try {
      ai = await callOllama(settings, buildPrompt(nodeTitle, facts, sections), 180000, signal);
      if (!ai || !Array.isArray(ai.steps)) throw new Error('format jawaban tidak sesuai');
      used = 'ollama';
    } catch (e) {
      note = 'AI tidak tersedia (' + (e.message || e) + '), memakai template.';
      ai = null;
    }
  }

  const byN = {};
  if (ai) for (const s of ai.steps) if (s && s.n) byN[s.n] = s;

  for (const f of facts) {
    const s = steps.find((x) => x.id === f.id);
    if (keepEdited && s.edited) continue;
    const a = byN[f.n];
    const text = a && typeof a.text === 'string' && a.text.trim().length > 5 ? a.text.trim() : templateText(s);
    const caption = a && typeof a.caption === 'string' && a.caption.trim().length > 3 ? a.caption.trim().replace(/^Gambar\s*[\d.]*\s*/i, '') : templateCaption(s);
    db.updateStep(s.id, { text, caption, ai: a ? 1 : 0 });
  }

  const rec = db.getRecording(recordingId);
  const intro = ai && typeof ai.intro === 'string' && ai.intro.trim().length > 10 ? ai.intro.trim() : templateIntro(nodeTitle);
  return { used, note, intro, recordingNodeId: rec ? rec.node_id : null };
}


// ---------------------------------------------------------------------------
// Perpanjang satu langkah menjadi paragraf seperti manual book, misalnya:
// "Sistem menampilkan formulir Add Bank Account. Isi kolom ..., lalu klik tombol Save ..."
// Dasarnya langkah isian di sekitarnya (biasanya yang sebelumnya).
const FORM = ['fill', 'select', 'check'];

function improveContext(steps, stepId) {
  const i = steps.findIndex((s) => s.id === stepId);
  const target = steps[i];
  const run = [];
  let dir = 'before';
  // mundur: kumpulkan isian berurutan sebelum langkah ini (berhenti di judul bagian / langkah lain)
  for (let j = i - 1; j >= 0; j--) {
    const s = steps[j];
    if (s.type === 'section') break;
    if (s.hidden) continue;
    if (!FORM.includes(s.type)) break;
    run.unshift(s);
  }
  // kalau tidak ada, maju: isian setelah tombol yang membuka formulir
  if (!run.length && target.type === 'click') {
    dir = 'after';
    for (let j = i + 1; j < steps.length; j++) {
      const s = steps[j];
      if (s.type === 'section') break;
      if (s.hidden) continue;
      if (!FORM.includes(s.type)) break;
      run.push(s);
    }
  }
  const visible = steps.filter((s) => s.type !== 'section' && !s.hidden);
  const vi = visible.findIndex((s) => s.id === stepId);
  const prev = visible.slice(Math.max(0, vi - 2), vi).filter((s) => !run.includes(s));
  const next = visible[vi + 1] && !run.includes(visible[vi + 1]) ? visible[vi + 1] : null;
  return { target, run, dir, prev, next };
}

function listJoin(arr) {
  if (arr.length <= 1) return arr.join('');
  return arr.slice(0, -1).join(', ') + ', dan ' + arr[arr.length - 1];
}

function fieldSentence(run) {
  const fills = run.filter((s) => s.type === 'fill').map((s) => q(s.label));
  const sels = run.filter((s) => s.type === 'select').map((s) => `${q(s.value)} pada kolom ${q(s.label)}`);
  const checks = run.filter((s) => s.type === 'check' && s.value === '1').map((s) => q(s.label));
  const parts = [];
  if (fills.length) parts.push(`isi kolom ${listJoin(fills)}`);
  if (sels.length) parts.push(`pilih ${listJoin(sels)}`);
  if (checks.length) parts.push(`centang ${listJoin(checks)}`);
  if (!parts.length) return '';
  const s = listJoin(parts);
  return s.charAt(0).toUpperCase() + s.slice(1) + ' sesuai data yang akan disimpan.';
}

const CANCEL_RE = /^(cancel|batal|close|tutup|kembali|back)$/i;

// kalimat dari struktur formulir yang dibaca saat replay
function formSentences(fc, run) {
  const out = [];
  const fields = (fc && fc.fields && fc.fields.length) ? fc.fields
    : run.map((s) => ({ label: s.label, required: false, kind: s.type === 'select' ? 'select' : s.type === 'check' ? 'check' : 'text' }));
  const of = (k) => fields.filter((f) => k.includes(f.kind)).map((f) => f.label);
  const texts = of(['text', 'textarea']); const sels = of(['select']); const checks = of(['check']); const files = fields.filter((f) => f.kind === 'file');
  const parts = [];
  if (sels.length) parts.push(`pilih ${listJoin(sels)}`);
  if (texts.length) parts.push(`isi kolom ${listJoin(texts)}`);
  if (checks.length) parts.push(`centang ${listJoin(checks)}`);
  let sent = parts.length ? listJoin(parts) : '';
  if (files.length) {
    const f = files[0];
    sent += (sent ? ', lalu ' : '') + `unggah dokumen pendukung pada kolom ${f.label}${f.required ? '' : ' jika ada'}`;
  }
  if (sent) out.push(sent.charAt(0).toUpperCase() + sent.slice(1) + '.');
  const req = fields.filter((f) => f.required).length;
  if (req && req === fields.length && fields.length > 1) out.push('Semua kolom wajib diisi.');
  else if (req) out.push('Kolom yang diberi tanda bintang (*) wajib diisi.');
  return out;
}

function actionSentence(saveLabel, buttons) {
  const cancel = (buttons || []).find((b) => CANCEL_RE.test(b.trim()));
  if (!saveLabel) return '';
  return cancel ? `Klik tombol ${saveLabel} untuk menyimpan, atau ${cancel} untuk membatalkan.` : `Klik tombol ${saveLabel} untuk menyimpan.`;
}

function templateImprove(ctx) {
  const { target, run, dir, next } = ctx;
  const fc = dir === 'after' ? (run[0] && run[0].context) || null : target.context || (run[0] && run[0].context) || null;
  const hasForm = fc && fc.fields && fc.fields.length;
  const title = (fc && fc.title) || (run[0] ? pageName(run[0]) : pageName(target));
  const kind = (fc && fc.kind) || 'halaman';

  if (dir === 'after' && (run.length || hasForm)) {
    const saveBtn = ((fc && fc.buttons) || []).find((b) => !CANCEL_RE.test(b.trim()));
    return [`Klik tombol ${target.label}, kemudian sistem akan menampilkan ${kind} ${title}.`, ...formSentences(fc, run), actionSentence(saveBtn, fc && fc.buttons)].filter(Boolean).join(' ');
  }
  if (target.type === 'click' && (run.length || hasForm)) {
    return [`Sistem menampilkan ${kind} ${title}.`, ...formSentences(fc, run), actionSentence(target.label, fc && fc.buttons)].filter(Boolean).join(' ');
  }
  const base = templateText(target).replace(/\.$/, '');
  if (target.type === 'click' && next && pageName(next) !== pageName(target)) {
    return `${base} pada halaman ${pageName(target)}. Sistem kemudian akan menampilkan halaman ${pageName(next)}.`;
  }
  if (target.type === 'navigate') return `${base}. Sistem akan menampilkan halaman ${pageName(target)} yang menjadi titik awal untuk menjalankan menu ini.`;
  return `${base} pada halaman ${pageName(target)}.`;
}

function improvePrompt(nodeTitle, ctx) {
  const fact = (s) => ({ aksi: s.type, jenis_elemen: s.role, label: s.label, nilai: s.masked ? '(disembunyikan)' : s.value, halaman: pageName(s), teks_sekarang: s.text || '' });
  return `Kamu menulis manual book aplikasi ERP berbahasa Indonesia yang formal tapi mudah dipahami.
Perpanjang SATU langkah menjadi paragraf 2 sampai 4 kalimat dengan gaya seperti contoh ini:

Contoh: "Sistem menampilkan jendela Add Setup Performance Form. Pilih Level, Division, dan Batch, lalu unggah dokumen pendukung pada kolom Attachment jika ada. Klik tombol Save untuk menyimpan, atau Cancel untuk membatalkan."

Aturan:
- Gabungkan langkah isian terkait (daftar "isian_terkait") ke dalam paragraf, sebutkan nama kolomnya.
- Kalau isian_terkait terjadi SEBELUM langkah utama, mulai dengan "Sistem menampilkan ..." lalu jelaskan pengisian, dan akhiri dengan aksi langkah utama.
- Kalau isian_terkait terjadi SETELAH langkah utama, mulai dengan aksi langkah utama lalu jelaskan formulir yang muncul.
- Jangan mengarang kolom, tombol, atau aturan yang tidak ada di data. Jangan menyebut nilai yang (disembunyikan).
- Jangan menulis rujukan seperti "seperti pada Gambar".
- Menu: ${q(nodeTitle)}.

Langkah sebelumnya (untuk konteks saja): ${JSON.stringify(ctx.prev.map(fact))}
Langkah utama: ${JSON.stringify(fact(ctx.target))}
Isian terkait (${ctx.dir === 'before' ? 'sebelum' : 'sesudah'} langkah utama): ${JSON.stringify(ctx.run.map(fact))}
Langkah berikutnya: ${JSON.stringify(ctx.next ? fact(ctx.next) : null)}
Struktur formulir yang terbaca di layar (judul, kolom, wajib/tidak, tombol): ${JSON.stringify((ctx.dir === 'after' ? (ctx.run[0] || {}).context : ctx.target.context) || null)}
- Pakai struktur formulir itu untuk menyebut judul jendela/halaman, semua kolom, aturan kolom wajib (tanda bintang), dan tombol batal kalau memang ada.

Jawab HANYA dengan JSON valid: {"text": "..."}`;
}

async function improveStep({ db, settings, recordingId, stepId, nodeTitle }) {
  const steps = db.listSteps(recordingId);
  const ctx = improveContext(steps, stepId);
  if (!ctx.target) throw new Error('Langkah tidak ditemukan.');
  let text = '';
  let used = 'template';
  let note = '';
  if (settings.ai_mode !== 'template') {
    try {
      const r = await callOllama(settings, improvePrompt(nodeTitle, ctx), 120000);
      if (r && typeof r.text === 'string' && r.text.trim().length > 15) { text = r.text.trim(); used = 'ollama'; }
      else throw new Error('jawaban kosong');
    } catch (e) {
      note = 'AI lokal tidak tersedia, kalimat disusun dari template.';
    }
  }
  if (!text) text = templateImprove(ctx).replace(/[“”]/g, '').replace(/\s*\*(?=[,.\s])/g, '');   // gaya manual book: nama tombol/kolom tanpa tanda kutip
  const needsReplay = !ctx.target.context && !(ctx.run[0] && ctx.run[0].context);
  return { text, used, note, needsReplay, dir: ctx.dir, covered: ctx.run.map((s) => ({ id: s.id, label: s.label, type: s.type })) };
}

module.exports = { writeSteps, improveStep, checkOllama, templateText, templateCaption, templateIntro };
