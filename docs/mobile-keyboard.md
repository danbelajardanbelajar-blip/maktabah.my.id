# Kolom isian dan keyboard HP

Di HP (lebar ≤ 767 px, atau ≤ 1023 px dengan layar sentuh), setiap kolom yang membuka keyboard (input teks/cari/email/url/tel/angka/sandi, textarea, teks yang bisa disunting) dinaikkan ke dekat atas area yang masih terlihat di atas keyboard, 12 px dari tepi atas. Dropdown saran di bawahnya (pencarian Beranda, tema Buat Khutbah, dan lain-lain) jadi langsung terlihat saat mengetik.

- Kode: `src/lib/keyboard-lift.ts` (`useKeyboardLift`, dipasang sekali di `App.tsx`). Menunggu 350 ms setelah fokus (keyboard selesai terbuka), lalu menggulir wadah gulir terdekat atau halaman. Halaman yang terlalu pendek diberi ruang kosong sementara di bawah (70% tinggi layar) yang dihapus saat keyboard ditutup. Kolom yang sudah berada di atas tidak digeser turun.
- Selama keyboard terbuka, `<html>` mendapat kelas `keyboard-open`: navigasi bawah (`data-app-bottom-nav`) dan tombol Pesan (`data-hide-on-keyboard`) disembunyikan agar tidak menutupi saran.
- Pindah langsung ke kolom lain mempertahankan keadaan ini; keluar dari semua kolom mengembalikannya.
- Kolom dengan `data-keyboard-lift="off"` (atau di dalam elemen bertanda itu) dilewati. Tanya AI memakai tanda ini karena mengatur tata letaknya sendiri (`use-mobile-keyboard-viewport.ts`).
- Desktop tidak terpengaruh.
