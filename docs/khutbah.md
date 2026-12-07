# Buat Khutbah

Halaman `#/buat-khutbah` (menu **Lainnya**). Saat ini hanya khutbah Jumat.

## Prinsip

Teks Arab dan dalil tidak boleh dikarang oleh AI.

- Rukun khutbah (mazhab Syafi'i) berupa teks tetap di `src/lib/khutbah.ts`. **Teks ini perlu diperiksa oleh orang yang paham sebelum dijadikan pegangan.**
- Ayat diambil dari database Al-Qur'an melalui `/api/quran/surah/:id` (1–5 ayat berurutan).
- Terjemahan dan isi khutbah ditulis pengguna.

## Tahap

1. **Selesai:** kerangka tanpa AI, pemilih ayat, pratinjau, salin naskah. Draf disimpan di browser (`maktabah-khutbah-draft-v1`), tidak dikirim ke server.
2. **Selesai:** pencarian dalil (`POST /api/khutbah/dalil`, `server/khutbah-dalil.js`). Maksimal 6 kalimat dalil per naskah.
3. **Selesai:** penyusunan terjemahan dan uraian dengan AI dari dalil terpilih (`POST /api/khutbah/compose`, wajib login Google).
4. Ekspor Word/PDF, riwayat per akun, khutbah Id dan nikah.

## Pencarian dalil

- Tema non-Arab diubah menjadi kata kunci Arab oleh model pembantu Gemini. Tema Arab tidak memanggil AI.
- Hadis dicari di indeks Kutub Hadis; teks lain memakai pencarian rujukan Tanya AI. Keduanya tunduk pada pengecualian kitab.
- Kalimat yang ditawarkan adalah potongan literal halaman kitab. Pencocokan berdasarkan kata; makna dan derajat hadis **tidak** diperiksa.
- Berjalan di proses AI terisolasi yang sama dengan Tanya AI, jadi satu permintaan AI pada satu waktu. Batas 6 pencarian per menit per IP.

## Penyusunan dengan AI

- Server memuat ulang ayat dan dalil dari database; teks kiriman browser hanya dipakai untuk dicocokkan.
- Keluaran model yang memuat huruf Arab ditolak. Pemeriksa kedua menilai kesetiaan terjemahan, tidak adanya dalil tambahan, dan keamanan isi. Naskah yang tidak lolos tidak ditampilkan.
- Batas 4 penyusunan per akun per 10 menit (disimpan di memori proses AI).
- Pemeriksaan dilakukan model, bukan jaminan benar. Khatib tetap wajib membaca naskah.

## Uji

`node --test server/khutbah.test.js server/khutbah-dalil.test.js server/khutbah-compose.test.js`
