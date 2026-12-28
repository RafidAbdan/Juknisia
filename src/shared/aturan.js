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
  // frasa yang mengandung kata di atas tapi hanya membuka daftar atau membersihkan filter
  const FRASA_AMAN = /^((request|order|approval)s? (history|riwayat|log|list|status|details?)|(import|process|pay|payroll|posting) (history|log)|pay ?slips?|(remove|clear|hapus|bersihkan|reset|apply|terapkan) (all |semua )?(filters?|search|pencarian|sort))$/i;
  // peran elemen yang fungsinya berpindah menu/tab atau memilih isian
  const PERAN_NAVIGASI = ['menu', 'tab', 'treeitem', 'option'];
  // perekam memakai nama peran sebagai label kalau elemennya tidak punya teks
  const TANPA_NAMA = /^(button|link|icon|generic|menu|tab|menuitem|option|treeitem|img|isian)?$/i;

  const HAL_LOGIN = /log[\s_-]?in|sign[\s_-]?in/i;
  const KODE_LAIN = /\b(pin|otp|cvv|cvc|token|kode)\b/i;
  const samaHalaman = (a, b) => String(a.url || '').split(/[?#]/)[0] === String(b.url || '').split(/[?#]/)[0];

  // Mencari langkah-langkah login di rekaman: satu kolom kata sandi, paling banyak dua isian lain, lalu tombol.
  // yakin = alamat atau judul halamannya memang halaman login (form "tambah user" juga punya kata sandi).
  function grupLogin(steps) {
    const jalan = steps.filter((s) => s.type !== 'section' && !dilewati(s));
    const out = [];
    jalan.forEach((s, i) => {
      if (s.type !== 'fill' || !s.masked || KODE_LAIN.test(s.label || '')) return;
      let awal = i; while (awal > 0 && samaHalaman(jalan[awal - 1], s) && !['click', 'navigate'].includes(jalan[awal - 1].type)) awal--;
      let akhir = i;
      while (akhir + 1 < jalan.length && samaHalaman(jalan[akhir + 1], s)) {
        akhir++;
        const x = jalan[akhir];
        if (x.type === 'click' && !TANPA_NAMA.test(String(x.label || '').trim()) && !/^(show|tampilkan|lihat)/i.test(x.label || '')) break;
      }
      const isi = jalan.slice(awal, akhir + 1);
      const tombol = isi[isi.length - 1];
      const biasa = isi.filter((x) => x.type === 'fill' && !x.masked);
      if (tombol.type !== 'click' || isi.filter((x) => x.masked).length !== 1 || biasa.length > 2) return;
      const yakin = [s.url, s.page_title, tombol.label].some((x) => HAL_LOGIN.test(x || '')) || /^masuk$/i.test(String(tombol.label).trim());
      const pertama = biasa.length <= 1 && !jalan.slice(0, awal).some((x) => x.type === 'click');
      if (!yakin && !pertama) return;
      out.push({ yakin, ids: isi.map((x) => x.id), sandi: s.id, tombol: tombol.id, akun: biasa.length ? biasa[biasa.length - 1].value : '' });
    });
    return out;
  }
  // Kolom rahasia dikelompokkan per situs + akun + nama kolom, jadi dua akun ditanya terpisah
  // dan akun yang sama cukup sekali. Akun = isian biasa terakhir sebelum kolom rahasia di halaman yang sama.
  function kelompokSandi(steps) {
    const out = {};
    const jalan = steps.filter((s) => s.type !== 'section' && !dilewati(s));
    jalan.forEach((s, i) => {
      if (s.type !== 'fill' || !s.masked) return;
      let akun = '';
      for (let k = i - 1; k >= 0 && samaHalaman(jalan[k], s) && !['click', 'navigate'].includes(jalan[k].type); k--) {
        if (jalan[k].type === 'fill' && !jalan[k].masked) { akun = jalan[k].value || ''; break; }
      }
      const situs = (String(s.url || '').match(/^\w+:\/\/[^/]*/) || [''])[0];
      const kunci = JSON.stringify([situs, akun, s.label]);
      (out[kunci] ||= { kunci, situs, akun, label: s.label, ids: [] }).ids.push(s.id);
    });
    return Object.values(out);
  }
  const tombolLogin = (steps) => new Set(grupLogin(steps).filter((g) => g.yakin).map((g) => g.tombol));

  // 'data' = mengubah data, 'aman' = boleh ditekan, 'asing' = tidak dikenal.
  // login = hasil tombolLogin(semua langkah), supaya tombol login berlabel "Submit" tetap ditekan.
  function jenis(step, login) {
    if (step.danger === 1) return 'data';
    if (step.type !== 'click' || step.danger === 0 || (login && login.has(step.id))) return 'aman';
    const label = String(step.label || '').trim();
    if (!/[\p{L}\p{N}×]/u.test(label) || TANPA_NAMA.test(label)) return 'asing';
    if (FRASA_AMAN.test(label)) return 'aman';
    if (KATA_DATA.test(label) || AWAL_DATA.test(label)) return 'data';
    if (AWAL_AMAN.test(label) || PERSIS_AMAN.test(label) || PERAN_NAVIGASI.includes(step.role)) return 'aman';
    return 'asing';
  }

  // Di mode aman, hanya langkah 'aman' yang ditekan. Selain itu difoto saja sampai disetujui pengguna.
  function ditahan(step, login) { return jenis(step, login) !== 'aman'; }

  // "Sembunyikan dari dokumen" (hidden) dan "lewati saat replay" (skip_replay) adalah dua hal berbeda.
  // Langkah tersembunyi tetap dijalankan, karena bisa saja membuka formulir yang dibutuhkan langkah berikutnya.
  function dilewati(step) { return step.type === 'manual' || step.skip_replay === 1; }

  // Daftar tombol untuk ditunjukkan ke pengguna sebelum replay. baru = belum pernah diputuskan pengguna.
  function rencana(steps) {
    const jalan = steps.filter((s) => s.type !== 'section' && !dilewati(s));
    const login = tombolLogin(steps);
    return jalan.map((s, i) => ({ s, no: i + 1 })).filter(({ s }) => s.type === 'click' || s.danger === 1).map(({ s, no }) => {
      const j = jenis(s, login);
      return { id: s.id, no, type: s.type, label: s.label, halaman: s.page_title || '', jenis: j, tekan: j === 'aman', baru: s.danger !== 0 && s.danger !== 1 };
    });
  }

  return { jenis, ditahan, dilewati, rencana, grupLogin, tombolLogin, kelompokSandi };
});
