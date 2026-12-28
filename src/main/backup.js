// Cadangan satu buku ke satu file .juknisia (JSON + gambar base64) dan pemulihannya.
// Isinya kerangka, rekaman terakhir tiap bagian, langkah, dan gambar. Kata sandi tidak pernah ikut
// karena memang tidak disimpan di database.
const fs = require('fs');
const path = require('path');

const IMG_FIELDS = ['shot_path', 'rendered_path'];
const SKIP_STEP = ['id', 'recording_id', 'prev_shot_path', 'error_shot', 'deleted'];

function exportBook(db, bookId) {
  const book = db.listBooks().find((b) => b.id === bookId);
  if (!book) throw new Error('Buku tidak ditemukan.');
  const nodes = db.getTree(bookId).map((n) => ({ id: n.id, parent_id: n.parent_id, level: n.level, title: n.title, intro: n.intro || '', sort: n.sort, is_final: n.is_final || 0 }));
  const images = {};
  let imgNo = 0;
  const recordings = [];
  for (const n of nodes) {
    if (n.level !== 3) continue;
    const r = db.latestRecording(n.id);
    if (!r) continue;
    const steps = db.listSteps(r.id).map((s) => {
      const o = {};
      for (const [k, v] of Object.entries(s)) if (!SKIP_STEP.includes(k) && !IMG_FIELDS.includes(k)) o[k] = v;
      for (const f of IMG_FIELDS) {
        if (s[f] && fs.existsSync(s[f])) {
          const key = 'img' + (++imgNo) + path.extname(s[f]).toLowerCase();
          images[key] = fs.readFileSync(s[f]).toString('base64');
          o[f] = key;
        }
      }
      return o;
    });
    recordings.push({ node_id: n.id, start_url: r.start_url, status: r.status === 'failed' ? 'failed' : 'ready', error: r.error || '', steps });
  }
  return { format: 'juknisia-backup', version: 1, created_at: new Date().toISOString(), book: { title: book.title, subtitle: book.subtitle || '' }, nodes, recordings, images };
}

function importBook(db, data, shotsDir) {
  if (!data || data.format !== 'juknisia-backup') throw new Error('File ini bukan cadangan Juknisia.');
  const bookId = db.createBook(data.book.title + ' (dipulihkan)', data.book.subtitle || '');
  const idMap = {};
  // urutkan per level supaya induk dibuat lebih dulu
  const nodes = [...data.nodes].sort((a, b) => a.level - b.level || a.sort - b.sort);
  for (const n of nodes) {
    const id = db.addNode(bookId, n.parent_id ? idMap[n.parent_id] : null, n.level, n.title);
    idMap[n.id] = id;
    db.updateNode(id, { intro: n.intro || '', is_final: n.is_final || 0 });
  }
  for (const r of data.recordings) {
    const nodeId = idMap[r.node_id];
    if (!nodeId) continue;
    const recId = db.createRecording(nodeId, r.start_url || '');
    const dir = path.join(shotsDir, 'rec' + recId);
    fs.mkdirSync(dir, { recursive: true });
    r.steps.forEach((s, i) => {
      const st = { ...s };
      for (const f of IMG_FIELDS) {
        if (s[f] && data.images[s[f]]) {
          const out = path.join(dir, `restored-${i + 1}-${f === 'shot_path' ? 'shot' : 'blur'}${path.extname(s[f])}`);
          fs.writeFileSync(out, Buffer.from(data.images[s[f]], 'base64'));
          st[f] = out;
        } else st[f] = '';
      }
      db.addStep(recId, st);
    });
    db.finishRecording(recId);
    db.updateRecording(recId, { status: r.status, error: r.error || '' });
  }
  db.saveNow();
  return bookId;
}

module.exports = { exportBook, importBook };
