// Satu-satunya tempat aturan replay: tombol mana yang boleh ditekan dan langkah mana yang dilewati.
// Dipakai proses utama (require) dan tampilan (<script>), jadi keduanya selalu sama.
(function (root, buat) {
  if (typeof module === 'object' && module.exports) module.exports = buat();
  else root.Aturan = buat();
})(typeof self !== 'undefined' ? self : this, function () {
  // kata yang menandakan data berubah, di mana pun letaknya di label ("Ya, hapus", "Generate Payroll")
  const KATA_DATA = /\b(simpan|save|submit|kirim|send|hapus|delete|remove|buang|discard|void|approve|approval|setujui|setuju|terima|accept|receive|reject|tolak|decline|bayar|proses|process|generate|hitung|calculate|import|impor|upload|unggah|publish|terbitkan|confirm|konfirmasi|ajukan|perbarui|update|sync|sinkron|sinkronkan|aktifkan|nonaktifkan|activate|deactivate|arsipkan|archive|kunci|lock|unlock|batalkan|merge|assign|reset|jalankan|run|execute)\b/i;
  // kata yang hanya berarti "ubah data" kalau jadi perintah di awal label
  const AWAL_DATA = /^(request|pay|post|posting|order|pesan|ok|oke|okay|ya|yes|iya|lanjutkan|finish|selesai|done)\b/i;
  // tombol yang hanya membuka, menutup, atau mencari
  const AWAL_AMAN = /^(lihat|view|detail|details|cari|search|filter|tampilkan|show|preview|pratinjau|print|cetak|download|unduh|export|ekspor)\b/i;
  const PERSIS_AMAN = /^(buka|open|tutup|close|batal|cancel|kembali|back|previous|sebelumnya|refresh|masuk|login|log in|sign in|menu|x|×)$/i;
  // peran elemen yang fungsinya berpindah menu/tab atau memilih isian
  const PERAN_NAVIGASI = ['menu', 'tab', 'treeitem', 'option'];
  // perekam memakai nama peran sebagai label kalau elemennya tidak punya teks
  const TANPA_NAMA = /^(button|link|icon|generic|menu|tab|menuitem|option|treeitem|img|isian)?$/i;

  // 'data' = mengubah data, 'aman' = boleh ditekan, 'asing' = tidak dikenal
  function jenis(step) {
    if (step.danger === 1) return 'data';
    if (step.type !== 'click' || step.danger === 0) return 'aman';
    const label = String(step.label || '').trim();
    if (!/[\p{L}\p{N}×]/u.test(label) || TANPA_NAMA.test(label)) return 'asing';
    if (KATA_DATA.test(label) || AWAL_DATA.test(label)) return 'data';
    if (AWAL_AMAN.test(label) || PERSIS_AMAN.test(label) || PERAN_NAVIGASI.includes(step.role)) return 'aman';
    return 'asing';
  }

  // Di mode aman, hanya langkah 'aman' yang ditekan. Selain itu difoto saja sampai disetujui pengguna.
  function ditahan(step) { return jenis(step) !== 'aman'; }

  // Langkah yang disembunyikan tetap dijalankan (isian formulir tetap diisi) kecuali klik/buka halaman
  // yang disembunyikan, misalnya salah klik. Pengguna bisa mengatur sendiri lewat skip_replay.
  function dilewati(step) {
    if (step.type === 'manual') return true;
    if (step.skip_replay === 1) return true;
    if (step.skip_replay === 0) return false;
    return !!step.hidden && (step.type === 'click' || step.type === 'navigate');
  }

  // Daftar tombol untuk ditunjukkan ke pengguna sebelum replay. baru = belum pernah diputuskan pengguna.
  function rencana(steps) {
    const jalan = steps.filter((s) => s.type !== 'section' && !dilewati(s));
    return jalan.map((s, i) => ({ s, no: i + 1 })).filter(({ s }) => s.type === 'click' || s.danger === 1).map(({ s, no }) => {
      const j = jenis(s);
      return { id: s.id, no, type: s.type, label: s.label, halaman: s.page_title || '', jenis: j, tekan: j === 'aman', baru: s.danger !== 0 && s.danger !== 1 };
    });
  }

  return { jenis, ditahan, dilewati, rencana };
});
