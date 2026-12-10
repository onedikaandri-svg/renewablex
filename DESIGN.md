# DESIGN.md: RenewableX Modern Smooth Engineering UI System

**Versi:** 2.1.0 (Modern Smooth Engineering, Slate + Teal Energi)
**Cakupan:** Acuan tunggal (*single source of truth*) untuk seluruh halaman RenewableX (Proyek, Mode Cepat PV, dan Step 1 sampai 10 Desain Hybrid).

> **Catatan Stack Styling:** `apps/web/` menggunakan CSS custom properties di `apps/web/app/globals.css` dengan tema `@media (prefers-color-scheme: dark)`, `:root[data-theme="light"]`, dan `:root[data-theme="dark"]`. Kelas Tailwind di dokumen ini berfungsi sebagai padanan baca (*reference shorthand*). Dilarang memasang Tailwind CSS atau skrip CDN eksternal baru tanpa PR dependensi terpisah.

---

## 1. Filosofi Desain & Model 3 Lapis

- **Identitas produk:** RenewableX adalah alat desain dan analisis sistem energi hybrid (PV, BESS atau baterai, Biomass, Diesel, Grid, dan EMS atau pengatur operasi sistem). Fungsi awalnya, screening kelayakan PV, tetap ada sebagai Mode Cepat PV.
- **Wordmark:** Teks `"RenewableX"` sampai logo resmi dan gambar final dikonfirmasi oleh pemilik proyek.
- **Dial desain:** `ENERGY 1 / RHYTHM 2 / MOTION 1` (tenang, pemisahan garis tipis presisi, animasi minimal hanya untuk hover, tekan, dan fokus).

### 1.1 Lima Aturan Emas
1. **Results-First & Full-Width Default:** KPI dan visualisasi data utama tampil dominan memenuhi layar (`max-width: 1400px`) saat halaman dibuka.
2. **Hidden-by-Default Parameters (Flexbox Push Layout):** Panel input disembunyikan secara default dan dibuka lewat Flexbox Push Sidebar (`300px`, `shrink-0`) dengan jarak terkunci tepat `24px` (`px-6`) ke konten kanan.
3. **Zero Header Bloat:** Tidak ada judul raksasa, subjudul 2-3 baris, atau bar kolaborasi terpisah.
4. **Geometri Presisi, Netral Slate + Teal Energi:** Tombol, input, select, dan tab memakai sudut presisi `8px` (`rounded-lg`), kartu `12px` (`rounded-xl`). Bentuk kapsul (`rounded-full`) dibatasi khusus untuk badge status kecil (`Layak`, `Connected`, `IDR`).
5. **Icon-First Status:** Status `Layak` dan `Belum disimpan` di header memakai ikon/dot minimalis dengan `aria-label` dan tooltip (aktif saat hover, fokus keyboard, dan ketuk).

### 1.2 Model Pengungkapan 3 Lapis (*Progressive Disclosure*)
1. **Lapis 1 (Visual):** Halaman dibuka hanya menampilkan KPI utama, grafik/peta/kanvas, atau daftar proyek.
2. **Lapis 2 (Edit):** Tombol `Parameter` (di sisi kanan Page Header, sejajar tombol aksi utama) membuka Flexbox Push Sidebar kiri (`300px`) berisi parameter utama yang paling sering diubah.
3. **Lapis 3 (Lanjutan):** Di dalam sidebar, parameter lanjutan dikelompokkan dalam akordeon tertutup yang menampilkan ringkasan nilai aktif di sisi kanan.

---

## 2. Sistem Tipografi (IBM Plex)

Font dimuat melalui `next/font/google`: **`IBM Plex Sans`** (`400`, `500`, `600`) dan **`IBM Plex Mono`** (`400`, `500`).
**Dilarang menggunakan ketebalan `700` (`font-bold`) di seluruh aplikasi.** Ketebalan maksimal adalah `600` (`font-semibold`). Dilarang mereferensikan `"Sohne Var"`.

| Kategori | Font Family | Ukuran | Weight | Tracking / Fitur | Warna (Terang / Gelap) |
|---|---|---|---|---|---|
| **H1 (Judul Halaman)** | `IBM Plex Sans` | `22px` (`1.375rem`) | `600` | `tracking-tight` (`-0.02em`) | `#0F172A` / `#F8FAFC` |
| **H2 (Judul Kartu / Seksi)** | `IBM Plex Sans` | `14px` (`text-sm`) | `600` | `tracking-tight` | `#0F172A` / `#F8FAFC` |
| **H3 (Sub-Judul / Akordeon)** | `IBM Plex Sans` | `13px` (`text-[13px]`) | `500` | `normal` | `#0F172A` / `#F8FAFC` |
| **Angka KPI Utama** | `IBM Plex Sans` | `24px` (`1.5rem`) | `600` | `tabular-nums` | `#0F172A` / `#F8FAFC` |
| **Data Teknis, Sumbu, Koordinat** | `IBM Plex Mono` | `11px` (`text-[11px]`) | `400` | `tabular-nums` | `#475569` / `#94A3B8` |
| **Form Input & Body** | `IBM Plex Sans` | `13px-14px` | `400` | `leading-relaxed` | `#0F172A` / `#F8FAFC` |
| **Label Form & KPI** | `IBM Plex Sans` | `12px` (`text-xs`) | `400` | `normal` | `#475569` / `#94A3B8` |
| **Keterangan / Sub-KPI** | `IBM Plex Sans` | `11px` (`text-[11px]`) | `400` | `normal` | `#475569` / `#94A3B8` (WCAG AA) |
| **Navigasi, Tab & Tombol** | `IBM Plex Sans` | `13px` | `500` aktif / `400` non-aktif | `leading-none` | `--text` / `--btntext` / `--muted` |

Semua angka KPI, tabel, input numerik, sumbu grafik, dan koordinat wajib memakai `font-variant-numeric: tabular-nums`.

---

## 3. Palet Warna (Opsi A: Slate + Teal Energi) & Radius

### 3.1 Token Semantik (Mode Terang & Mode Gelap)
Seluruh pasangan warna telah diverifikasi lolos rasio kontras WCAG AA (`>= 4,5:1` teks dan status, `>= 3,0:1` batas input dan seri grafik).

| Token Semantik | Variabel CSS (`globals.css`) | Mode Terang | Mode Gelap | Pemakaian |
|---|---|---|---|---|
| Canvas | `--bg` | `#F8FAFC` | `#0B1120` | Latar utama halaman |
| Surface | `--surface` | `#FFFFFF` | `#111827` | Latar kartu, push sidebar, top bar, popover |
| Track / Surface Subtle | `--surface-subtle` | `#F1F5F9` | `#1E293B` | Track stepper & Level 2 tabs, toggle non-aktif |
| Hairline Border | `--border` | `#E2E8F0` | `#273549` | Pemisah 1px antar kartu, sel KPI, header, dan sidebar |
| Field Border | `--field` / `--field-border` | `#64748B` | `#64748B` | Batas input, select, dan tombol sekunder (`>= 3:1`) |
| Primary Ink | `--text`, `--navytext`, `--ink-strong` | `#0F172A` | `#F8FAFC` | Judul, teks isi, nilai KPI |
| Secondary Ink | `--muted` | `#475569` | `#94A3B8` | Label KPI, caption, tab non-aktif (`>= 4,5:1` di kanvas & track) |
| Primary Accent & Button | `--accent`, `--btn`, `--brand` | `#0F766E` | `#14B8A6` (`--accent` `#2DD4BF`) | Tombol aksi utama, cincin fokus, sorot merek |
| Active Button Text | `--btntext` | `#FFFFFF` | `#042F2E` | Teks di atas `--btn` |
| Active Hover | `--btnhover` | `#115E59` | `#2DD4BF` | Keadaan hover tombol aksi utama |
| Status Success | `--success` / `--successbg` | `#15803D` / `#ECFDF5` | `#4ADE80` / `#052E16` | Badge `Layak`, indikator `Connected`, arus positif |
| Status Warning | `--warntext` / `--warnbg` | `#92400E` / `#FFFBEB` | `#FDE68A` / `#3A2E12` | Dot belum disimpan, marjinal, perlu hitung ulang |
| Status Error | `--errtext` / `--errbg` | `#B42318` / `#FEF2F2` | `#FFB4A3` / `#3A1A14` | Tidak layak, pesan galat, unmet load |

### 3.2 Palet Seri Grafik Hybrid
| Seri Data | Variabel CSS | Mode Terang | Mode Gelap |
|---|---|---|---|
| PV (Surya) | `--series-pv` | `#0F766E` | `#2DD4BF` |
| BESS (Baterai) | `--series-bess` | `#0369A1` | `#38BDF8` |
| Biomass | `--series-biomass` | `#9A4307` | `#FBBF24` |
| Diesel Generator | `--series-diesel` | `#475569` | `#94A3B8` |
| Beban (Load) | `--series-load` | `#0F172A` | `#F8FAFC` |
| Grid / Ekspor | `--series-grid` | `#166534` | `#4ADE80` |
| Unmet / Curtailment | `--series-unmet` | `#B42318` | `#F87171` |
| Pita Zona WBP | `--series-wbp-band` | `#FEF3C7` | `#422006` |

### 3.3 Border Radius & Spacing
- **Kartu utama & kontainer:** `12px` (`--radius-lg`, padanan `rounded-xl`).
- **Tombol, input, dropdown, & track tab:** `8px` (`--radius-md` / `--radius-control`, padanan `rounded-lg`); item aktif di dalam track memakai `6px` (`--radius-sm`, padanan `rounded-md`).
- **Badge status kecil (`Layak`, `Connected`, `IDR`):** `9999px` (`--radius-full`, padanan `rounded-full`).
- **Spacing:** Top Bar ke Page Header `16px` (`pt-4`), Page Header ke KPI `16px` (`mb-4`), antar kartu `16px` (`gap-4`), tepi layar/sidebar ke konten `24px` (`px-6`).

---

## 4. Arsitektur Flexbox Push Layout (`AppWorkspaceShell`)

Dilarang menggabungkan sidebar `fixed` dengan `mx-auto` pada konten utama. Seluruh halaman kerja memakai **Flexbox Push Layout** melalui komponen bersama `AppWorkspaceShell`:

- **Wrapper:** `min-height: calc(100vh - 52px)`, `display: flex`, `width: 100%`, latar `var(--bg)`.
- **Push Sidebar (`>= 1024px`):** `aside` selebar tetap `300px` (`flex: 0 0 300px`), latar `var(--surface)`, border kanan `1px solid var(--border)`, `display: flex; flex-direction: column` dengan header sticky, isi akordeon scrollable, dan footer tombol aksi utama (`Terapkan Perubahan` / `Hitung Estimasi`).
- **Modal Overlay (`< 1024px`):** Sidebar beralih menjadi modal overlay dengan backdrop redup, `role="dialog"`, *focus trap*, dan penutup tombol `Esc` yang mengembalikan fokus ke tombol pemicu.
- **Konten Utama:**
  - Saat sidebar **terbuka**: `flex: 1; min-width: 0; padding: 16px 24px 32px` (jarak terkunci tepat `24px` dari sidebar, dan `min-width: 0` mencegah label sumbu-X grafik bertumpuk).
  - Saat sidebar **tertutup**: `width: 100%; max-width: 1400px; margin: 0 auto; padding: 16px 24px 32px`.

---

## 5. Standarisasi Komponen Bersama

### 5.1 Top Navigation Bar (`AppHeader.tsx`)
- Tinggi `52px`, `sticky top-0`, latar `var(--surface)`, border bawah `1px solid var(--border)`.
- **Kiri:** Wordmark `RenewableX` + badge status koneksi (`Connected` dengan dot hijau).
- **Tengah (Level 1 Bar, track `rounded-lg` `34px`, item `28px` `rounded-md`):**
  - Di dalam proyek hybrid (`/hybrid/[projectId]/...`): Stepper 10 langkah ringkas (`1 Proyek`, `2 Lokasi`, `3 Profil Beban`, `4 Desain`, `5 EMS`, `6 Ekonomi`, `7 Jalankan`, `8 Hasil`, `9 Bandingkan`, `10 Ekspor`). Pada `< 768px`, ringkas menjadi pemilih dropdown (`3/10 Profil Beban`).
  - Di tingkat proyek/mode (`/`, `/hybrid`, `/hybrid/guide`): Mode switcher (`Mode Cepat PV`, `Desain Hybrid`, `Panduan`).
  - Aktif: latar `var(--surface)`, teks `var(--text)`, bobot `600`, bayangan halus `0 1px 2px rgba(15, 23, 42, 0.08)`.
- **Kanan:** Tombol tema (`Light` / `Dark`, `rounded-lg`) + tombol ikon profil (`rounded-lg`). Dropdown profil menampung mata uang (`IDR` / `USD`), bahasa (`EN` / `ID` / `JA`), dan menu akun.

### 5.2 Compact Single-Row Page Header (`PageHeader.tsx`)
- **Kiri:** `H1` (`22px`, bobot `600`, `-0.02em`) + tombol ikon info `(i)` kecil (`rounded-md`) + slot kiri opsional (misalnya dropdown Workspace pada halaman Proyek).
- **Kanan (rata kanan sejajar, urutan tetap):**
  1. Ikon status (`WarmStatusIcon` / badge `Layak` berbentuk pil).
  2. Tombol sekunder `Parameter` / `Asumsi` (`height: 36px`, `rounded-lg`, latar `var(--surface)`, border `1px solid var(--border)`; saat terbuka latar `var(--surface-subtle)`).
  3. Maksimal **1 tombol aksi utama** (`height: 36px`, `rounded-lg`, latar `var(--btn)`, teks `var(--btntext)`), seperti `Simpan`, `Ekspor`, atau `+ Proyek Baru`.

### 5.3 Level 2 Tabs (`PillTabs.tsx`)
- Track `var(--surface-subtle)`, `rounded-lg`, padding `3px`, item tinggi `30px` `rounded-md`.
- Item aktif: latar `var(--surface)`, teks `var(--text)`, bobot `600`, bayangan halus `0 1px 2px rgba(15, 23, 42, 0.08)`.

### 5.4 Unified KPI Card (`UnifiedKpiCard.tsx`)
- 1 kartu horizontal penuh (`rounded-xl`, `1px solid var(--border)`, `var(--surface)`), grid 4 kolom di desktop (`2` kolom di `< 768px`), dengan pemisah hairline vertikal `1px solid var(--border)` antar sel.
- Isi per sel: label `12px` (`--muted`), nilai `24px` bobot `600` `tabular-nums`, dan sub-keterangan `11px` (`--muted`) atau badge status pil.

### 5.5 Form Inputs, Selects, Buttons, & Provenance
- Tinggi seragam **`36px` (`h-9`)** dan radius **`8px` (`rounded-lg`)** untuk semua `input`, `select`, dan `button` di desktop (`min-height: 44px` di `< 768px`).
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
| Pakai radius `8px` untuk tombol/input/tab dan `12px` untuk kartu; pil khusus badge status. | Membuat semua tombol dan tab navigasi berbentuk kapsul (`rounded-full`). |
| Taruh tombol `Parameter` di sisi kanan Page Header sejajar tombol aksi utama. | Menaruh tombol `Parameter` di kiri menempel pada judul `H1`. |
| Pakai `UnifiedKpiCard` (`24px` semibold) dengan garis pemisah hairline 1px antar sel. | Mengecilkan judul ke `18px` atau angka KPI ke `20px` tanpa hierarki tegas. |
| Pakai Flexbox Push Layout (`300px` + `flex: 1; min-width: 0; px-6`). | Menggabungkan sidebar `fixed` dengan `mx-auto` yang memicu celah kosong. |
| Pastikan grafik memakai `min-width: 0` dan kontainer responsif saat sidebar terbuka. | Membiarkan label sumbu-X grafik bertumpuk saat sidebar `300px` dibuka. |

---

## 7. Checklist Migrasi v2.1.0

### Tahap 1 & 2: Fondasi & Komponen Bersama
- [x] Perbarui `DESIGN.md` ke v2.1.0 (Opsi A: Slate + Teal Energi, geometri `8px/12px`, Push Sidebar `300px`).
- [x] Muat `IBM Plex Sans` & `IBM Plex Mono` di `apps/web/app/layout.tsx`.
- [ ] Terapkan token Opsi A & geometri presisi `8px/12px` di `apps/web/app/globals.css` dan `apps/web/components/hybrid/EChart.tsx`.

### Tahap 3: 3 Halaman Utama (Verifikasi Visual Pertama)
- [x] **Halaman Proyek** (`apps/web/app/hybrid/page.tsx`)
- [x] **Mode Cepat PV** (`apps/web/app/page.tsx`)
- [x] **Step 8 Hasil** (`apps/web/app/hybrid/[projectId]/results/page.tsx`)

### Tahap 4: Rollout Sisa Halaman Hybrid
- [ ] Step 3 (`Profil Beban`), Step 2 (`Lokasi`), Step 6 (`Ekonomi`), Step 4 (`Desain`), Step 5 (`EMS`), Step 7 (`Jalankan`), Step 9 (`Bandingkan`), Step 10 (`Ekspor`).
