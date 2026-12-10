# Buat Khutbah

Halaman `#/buat-khutbah` (menu **Lainnya**). Jenis: Jumat, Idul Fitri, Idul Adha, dan nikah.

## Prinsip

Teks Arab dan dalil tidak boleh dikarang oleh AI.

- Rukun khutbah (mazhab Syafi'i) berupa teks tetap di `src/lib/khutbah.ts`. **Teks ini perlu diperiksa oleh orang yang paham sebelum dijadikan pegangan.**
- Ayat diambil dari database Al-Qur'an melalui `/api/quran/surah/:id` (1–5 ayat berurutan).
- Terjemahan dan isi khutbah ditulis pengguna.

## Tahap

1. **Selesai:** kerangka tanpa AI, pemilih ayat, pratinjau, salin naskah. Draf disimpan di browser (`maktabah-khutbah-draft-v1`), tidak dikirim ke server.
2. **Selesai:** pencarian dalil (`POST /api/khutbah/dalil`, `server/khutbah-dalil.js`). Maksimal 6 kalimat dalil per naskah.
3. **Selesai:** penyusunan terjemahan dan uraian dengan AI dari dalil terpilih (`POST /api/khutbah/compose`, tanpa wajib login; draf tersimpan lokal di perangkat bila belum login).
4. **Selesai:** unduh Word, cetak/PDF, simpan per akun, khutbah Id dan nikah.

## Pencarian dalil

- Tema non-Arab diubah menjadi kata kunci Arab oleh model pembantu Gemini. Tema Arab tidak memanggil AI.
- Hadis dicari di indeks Kutub Hadis; teks lain memakai pencarian rujukan Tanya AI. Keduanya tunduk pada pengecualian kitab.
- Kalimat yang ditawarkan adalah potongan literal halaman kitab. Pencocokan berdasarkan kata; makna dan derajat hadis **tidak** diperiksa.
- Berjalan di proses AI terisolasi yang sama dengan Tanya AI, jadi satu permintaan AI pada satu waktu. Batas 6 pencarian per menit per IP.

## Penyusunan dengan AI

- Server memuat ulang ayat dan dalil dari database; teks kiriman browser hanya dipakai untuk dicocokkan.
- Keluaran model yang memuat huruf Arab ditolak. Pemeriksa kedua menilai kesetiaan terjemahan, tidak adanya dalil tambahan, dan keamanan isi. Naskah yang tidak lolos tidak ditampilkan.
- Batas 4 penyusunan per akun atau IP per 10 menit (disimpan di memori proses AI).
- Pemeriksaan dilakukan model, bukan jaminan benar. Khatib tetap wajib membaca naskah.

## Jenis, ekspor, dan penyimpanan

- Idul Fitri dan Adha: rukun sama dengan Jumat, ditambah takbir 9 kali (khutbah pertama) dan 7 kali (kedua).
- Nikah: satu khutbah tanpa label rukun; QS 3:102, 4:1, 33:70–71 dimuat dari database. **Teks Arab dan susunannya perlu diperiksa.**
- Word: `POST /api/khutbah/export/docx` (`server/khutbah-library.js`). PDF memakai dialog cetak browser.
- Simpan per akun: `/api/khutbah/saved`, tabel `khutbah_drafts` di database state, maksimal 50 per akun, ikut terhapus bila akun dihapus.

## Uji

`node --test server/khutbah.test.js server/khutbah-dalil.test.js server/khutbah-compose.test.js server/khutbah-library.test.js`
