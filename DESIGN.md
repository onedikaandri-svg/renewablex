# DESIGN.md: RenewableX Warm Minimalist UI System

Dokumen ini adalah acuan tunggal (*single source of truth*) antarmuka pengguna untuk seluruh 10 langkah alur kerja RenewableX (`1 Proyek` sampai `10 Ekspor`).

> **Catatan Stack Styling:** `apps/web/` menggunakan CSS custom properties di `apps/web/app/globals.css` dengan tema `@media (prefers-color-scheme: dark)`, `:root[data-theme="light"]`, dan `:root[data-theme="dark"]`. Tailwind CSS tidak terpasang di proyek; kelas Tailwind yang tercantum di dokumen ini berfungsi sebagai padanan baca (*reference shorthand*). Dilarang memasang Tailwind atau pustaka/skrip CDN baru tanpa PR dependensi terpisah.

---

## 1. Identitas, Filosofi, dan Model 3 Lapis

- **Identitas produk:** RenewableX adalah alat desain dan analisis sistem energi hybrid (PV, BESS atau baterai, Biomass, Diesel, Grid, dan EMS atau pengatur operasi sistem). Fungsi awalnya, screening kelayakan PV, tetap ada sebagai mode cepat.
- **Wordmark:** Teks `"RenewableX"` sampai logo resmi dan gambar final dikonfirmasi oleh pemilik proyek. Sebelum itu, gunakan placeholder berlabel.
- **Acuan historis:** [docs/reference/kiyo.html](docs/reference/kiyo.html) adalah prototipe awal yang posisinya telah digantikan oleh sistem Warm Minimalist pada dokumen ini.
- **Dial desain:** `ENERGY 1 / RHYTHM 2 / MOTION 1` (tenang, pemisahan garis tipis, animasi minimal hanya untuk umpan balik hover, tekan, dan transisi fokus).

### 1.1 Lima Aturan Emas
1. **Results-First & Full-Width Default:** Hasil (KPI dan grafik utama) tampil penuh dan terpusat saat halaman dibuka agar langsung terbaca di atas lipatan (*above the fold*).
2. **Hidden-by-Default Parameters:** Panel input disembunyikan secara default dan dibuka lewat slide-over drawer dari sisi kiri.
3. **Zero Header Bloat:** Hilangkan header berlapis, bar kolaborasi terpisah, dan subjudul deskripsi dua baris di bawah judul halaman.
4. **Warna Tenang untuk UI, Warna Cerah Hanya untuk Data dan Status:** Kontrol aktif menggunakan hitam arang hangat (`#1C1917` di mode terang) atau krem terang (`#F5F3EF` di mode gelap). Warna cerah dikhususkan bagi kurva grafik dan indikator status kecil.
5. **Icon-First Status:** Status ringkas (`Layak`, `Belum disimpan`) ditampilkan sebagai ikon/dot minimalis dengan tooltip aksesibel, bukan teks berulang yang memenuhi header.

### 1.2 Model Pengungkapan 3 Lapis (*Progressive Disclosure*)
1. **Lapis 1 (Visual):** Halaman dibuka hanya menampilkan ringkasan, KPI, grafik utama, kanvas, atau status job.
2. **Lapis 2 (Edit):** Tombol `Parameter` membuka drawer kiri berisi parameter utama yang paling sering diubah.
3. **Lapis 3 (Lanjutan):** Di dalam drawer, parameter lanjutan dikelompokkan dalam akordeon tertutup yang menampilkan ringkasan nilai aktif di sisi kanan.

---

## 2. Token Warna, Radius, dan Bayangan

### 2.1 Token Semantik (Mode Terang & Mode Gelap Hangat)
Semua pasangan warna di bawah telah diverifikasi lolos rasio kontras WCAG AA (`>= 4,5:1` untuk teks dan status, `>= 3,0:1` untuk batas input/kontrol).

| Token Semantik | Variabel CSS (`globals.css`) | Mode Terang | Mode Gelap Hangat | Pemakaian |
|---|---|---|---|---|
| Canvas | `--bg` | `#F7F6F2` | `#1A1816` | Latar belakang utama halaman |
| Surface | `--surface` | `#FFFFFF` | `#24211E` | Latar kartu utama, drawer, dan popover |
| Track / Surface Subtle | `--surface-subtle` | `#EFECE6` | `#2E2A26` | Track stepper, latar tombol toggle nonaktif, sorot baris |
| Hairline Border | `--border` | `#E8E5DE` | `#3A3531` | Pemisah dekoratif 1px antar sel KPI, kartu, dan header (bukan batas input) |
| Field Border | `--field` / `--field-border` | `#8C857D` | `#78716C` | Batas input, select, dan tombol sekunder (`>= 3:1` terhadap `--surface`) |
| Primary Ink | `--text`, `--navytext`, `--ink-strong` | `#1C1917` | `#F5F3EF` | Judul halaman, teks isi, nilai KPI |
| Muted Ink | `--muted` | `#57534E` | `#A8A29E` | Label KPI, satuan, petunjuk pudar, langkah nonaktif di stepper |
| Active Control | `--btn`, `--brand` | `#1C1917` | `#F5F3EF` | Pil stepper aktif, tombol `Simpan`, tombol `Terapkan Perubahan`, toggle aktif |
| Active Control Text | `--btntext` | `#FFFFFF` | `#1C1917` | Teks di atas `--btn` (dibalik pada mode gelap agar tetap kontras) |
| Active Hover | `--btnhover` | `#292524` | `#E7E5E4` | Keadaan hover tombol aksi utama |
| Focus Ring / Accent | `--accent` | `#1C1917` | `#F5F3EF` | Outline fokus keyboard (`2px solid`, `outline-offset: 2px`) |
| Positive Status | `--success` / `--successbg` | `#15803D` / `#F0FDF4` | `#4ADE80` / `#052E16` | Ikon layak, indikator koneksi sehat, aliran positif |
| Negative Status | `--errtext` / `--errbg` | `#B42318` / `#FEF2F2` | `#FFB4A3` / `#3A1A14` | Status tidak layak, pesan galat, unmet load |
| Warning Status | `--warntext` / `--warnbg` | `#92400E` / `#FFFBEB` | `#FDE68A` / `#3A2E12` | Dot perubahan belum disimpan, peringatan marjinal |

> **Catatan Kontras & Larangan Violet:**
> - Warna `#78716C` gagal WCAG AA 4,5:1 untuk teks di atas `#F7F6F2` (4,44:1) dan `#EFECE6` (4,07:1), sehingga `--muted` mode terang wajib memakai `#57534E` (7,05:1 di kanvas, 6,47:1 di track pil).
> - Warna violet `#533AFD` **dilarang** dipakai untuk tombol, tab, stepper, border fokus, atau kontrol UI apa pun; penggunaannya dibatasi khusus untuk seri data PV pada grafik.

### 2.2 Palet Seri Grafik Hybrid
Setiap seri grafik wajib memiliki pembeda non-warna (label teks, legenda, atau pola garis putus-putus) dan kontras garis minimal `3,0:1` terhadap `--surface` di kedua tema.

| Seri Data | Variabel CSS | Mode Terang | Mode Gelap Hangat | Keterangan |
|---|---|---|---|---|
| PV (Surya) | `--series-pv` | `#533AFD` | `#A78BFA` | Satu-satunya tempat aksen violet diizinkan |
| BESS (Baterai) | `--series-bess` | `#0369A1` | `#38BDF8` | State of charge dan aliran daya baterai |
| Biomass | `--series-biomass` | `#B45309` | `#FBBF24` | Output generator biomassa |
| Diesel Generator | `--series-diesel` | `#475569` | `#94A3B8` | Sumber fosil non-terbarukan |
| Beban (Load) | `--series-load` | `#1C1917` | `#E2E8F0` | Kurva beban utama atau garis putus-putus pembanding |
| Grid / Ekspor | `--series-grid` | `#15803D` | `#4ADE80` | Impor/ekspor jaringan dan metrik positif |
| Unmet / Curtailment | `--series-unmet` | `#B42318` | `#F87171` | Beban tidak terlayani atau curtailment |
| Pita Zona WBP | `--series-wbp-band` | `#FDE7C4` | `#4A3A1F` | Area sorot jam `18:00-22:00`; wajib disertai label teks (`WBP 18:00-22:00`) |

### 2.3 Radius dan Bayangan
- **Kartu utama & drawer:** `16px` (`--radius-lg`, padanan `rounded-2xl`).
- **Input, dropdown, dan sel internal:** `12px` (`--radius-control`, padanan `rounded-xl`).
- **Navigasi, stepper, toggle, tombol aksi, badge:** `9999px` (`--radius-full`, padanan `rounded-full`).
- **Bayangan:** Opsional sangat halus pada kartu atau drawer (`0 1px 2px rgba(28, 25, 23, 0.04)`). Dilarang memakai bayangan tebal atau *drop shadow* besar.

---

## 3. Tipografi

- **Keluarga huruf:** `"DM Sans"`, dengan fallback sistem `-apple-system, BlinkMacSystemFont, system-ui, sans-serif`. Dilarang mereferensikan `"Sohne Var"`.
- **Skala ukuran dan bobot:**
  - Judul halaman (`h1`): `20px` (`1.25rem`), bobot `600`, `letter-spacing: -0.01em` (padanan `text-xl font-semibold tracking-tight`).
  - Judul kartu & bagian (`h2`, `h3`): `16px` (`1rem`), bobot `600`.
  - Teks isi dan label form: `14px` sampai `15px` (`0.875rem` sampai `0.9375rem`).
  - Label KPI & metadata sekunder: `13px`, warna `--muted`.
  - Nilai KPI utama: `24px` (`1.5rem`), bobot `600`, warna `--navytext`.
  - Ukuran teks minimum mutlak: `12px` (`0.75rem`), termasuk label sumbu SVG/grafik.
- **Angka sejajar:** Wajib menerapkan `font-variant-numeric: tabular-nums` (padanan `tabular-nums`) pada seluruh angka KPI, input numerik, tabel, sumbu grafik, dan tooltip.

---

## 4. Arsitektur Layout Standar (10 Langkah)

### 4.1 A. Ultra-Slim Top Navigation Bar
- Tinggi `48px` (`h-12`), posisi `sticky top-0`, latar `--bg`, garis bawah `1px solid var(--border)`.
- **Kiri:** Wordmark `RenewableX` + pil status koneksi minimalis (`Connected` dengan dot `--success`).
- **Tengah:** **Pill-in-Pill Stepper** dalam wadah `--surface-subtle` (`rounded-full p-1`) berisi langkah `1 Proyek` sampai `10 Ekspor`. Langkah aktif memakai `--btn` dengan teks `--btntext` dan `aria-current="step"`.
- **Kanan:** Toggle tema pil (`Light` / `Dark`) + tombol ikon profil. Menu dropdown profil menampung pengaturan global: mata uang (`IDR` / `USD`), bahasa (`EN` / `ID` / `JA`), dan manajemen akun.

### 4.2 B. Compact Single-Row Page Header
- Jarak dari top bar ringkas (`pt-4 mb-4`, 16px atas dan bawah), satu baris pada desktop.
- **Kiri:**
  - Judul halaman ringkas (`h1`, contoh: `Profil Beban`), tanpa kalimat deskripsi di bawahnya.
  - Tombol toggle pil `Parameter` (latar `--surface` dan batas `--field` saat tertutup; latar `--btn` dan teks `--btntext` saat terbuka) + petunjuk pudar di sampingnya (`Klik untuk atur input`, warna `--muted`).
  - Tombol ikon info (`i`) untuk membuka popover metadata proyek (`Nama · Status · Revisi`) serta tautan aksi kolaborasi (`Share`, `Review`, `Riwayat`).
- **Kanan:**
  - Indikator status berbasis ikon saja (centang hijau untuk status layak/valid, dot amber untuk perubahan belum disimpan).
  - Tombol aksi pil `Simpan` (latar `--btn`, teks `--btntext`, tanpa ikon `+`).

### 4.3 C. Main Workspace (`max-width: 1280px` / `max-w-7xl mx-auto`)
1. **Unified KPI Card:** 4 metrik utama dalam 1 kartu horizontal (`grid-cols-2 md:grid-cols-4` dengan pemisah vertikal `--border`).
2. **Primary Visualization Card:** Grafik utama tampil utuh di atas lipatan dengan toggle satuan ringkas (`kW` / `MWh`) di kanan atas dan legenda 1 baris di atas plot.
3. **Secondary Details (Accordion):** Rincian pelengkap (tabel bulanan, matriks 8.760 jam, catatan teknis) tertutup secara default di bagian bawah halaman.

### 4.4 D. Pemetaan Lapis 1 di Seluruh 10 Langkah

| Langkah | Judul Step | Isi Lapis 1 (Tampil Pertama Kali di Ruang Kerja) |
|---|---|---|
| 1 | `Proyek` | Kartu ringkasan proyek (nama, lokasi, kapasitas target, status proyek) |
| 2 | `Lokasi & Cuaca` | Peta lokasi, KPI iradiasi & suhu, serta grafik bulanan |
| 3 | `Profil Beban` *(Pilot)* | Unified KPI Card (4 metrik) + grafik profil beban harian rata-rata 24 jam + akordeon detail bulanan tertutup |
| 4 | `Desain Sistem` | Kanvas skema SLD mode tampil saja; klik komponen membuka drawer parameter komponen tersebut |
| 5 | `EMS` | Diagram strategi aktif dan ringkasan aturan operasi; klik aturan/strategi membuka drawer editor |
| 6 | `Ekonomi` | KPI pratinjau (CAPEX, tarif PLN, tingkat diskonto) + grafik arus kas bila simulasi sudah dihitung |
| 7 | `Jalankan` | Kartu status antrean job simulasi (termasuk cold start yang jujur) dan tombol `Jalankan Simulasi` |
| 8 | `Hasil` | Unified KPI Card hasil simulasi + grafik energi/dispatch utama; filter dan skenario di drawer |
| 9 | `Bandingkan` | Kartu KPI komparatif + grafik perbandingan skenario; pemilihan skenario pembanding di drawer |
| 10 | `Ekspor` | Pratinjau ringkasan laporan + tombol ekspor (`PDF`, `Excel .xlsx`, `CSV`, `JSON`); opsi bab laporan di drawer |

---

## 5. Spesifikasi Komponen & Pola Interaksi

### 5.1 Top Bar & Stepper
- **Anatomi:** `<header>` penuh selebar viewport, isi terpusat `max-w-7xl` atau `px-4`, `display: flex; align-items: center; justify-content: space-between; gap: 12px`.
- **Stepper:** `<nav aria-label="Langkah desain">`, daftar item berurutan `1` sampai `10` dalam track `--surface-subtle` (`padding: 4px`, `border-radius: 9999px`). Item aktif memiliki kontras `>= 4,5:1` (`--btn` / `--btntext`).

### 5.2 Page Header & Ikon Status
- **Ikon Status:** Dilarang menaruh teks panjang berulang di header. Gunakan ikon status (`CheckCircle` hijau `--success`, dot perubahan `--warntext`).
- **Aksesibilitas Ikon Status:** Setiap ikon status wajib memiliki `aria-label` atau `<span class="sr-only">` yang deskriptif, serta tooltip yang muncul saat hover, fokus keyboard (`:focus-visible`), maupun ketuk pada perangkat sentuh.

### 5.3 Unified KPI Card
- **Anatomi:** Kontainer tunggal `background: var(--surface)`, `border: 1px solid var(--border)`, `border-radius: 16px` (`rounded-2xl`).
- **Grid:** `grid-template-columns: repeat(4, minmax(0, 1fr))` di `>= 768px`, `repeat(2, minmax(0, 1fr))` di `< 768px`. Antar sel dipisahkan garis `1px solid var(--border)`.
- **Isi per sel (maksimal 3 baris):** Label atas (`13px`, `--muted`), nilai utama (`24px`, bobot `600`, `tabular-nums`, `--navytext`), dan sub-angka pembanding opsional (`12px`, `--muted`).

### 5.4 Primary Chart Card
- **Anatomi:** Kartu `--surface`, `border: 1px solid var(--border)`, `border-radius: 16px`, padding `20px` (`p-5`).
- **Header kartu:** Judul grafik di kiri (`16px`, bobot `600`) dan toggle satuan (`kW` / `MWh` atau sejenisnya) di kanan.
- **Legenda:** 1 baris di bawah header kartu sebelum kanvas SVG/grafik, menggunakan marker titik warna seri + nama seri + satuan.
- **Tiga keadaan wajib:** Setiap kartu grafik, tabel, dan status simulasi wajib mengimplementasikan tampilan keadaan kosong (*empty state* beserta aksi pemicunya), keadaan memuat (*loading skeleton*), dan keadaan galat (*error state* dengan pesan terstruktur yang jelas).

### 5.5 Collapsible Accordion (Workspace & Drawer)
- **Anatomi:** Tombol pemicu `<button type="button" aria-expanded={open} aria-controls={panelId}>` memenuhi lebar kontainer.
- **Isi header akordeon:** Ikon panah putar + judul di kiri; ringkasan nilai aktif atau jumlah item (contoh: `12.937 kW`, `Otomatis`, `Tampilkan 12 bulan`) di kanan dengan warna `--muted` dan `tabular-nums`.
- **Keadaan default:** Detail sekunder di ruang kerja **selalu tertutup**. Di dalam drawer, maksimal 1 bagian paling sering diubah terbuka secara default; bagian lanjutan tertutup.

### 5.6 Slide-Over Parameter Drawer (Sisi Kiri)
- **Dimensi & Posisi:** Lebar `340px` (`w-[340px]`), `top: 48px` (dimulai tepat di bawah top bar), `bottom: 0`, `left: 0`, latar `--surface`, batas kanan `1px solid var(--border)`.
- **Perilaku Responsif Adaptif:**
  - **Desktop lebar (`>= 1280px`):** Drawer bersifat *push layout* (mendorong kontainer ruang kerja ke kanan tanpa backdrop) agar kanvas dan grafik tetap terbaca utuh tanpa tertutup panel.
  - **Layar menengah dan kecil (`< 1280px`):** Drawer tampil sebagai *modal overlay* dengan backdrop tipis (`rgba(28, 25, 23, 0.10)` pada mode terang, `rgba(0, 0, 0, 0.50)` pada mode gelap), `role="dialog"`, `aria-modal="true"`, serta *focus trap* aktif.
- **Struktur internal:**
  - **Header drawer:** Judul `Parameter Input` dan tombol tutup (`X`) dengan `aria-label="Tutup panel parameter"`.
  - **Badan drawer:** Area scroll vertikal berisi kelompok input dalam akordeon (Lapis 2 terbuka, Lapis 3 tertutup).
  - **Footer drawer:** Tetap menempel di bawah (*sticky bottom*) berisi tombol penuh `Terapkan Perubahan` (`--btn` / `--btntext`, `rounded-full`).
- **Siklus perubahan & perhitungan:** Perubahan input di dalam drawer berstatus draf lokal sampai tombol `Terapkan Perubahan` ditekan. Tombol `Esc` atau tombol tutup membatalkan/menutup drawer dan mengembalikan fokus ke tombol `Parameter`. Seluruh perhitungan ulang dieksekusi oleh backend FastAPI, tidak pernah dihitung di browser.

### 5.7 Ikon Sumber Nilai Parameter (*Provenance Icon*)
- Setiap input parameter di dalam drawer (dan angka asumsi kunci) wajib menampilkan ikon kecil penanda asal nilai di sebelah labelnya:
  1. **Input Pengguna:** nilai diubah langsung oleh pengguna.
  2. **Default Sistem:** nilai bawaan terkurasi yang terdokumentasi di `docs/assumptions.md`.
  3. **Sumber Eksternal:** data terambil dari API/dataset eksternal (misalnya NASA POWER / PVGIS).
- Ikon ini wajib memiliki `aria-label` dan tooltip yang aktif saat hover, fokus keyboard, dan ketuk.

### 5.8 Tombol, Input, Dropdown, dan Toggle Segmented
- **Tombol Utama:** Latar `--btn`, teks `--btntext`, hover `--btnhover`, `border-radius: 9999px`, tinggi minimal `32px` di desktop dan `44px` di layar sentuh (`< 768px`). Label tombol wajib menyebut aksi spesifik (misalnya `Simpan`, `Terapkan Perubahan`, `Jalankan Simulasi`), dilarang memakai kata generik seperti `Mulai` atau `Proses`.
- **Tombol Sekunder:** Latar `--surface`, teks `--text`, border `1px solid var(--field)`, `border-radius: 9999px`.
- **Input & Dropdown:** Latar `--surface`, teks `--text`, border `1px solid var(--field)` (`>= 3:1`), `border-radius: 12px` (`rounded-xl`), angka memakai `tabular-nums`.
- **Toggle Segmented:** Track `--surface-subtle` (`rounded-full`, `padding: 3px`), tombol aktif memakai `--btn` / `--btntext` dengan atribut `aria-pressed`.

---

## 6. Responsif & Target Sentuh

- **Prioritas viewport:** Desktop (`>= 1280px`) adalah target utama pengalaman *push drawer* dan stepper penuh.
- **Menengah (`1024px-1279px`):** Stepper penuh tetap tampil bila muat (atau horizontal scroll rapi di dalam track); drawer parameter beralih menjadi modal overlay.
- **Sempit / Mobile (`< 768px`, diuji mulai `360px`):**
  - Stepper 10 langkah diringkas menjadi pemilih kompak (`3/10 Profil Beban` dengan dropdown pilih langkah).
  - Kartu KPI gabungan menjadi 2 kolom (`grid-cols-2`).
  - Target sentuh seluruh kontrol interaktif wajib minimal `44px` pada `< 768px` (desktop boleh `32px-36px`).
  - Dilarang memunculkan gulir mendatar tingkat halaman (*horizontal page overflow*) mulai lebar `360px`.

---

## 7. Aturan Kebersihan Kode, Aksesibilitas, dan Data

- **Rumus hanya di backend:** Frontend tidak boleh menghitung ulang rumus energi, SLD, emisi, atau keuangan (NPV, IRR, LCOE, payback, neraca daya). Frontend hanya memformat angka lokal, memilih satuan tampilan, dan melakukan decimation titik grafik.
- **Data jujur:** Dilarang menyalin angka tanpa sumber. Setiap angka asumsi wajib bersumber di `docs/assumptions.md`. Penanda `[REAL DATA]` hanya boleh muncul di dokumentasi atau komentar kode, **dilarang** ditampilkan di teks UI.
- **Aksesibilitas keyboard:** Dilarang memakai `focus:outline-none` tanpa pengganti yang setara. Pertahankan `:focus-visible` (`2px solid var(--accent)`, `outline-offset: 2px`), urutan Tab logis, dan nama aksesibel pada semua kontrol serta grafik penting.
- **Notifikasi & dialog:** Gunakan banner validasi terstruktur dan toast non-blokir; dilarang memakai `alert()`, `confirm()`, atau `prompt()` bawaan browser.
- **Tanpa em dash atau en dash:** Dilarang menggunakan em dash atau en dash di teks UI, judul, label, dokumen, maupun kode. Rentang waktu atau jarak wajib menggunakan tanda hubung biasa (contoh: `18:00-22:00`, `Senin-Jumat`).
- **Tanpa skrip CDN:** Seluruh CSS dan pustaka grafik harus terpasang lewat `package.json`.

---

## 8. Do's & Don'ts

| Do (Lakukan) | Don't (Jangan Lakukan) |
|---|---|
| Langsung tampilkan KPI dan grafik utama di atas lipatan pada Lapis 1. | Menampilkan form parameter panjang terbuka secara default saat halaman dibuka. |
| Gunakan `#1C1917` (terang) / `#F5F3EF` (gelap) untuk kontrol aktif, dan simpan warna cerah untuk seri grafik serta ikon status. | Memakai aksen violet `#533AFD` pada tombol, tab aktif, stepper, atau border fokus. |
| Pertahankan header halaman satu baris tanpa kalimat deskripsi panjang. | Menumpuk header berlapis, bar kolaborasi terpisah, atau subjudul 2 baris di bawah judul. |
| Pakai `--muted` `#57534E` (terang) / `#A8A29E` (gelap) dan `--field` untuk batas input agar lolos WCAG AA. | Memakai `#78716C` untuk teks pudar di mode terang atau `#E8E5DE` sebagai batas input. |
| Pakai ikon status + `aria-label` + tooltip yang bekerja pada hover, fokus keyboard, dan ketuk. | Mengulang teks status panjang di header atau membuat tooltip yang hanya muncul saat hover mouse. |
| Pakai drawer *push layout* pada `>= 1280px` dan modal overlay pada `< 1280px`. | Membiarkan drawer menutupi grafik pada layar desktop lebar. |
| Gunakan CSS custom properties yang ada di `globals.css`. | Menambah Tailwind CSS atau CDN baru tanpa PR dependensi terpisah. |
| Pakai tanda hubung biasa untuk rentang (`18:00-22:00`, `Senin-Jumat`). | Menulis em dash atau en dash di teks antarmuka, dokumentasi, maupun komentar. |

---

## 9. Checklist Migrasi Bertahap

Setiap tahap implementasi dikerjakan dalam brief/PR terpisah setelah dokumen desain ini disetujui.

### 9.1 Pilot Tahap Pertama: Step 3 (`Profil Beban`)
1. [ ] Perbarui nilai token warna dan radius di seluruh blok tema (`:root`, `@media (prefers-color-scheme: dark)`, `:root[data-theme="light"]`, `:root[data-theme="dark"]`) di `apps/web/app/globals.css`.
2. [ ] Bangun komponen Top Bar (`48px`) dan Pill-in-Pill Stepper 10 langkah beserta menu dropdown profil (`IDR/USD`, `EN/ID/JA`, toggle tema).
3. [ ] Terapkan Compact Single-Row Page Header (judul `Profil Beban`, tombol pil `Parameter`, popover info `i`, ikon status dengan tooltip aksesibel, tombol `Simpan`).
4. [ ] Ubah kartu metrik Step 3 menjadi Unified KPI Card (4 kolom desktop, 2 kolom mobile) dengan `tabular-nums`.
5. [ ] Tata Primary Chart Card (kurva harian 24 jam, zona `WBP 18:00-22:00` berlabel teks, toggle `kW/MWh`, legenda 1 baris) dan masukkan detail bulanan ke akordeon tertutup default.
6. [ ] Pindahkan seluruh input parameter beban ke Slide-Over Parameter Drawer (kiri, akordeon Lapis 2 & Lapis 3, ikon sumber nilai di tiap parameter, footer `Terapkan Perubahan`).
7. [ ] Verifikasi pilot: `npm test` dan `npm run build` lulus di `apps/web/`, cek kontras WCAG AA di Mode Terang & Gelap, uji keyboard navigasi drawer (`Esc` & fokus), pastikan konsol browser bersih di desktop (`>= 1280px`) dan lebar `360px`.

### 9.2 Urutan Rollout Setelah Pilot Disetujui
1. [ ] Step 8 (`Hasil`)
2. [ ] Step 2 (`Lokasi & Cuaca`)
3. [ ] Step 6 (`Ekonomi`)
4. [ ] Step 1 (`Proyek`)
5. [ ] Step 9 (`Bandingkan`)
6. [ ] Step 10 (`Ekspor`)
7. [ ] Step 4 (`Desain Sistem`)
8. [ ] Step 5 (`EMS`)
9. [ ] Step 7 (`Jalankan`)
