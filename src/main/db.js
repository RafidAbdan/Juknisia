// Penyimpanan data Juknisia memakai SQLite (sql.js, tanpa modul native).
// File database disimpan di folder data aplikasi, jadi semua data tetap di laptop.
const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

let SQL = null;
let db = null;
let dbFile = null;
let saveTimer = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL,
  parent_id INTEGER,
  level INTEGER NOT NULL,          -- 1 = BAB, 2 = sub bab, 3 = bagian. Yang bisa direkam: sub bab dan bagian
  title TEXT NOT NULL,
  intro TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  is_final INTEGER DEFAULT 0,
  needs_update INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  node_id INTEGER NOT NULL,
  start_url TEXT,
  status TEXT DEFAULT 'recording',  -- recording | processing | ready | failed
  error TEXT DEFAULT '',
  failed_step INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  replayed_at TEXT
);
CREATE TABLE IF NOT EXISTS steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recording_id INTEGER NOT NULL,
  sort INTEGER NOT NULL,
  type TEXT NOT NULL,               -- click | fill | select | check | navigate | section
  label TEXT DEFAULT '',
  role TEXT DEFAULT '',
  selectors TEXT DEFAULT '[]',
  value TEXT DEFAULT '',
  masked INTEGER DEFAULT 0,
  url TEXT DEFAULT '',
  page_title TEXT DEFAULT '',
  bbox TEXT DEFAULT '',
  section_title TEXT DEFAULT '',
  text TEXT DEFAULT '',
  caption TEXT DEFAULT '',
  ai INTEGER DEFAULT 0,
  edited INTEGER DEFAULT 0,
  hidden INTEGER DEFAULT 0,
  shot_path TEXT DEFAULT '',
  rendered_path TEXT DEFAULT '',
  redactions TEXT DEFAULT '[]',
  status TEXT DEFAULT '',
  error TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS exports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL,
  format TEXT,
  scope TEXT,
  exported_by TEXT,
  file_path TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

function namaAkun() { try { const n = require('os').userInfo().username; return n ? n[0].toUpperCase() + n.slice(1) : 'Pengguna'; } catch (_) { return 'Pengguna'; } }
const DEFAULT_SETTINGS = {
  user_name: namaAkun(),      // bawaan: nama akun komputer ini, bisa diganti di Pengaturan
  ollama_url: 'http://127.0.0.1:11434',
  ollama_model: 'qwen2.5:7b',
  ai_mode: 'auto',            // auto = coba Ollama, kalau gagal pakai template | template = tanpa AI
  replay_headless: '1',
  last_url: '',
  mask_patterns: '1',
  safe_replay: '1',           // mode aman: tombol Simpan/Hapus/Kirim tidak ditekan saat replay
  browser: 'chrome',
  zoom: 'auto',               // ukuran tampilan: auto atau persen
  trash_days: '30'            // sampah dihapus permanen setelah sekian hari (10 atau 30)
};

async function init(dataDir) {
  if (db) return db;
  fs.mkdirSync(dataDir, { recursive: true });
  dbFile = path.join(dataDir, 'langkah.sqlite');
  SQL = await initSqlJs({ locateFile: (f) => require.resolve('sql.js/dist/' + f) });
  db = fs.existsSync(dbFile) ? new SQL.Database(fs.readFileSync(dbFile)) : new SQL.Database();
  // sebelum susunan data berubah ke bentuk proyek, simpan salinan database lama sekali
  const kolomBuku = all('PRAGMA table_info(books)').map((k) => k.name);
  if (kolomBuku.length && !kolomBuku.includes('deleted_at')) fs.copyFileSync(dbFile, path.join(dataDir, 'langkah-sebelum-proyek.sqlite'));
  db.exec(SCHEMA);
  // migrasi ringan untuk database lama
  try { db.exec("ALTER TABLE steps ADD COLUMN context TEXT DEFAULT ''"); } catch (_) {}
  // kolom tambahan (versi perbaikan): mode aman, lewati replay, samarkan kolom, cek blur, gambar lama, hapus sementara
  for (const col of [
    'danger INTEGER',            // 1 = tombol berbahaya (Simpan/Hapus/...), null = deteksi otomatis
    'skip_replay INTEGER',       // 1 = lewati saat replay, 0 = tetap dijalankan, null = otomatis
    'mask_field INTEGER DEFAULT 0', // 1 = kolom ini selalu disamarkan di semua gambar
    'blur_check INTEGER DEFAULT 0', // 1 = gambar baru, posisi blur manual perlu dicek
    "prev_shot_path TEXT DEFAULT ''", // gambar sebelum replay terakhir (untuk dibandingkan)
    'deleted INTEGER DEFAULT 0',    // dihapus sementara (bisa diurungkan)
    "error_shot TEXT DEFAULT ''"    // gambar (tersensor) saat replay gagal, tidak dipakai di dokumen
  ]) { try { db.exec('ALTER TABLE steps ADD COLUMN ' + col); } catch (_) {} }
  // 1 = gambar dipilih sendiri oleh pengguna, tidak ditimpa replay. Data lama dikenali dari nama filenya.
  try {
    db.exec('ALTER TABLE steps ADD COLUMN custom_shot INTEGER DEFAULT 0');
    db.exec("UPDATE steps SET custom_shot = 1 WHERE type != 'manual' AND shot_path LIKE '%manual-%'");
  } catch (_) {}
  // area blur milik gambar lama, supaya gambar lama yang dipakai lagi tetap diblur (null = tidak diketahui)
  try { db.exec('ALTER TABLE steps ADD COLUMN prev_redactions TEXT'); } catch (_) {}
  // 1 = rekaman ulang yang belum sukses diputar; belum menggantikan isi lama bagian itu
  try { db.exec('ALTER TABLE recordings ADD COLUMN pending INTEGER DEFAULT 0'); } catch (_) {}
  // satu buku = satu proyek. Buku lama otomatis menjadi proyek tanpa perlu dipindahkan.
  for (const col of [
    "app_url TEXT DEFAULT ''",   // alamat aplikasi yang direkam
    "format TEXT DEFAULT ''",    // nama file format dokumen di folder formats, kosong = format Juknisia
    'opened_at TEXT',
    'deleted_at TEXT'            // terisi = ada di Sampah proyek
  ]) { try { db.exec('ALTER TABLE books ADD COLUMN ' + col); } catch (_) {} }
  // terisi = ada di Sampah milik proyeknya. Hanya bab/sub bab yang dihapus yang ditandai, isinya ikut tersembunyi.
  for (const col of ['deleted_at TEXT', "deleted_no TEXT DEFAULT ''"]) { try { db.exec('ALTER TABLE nodes ADD COLUMN ' + col); } catch (_) {} }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [k, v], false);
  }
  saveNow();
  return db;
}

function saveNow() {
  if (!db || !dbFile) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const data = Buffer.from(db.export());
  const tmp = dbFile + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, dbFile);
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}

function all(sql, params = []) {
  const st = db.prepare(sql);
  st.bind(params);
  const rows = [];
  while (st.step()) rows.push(st.getAsObject());
  st.free();
  return rows;
}

function get(sql, params = []) {
  return all(sql, params)[0] || null;
}

function run(sql, params = [], save = true) {
  db.run(sql, params);
  const id = get('SELECT last_insert_rowid() AS id').id;
  if (save) scheduleSave();
  return id;
}

// ---------- settings ----------
function getSettings() {
  const out = {};
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
function setSettings(obj) {
  for (const [k, v] of Object.entries(obj)) {
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, String(v ?? '')], false);
  }
  scheduleSave();
  return getSettings();
}

// ---------- books & nodes ----------
function listBooks() {
  return all('SELECT * FROM books WHERE deleted_at IS NULL ORDER BY id');
}
function getBook(id) { return get('SELECT * FROM books WHERE id = ?', [id]); }
function createBook(title, subtitle = '', appUrl = '') {
  return run('INSERT INTO books (title, subtitle, app_url) VALUES (?, ?, ?)', [title, subtitle, appUrl]);
}
function updateBook(id, fields) {
  const b = getBook(id);
  if (!b) return null;
  const n = { ...b, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
  run('UPDATE books SET title = ?, subtitle = ?, app_url = ?, format = ? WHERE id = ?', [n.title, n.subtitle || '', n.app_url || '', n.format || '', id]);
  return getBook(id);
}
function openBook(id) { run("UPDATE books SET opened_at = datetime('now','localtime') WHERE id = ?", [id]); }
// ringkasan tiap proyek untuk dashboard
function bookSummaries() {
  return listBooks().map((b) => {
    const parts = getTree(b.id).filter((n) => n.bagian);
    const cek = parts.reduce((k, n) => k + n.cek, 0);
    const jml = (st) => parts.filter((n) => n.status === st).length;
    return { ...b, parts: parts.length, final: jml('final'), belum: jml('belum'), update: jml('update') + jml('gagal'), cek };
  });
}
function deleteBook(id) {
  const nodeIds = all('SELECT id FROM nodes WHERE book_id = ?', [id]).map((r) => r.id);
  for (const nid of nodeIds) deleteNodeData(nid);
  run('DELETE FROM nodes WHERE book_id = ?', [id], false);
  run('DELETE FROM exports WHERE book_id = ?', [id], false);
  run('DELETE FROM books WHERE id = ?', [id]);
}

function addNode(bookId, parentId, level, title) {
  const max = get('SELECT COALESCE(MAX(sort), 0) AS m FROM nodes WHERE book_id = ? AND COALESCE(parent_id, 0) = ?', [bookId, parentId || 0]).m;
  return run('INSERT INTO nodes (book_id, parent_id, level, title, sort) VALUES (?, ?, ?, ?, ?)', [bookId, parentId || null, level, title, max + 1]);
}
function updateNode(id, fields) {
  const n = get('SELECT * FROM nodes WHERE id = ?', [id]);
  if (!n) return null;
  const next = { ...n, ...fields };
  run(
    `UPDATE nodes SET title = ?, intro = ?, is_final = ?, needs_update = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
    [next.title, next.intro || '', next.is_final ? 1 : 0, next.needs_update ? 1 : 0, id]
  );
  return get('SELECT * FROM nodes WHERE id = ?', [id]);
}
function moveNode(id, dir) {
  const n = get('SELECT * FROM nodes WHERE id = ?', [id]);
  if (!n) return;
  const sibs = all('SELECT * FROM nodes WHERE book_id = ? AND COALESCE(parent_id,0) = ? AND deleted_at IS NULL ORDER BY sort, id', [n.book_id, n.parent_id || 0]);
  const i = sibs.findIndex((s) => s.id === id);
  const j = i + (dir < 0 ? -1 : 1);
  if (j < 0 || j >= sibs.length) return;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  sibs.forEach((s, k) => run('UPDATE nodes SET sort = ? WHERE id = ?', [k + 1, s.id], false));
  scheduleSave();
}
// hapus file gambar milik langkah-langkah (screenshot, versi blur, gambar lama, foto saat rekam)
function unlinkStepFiles(rows) {
  for (const r of rows) {
    for (const f of [r.shot_path, r.rendered_path, r.prev_shot_path, r.error_shot]) {
      if (f) { try { fs.unlinkSync(f); } catch (_) {} }
    }
  }
}
function deleteRecordingData(recId) {
  const rows = all('SELECT * FROM steps WHERE recording_id = ?', [recId]);
  unlinkStepFiles(rows);
  const dirs = new Set(rows.map((r) => r.shot_path && path.dirname(r.shot_path)).filter(Boolean));
  for (const dir of dirs) { try { if (!fs.readdirSync(dir).length) fs.rmdirSync(dir); } catch (_) {} }
  run('DELETE FROM steps WHERE recording_id = ?', [recId], false);
  run('DELETE FROM recordings WHERE id = ?', [recId], false);
}
function deleteNodeData(nodeId) {
  for (const r of all('SELECT id FROM recordings WHERE node_id = ?', [nodeId])) deleteRecordingData(r.id);
}
function deleteNode(id) {
  const kids = all('SELECT id FROM nodes WHERE parent_id = ?', [id]);
  for (const k of kids) deleteNode(k.id);
  deleteNodeData(id);
  run('DELETE FROM nodes WHERE id = ?', [id]);
}

// ---------- sampah ----------
// Dua tempat terpisah: sampah proyek (books.deleted_at) dan sampah bab/sub bab di dalam satu proyek (nodes.deleted_at).
const SEKARANG = "datetime('now','localtime')";
const SISA = (hari) => `MAX(0, ${+hari} - CAST(julianday(date('now','localtime')) - julianday(date(deleted_at)) AS INTEGER))`;
function trashDays() { return +getSettings().trash_days === 10 ? 10 : 30; }
function trashBook(id) { run(`UPDATE books SET deleted_at = ${SEKARANG} WHERE id = ?`, [id]); saveNow(); }
function trashNode(id) {
  const n = findNode(id);
  if (!n) return;
  // nomor lamanya dicatat untuk layar Sampah, karena penomoran di buku langsung bergeser
  run(`UPDATE nodes SET deleted_at = ${SEKARANG}, deleted_no = ? WHERE id = ?`, [n.label, id]);
  saveNow();
}
function restoreBook(id) { run('UPDATE books SET deleted_at = NULL WHERE id = ?', [id]); saveNow(); }
// induk yang juga ada di sampah ikut dipulihkan, supaya yang dipulihkan punya tempat
function restoreNode(id) {
  let n = get('SELECT * FROM nodes WHERE id = ?', [id]);
  const ikut = [];
  while (n) {
    if (n.deleted_at) { run('UPDATE nodes SET deleted_at = NULL WHERE id = ?', [n.id], false); if (n.id !== id) ikut.push(n.title); }
    n = n.parent_id ? get('SELECT * FROM nodes WHERE id = ?', [n.parent_id]) : null;
  }
  saveNow();
  return ikut;
}
function listTrashBooks() {
  const h = trashDays();
  return all(`SELECT *, ${SISA(h)} AS sisa FROM books WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC`)
    .map((b) => ({ ...b, parts: getTree(b.id).filter((n) => n.bagian).length }));
}
function listTrashNodes(bookId) {
  const h = trashDays();
  return all(`SELECT *, ${SISA(h)} AS sisa FROM nodes WHERE book_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC`, [bookId]).map((n) => {
    const induk = n.parent_id ? get('SELECT title FROM nodes WHERE id = ?', [n.parent_id]) : null;
    const rec = n.level > 1 ? latestRecording(n.id) : null;
    return {
      ...n, induk: induk ? induk.title : '',
      isi: get('SELECT COUNT(*) AS c FROM nodes WHERE parent_id = ? AND deleted_at IS NULL', [n.id]).c,
      langkah: rec ? get("SELECT COUNT(*) AS c FROM steps WHERE recording_id = ? AND type != 'section' AND hidden = 0 AND deleted = 0", [rec.id]).c : 0
    };
  });
}
// hapus permanen hanya berlaku untuk yang memang sudah ada di sampah
function purgeBook(id) {
  const b = getBook(id);
  if (!b || !b.deleted_at) return null;
  deleteBook(id); saveNow();
  return b;
}
function purgeNode(id) {
  const n = get('SELECT * FROM nodes WHERE id = ?', [id]);
  if (!n || !n.deleted_at) return null;
  deleteNode(id); saveNow();
  return n;
}
// yang sudah melewati batas hari. Sampah di dalam proyek yang ikut terhapus dibiarkan, supaya proyek pulih utuh.
function overdueTrash(hari = trashDays()) {
  const lewat = (kol) => `${kol} IS NOT NULL AND julianday(date('now','localtime')) - julianday(date(${kol})) >= ${+hari}`;
  return {
    books: all(`SELECT id FROM books WHERE ${lewat('deleted_at')}`).map((x) => x.id),
    nodes: all(`SELECT n.id FROM nodes n JOIN books b ON b.id = n.book_id WHERE b.deleted_at IS NULL AND ${lewat('n.deleted_at')}`).map((x) => x.id)
  };
}

// rekaman yang ditampilkan di buku. Rekaman ulang berstatus pending sampai replay-nya sukses,
// jadi yang gagal atau dibatalkan tidak pernah menggantikan isi lama.
function latestRecording(nodeId) {
  return get("SELECT * FROM recordings WHERE node_id = ? AND pending = 0 AND status NOT IN ('recording', 'cancelled') ORDER BY id DESC LIMIT 1", [nodeId]);
}
function pendingRecording(nodeId) {
  return get("SELECT * FROM recordings WHERE node_id = ? AND pending = 1 AND status NOT IN ('recording', 'cancelled') ORDER BY id DESC LIMIT 1", [nodeId]);
}
// perekaman selesai: langsung dipakai kalau bagian ini belum punya isi, selain itu menunggu replay sukses
function finishRecording(id) {
  const r = getRecording(id);
  if (!r) return;
  run('UPDATE recordings SET status = ?, pending = ? WHERE id = ?', ['ready', latestRecording(r.node_id) ? 1 : 0, id]);
}
// replay sukses: rekaman ini menggantikan isi lama
function promoteRecording(id) {
  const r = getRecording(id);
  if (!r) return;
  run('UPDATE recordings SET pending = 0 WHERE id = ?', [id], false);
  updateNode(r.node_id, { needs_update: 0, is_final: 0 });
  dropOlderRecordings(r.node_id, id);
}
function discardPending(nodeId) {
  for (const r of all("SELECT id FROM recordings WHERE node_id = ? AND pending = 1 AND status != 'recording'", [nodeId])) deleteRecordingData(r.id);
  saveNow();
}
// setelah rekaman baru selesai diproses, rekaman lama bagian itu dibuang (beserta filenya)
function dropOlderRecordings(nodeId, keepId) {
  for (const r of all('SELECT id FROM recordings WHERE node_id = ? AND id != ?', [nodeId, keepId])) deleteRecordingData(r.id);
  saveNow();
}

// Saat aplikasi baru dibuka tidak ada proses yang berjalan, jadi status "processing"/"recording"
// yang tersisa pasti sisa proses yang terhenti (misal aplikasi ditutup saat replay). Bereskan.
// Setelah folder data dipindah, perbarui lokasi screenshot yang tersimpan di database
function rewritePaths(oldPrefix, newPrefix) {
  const rows = all("SELECT id, shot_path, rendered_path FROM steps WHERE shot_path LIKE ? OR rendered_path LIKE ?", [oldPrefix + '%', oldPrefix + '%']);
  for (const r of rows) {
    const fix = (s) => (s && s.startsWith(oldPrefix) ? newPrefix + s.slice(oldPrefix.length) : s);
    run('UPDATE steps SET shot_path = ?, rendered_path = ? WHERE id = ?', [fix(r.shot_path), fix(r.rendered_path), r.id], false);
  }
  if (rows.length) saveNow();
  return rows.length;
}

function resetStuck() {
  const stuck = all("SELECT * FROM recordings WHERE status IN ('processing', 'recording')");
  for (const r of stuck) {
    // rekaman yang tidak sempat selesai direkam dianggap batal, jadi tidak menggantikan isi lama
    if (r.status === 'recording') { run('UPDATE recordings SET status = ?, error = ? WHERE id = ?', ['cancelled', 'Rekaman terhenti sebelum selesai.', r.id], false); continue; }
    const c = get("SELECT COUNT(*) AS n, SUM(CASE WHEN shot_path != '' THEN 1 ELSE 0 END) AS s FROM steps WHERE recording_id = ? AND type != 'section'", [r.id]);
    if (c.n && c.s) run('UPDATE recordings SET status = ?, error = ? WHERE id = ?', ['ready', '', r.id], false);
    else if (c.n) run('UPDATE recordings SET status = ?, error = ? WHERE id = ?', ['failed', 'Proses sebelumnya terhenti. Klik Perbarui screenshot untuk mengulang.', r.id], false);
    else run('UPDATE recordings SET status = ?, error = ? WHERE id = ?', ['failed', 'Rekaman kosong.', r.id], false);
  }
  if (stuck.length) saveNow();
  return stuck.length;
}

function nodeStatus(n) {
  if (n.level === 1) return null;
  const rec = latestRecording(n.id);
  if (!rec) return 'belum';
  if (rec.status === 'failed') return 'gagal';
  if (rec.status === 'processing' || rec.status === 'recording') return 'proses';
  if (n.needs_update) return 'update';
  if (n.is_final) return 'final';
  return 'draf';
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

// Kerangka lengkap + penomoran otomatis (BAB II, 2.1, 2.1.2)
function getTree(bookId) {
  const nodes = all('SELECT * FROM nodes WHERE book_id = ? AND deleted_at IS NULL ORDER BY sort, id', [bookId]);
  const byParent = {};
  for (const n of nodes) (byParent[n.parent_id || 0] ||= []).push(n);
  const out = [];
  const walk = (parentId, prefix) => {
    (byParent[parentId] || []).forEach((n, i) => {
      const k = i + 1;
      const number = n.level === 1 ? String(k) : `${prefix}.${k}`;
      const rec = n.level > 1 ? latestRecording(n.id) : null;
      // yang dihitung sebagai bagian buku: semua bagian, dan sub bab yang direkam langsung atau belum punya bagian
      const bagian = n.level === 3 || (n.level === 2 && (!!rec || !(byParent[n.id] || []).length));
      const stepCount = rec ? get(`SELECT COUNT(*) AS c FROM steps WHERE recording_id = ? AND type != 'section' AND hidden = 0 AND deleted = 0`, [rec.id]).c : 0;
      out.push({
        ...n,
        number,
        label: n.level === 1 ? `BAB ${ROMAN[k] || k}` : number,
        bab_index: n.level === 1 ? k : null,
        bagian,
        status: bagian ? nodeStatus(n) : null,
        recording: rec,
        pending: rec ? pendingRecording(n.id) : null,
        step_count: stepCount,
        // gambar yang posisi blurnya belum dicek, menahan ekspor
        cek: rec ? get('SELECT COUNT(*) AS c FROM steps WHERE recording_id = ? AND blur_check = 1 AND hidden = 0 AND deleted = 0', [rec.id]).c : 0
      });
      walk(n.id, number);
    });
  };
  walk(0, '');
  // isi bab_index untuk node turunan
  let cur = null;
  for (const n of out) {
    if (n.level === 1) cur = n.bab_index;
    else n.bab_index = cur;
  }
  return out;
}

function findNode(id) {
  const n = get('SELECT * FROM nodes WHERE id = ?', [id]);
  if (!n) return null;
  return getTree(n.book_id).find((x) => x.id === id) || null;
}

// ---------- recordings & steps ----------
function createRecording(nodeId, startUrl) {
  return run('INSERT INTO recordings (node_id, start_url, status, pending) VALUES (?, ?, ?, 1)', [nodeId, startUrl, 'recording']);
}
function updateRecording(id, fields) {
  const r = get('SELECT * FROM recordings WHERE id = ?', [id]);
  if (!r) return null;
  const n = { ...r, ...fields };
  run('UPDATE recordings SET start_url = ?, status = ?, error = ?, failed_step = ?, replayed_at = ? WHERE id = ?', [
    n.start_url, n.status, n.error || '', n.failed_step ?? null, n.replayed_at || null, id
  ]);
  return get('SELECT * FROM recordings WHERE id = ?', [id]);
}
function getRecording(id) {
  return get('SELECT * FROM recordings WHERE id = ?', [id]);
}

const STEP_FIELDS = ['sort', 'type', 'label', 'role', 'selectors', 'value', 'masked', 'url', 'page_title', 'bbox', 'section_title', 'text', 'caption', 'ai', 'edited', 'hidden', 'shot_path', 'rendered_path', 'redactions', 'status', 'error', 'context', 'danger', 'skip_replay', 'mask_field', 'blur_check', 'prev_shot_path', 'deleted', 'error_shot', 'custom_shot', 'prev_redactions'];

function normStep(s) {
  const o = {};
  for (const f of STEP_FIELDS) {
    if (s[f] === undefined) continue;
    let v = s[f];
    if (['selectors', 'bbox', 'redactions', 'prev_redactions', 'context'].includes(f) && typeof v !== 'string') v = JSON.stringify(v);
    if (typeof v === 'boolean') v = v ? 1 : 0;
    o[f] = v;
  }
  return o;
}

function addStep(recordingId, step) {
  const s = normStep(step);
  if (s.sort === undefined) {
    s.sort = get('SELECT COALESCE(MAX(sort), 0) AS m FROM steps WHERE recording_id = ?', [recordingId]).m + 1;
  }
  const keys = Object.keys(s);
  return run(`INSERT INTO steps (recording_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`, [recordingId, ...keys.map((k) => s[k])]);
}
function updateStep(id, fields) {
  const s = normStep(fields);
  const keys = Object.keys(s);
  if (!keys.length) return getStep(id);
  run(`UPDATE steps SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => s[k]), id]);
  return getStep(id);
}
function parseStep(r) {
  if (!r) return r;
  return {
    ...r,
    selectors: safeJson(r.selectors, []),
    bbox: safeJson(r.bbox, null),
    redactions: safeJson(r.redactions, []),
    prev_redactions: safeJson(r.prev_redactions, null),
    context: safeJson(r.context, null)
  };
}
function safeJson(v, d) {
  try { return v ? JSON.parse(v) : d; } catch { return d; }
}
function getStep(id) {
  return parseStep(get('SELECT * FROM steps WHERE id = ?', [id]));
}
function listSteps(recordingId) {
  return all('SELECT * FROM steps WHERE recording_id = ? AND deleted = 0 ORDER BY sort, id', [recordingId]).map(parseStep);
}
// hapus sementara: bisa diurungkan sampai aplikasi ditutup
function deleteStep(id, { soft = false } = {}) {
  if (soft) { run('UPDATE steps SET deleted = 1 WHERE id = ?', [id]); return; }
  unlinkStepFiles(all('SELECT * FROM steps WHERE id = ?', [id]));
  run('DELETE FROM steps WHERE id = ?', [id]);
}
// menukar gambar sekarang dengan gambar lama. Area blurnya ikut ditukar dan harus dicek lagi sebelum ekspor.
function swapShot(id) {
  const s = getStep(id);
  if (!s || !s.prev_shot_path || !fs.existsSync(s.prev_shot_path)) throw new Error('Gambar lama sudah tidak ada.');
  if (s.rendered_path) { try { fs.unlinkSync(s.rendered_path); } catch (_) {} }
  const red = s.prev_redactions || s.redactions;
  return updateStep(id, { shot_path: s.prev_shot_path, prev_shot_path: s.shot_path || '', redactions: red, prev_redactions: s.redactions, rendered_path: '',
    blur_check: red.length || !s.prev_redactions ? 1 : 0, custom_shot: s.type === 'manual' ? 0 : 1 });
}
function restoreStep(id) { run('UPDATE steps SET deleted = 0 WHERE id = ?', [id]); }
function purgeDeletedSteps() {
  const rows = all('SELECT * FROM steps WHERE deleted = 1');
  unlinkStepFiles(rows);
  run('DELETE FROM steps WHERE deleted = 1');
  return rows.length;
}
function moveStep(id, dir) {
  const s = get('SELECT * FROM steps WHERE id = ?', [id]);
  if (!s) return;
  const sibs = all('SELECT id FROM steps WHERE recording_id = ? AND deleted = 0 ORDER BY sort, id', [s.recording_id]);
  const i = sibs.findIndex((x) => x.id === id);
  const j = i + (dir < 0 ? -1 : 1);
  if (j < 0 || j >= sibs.length) return;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  sibs.forEach((x, k) => run('UPDATE steps SET sort = ? WHERE id = ?', [k + 1, x.id], false));
  scheduleSave();
}
// pindahkan langkah ke posisi sebelum langkah lain (geser dengan mouse); beforeId null = paling akhir
function moveStepBefore(id, beforeId) {
  const s = get('SELECT * FROM steps WHERE id = ?', [id]);
  if (!s || id === beforeId) return;
  const sibs = all('SELECT id FROM steps WHERE recording_id = ? AND deleted = 0 ORDER BY sort, id', [s.recording_id]).map((x) => x.id).filter((x) => x !== id);
  const at = beforeId ? sibs.indexOf(beforeId) : -1;
  sibs.splice(at < 0 ? sibs.length : at, 0, id);
  sibs.forEach((x, k) => run('UPDATE steps SET sort = ? WHERE id = ?', [k + 1, x], false));
  scheduleSave();
}
function insertSectionBefore(stepId, title) {
  const s = get('SELECT * FROM steps WHERE id = ?', [stepId]);
  if (!s) return null;
  run('UPDATE steps SET sort = sort + 1 WHERE recording_id = ? AND sort >= ?', [s.recording_id, s.sort], false);
  return addStep(s.recording_id, { sort: s.sort, type: 'section', section_title: title });
}

// langkah manual: tidak direkam, tidak diputar ulang
function addManualStep(recordingId, afterStepId, text) {
  let sort;
  const a = afterStepId ? get('SELECT * FROM steps WHERE id = ?', [afterStepId]) : null;
  if (a && a.recording_id === recordingId) {
    run('UPDATE steps SET sort = sort + 1 WHERE recording_id = ? AND sort > ?', [recordingId, a.sort], false);
    sort = a.sort + 1;
  }
  return addStep(recordingId, { sort, type: 'manual', label: text, text, edited: 1, status: 'ok' });
}

// cari node yang isi langkahnya cocok (teks, label, caption, judul halaman)
function searchSteps(bookId, q) {
  const like = '%' + String(q || '').toLowerCase() + '%';
  const rows = all(`SELECT DISTINCT r.node_id AS id FROM steps s JOIN recordings r ON r.id = s.recording_id JOIN nodes n ON n.id = r.node_id
    WHERE n.book_id = ? AND s.deleted = 0 AND r.pending = 0 AND r.status NOT IN ('recording', 'cancelled')
    AND (LOWER(s.text) LIKE ? OR LOWER(s.label) LIKE ? OR LOWER(s.caption) LIKE ? OR LOWER(s.section_title) LIKE ? OR LOWER(s.page_title) LIKE ? OR LOWER(n.intro) LIKE ?)`,
    [bookId, like, like, like, like, like, like]);
  return rows.map((r) => r.id);
}

// ---------- exports ----------
function logExport(bookId, format, scope, by, filePath) {
  return run('INSERT INTO exports (book_id, format, scope, exported_by, file_path) VALUES (?, ?, ?, ?, ?)', [bookId, format, scope, by, filePath]);
}
function listExports(bookId) {
  return all('SELECT * FROM exports WHERE book_id = ? ORDER BY id DESC LIMIT 50', [bookId]);
}

module.exports = {
  init, saveNow, run,
  getSettings, setSettings,
  listBooks, getBook, createBook, updateBook, deleteBook, openBook, bookSummaries,
  trashDays, trashBook, trashNode, restoreBook, restoreNode, listTrashBooks, listTrashNodes, purgeBook, purgeNode, overdueTrash,
  addNode, updateNode, moveNode, deleteNode, getTree, findNode, latestRecording, resetStuck, rewritePaths,
  createRecording, updateRecording, getRecording,
  addStep, updateStep, getStep, listSteps, deleteStep, restoreStep, swapShot, purgeDeletedSteps, moveStep, moveStepBefore, insertSectionBefore,
  dropOlderRecordings, deleteRecordingData, finishRecording, promoteRecording, discardPending, addManualStep, searchSteps,
  logExport, listExports,
  ROMAN
};
