# Cetak / Simpan sebagai PDF

`GET /api/download/:id/pdf` (dan `/api/pdf/:id`) mengirim halaman HTML siap cetak (`server/pdf-export.js`; Khutbah NU Online: `nuKhutbahPrintHtml` di `server/nu-khutbah.js`). PDF dibuat oleh dialog cetak perangkat, bukan di server.

Toolbar halaman cetak (`server/print-actions.js`, disembunyikan saat mencetak):

| Tempat | Simpan sebagai PDF | Tutup |
|---|---|---|
| Browser | `window.print()` (juga otomatis setelah dimuat, kecuali `?autoprint=0`) | `window.close()`; bila tab tidak tertutup: kembali, atau ke `#/read/:id` |
| Aplikasi Maktabah Turats ≥ 1.1.5 | `window.AndroidPrint.print(judul)` → dialog cetak Android (PrintManager, A4) yang menyediakan "Simpan sebagai PDF" | `window.AndroidPrint.close()` → kembali di WebView |
| Aplikasi lama (WebView tanpa jembatan; UA `; wv)` atau `MaktabahApp/`) | Pesan perbarui aplikasi + tautan unduh Word `/api/download/:id` | kembali (`history.back()`) |

Kode aplikasi: `D:\all_project\maktabah_turats` (`MainActivity.kt`, `WebAppPrintInterface`), bukan repositori Git.
