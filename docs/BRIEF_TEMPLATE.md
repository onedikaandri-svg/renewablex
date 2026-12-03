# Standar Task Brief RenewableX

Prinsip utama: **1 Brief = 1 Layer** (selesaikan dan uji Backend dulu sampai hijau, baru lanjut Brief Frontend). Semua aturan permanen sudah ada di `AGENTS.md` sehingga tidak perlu diulang di dalam brief.

## Template A: Fitur Backend
- **Judul & Cabang:** `# Brief: [Nama Fitur] (Layer: Backend)` | Branch: `feat/[nama-singkat]-be` | Patuhi `AGENTS.md`.
- **Tujuan (1-2 kalimat):** Masalah yang diselesaikan dan hasil akhir.
- **File Target:** Daftar path file Python + `docs/assumptions.md` (jika ada konstanta/sumber baru).
- **Non-Goals (Dilarang Diubah):** Jangan ubah file di `apps/web/`, jangan ubah hasil proyek lama / golden test eksisting.
- **Kontrak Data & Logika Inti:** Input opsional (default backward-compatible), rumus/aturan bisnis pasti, dan output response JSON baru.
- **Kasus Uji Wajib (`pytest`):** Backward-compatible (payload lama identik), skala kecil/normal, dan skala besar/ekstrem (mis. 15 MW).

## Template B: Fitur Frontend
- **Judul & Cabang:** `# Brief: [Nama Fitur] (Layer: Frontend)` | Branch: `feat/[nama-singkat]-fe` | Patuhi `AGENTS.md` dan `DESIGN.md`.
- **Tujuan (1-2 kalimat):** Apa yang dilihat dan dilakukan pengguna.
- **File Target:** Daftar path komponen atau halaman Next.js.
- **Non-Goals (Dilarang Diubah):** Jangan ubah file di `services/calculation-engine/`, jangan hitung ulang rumus energi/finansial di client.
- **Kontrak API yang Dikonsumsi:** Ringkasan JSON dari laporan PR Backend.
- **Perilaku UI & Interaksi:** Kontrol input + validasi, tampilan KPI/grafik + state kosong/muat/galat, dan batasan tata letak.
- **Cek Wajib:** `npm test` (termasuk WCAG AA), `npm run build`, dan cek browser untuk proyek baru serta proyek lama.

## Template C: Perbaikan Bug / Poles Cepat
- **Judul & Cabang:** `# Brief Fix: [Ringkasan Masalah]` | Branch: `fix/[nama-singkat]` | Patuhi `AGENTS.md`.
- **Gejala & Bukti:** Kondisi sekarang (deskripsi/screenshot) vs kondisi yang diharapkan.
- **File Target & Non-Goals:** Path file terkait dan bagian yang dilarang ikut berubah.
- **Uji Regresi Wajib:** Tambah 1 tes otomatis yang sebelumnya gagal dan sekarang lulus.
