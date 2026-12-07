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
3. Penyusunan naskah dengan AI dari dalil terpilih (wajib login).
4. Ekspor Word/PDF, riwayat per akun, khutbah Id dan nikah.

## Pencarian dalil

- Tema non-Arab diubah menjadi kata kunci Arab oleh model pembantu Gemini. Tema Arab tidak memanggil AI.
- Hadis dicari di indeks Kutub Hadis; teks lain memakai pencarian rujukan Tanya AI. Keduanya tunduk pada pengecualian kitab.
- Kalimat yang ditawarkan adalah potongan literal halaman kitab. Pencocokan berdasarkan kata; makna dan derajat hadis **tidak** diperiksa.
- Berjalan di proses AI terisolasi yang sama dengan Tanya AI, jadi satu permintaan AI pada satu waktu. Batas 6 pencarian per menit per IP.

## Uji

`node --test server/khutbah.test.js server/khutbah-dalil.test.js`
