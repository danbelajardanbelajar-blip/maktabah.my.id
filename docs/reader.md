# Pembaca kitab (reader)

`src/components/ReaderModal.tsx`, komponen bantu di `src/components/reader/`, logika di `src/lib/reader-*.ts` dan `src/lib/offline-books.ts`.

## Tampilan (panel **Aa**)

- Tema (Terang, Krem, Zamrud, Malam), ukuran huruf, huruf Arab dan Latin: pengaturan yang sama dengan halaman Pengaturan (`maktabah_settings`), berlaku langsung.
- Jarak baris (`readerLineHeight`: 1,6 / 1,9 / 2,2 / 2,6 / 3), lebar teks (`readerWidth`: sempit 42rem, sedang 56rem, lebar 80rem), mode baca (`readerMode`: per halaman atau gulir bersambung). Nilai yang tidak dikenal kembali ke bawaan (`readerDisplay`).

## Baris alat AI

Tombol **Jelaskan**, **Terjemahkan**, dan **Harakat** berada di satu baris tetap tepat di bawah header, di luar area teks yang digulir, sehingga tidak ikut naik-turun saat membaca (tersembunyi di Mode fokus; di layar sempit baris bisa digeser ke samping). Pesan harakat dan galatnya tampil sebagai satu baris kecil di bawahnya. Panel jawaban AI tetap muncul di atas halaman dan otomatis digulir ke tampilan saat diminta. **Bithaqah perawi** pindah ke bilah aksi teks terpilih (tombol **Perawi**, untuk pilihan 2–250 huruf).

## Navigasi

- Keyboard (mode per halaman): → / PageDown halaman berikutnya, ← / PageUp sebelumnya, Home pertama, End terakhir. Tidak aktif saat mengetik di kolom, dengan Ctrl/Alt/Meta, saat dialog lain terbuka, atau dalam mode gulir (`pageKey`).
- Penunjuk posisi di bilah bawah: jilid, nomor halaman, persentase, dan garis kemajuan. Diklik → lompat ke nomor halaman (per jilid bila lebih dari satu; halaman yang tidak ada → halaman tercetak berikutnya) atau geser ke urutan ke-n.
- Pindah halaman: halaman sebelum dan sesudah diambil lebih dulu (400 ms setelah halaman tampil, cache 60 entri per kitab), sehingga panah/keyboard/geser langsung menampilkan halaman baru tanpa permintaan kedua. Selama memuat, halaman lama tetap terlihat (sedikit pudar) dengan garis kemajuan tipis di atas; tidak ada spinner kosong. Halaman baru masuk dengan geser 28 px + pudar 0,26 detik (dimatikan bila `prefers-reduced-motion`), dan tampilan kembali ke atas.
- Tombol **Halaman berikutnya** di bawah teks (mode per halaman): halaman berikutnya ditambahkan di bawah halaman yang sedang dibaca, berulang (maks. 30), dengan pemisah "Jilid • Hal". Halaman aktif, alamat, dan posisi baca tidak berubah; tambahan hilang saat pindah halaman. Di akhir kitab tertulis "Akhir kitab." Berbeda dari panah, yang mengganti halaman.
- Tombol **Cari** (ikon kaca pembesar) berada di toolbar setelah Download PDF dan membuka panel "Cari dalam kitab ini" dengan kursor langsung di kolom. Tombol menu (☰) kini berisi tab Isi dan Catatan.
- API: `GET /api/book/:id/position/:pageId` (urutan, total, jilid), `GET /api/book/:id/goto?part=&page=` atau `?index=`, `GET /api/book/:id/pages?after=&limit=` (≤ 100; gulir bersambung dan simpan offline). `server/reader-pages.js`; Khutbah NU Online (kitab virtual) dijawab `registerNuKhutbahBook`.

## Gulir bersambung

Halaman berikutnya dimuat saat ujung terlihat (IntersectionObserver, maksimal 40 halaman di layar), tombol "Muat halaman sebelumnya" di atas (posisi gulir dijaga). Halaman yang berada di bagian atas layar menjadi halaman aktif: alamat, posisi baca, Jelaskan/Terjemahkan, harakat, salin, dan catatan mengikuti halaman itu.

## Sorotan dan catatan

- Pilih teks di halaman → bilah aksi: sorot (kuning, hijau, biru, merah muda), Catatan, Salin, Bagikan.
- Disimpan di peramban (`maktabah-reader-notes`) untuk semua pengunjung; bila masuk akun juga di server (`reader_notes`, `server/reader-notes.js`, `GET/POST/PUT/DELETE /api/user/reader-notes`, maksimal 5.000 per akun). Catatan yang dibuat sebelum masuk diunggah pada sinkronisasi berikutnya; perubahan yang gagal terkirim ditandai `dirty`/`deleted` dan dikirim ulang.
- Sorotan digambar dengan CSS Custom Highlight API (`::highlight(reader-note-…)`), teks halaman tidak diubah. Pencocokan kutipan mengabaikan perbedaan spasi/baris (`locateQuote`). Saat harakat ditampilkan, sorotan pada teks berharakat tidak tergambar (daftar tetap ada).
- Daftar: di bawah halaman (catatan halaman ini), tab **Catatan** di panel samping (semua catatan kitab ini), dan Koleksi Saya → **Sorotan & Catatan** (semua kitab, bisa dicari).

## Bagikan

Kutipan (dari bilah aksi) atau halaman (ikon bagikan di atas): teks berisi kutipan, judul kitab, jilid/halaman, tautan sumber (Khutbah NU Online), dan tautan ke halaman di Maktabah. Lewat lembar bagikan perangkat (Web Share API) bila ada, WhatsApp, Telegram, atau salin.

## Dengarkan

Ikon speaker: suara perangkat (Web Speech API) membacakan halaman per baris/kalimat, baris Arab dengan suara Arab dan lainnya bahasa Indonesia; baris yang dibaca ditandai. Jeda, lanjut, berhenti, kecepatan 0,75–1,5× (berlaku mulai potongan berikutnya), dan "lanjut" ke halaman berikutnya. Tidak ada data yang dikirim ke server. Bila perangkat tidak punya suara Arab ditampilkan "tanpa suara Arab"; bila tidak ada suara sama sekali, pesan meminta memasang suara di pengaturan perangkat.

## Baca offline

- Setiap halaman, info kitab, dan daftar isi yang dibuka disimpan di IndexedDB (`maktabah-offline`). Panel Aa → **Simpan kitab untuk offline** mengunduh seluruh halaman (100 per permintaan, konfirmasi untuk kitab > 3.000 halaman, bisa dibatalkan, diperbarui, atau dihapus). Koleksi Saya → **Tersedia Offline** mendaftar kitab tersimpan.
- Tanpa koneksi (`fetch` gagal / `navigator.onLine === false`), `readerApi` membaca dari salinan: halaman, berikut/sebelumnya, pertama/terakhir, jilid, daftar isi, posisi (dihitung dari halaman tersimpan), lompat. Banner "Tanpa koneksi" tampil; Jelaskan/Terjemahkan dinonaktifkan. Jawaban server (404 dll.) tidak diganti salinan.
- `public/sw.js` (hanya situs HTTPS, bukan aplikasi desktop atau pengembangan lokal): halaman aplikasi diambil dari jaringan dulu lalu cadangan cache, aset build dan font di-cache (maksimal 150). Data `/api/` tidak di-cache service worker.
