// Menyusun isi buku (kerangka + langkah) menjadi satu struktur yang dipakai
// oleh ekspor .docx dan PDF, termasuk penomoran gambar otomatis per bab.
const fs = require('fs');

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function buildDocModel(db, bookId, scope = { type: 'all' }) {
  const book = db.listBooks().find((b) => b.id === bookId);
  if (!book) throw new Error('Proyek tidak ditemukan.');
  const tree = db.getTree(bookId);

  let allowed = new Set(tree.map((n) => n.id));
  if (scope.type === 'bab' && scope.babId) {
    allowed = new Set();
    let inside = false;
    for (const n of tree) {
      if (n.level === 1) inside = n.id === scope.babId;
      if (inside) allowed.add(n.id);
    }
  }
  if (scope.type === 'final') {
    const keep = new Set();
    const byId = Object.fromEntries(tree.map((n) => [n.id, n]));
    for (const n of tree) {
      if (n.bagian && n.status === 'final') {
        let cur = n;
        while (cur) { keep.add(cur.id); cur = cur.parent_id ? byId[cur.parent_id] : null; }
      }
    }
    allowed = keep;
  }

  const items = [];
  const figCount = {};
  const belumDicek = [];
  let stats = { parts: 0, images: 0, drafts: 0 };

  for (const n of tree) {
    if (!allowed.has(n.id)) continue;
    if (n.level === 1) { items.push({ kind: 'bab', number: n.number, label: n.label, title: n.title, babIndex: n.bab_index }); continue; }
    if (n.level === 2) {
      items.push({ kind: 'sub', number: n.number, title: n.title });
      // sub bab yang direkam langsung: isinya ditaruh di bawah judul sub bab, sebelum bagian-bagiannya
      if (!n.recording || (scope.type === 'final' && n.status !== 'final')) { if (n.bagian) { stats.parts++; stats.drafts++; } continue; }
    }

    const part = { kind: 'part', lanjutan: n.level === 2, number: n.number, title: n.title, intro: n.intro || '', status: n.status, groups: [] };
    stats.parts++;
    if (n.status !== 'final') stats.drafts++;
    const rec = n.recording;
    if (rec) {
      const steps = db.listSteps(rec.id);
      let group = { title: '', steps: [] };
      let letter = 0;
      for (const s of steps) {
        if (s.type === 'section') {
          if (group.steps.length || group.title) part.groups.push(group);
          group = { title: `${LETTERS[letter++] || '-'}. ${s.section_title}`, steps: [] };
          continue;
        }
        if (s.hidden) continue;
        // gambar dengan blur manual WAJIB memakai versi yang sudah diblur; kalau belum ada, ekspor ditolak
        const hasBlur = s.redactions && s.redactions.length && (s.shot_path || s.rendered_path);
        if (hasBlur && !(s.rendered_path && fs.existsSync(s.rendered_path))) {
          const err = new Error(`Blur manual di ${n.number} ${n.title}, langkah "${s.label}", belum terpasang. Buka editor bagian itu lalu coba ekspor lagi.`);
          err.code = 'BLUR_MISSING';
          throw err;
        }
        // gambar baru dari replay: posisi blurnya harus dicek pengguna dulu
        if (s.blur_check && (s.shot_path || s.rendered_path)) belumDicek.push(`${n.number} ${n.title}, ${group.title ? group.title.slice(0, 2) + ' ' : ''}langkah ${group.steps.length + 1} (“${s.label || s.text}”)`);
        const img = hasBlur ? s.rendered_path : [s.shot_path].find((p) => p && fs.existsSync(p)) || '';
        let figNo = '';
        let figUrut = 0;
        if (img) {
          const b = n.bab_index || 0;
          figCount[b] = (figCount[b] || 0) + 1;
          figNo = `${b}.${figCount[b]}`;
          figUrut = ++stats.images;
        }
        group.steps.push({ n: group.steps.length + 1, text: s.text || s.label, caption: s.caption || '', image: img, figNo, figUrut });
      }
      if (group.steps.length || group.title) part.groups.push(group);
    }
    items.push(part);
  }
  if (belumDicek.length) {
    const err = new Error(`Ekspor ditahan karena posisi blur belum dicek di: ${belumDicek.slice(0, 6).join('; ')}${belumDicek.length > 6 ? `; dan ${belumDicek.length - 6} lainnya` : ''}. Buka langkahnya di editor lalu klik “Posisi blur sudah benar”.`);
    err.code = 'BLUR_CHECK';
    throw err;
  }
  return { book, items, stats };
}

// Jenis dan ukuran gambar dibaca dari isi file (bukan dari nama), tanpa library tambahan.
function imageInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { type: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      // SOF0-SOF15 menyimpan ukuran gambar, kecuali DHT (c4), JPG (c8), dan DAC (cc)
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'jpg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      if (m === 0xff || m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += m === 0xff ? 1 : 2; continue; }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  throw new Error('Format gambar tidak dikenali. Pakai file PNG atau JPG.');
}

module.exports = { buildDocModel, imageInfo };
