# Buat Khutbah

Halaman `#/buat-khutbah` (menu **Lainnya**). Saat ini hanya khutbah Jumat.

## Prinsip

Teks Arab dan dalil tidak boleh dikarang oleh AI.

- Rukun khutbah (mazhab Syafi'i) berupa teks tetap di `src/lib/khutbah.ts`. **Teks ini perlu diperiksa oleh orang yang paham sebelum dijadikan pegangan.**
- Ayat diambil dari database Al-Qur'an melalui `/api/quran/surah/:id` (1–5 ayat berurutan).
- Terjemahan dan isi khutbah ditulis pengguna.

## Tahap

1. **Selesai:** kerangka tanpa AI, pemilih ayat, pratinjau, salin naskah. Draf disimpan di browser (`maktabah-khutbah-draft-v1`), tidak dikirim ke server.
2. Pencarian dalil dari kitab, memakai ulang `ai-retrieval.js` dan `ai-book-policy.js`.
3. Penyusunan naskah dengan AI dari dalil terpilih (wajib login).
4. Ekspor Word/PDF, riwayat per akun, khutbah Id dan nikah.

## Uji

`node --test server/khutbah.test.js`
