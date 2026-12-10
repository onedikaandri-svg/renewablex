# DESIGN.md: RenewableX Warm Minimalist UI System

**Versi:** 2.0.0 (Warm Minimalist, Engineering & Finance Standard)
**Cakupan:** Acuan tunggal (*single source of truth*) untuk seluruh halaman RenewableX (Proyek, Mode Cepat PV, dan Step 1 sampai 10 Desain Hybrid).

> **Catatan Stack Styling:** `apps/web/` menggunakan CSS custom properties di `apps/web/app/globals.css` dengan tema `@media (prefers-color-scheme: dark)`, `:root[data-theme="light"]`, dan `:root[data-theme="dark"]`. Kelas Tailwind di dokumen ini berfungsi sebagai padanan baca (*reference shorthand*). Dilarang memasang Tailwind CSS atau skrip CDN eksternal baru tanpa PR dependensi terpisah.

---

## 1. Filosofi Desain & Model 3 Lapis

- **Identitas produk:** RenewableX adalah alat desain dan analisis sistem energi hybrid (PV, BESS atau baterai, Biomass, Diesel, Grid, dan EMS atau pengatur operasi sistem). Fungsi awalnya, screening kelayakan PV, tetap ada sebagai Mode Cepat PV.
- **Wordmark:** Teks `"RenewableX"` sampai logo resmi dan gambar final dikonfirmasi oleh pemilik proyek.
- **Dial desain:** `ENERGY 1 / RHYTHM 2 / MOTION 1` (tenang, pemisahan garis tipis, animasi minimal hanya untuk hover, tekan, dan fokus).

### 1.1 Lima Aturan Emas
1. **Results-First & Full-Width Default:** KPI dan visualisasi data utama tampil dominan memenuhi layar (`max-width: 1400px`) saat halaman dibuka.
2. **Hidden-by-Default Parameters (Flexbox Push Layout):** Panel input disembunyikan secara default dan dibuka lewat Flexbox Push Sidebar (`272px`, `shrink-0`) dengan jarak terkunci tepat `24px` (`px-6`) ke konten kanan.
3. **Zero Header Bloat:** Tidak ada judul raksasa, subjudul 2-3 baris, atau bar kolaborasi terpisah.
4. **Warna Tenang untuk UI, Warna Cerah Hanya untuk Data:** Kontrol aktif memakai hitam arang (`#1C1917` terang / `#F5F3EF` gelap); warna hijau, amber, biru, dan violet khusus untuk grafik dan indikator status.
5. **Icon-First Status:** Status `Layak` dan `Belum disimpan` di header memakai ikon/dot minimalis dengan `aria-label` dan tooltip (aktif saat hover, fokus keyboard, dan ketuk).

### 1.2 Model Pengungkapan 3 Lapis (*Progressive Disclosure*)
1. **Lapis 1 (Visual):** Halaman dibuka hanya menampilkan KPI utama, grafik/peta/kanvas, atau daftar proyek.
2. **Lapis 2 (Edit):** Tombol `Parameter` (di sisi kanan Page Header, sejajar tombol aksi utama) membuka Flexbox Push Sidebar kiri (`272px`) berisi parameter utama yang paling sering diubah.
3. **Lapis 3 (Lanjutan):** Di dalam sidebar, parameter lanjutan dikelompokkan dalam akordeon tertutup yang menampilkan ringkasan nilai aktif di sisi kanan.

---

## 2. Sistem Tipografi (Wajib: IBM Plex)

Font dimuat melalui `next/font/google`: **`IBM Plex Sans`** (`400`, `500`, `600`) dan **`IBM Plex Mono`** (`400`, `500`).
**Dilarang menggunakan ketebalan `700` (`font-bold`) di seluruh aplikasi.** Ketebalan maksimal adalah `600` (`font-semibold`). Dilarang mereferensikan `"Sohne Var"`.

| Kategori | Font Family | Ukuran | Weight | Tracking / Fitur | Warna (Terang / Gelap) |
|---|---|---|---|---|---|
| **H1 (Judul Halaman)** | `IBM Plex Sans` | `18px` (`text-lg`) | `600` | `tracking-tight` (`-0.02em`) | `#1C1917` / `#F5F3EF` |
| **H2 (Judul Kartu / Seksi)** | `IBM Plex Sans` | `14px` (`text-sm`) | `600` | `tracking-tight` | `#1C1917` / `#F5F3EF` |
| **H3 (Sub-Judul / Akordeon)** | `IBM Plex Sans` | `13px` (`text-[13px]`) | `500` | `normal` | `#1C1917` / `#F5F3EF` |
| **Angka KPI Utama** | `IBM Plex Sans` | `20px` (`text-xl`) | `600` | `tabular-nums` | `#1C1917` / `#F5F3EF` |
| **Data Teknis, Sumbu, Koordinat** | `IBM Plex Mono` | `11px` (`text-[11px]`) | `400` | `tabular-nums` | `#57534E` / `#A8A29E` |
| **Input & Body** | `IBM Plex Sans` | `13px` (`text-[13px]`) | `400` | `leading-relaxed` | `#1C1917` / `#F5F3EF` |
| **Label Form & KPI** | `IBM Plex Sans` | `12px` (`text-xs`) | `400` | `normal` | `#57534E` / `#A8A29E` |
| **Keterangan / Sub-KPI** | `IBM Plex Sans` | `11px` (`text-[11px]`) | `400` | `normal` | `#57534E` / `#A8A29E` (WCAG AA) |
| **Navigasi, Tab, Tombol** | `IBM Plex Sans` | `12px` (`text-xs`) | `500` aktif / `400` non-aktif | `leading-none` | `--text` / `--btntext` / `--muted` |

Semua angka KPI, tabel, input numerik, sumbu grafik, dan koordinat wajib memakai `font-variant-numeric: tabular-nums`.

---

## 3. Palet Warna, Kontras WCAG AA, & Radius

### 3.1 Token Semantik (Mode Terang & Mode Gelap Hangat)
Seluruh pasangan warna telah diverifikasi lolos rasio kontras WCAG AA (`>= 4,5:1` teks dan status, `>= 3,0:1` batas input dan seri grafik).

| Token Semantik | Variabel CSS (`globals.css`) | Mode Terang | Mode Gelap Hangat | Pemakaian |
|---|---|---|---|---|
| Canvas | `--bg` | `#F7F6F2` | `#1A1816` | Latar utama halaman |
| Surface | `--surface` | `#FFFFFF` | `#24211E` | Latar kartu, push sidebar, popover |
| Track / Inactive Pill | `--surface-subtle` | `#EFECE6` | `#2E2A26` | Track stepper & Level 2 pill, toggle non-aktif |
| Hairline Border | `--border` | `#E8E5DE` | `#3A3531` | Pemisah 1px antar kartu, header, dan sidebar |
| Field Border | `--field` / `--field-border` | `#8C857D` | `#78716C` | Batas input, select, dan tombol sekunder (`>= 3:1`) |
| Primary Ink | `--text`, `--navytext`, `--ink-strong` | `#1C1917` | `#F5F3EF` | Judul, teks isi, nilai KPI |
| Secondary / Muted Ink | `--muted` | `#57534E` | `#A8A29E` | Label KPI, caption, tab non-aktif (`>= 4,5:1` di kanvas & track) |
| Primary Charcoal | `--btn`, `--brand` | `#1C1917` | `#F5F3EF` | Pil Level 1 aktif, tombol aksi utama, tombol sidebar footer |
| Active Button Text | `--btntext` | `#FFFFFF` | `#1C1917` | Teks di atas `--btn` |
| Active Hover | `--btnhover` | `#292524` | `#E7E5E4` | Keadaan hover tombol aksi utama |
| Focus Ring | `--accent` | `#1C1917` | `#F5F3EF` | Outline fokus keyboard (`2px solid`, `outline-offset: 2px`) |
| Status Success | `--success` / `--successbg` | `#15803D` / `#F0FDF4` | `#4ADE80` / `#052E16` | Ikon layak, indikator `Connected`, arus positif |
| Status Warning | `--warntext` / `--warnbg` | `#92400E` / `#FFFBEB` | `#FDE68A` / `#3A2E12` | Dot belum disimpan, marjinal, perlu hitung ulang |
| Status Error | `--errtext` / `--errbg` | `#B42318` / `#FEF2F2` | `#FFB4A3` / `#3A1A14` | Tidak layak, pesan galat, unmet load |

### 3.2 Palet Seri Grafik Hybrid
Warna violet `#533AFD` **dilarang** dipakai pada kontrol UI; hanya diizinkan untuk seri data PV.

| Seri Data | Variabel CSS | Mode Terang | Mode Gelap Hangat |
|---|---|---|---|
| PV (Surya) | `--series-pv` | `#533AFD` | `#A78BFA` |
| BESS (Baterai) | `--series-bess` | `#0369A1` | `#38BDF8` |
| Biomass | `--series-biomass` | `#9A4307` | `#FBBF24` |
| Diesel Generator | `--series-diesel` | `#475569` | `#94A3B8` |
| Beban (Load) | `--series-load` | `#1C1917` | `#E2E8F0` |
| Grid / Ekspor | `--series-grid` | `#166534` | `#4ADE80` |
| Unmet / Curtailment | `--series-unmet` | `#B42318` | `#F87171` |
| Pita Zona WBP | `--series-wbp-band` | `#FDE7C4` | `#4A3A1F` |

### 3.3 Border Radius & Spacing
- **Kartu utama & kontainer:** `16px` (`--radius-lg`, padanan `rounded-2xl`).
- **Input & dropdown:** `12px` (`--radius-control`, padanan `rounded-xl`).
- **Tombol, tab, stepper, badge:** `9999px` (`--radius-full`, padanan `rounded-full`).
- **Spacing:** Top Bar ke Page Header `16px` (`pt-4`), Page Header ke KPI `16px` (`mb-4`), antar kartu `16px` (`gap-4`), tepi layar/sidebar ke konten `24px` (`px-6`).

---

## 4. Arsitektur Flexbox Push Layout (`AppWorkspaceShell`)

Dilarang menggabungkan sidebar `fixed` dengan `mx-auto` pada konten utama karena memicu celah kosong meleset saat layar menyempit. Seluruh halaman kerja wajib memakai **Flexbox Push Layout** melalui komponen bersama `AppWorkspaceShell`:

- **Wrapper:** `min-height: calc(100vh - 48px)`, `display: flex`, `width: 100%`, latar `var(--bg)`.
- **Push Sidebar (`>= 1024px`):** `aside` selebar tetap `272px` (`flex: 0 0 272px`), latar `var(--surface)`, border kanan `1px solid var(--border)`, `display: flex; flex-direction: column` dengan header sticky, isi akordeon scrollable, dan footer tombol `Terapkan Perubahan` / `Hitung Estimasi`.
- **Modal Overlay (`< 1024px`):** Sidebar beralih menjadi modal overlay dengan backdrop redup, `role="dialog"`, *focus trap*, dan penutup tombol `Esc` yang mengembalikan fokus ke tombol pemicu.
- **Konten Utama:**
  - Saat sidebar **terbuka**: `flex: 1; min-width: 0; padding: 16px 24px 32px` (jarak terkunci tepat `24px` dari sidebar, dan `min-width: 0` mencegah label sumbu-X grafik bertumpuk).
  - Saat sidebar **tertutup**: `width: 100%; max-width: 1400px; margin: 0 auto; padding: 16px 24px 32px`.

---

## 5. Standarisasi Komponen Bersama

### 5.1 Top Navigation Bar (`AppHeader.tsx`)
- Tinggi `48px` (`h-12`), `sticky top-0`, border bawah `1px solid var(--border)`.
- **Kiri:** Wordmark `RenewableX` + pil status minimalis (`Connected` dengan dot hijau).
- **Tengah (Level 1 Bar, tinggi item `32px` / `h-8`, `rounded-full`):**
  - Di dalam proyek hybrid (`/hybrid/[projectId]/...`): Stepper 10 langkah dengan label ringkas agar lega di laptop (`1 Proyek`, `2 Lokasi`, `3 Profil Beban`, `4 Desain`, `5 EMS`, `6 Ekonomi`, `7 Jalankan`, `8 Hasil`, `9 Bandingkan`, `10 Ekspor`). Pada `< 768px`, ringkas menjadi pemilih dropdown (`3/10 Profil Beban`).
  - Di tingkat proyek/mode (`/`, `/hybrid`, `/hybrid/guide`): Mode switcher (`Mode Cepat PV`, `Desain Hybrid`, `Panduan`).
  - Aktif: latar `var(--btn)`, teks `var(--btntext)`, bobot `500`.
- **Kanan:** Pil tema (`Light` / `Dark`) + tombol ikon profil. Dropdown profil menampung mata uang (`IDR` / `USD`), bahasa (`EN` / `ID` / `JA`), dan menu akun.

### 5.2 Compact Single-Row Page Header (`PageHeader.tsx`)
- Satu baris tunggal tanpa subjudul 2-3 baris.
- **Kiri:** `H1` (`18px`, bobot `600`, `-0.02em`) + tombol ikon info `(i)` kecil (menampung metadata proyek, aksi kolaborasi, atau panduan singkat) + slot kiri opsional (misalnya dropdown Workspace pada halaman Proyek).
- **Kanan (rata kanan sejajar, urutan tetap):**
  1. Ikon status (`WarmStatusIcon` centang hijau / dot amber dengan tooltip hover, fokus, dan ketuk).
  2. Tombol sekunder pil `Parameter` / `Asumsi` (`height: 36px` / `h-9`, `rounded-full`, latar `var(--surface)`, border `1px solid var(--field)`; saat terbuka latar `var(--surface-subtle)` `#EFECE6`).
  3. Maksimal **1 tombol aksi utama** charcoal (`height: 36px` / `h-9`, `rounded-full`, latar `var(--btn)`, teks `var(--btntext)`), seperti `Simpan`, `Ekspor`, atau `+ Proyek Baru`.

### 5.3 Level 2 Pill Tabs (`PillTabs.tsx`)
- Tinggi item `32px` (`h-8`), `rounded-full`, track `var(--surface-subtle)` (`#EFECE6`), padding `2px`.
- Item aktif: latar `var(--surface)` (`#FFFFFF`), teks `var(--text)`, bobot `500`, bayangan halus `0 1px 2px rgba(28, 25, 23, 0.08)`.
- Dipakai untuk sub-tab dasbor (`Ringkasan`, `Dispatch`, `Heatmap`, `Keuangan`, `Audit`) dan tab filter daftar proyek (`Semua`, `Proyek Saya`, `Dibagikan`).

### 5.4 Unified KPI Card (`UnifiedKpiCard.tsx`)
- 1 kartu horizontal penuh (`rounded-2xl`, `1px solid var(--border)`, `var(--surface)`), grid 4 kolom di desktop (`2` kolom di `< 768px`), tanpa garis pemisah vertikal kasar.
- Isi per sel: label `12px` (`--muted`), nilai `20px` bobot `600` `tabular-nums`, dan sub-keterangan `11px` (`--muted`) atau badge status.

### 5.5 Form Inputs, Selects, Buttons, & Provenance
- Tinggi seragam **`36px` (`h-9`)** untuk semua `input`, `select`, dan `button` aksi utama/sekunder di desktop (`min-height: 44px` di `< 768px`).
- Setiap parameter di sidebar menampilkan `ParameterProvenanceIcon` (Input Pengguna, Default Sistem, atau Sumber Eksternal) dengan `aria-label` dan tooltip aksesibel.
- Setiap visualisasi/tabel wajib memiliki keadaan kosong, memuat, dan galat yang jelas.

---

## 6. Aturan Kebersihan Kode, Aksesibilitas, & Anti-Patterns

- **Rumus hanya di backend:** Frontend tidak boleh menghitung ulang rumus energi, SLD, emisi, atau keuangan.
- **Data jujur:** Dilarang menampilkan `[REAL DATA]` di teks UI (hanya boleh di docs/komentar).
- **Tanpa em dash atau en dash:** Dilarang di teks UI, judul, dokumen, maupun kode; rentang memakai tanda hubung biasa (`18:00-22:00`, `Jan-Des`).
- **Aksesibilitas keyboard:** Pertahankan `:focus-visible` (`2px solid var(--accent)`, `outline-offset: 2px`) dan dilarang memakai `alert()` / `confirm()` bawaan browser.

| Do (Lakukan) | Don't (Jangan Lakukan) |
|---|---|
| Pakai `IBM Plex Sans` (400/500/600) dan `IBM Plex Mono` (400/500). | Menggunakan `font-weight: 700` (`font-bold`) di mana pun. |
| Taruh tombol `Parameter` di sisi kanan Page Header sejajar tombol aksi utama. | Menaruh tombol `Parameter` di kiri menempel pada judul `H1`. |
| Pakai Level 2 `PillTabs` (`h-8 rounded-full`) untuk semua sub-tab & filter proyek. | Menggunakan tab kotak (`rounded-md`/`rounded-lg`) pada filter daftar proyek. |
| Tampilkan maksimal 1 tombol charcoal (`#1C1917`) per baris header. | Menaruh 2 atau lebih tombol hitam solid sejajar dalam satu header. |
| Pakai Flexbox Push Layout (`272px` + `flex: 1; min-width: 0; px-6`). | Menggabungkan sidebar `fixed` dengan `mx-auto` yang memicu celah kosong. |
| Pastikan grafik memakai `min-width: 0` dan kontainer responsif saat sidebar terbuka. | Membiarkan label sumbu-X grafik bertumpuk saat sidebar `272px` dibuka. |

---

## 7. Checklist Migrasi v2.0.0

### Tahap 1 & 2: Fondasi & Komponen Bersama
- [x] Perbarui `DESIGN.md` ke v2.0.0 (IBM Plex, Flexbox Push Layout `272px`, standarisasi komponen).
- [ ] Muat `IBM Plex Sans` & `IBM Plex Mono` di `apps/web/app/layout.tsx` dan perbarui token tipografi di `apps/web/app/globals.css`.
- [ ] Perbarui `TopNavBar` (`AppHeader.tsx`) dengan label stepper ringkas (`2 Lokasi`, `4 Desain`) dan tinggi `h-8`.
- [ ] Bangun `AppWorkspaceShell.tsx`, `PageHeader.tsx`, `PillTabs.tsx`, dan `UnifiedKpiCard.tsx`.

### Tahap 3: 3 Halaman Utama (Verifikasi Visual Pertama)
- [ ] **Halaman Proyek** (`apps/web/app/hybrid/page.tsx`)
- [ ] **Mode Cepat PV** (`apps/web/app/page.tsx`)
- [ ] **Step 8 Hasil** (`apps/web/app/hybrid/[projectId]/results/page.tsx`)

### Tahap 4: Rollout Sisa Halaman Hybrid
- [ ] Step 3 (`Profil Beban`), Step 2 (`Lokasi`), Step 6 (`Ekonomi`), Step 4 (`Desain`), Step 5 (`EMS`), Step 7 (`Jalankan`), Step 9 (`Bandingkan`), Step 10 (`Ekspor`).
