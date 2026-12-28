# Juknisia · Pembuat Manual Book Otomatis

Juknisia merekam cara kamu memakai sebuah aplikasi web (mis. Sinersia ERP), lalu otomatis menyusunnya jadi manual book: kalimat langkah, screenshot bersih dengan kotak merah, caption "Gambar 2.xx", dan penomoran bab/sub bab. Hasilnya bisa diekspor ke Word (.docx) atau PDF.

Semua berjalan di laptop sendiri. Database, screenshot, dan profil browser tidak dikirim ke mana pun. Penulis AI memakai Ollama lokal (opsional), dan kalau tidak ada, kalimat dibuat dari template.

## 1. Yang perlu dipasang

1. **Node.js 22.12 atau lebih baru** dari https://nodejs.org (pilih versi LTS).
2. **Google Chrome** (default). Kalau tidak ada, Juknisia memakai Chromium Playwright atau Microsoft Edge.
3. **Ollama** (opsional, untuk penulis AI) dari https://ollama.com.

## 2. Cara menjalankan

**Windows (paling mudah):** klik dua kali `Juknisia.vbs`.
- Pertama kali dibuka, dependensi dipasang otomatis lewat `jalankan.bat` (butuh internet sebentar).
- Setelah itu Juknisia terbuka tanpa jendela terminal, dan shortcut **Juknisia** dibuat di Desktop dan Start Menu.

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

1. Saat pertama dibuka, buat buku, misal "Manual Book Modul HR". Kerangka bisa ditempel dari daftar heading dokumen yang sudah ada:
   ```
   BAB II Menu HR Management
   2.1 Attendance
   2.1.1 Attendance Data
   2.1.2 Manual Adjustment
   ```
2. Pilih satu **bagian** (anak sub bab), misal *Manual Adjustment*, lalu klik **Rekam bagian ini**.
3. Klik **Pakai situs demo** → **Mulai rekam**. Browser terbuka.
4. Login (username & password bebas), lalu klik **+ New Request**, isi formulir, klik **Request**.
   Setiap pindah fitur, klik **+ Bagian baru** di bar kontrol bawah browser supaya jadi poin a, b, c.
5. Klik **Selesai**. Masukkan password sekali (tidak disimpan) supaya Juknisia bisa memutar ulang rekaman.
6. Juknisia memutar ulang rekaman di browser bersih, mengambil screenshot dengan kotak merah, menyamarkan email/nomor HP/nominal/NIK, dan menulis kalimatnya.
7. Di **editor**, rapikan kalimat & caption (tombol **Perpanjang dengan AI** merangkum isian formulir jadi satu paragraf), sembunyikan salah klik (pilih juga “lewati saat replay”), tambah area blur manual, lalu **Masukkan ke buku**.
8. **Ekspor & perbarui** → pilih Word atau PDF → ekspor. Dokumen otomatis diberi sampul Juknisia.

Kalau tampilan aplikasi asli berubah, cukup klik **Perbarui screenshot**: rekaman diputar ulang, teks yang sudah kamu edit tetap.

## 4. Pakai di jaringan lokal (minim kebocoran data)

- Arahkan alamat awal ke server intranet (mis. `http://192.168.1.20/sinersia`).
- Jalankan Ollama di laptop yang sama (default `http://127.0.0.1:11434`) atau di server lokal kantor, lalu ubah alamatnya di Pengaturan.
- Tidak ada data yang dikirim ke internet. Internet hanya dibutuhkan saat `npm install` pertama.

### Mode aman saat replay

"Perbarui screenshot" memutar ulang rekaman di aplikasi asli. Supaya tidak membuat data dobel:

- Sebelum replay pertama, Juknisia menampilkan daftar tombol yang akan ditekan. Tombol yang mengubah data (Simpan, Kirim, Hapus, Proses, dan sejenisnya) dan tombol yang belum dikenal **hanya difoto** sampai kamu mencentangnya.
- Langkah yang butuh hasil tombol itu diberi status "dilewati karena mode aman", lalu replay lanjut.
- Dialog konfirmasi bawaan browser dijawab "Batal".

Pilihan ini bisa diubah per langkah di editor. Mode aman bisa dimatikan di Pengaturan kalau replay diarahkan ke server testing.

## 5. Lokasi data

Di Windows: `%APPDATA%\Juknisia\data` (data dari versi lama bernama "Langkah" dipindah otomatis)
- `langkah.db` · database (buku, kerangka, langkah, riwayat ekspor)
- `screenshots\` · screenshot hasil replay
- `browser-profile-*\` · profil browser rekaman (supaya login cukup sekali)

Data ini tidak ikut ke repositori. Untuk memindahkan atau mengamankan satu buku, pakai **Ekspor & perbarui → Simpan cadangan** (file `.juknisia`, berisi kerangka, langkah, dan gambar; kata sandi tidak ikut, tapi isian formulir lain ikut apa adanya; gambar dengan blur manual disimpan dalam versi yang sudah diblur).

Alamat persisnya juga terlihat di tab **Pengaturan**.

## 6. Struktur kode

```
src/main/main.js          Electron (jendela, IPC, ekspor)
src/main/db.js            SQLite (sql.js) + penomoran otomatis
src/main/recorder.js      perekam aksi (Playwright)
src/main/replayer.js      replay bersih + screenshot + masking
src/main/writer.js        penulis kalimat (Ollama / template)
src/main/export-docx.js   ekspor Word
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

- Rekaman hanya mencatat klik, isi kolom, dropdown, dan centang. Drag & drop, upload file, dan iframe belum didukung; untuk langkah seperti itu pakai **+ Langkah manual** lalu **Ganti gambar**.
- Hanya satu tab browser per rekaman.
- Belum ada installer (.exe); aplikasi dijalankan lewat `Juknisia.vbs` atau shortcut di Desktop.
- Daftar isi di Word perlu di-update sekali (klik kanan → Update Field) setelah file dibuka.
