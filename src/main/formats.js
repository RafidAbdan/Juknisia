// Menyimpan format dokumen tiap proyek sebagai file sendiri di folder data/formats.
// Di database hanya dicatat nama filenya, supaya database tetap kecil walau ada logo di header.
const fs = require('fs');
const path = require('path');
const { PILIHAN } = require('./format-word');

module.exports = function formats(dataDir) {
  const dir = path.join(dataDir, 'formats');
  const lokasi = (nama) => path.join(dir, path.basename(nama));
  const F = {
    muat(book) {
      if (!book || !book.format) return null;
      try { return JSON.parse(fs.readFileSync(lokasi(book.format), 'utf8')); } catch (_) { return null; }
    },
    hapus(book) { if (book && book.format) fs.rmSync(lokasi(book.format), { force: true }); },
    // format null = kembali ke format Juknisia
    simpan(db, bookId, format) {
      const lama = db.getBook(bookId);
      if (!lama) return;
      let nama = '';
      if (format && format.style) {
        fs.mkdirSync(dir, { recursive: true });
        nama = `proyek-${bookId}-${Date.now()}.json`;
        fs.writeFileSync(lokasi(nama), JSON.stringify(format));
      }
      db.updateBook(bookId, { format: nama });
      if (lama.format !== nama) F.hapus(lama);
    },
    // yang dikirim ke tampilan: cukup untuk pratinjau, tanpa potongan XML dan gambar mentah
    ringkas(f) { return f ? { name: f.name, punya: f.punya, opts: Object.fromEntries(PILIHAN.map((k) => [k, !!f.opts[k]])), style: f.style } : null; }
  };
  return F;
};
