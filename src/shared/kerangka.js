// Membaca daftar bab yang diketik, ditempel, atau diambil dari file. Dipakai proses utama dan tampilan,
// jadi pratinjau di layar selalu sama dengan kerangka yang benar-benar dibuat.
(function (root, buat) {
  if (typeof module === 'object' && module.exports) module.exports = buat();
  else root.Kerangka = buat();
})(typeof self !== 'undefined' ? self : this, function () {
  const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  const romawi = (n) => { let o = ''; for (const [v, s] of ROMAN) while (n >= v) { o += s; n -= v; } return o; };
  const BAB = /^(?:bab|chapter)(?:\s*(\d+)|\s+([ivxlc]+))(?![\p{L}\p{N}])[\s.:)–—-]*(.*)$/iu;
  const rapi = (t) => t.replace(/^[\s.:)–—-]+/, '').trim();
  // titik-titik dan nomor halaman di ujung baris daftar isi
  const tanpaHalaman = (t) => t.replace(/(?:\s*[.…·_]{3,}\s*|\t+)\d+\s*$/, '');

  // hasil: [{ level: 1 | 2 | 3, title }] dengan level yang selalu urut (bagian pasti punya sub bab, sub bab pasti punya bab)
  function baca(teks) {
    const baris = String(teks || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((b) => b.trim());
    const adaBab = baris.some((b) => BAB.test(b.trim()));
    const adaIndentasi = baris.some((b) => /^(\t| {2,})/.test(b));
    const mentah = []; const tumpuk = [];
    let acuan = 0;       // tingkat baris terakhir yang tingkatnya ditulis jelas
    let tunggu = null;   // "BAB I" tanpa judul: judulnya di baris berikut
    const tambah = (level, title, jelas) => {
      if (jelas) acuan = level;
      const n = { level, title }; mentah.push(n); return n;
    };
    for (const asli of baris) {
      const lebar = asli.match(/^\s*/)[0].replace(/\t/g, '    ').length;
      const b = tanpaHalaman(asli.trim()).trim();
      let m;
      if (!/[\p{L}\p{N}]/u.test(b)) continue;
      if ((m = b.match(BAB))) { const n = tambah(1, m[3].trim(), true); tunggu = n.title ? null : n; tumpuk.length = 0; tumpuk.push({ lebar, level: 1 }); continue; }
      const nomor = b.match(/^(\d+(?:\.\d+)*)[.)]?\s+(.*)$/); const pagar = b.match(/^(#{1,6})\s+(.*)$/);
      if (tunggu && !nomor && !pagar) { tunggu.title = b; tunggu = null; continue; }
      tunggu = null;
      if (nomor || pagar) {
        let level = nomor ? nomor[1].split('.').length : pagar[1].length;
        // "1. Judul" di bawah BAB berarti sub bab; tanpa BAB berarti bab
        if (nomor && level === 1 && adaBab) level = 2;
        const isi = (nomor || pagar)[2];
        if (rapi(isi)) { tambah(Math.min(3, level), rapi(isi), true); tumpuk.length = 0; tumpuk.push({ lebar, level: Math.min(3, level) }); }
        continue;
      }
      const judul = b.replace(/^[-*•▪◦‣]\s+|^[A-Za-z][.)]\s+/, '').trim();
      if (!judul || judul.length > 160) continue;   // paragraf biasa yang ikut tertempel
      let level;
      if (lebar) {
        while (tumpuk.length && tumpuk[tumpuk.length - 1].lebar >= lebar) tumpuk.pop();
        level = Math.min(3, (tumpuk.length ? tumpuk[tumpuk.length - 1].level : 1) + 1);
      } else level = !mentah.length || (adaIndentasi && !adaBab) ? 1 : Math.min(3, (acuan || 1) + 1);
      tambah(level, judul, false);
      if (!lebar) tumpuk.length = 0;
      tumpuk.push({ lebar, level });
    }
    // lengkapi induk yang tidak tertulis
    const out = []; let ada = 0;
    for (const n of mentah) {
      if (n.level > 1 && ada < 1) { out.push({ level: 1, title: 'Bab baru' }); ada = 1; }
      if (n.level > 2 && ada < 2) out.push({ level: 2, title: 'Sub bab baru' });
      out.push({ level: n.level, title: n.title || 'Bab baru' }); ada = n.level;
    }
    return out;
  }
  // nomor yang akan tampil di buku. mulai = jumlah bab yang sudah ada
  function nomori(list, mulai = 0) {
    let a = mulai; let b = 0; let c = 0;
    return list.map((n) => {
      if (n.level === 1) { a++; b = c = 0; return { ...n, nomor: 'BAB ' + romawi(a) }; }
      if (n.level === 2) { b++; c = 0; return { ...n, nomor: `${a}.${b}` }; }
      c++; return { ...n, nomor: `${a}.${b}.${c}` };
    });
  }
  const tulis = (list) => nomori(list).map((n) => `${n.nomor} ${n.title}`).join('\n');
  return { baca, nomori, tulis };
});
