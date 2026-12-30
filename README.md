# Juknisia · Pembuat Manual Book Otomatis

Juknisia merekam cara kamu memakai sebuah aplikasi web (mis. Sinersia ERP), lalu otomatis menyusunnya jadi manual book: kalimat langkah, screenshot bersih dengan kotak merah, caption "Gambar 2.xx", dan penomoran bab/sub bab. Hasilnya bisa diekspor ke Word (.docx) atau PDF.

Semua berjalan di laptop sendiri. Database, screenshot, dan profil browser tidak dikirim ke mana pun. Penulis AI memakai Ollama lokal (opsional), dan kalau tidak ada, kalimat dibuat dari template.

## 1. Yang perlu dipasang

1. **Node.js 22.12 atau lebih baru** dari https://nodejs.org (pilih versi LTS).
2. **Google Chrome** (default). Kalau tidak ada, Juknisia memakai Chromium Playwright atau Microsoft Edge.
3. **Ollama** (opsional, untuk penulis AI) dari https://ollama.com.

## 2. Cara menjalankan

**Windows (paling mudah):** klik dua kali `jalankan.bat`.
- Pertama kali dibuka, dependensi dipasang otomatis (butuh internet sebentar).
- Setelah itu Juknisia terbuka dan jendela terminalnya menutup sendiri. Shortcut **Juknisia** dibuat di Desktop dan Start Menu; berikutnya cukup buka dari sana.

**Manual (semua OS):** buka terminal di folder ini, lalu:

```bash
npm install   # sekali saja, butuh internet
npm start
```

**Penulis AI lokal (opsional):** di Windows jalankan `pasang-ai.bat` (memasang Ollama + model `qwen2.5:7b`), atau manual:

```bash
ollama pull qwen2.5:7b
```

Lalu buka **Pengaturan → Cek koneksi & muat daftar model** dan pilih modelnya dari daftar. Tanpa Ollama, kalimat disusun dari template.

## 3. Cara pakai (coba dengan situs demo)

1. Di dashboard, klik **Proyek baru** dan isi namanya, misal "Manual Book Modul HR". Satu proyek berisi satu buku panduan. Daftar babnya bisa diketik, ditempel, atau diambil dari file Word/teks lewat **Import file** (hanya judulnya yang diambil). Nomor boleh ditulis atau tidak, dan hasilnya langsung terlihat di bawah kotak isian:
   ```
   BAB II Menu HR Management
   2.1 Attendance
   2.1.1 Attendance Data
   2.1.2 Manual Adjustment
   ```
2. Pilih satu **bagian** (2.1.2), misal *Manual Adjustment*, lalu klik **Rekam bagian ini**. Sub bab (2.1) juga bisa direkam langsung; di dokumen isinya muncul di bawah judul sub bab, sebelum bagian-bagiannya.
3. Klik **Pakai situs demo** → **Mulai rekam**. Browser terbuka.
4. Login (username & password bebas), lalu klik **+ New Request**, isi formulir, klik **Request**.
   Setiap pindah fitur, klik **+ Bagian baru** di bar kontrol bawah browser supaya jadi poin a, b, c.
5. Klik **Selesai**. Masukkan password sekali kalau rekamannya berisi login (tidak disimpan).
6. Juknisia memutar ulang rekaman di browser bersih, mengambil screenshot dengan kotak merah, menyamarkan email/nomor HP/nominal/NIK, dan menulis kalimatnya.
7. Di **editor**, rapikan kalimat & caption (tombol **Perpanjang dengan AI lokal** merangkum isian formulir jadi satu paragraf), sembunyikan salah klik (matikan juga “Jalankan langkah ini” di tab Replay), tambah blur, lalu **Tandai final**.
8. **Ekspor** → pilih Word atau PDF → ekspor. Dokumen otomatis diberi sampul Juknisia.

Kalau tampilan aplikasi asli berubah, cukup klik **Perbarui gambar**: rekaman diputar ulang, teks yang sudah kamu edit tetap.

### Format dokumen dari file Word (opsional)

Di Proyek baru atau **Pengaturan → Proyek ini**, pilih **Dari file Word** lalu masukkan template `.docx`. Yang diambil hanya gayanya: font, judul dan penomoran, margin, header/footer/logo, caption gambar, dan sampul (bisa dimatikan satu per satu). Isi dokumennya tidak disimpan.

- Di Word, header dan footer disalin utuh. Di PDF disusun ulang dari teks, logo, dan nomor halamannya, jadi tata letaknya bisa sedikit beda.
- Sampul template hanya dipakai di Word. Judulnya diganti nama proyek, teks lain ikut apa adanya.

### Sampah

- Proyek yang dihapus masuk ke **Sampah** di dashboard. Bab, sub bab, dan bagian yang dihapus masuk ke **Sampah** di dalam proyeknya.
- Isinya dihapus permanen setelah 30 hari (bisa diubah jadi 10), dicek setiap Juknisia dibuka. Selama di Sampah gambarnya masih ada di laptop; untuk data sensitif pakai **Hapus permanen**.

## 4. Pakai di jaringan lokal (minim kebocoran data)

- Arahkan alamat awal ke server intranet (mis. `http://192.168.1.20/sinersia`).
- Jalankan Ollama di laptop yang sama (default `http://127.0.0.1:11434`) atau di server lokal kantor, lalu ubah alamatnya di Pengaturan.
- Tidak ada data yang dikirim ke internet. Internet hanya dibutuhkan saat `npm install` pertama.

### Mode aman saat replay

"Perbarui gambar" memutar ulang rekaman di aplikasi asli. Supaya tidak membuat data dobel:

- Tombol yang mengubah data (Simpan, Kirim, Hapus, Proses, dan sejenisnya) **hanya difoto**, tidak diklik. Begitu juga tombol tanpa nama, tombol yang ditekan sesudah formulir diisi, dan tombol kirim formulir. Tombol lain diklik otomatis.
- Penilaiannya dari nama tombol dan bentuk halamannya, jadi bisa keliru. Kalau ada tombol yang mengubah data dengan nama tidak biasa, matikan **Klik otomatis** untuk langkah itu di editor sebelum memutar ulang.
- Langkah yang butuh hasil tombol itu diberi status "dilewati karena mode aman", lalu replay lanjut.
- Dialog konfirmasi bawaan browser dijawab "Batal".

Pilihan ini bisa diubah per langkah di editor. Mode aman bisa dimatikan di Pengaturan kalau replay diarahkan ke server testing.

## 5. Lokasi data

Di Windows: `%APPDATA%\Juknisia\data` (data dari versi lama bernama "Langkah" dipindah otomatis)
- `langkah.sqlite` · database (proyek, kerangka, langkah, riwayat ekspor)
- `langkah-sebelum-proyek.sqlite` · salinan database sebelum pindah ke versi proyek
- `formats\` · gaya dokumen dari template Word
- `screenshots\` · screenshot hasil replay
- `browser-profile-*\` · profil browser rekaman (supaya login cukup sekali)

Data ini tidak ikut ke repositori. Untuk memindahkan atau mengamankan satu buku, pakai **Ekspor → Cadangan buku → Simpan** (file `.juknisia`, berisi kerangka, langkah, dan gambar; kata sandi tidak ikut, tapi isian formulir lain ikut apa adanya; gambar dengan blur manual disimpan dalam versi yang sudah diblur).

Alamat persisnya juga terlihat di tab **Pengaturan**.

## 6. Struktur kode

```
src/main/main.js          Electron (jendela, IPC, ekspor)
src/main/db.js            SQLite (sql.js) + penomoran otomatis
src/main/recorder.js      perekam aksi (Playwright)
src/main/replayer.js      replay bersih + screenshot + masking
src/main/writer.js        penulis kalimat (Ollama / template)
src/main/export-docx.js   ekspor Word
src/main/format-word.js   membaca gaya template Word dan memasangnya saat ekspor
src/main/formats.js       penyimpanan format tiap proyek
src/shared/kerangka.js    membaca daftar bab (dipakai tampilan dan proses utama)
src/main/zip.js           pembaca/penulis zip kecil untuk .docx
src/main/export-html.js   HTML untuk ekspor PDF
src/main/pdf-pages.js     mencari nomor halaman judul untuk daftar isi PDF
src/main/blur.js          memasang ulang blur manual setelah replay
src/main/backup.js        cadangan & pemulihan buku (.juknisia)
src/main/cover.js         sampul manual book
src/main/inject/          skrip yang disuntikkan ke halaman (perekam, kontrol rekam, pembaca formulir)
src/renderer/             tampilan (HTML/CSS/JS) dan aset logo/font
demo/sinersia/            situs demo untuk mencoba
test/                     tes otomatis inti & UI
```

## 7. Batasan versi ini

- Rekaman hanya mencatat klik, isi kolom, dropdown, dan centang. Drag & drop, upload file, dan iframe belum didukung; untuk langkah seperti itu pakai **Tambah manual** lalu **Ganti gambar**.
- Hanya satu tab browser per rekaman.
- Belum ada installer (.exe); aplikasi dijalankan lewat `jalankan.bat` atau shortcut di Desktop.
- Daftar isi di Word perlu di-update sekali (klik kanan → Update Field) setelah file dibuka.
