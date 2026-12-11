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

## Langkah halaman

Tema & Jenis → Pembukaan → Ayat & Dalil (+ referensi NU Online) → Panjang & Waktu → **Naskah AI** → Pratinjau.

- **Saran tema** (`KhutbahThemeInput`, `server/khutbah-suggest.js`): saat tema diketik (≥ 2 huruf, jeda 180 ms), dropdown menampilkan hingga 8 tema dari judul khutbah NU Online (`GET /api/khutbah/nu-online/suggest?q=&type=&language=`, 120/menit/IP). Pencocokan di memori atas semua judul (indeks dibangun ulang bila koleksi berubah, diperiksa tiap menit): kata utuh, akar kata (kesabaran ~ sabar), kata yang sedang diketik sebagai awalan (sab… → Sabar), varian ejaan serapan Arab (`canon`: ramadan/ramadhan, salat/shalat/sholat, kurban/qurban, zikir/dzikir), salah ketik kecil (jarak edit 1, atau 2 untuk kata ≥ 7 huruf, huruf pertama sama), dan lebih lemah kutipan awal. Semua kata harus cocok; satu boleh tidak cocok bila kueri ≥ 3 kata atau yang hilang adalah kata yang sedang diketik. Jenis dan bahasa yang dipilih di form serta tahun terbaru menaikkan peringkat; satu baris per tema. Tema diambil dari judul tanpa awalan "Khutbah …:" (`titleTheme`). Panah atas/bawah, Enter, Escape, dan klik; awal kata yang cocok ditebalkan (`highlightParts`). Memilih saran hanya mengisi tema.
- Tidak ada lagi kotak isi manual. Menekan **Susun dengan AI** membuka langkah Naskah AI yang langsung meminta penyusunan.
- Draf menyimpan `composedKey` (isi permintaan penyusunan). Bila ayat, dalil, referensi, jenis, bahasa, atau panjang berubah, membuka langkah Naskah AI akan menyusun ulang secara otomatis. Bila gagal, AI tidak dicoba otomatis lagi sampai pengguna menekan **Coba lagi** (menjaga batas 4 penyusunan per 10 menit).
- Pratinjau tidak pernah menampilkan naskah yang lebih lama dari ayat/dalil terpilih: membuka Pratinjau saat `scriptOutdated` benar diarahkan ke Naskah AI, yang menyusun ulang. Dalil yang tidak dijelaskan uraian (`undiscussedDalil`, mis. dinilai AI tidak berkaitan) diberi peringatan di Pratinjau dengan tombol **Susun ulang dengan AI** dan **Hapus dalil ini**; tanpa tindakan, dalil itu tetap tercantum di akhir khutbah pertama.
- Naskah dipecah per bagian (`khutbahSegments`): pembuka, ayat & penjelasan, tiap dalil & penjelasannya, dan penutup. Kalimat pengantar yang berakhir titik dua ikut bagian dalil sesudahnya. **Hapus bagian** (`removeDalilSegment`) membuang dalil beserta penjelasannya, menomori ulang penanda `[[DALIL:n]]`, dan tidak memicu penyusunan ulang.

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

## Referensi khutbah NU Online

- Sumber: daftar `https://islam.nu.or.id/khutbah` (`server/nu-khutbah.js`, didaftarkan dari `registerNuOnline`). NU Online tidak punya pencarian sisi server, jadi judul dan isi khutbah pertama disalin bertahap ke tabel `nu_khutbah` di file database tersendiri `dev-data/nu-khutbah.db` (atau `NU_KHUTBAH_DB_PATH`). **Bukan** di database state: di server database state adalah database kitab, dan setiap tulisan di sana membuat pemeriksaan kebijakan rujukan AI gagal dengan "Isi kitab berubah". Versi awal yang sempat menyimpan di database state dipindahkan otomatis sekali saat start, lalu tabel lamanya dihapus.
- Sinkron otomatis di proses web: mulai 90 detik setelah start, tiap 5 menit selama masih ada halaman/isi yang belum diambil (3 halaman daftar + 25 artikel per putaran, jeda 1,5 detik), lalu tiap 6 jam untuk khutbah baru. Matikan dengan `NU_KHUTBAH_SYNC=0`. Status admin: `GET /api/admin/nu-khutbah/status`; jalankan satu putaran: `POST /api/admin/nu-khutbah/sync`.
- Isi yang disimpan hanya prosa khutbah pertama: paragraf berhuruf Arab, catatan cetak redaksi, khutbah kedua, dan kredit penulis dibuang.
- Pencarian: `GET /api/khutbah/nu-online?theme=&type=&language=` mencocokkan kata tema (imbuhan sederhana dibuang) dengan judul dan isi; kata yang jarang diberi bobot lebih besar (mis. "amanah" di atas "menjaga"), lalu jenis dan bahasa yang sama diutamakan. Halaman hanya menampilkan judul, tanggal, cuplikan pendek, dan tautan ke NU Online. Setiap hasil punya tombol **Jadikan referensi**, **Buka khutbah ini** (membuka naskah lengkap sebagai kitab virtual `bookId` di reader pustaka; langkah Buat Khutbah diingat sehingga **Kembali** dari reader kembali ke langkah yang sama), dan **Baca di NU Online**. Batas 30 pencarian per menit per IP.
- Penyusunan AI: pengguna boleh memilih satu khutbah sebagai referensi. Server (proses AI) membaca isinya dari `dev-data/nu-khutbah.db` secara read-only (URL harus resmi nu.or.id dan sudah tersimpan) dan mengirimnya sebagai bahan gagasan. AI diminta tidak menyalin kalimat dan tidak memakai ayat/hadis/kisah/pendapat ulama dari referensi; pemeriksa kedua menolak naskah yang melanggar. Naskah memuat bagian **Rujukan** berisi judul dan tautan NU Online.

### Halaman Khutbah NU Online dan import manual

- Halaman publik `#/khutbah-nu-online` (menu cepat beranda setelah Buat Khutbah, dan menu Lainnya → Khutbah NU Online, `src/components/NuKhutbahList.tsx`): semua khutbah tersimpan, terbaru dulu, 20 per halaman; cari kata di judul/isi (semua kata harus ada), filter jenis dan bahasa. Hanya judul, tanggal, penulis, dan cuplikan pembuka ≤ 240 huruf; judul dan tombol **Baca di NU Online** menuju naskah aslinya. API: `GET /api/khutbah/nu-online/list?q=&kind=&language=&page=` (60 permintaan/menit/IP).
- **Reader**: judul atau **Baca lengkap** membuka khutbah di **reader kitab yang sudah ada** (`ReaderModal`, `#/read/<id>/1`). Khutbah dilayani sebagai kitab virtual (`registerNuKhutbahBook` di `server/nu-khutbah.js`): id = `NU_BOOK_BASE` (1.800.000.000) + `book_no` (nomor tetap per khutbah), satu halaman berisi Pengantar / Khutbah I / Khutbah II, daftar isi per bagian. Rute reader (`/api/book/:id…`, `/api/toc`, `/api/download/:id` dan `/pdf`, `/api/book/:id/search`, `/api/matn_sharh`) untuk id itu dijawab dari `nu-khutbah.db`; id kitab biasa diteruskan ke rute perpustakaan, jadi database kitab tidak berubah. Tautan sumber NU Online (penulis, tanggal) ada di awal dan akhir halaman reader, di file Word (hyperlink di bawah judul dan di akhir), dan di halaman PDF (dialog cetak). Reader kini punya tombol **Salin** (teks halaman; untuk kitab biasa ditambah judul, jilid, halaman, dan tautannya). Naskah utuh disimpan di kolom `paragraphs` saat sinkronisasi/import; khutbah lama diambil dari NU Online saat pertama dibuka lalu disimpan (20 pengambilan baru per menit per IP).
- Admin → Transfer → **Import Khutbah NU Online** (`src/components/NuKhutbahImport.tsx`):
  - **Tarik cepat**: `POST /api/admin/nu-khutbah/fast/start` (`{retryFailed}` untuk mencoba lagi yang gagal 3 kali) menjalankan putaran sinkronisasi berturut-turut (10 halaman daftar dan 40 isi per putaran, jeda `NU_KHUTBAH_FAST_DELAY_MS`, bawaan 500 ms) di server sampai semua selesai, tidak ada kemajuan, atau `POST …/fast/stop`. Kemajuan ada di `GET /api/admin/nu-khutbah/status` (`job`). Selama berjalan, sinkronisasi latar 5 menit dilewati.
  - **Import dari tautan**: `POST /api/admin/nu-khutbah/import` `{urls}` (≤ 30) langsung mengambil dan menimpa khutbah itu; hanya tautan `nu.or.id/khutbah/<slug>` (dinormalkan ke islam.nu.or.id).
  - Daftar tersimpan dengan status (isi lengkap / belum / gagal) dan tombol ambil ulang: `GET /api/admin/nu-khutbah/list?status=ready|pending|failed`.

### Ayat dan hadis dari referensi NU Online

- Bila pengguna tidak memilih ayat atau hadis, langkah Naskah AI mengambilnya dari khutbah NU Online yang dipilih (bila tidak ada referensi dan ayat juga kosong: khutbah NU Online teratas untuk tema). Hanya bagian yang kosong yang diisi, satu kali per referensi dan versi pencocokan (`autoFilledFrom` = `url#v3`; draf yang dicoba pencocokan lama dicoba ulang sekali, jadi hadis yang dihapus dari hasil v2 diganti hasil pencocokan baru), jadi dalil yang sudah dihapus tidak kembali.
- `GET /api/khutbah/nu-online/dalil?url=` (`server/nu-khutbah-dalil.js`): membuka artikel, mengambil kutipan Arab khutbah pertama (sesudah pembukaan, sebelum *barakallah*), lalu:
  - **Ayat**: dicocokkan dengan `quran_ayah` memakai kerangka huruf (harakat dan huruf panjang diabaikan); ayat utuh, atau potongan yang 5 kata awalnya sama dan ≥ 85% katanya ada berurutan di satu ayat (kutipan NU Online sering melompati kata, mis. QS 9:36 tanpa ذلك الدين القيم); maksimal 5 ayat berurutan. Potongan yang sama di beberapa ayat (mis. QS 4:48 dan 4:116) tetap dianggap ayat, diambil yang pertama di mushaf, dan tidak pernah dicari sebagai hadis; sebelumnya kutipan seperti ini tertangkap sebagai judul bab Shahih Bukhari yang mengutip ayat tersebut. Uji 12 khutbah terbaru: 16/17 kutipan ayat cocok. Teks yang dipakai adalah teks database.
  - **Hadis**: pencarian frasa di indeks Kutub Hadis (Bukhari/Muslim, lalu Kutub Tis'ah, lalu semua kitab); judul bab (باب …) tidak pernah dipakai sebagai hadis dan hanya kitab yang lolos kebijakan rujukan AI. Teks yang diambil adalah hadis utuh (`matanSpan`): bagian halaman yang memuat ≥ 80% kata kutipan, diperluas ke tanda kutip pembuka «…» dan ke akhir hadis, tanpa sanad dan tanpa hadis berikutnya. Hadis yang terpotong di akhir halaman (berlanjut ke halaman berikutnya) tidak dipakai; edisi atau kitab lain dicoba. Sebelumnya yang diambil adalah potongan 600 huruf yang bisa berhenti di tengah kalimat, dan pemeriksa AI menolak naskahnya ("belum lolos pemeriksaan"). Maksimal 4 hadis.
  - **Perkataan ulama/sahabat** (bukan ayat, tidak ada di Kutub Hadis): dicari di seluruh kitab lewat indeks teks penuh `pages_fts` (frasa 4 kata yang ejaannya stabil, tanpa alif/hamzah/alif maqshurah). Yang dipakai adalah rentang literal halaman yang sejajar dengan kutipan (`quoteSpan`), mis. atsar Hasan al-Bashri dari *Lathaif al-Ma'arif* juz 1 hlm. 36. Kitab harus lolos kebijakan rujukan AI dan ≥ 80% kata kutipan cocok.
  - Kutipan yang tidak ditemukan di database (mis. kitab yang tidak ada di perpustakaan) tidak dipakai. Hasil disimpan di memori 6 jam per URL; batas 10 permintaan baru per menit per IP.

## Jenis, ekspor, dan penyimpanan

- Idul Fitri dan Adha: rukun sama dengan Jumat, ditambah takbir 9 kali (khutbah pertama) dan 7 kali (kedua).
- Nikah: satu khutbah tanpa label rukun; QS 3:102, 4:1, 33:70–71 dimuat dari database. **Teks Arab dan susunannya perlu diperiksa.**
- Word: `POST /api/khutbah/export/docx` (`server/khutbah-library.js`). PDF memakai dialog cetak browser.
- Simpan per akun: `/api/khutbah/saved`, tabel `khutbah_drafts` di database state, maksimal 50 per akun, ikut terhapus bila akun dihapus.

## Uji

`node --test server/khutbah.test.js server/khutbah-dalil.test.js server/khutbah-compose.test.js server/khutbah-library.test.js server/nu-khutbah.test.js server/nu-khutbah-dalil.test.js`
