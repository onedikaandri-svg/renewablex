# Desain: Laporan PDF Initial Desktop Study (Edisi Klien & Internal Manajemen)

Tanggal: 2026-12-06
Status: Disetujui

## 1. Tujuan & Alasan
Mengubah fitur ekspor PDF di halaman Ekspor (`apps/web/app/hybrid/[projectId]/export/page.tsx` dan `apps/web/components/hybrid/PrintReportPreview.tsx`) dari ringkasan 1 halaman menjadi laporan **Initial Desktop Study** profesional siap cetak A4 dengan dua edisi terpisah:
- **Edisi Klien:** Fokus pada kecocokan solusi teknis, keandalan pasokan, dampak lingkungan (ESG), dan manfaat operasional/tagihan untuk pemilik fasilitas atau calon off-taker, tanpa membuka data keuangan internal pengembang.
- **Edisi Internal Manajemen:** Fokus pada keputusan investasi (Go / No-Go), audit neraca energi, kelistrikan/SLD, finansial penuh, sensitivitas, optimasi sizing, dan jejak audit untuk direksi serta tim engineering/finance.

## 2. Goals, Non-Goals, dan Anti-Goals
- **Goals:**
  - Menyediakan pemilih edisi (**Edisi Klien** vs **Edisi Internal Manajemen**) dengan daftar centang bab (section toggle) yang menyesuaikan edisi aktif.
  - Menyediakan toggle khusus di Edisi Klien: **Sertakan Estimasi Indikatif Total CAPEX** (default: nonaktif).
  - Memasukkan diagram sistem (`SystemSchematicSvg`, `AuditSankeySvg`) dan seluruh grafik hasil simulasi yang relevan dalam tema cetak terang resolusi tinggi.
  - Otomatis menyembunyikan bab, tabel, atau grafik untuk komponen yang tidak aktif (PV, BESS, Biomass, Diesel, SLD, Sweep, Sensitivitas, atau Project Finance).
  - Menghapus label `[REAL DATA]` dari halaman Ekspor dan pratinjau PDF sesuai aturan UI.
- **Non-Goals:**
  - Tidak membuat endpoint generator PDF baru di backend Python dan tidak menambah paket/dependensi baru.
  - Tidak menghitung ulang rumus fisika atau finansial di frontend.
  - Tidak mengubah format ekspor Excel (`.xlsx`), CSV, maupun JSON yang sudah ada.
- **Anti-Goals:**
  - Edisi Klien tidak boleh membocorkan IRR (Project/Equity), NPV, WACC/discount rate, LCOE internal, Payback, Total NPC, DSCR, LLCR, jadwal utang/ekuitas, laporan laba rugi, atau margin pengembang dalam bentuk angka, tabel, maupun grafik.
  - Grafik tidak boleh tampil kosong, terpotong di tepi kanan A4, atau memakai warna teks Mode Gelap saat dicetak.
  - Laporan tidak boleh mengklaim hasil awal sebagai bankable atau dijamin.

## 3. Pendekatan Terpilih
**Pendekatan A:** Cetak A4 native browser (`window.print()`) dengan dokumen pratinjau modular bertema cetak terang + komponen `PrintChartImage` yang merender grafik ECharts secara offscreen pada lebar A4 (`pixelRatio: 2`, latar `#FFFFFF`, palet `getChartThemeColors("light")`) menjadi gambar `<img>` PNG tajam, serta SVG bertema terang untuk Skema Aliran Energi dan Sankey Audit.

- **Alternatif yang ditolak:** Generator PDF backend (WeasyPrint/ReportLab) karena butuh dependensi baru dan duplikasi seluruh grafik; `html2pdf` client-side karena teks raster buram dan pemotongan halaman A4 tidak stabil.

## 4. Arsitektur & Pemetaan Konten
- `apps/web/lib/report-charts.ts`: fungsi murni pembangun opsi ECharts bertema cetak terang untuk seluruh grafik laporan (memakai ulang helper `hybrid-charts.ts`) + helper penentuan blok aktif per edisi.
- `apps/web/components/hybrid/report/PrintChartImage.tsx`: merender `EChartsOption` ke instance offscreen bertema terang (`pixelRatio: 2`, `backgroundColor: "#FFFFFF"`) lalu menampilkan `<img className="print-chart-img" />`.
- `apps/web/components/hybrid/report/ReportCoverPage.tsx`: halaman sampul A4 (Edisi Klien vs Edisi Internal).
- `apps/web/components/hybrid/report/ClientDesktopStudyReport.tsx`: Bab 1 sampai 5 Edisi Klien (tanpa IRR/NPV/WACC/DSCR, dengan toggle opsional Estimasi Indikatif Total CAPEX).
- `apps/web/components/hybrid/report/InternalDesktopStudyReport.tsx`: Bab 1 sampai 6 Edisi Internal Manajemen (lengkap dengan seluruh grafik, audit energi, SLD/BoQ, finansial penuh, sensitivitas, sweep, warnings, dan lampiran parameter).
- `apps/web/components/hybrid/PrintReportPreview.tsx` & `apps/web/app/hybrid/[projectId]/export/page.tsx`: kontrol pemilih edisi, toggle CAPEX klien, checklist bab dinamis, dan pratinjau A4.
- `apps/web/app/globals.css`: gaya `.print-fs-*` dan aturan `@media print` untuk A4.
