# Brief: Penataan Ulang Halaman Lokasi & Cuaca

Status: disetujui pemilik (2026-12-02). Siap dikerjakan agen utama.
Halaman: `apps/web/app/hybrid/[projectId]/location/page.tsx`.
Referensi visual: halaman Dukungan Apple (judul besar, pilihan sejajar, kartu berisi).

## Masalah

1. Empat cara input koordinat (cari kota, preset, tempel link, ketik manual) ditumpuk sejajar dalam satu kartu.
2. Kartu kiri terlalu panjang, peta dan hasil cuaca terdorong ke bawah.
3. Judul seksi tidak konsisten, pratinjau cuaca hanya heading tanpa kartu.

## Struktur baru: tiga kartu bernomor

### Kartu 1: Tentukan Titik

- Input nama proyek di bagian atas kartu.
- Pencarian kota sebagai cara utama.
- Peta interaktif plus lencana koordinat aktif dan tombol salin.
- Bagian lipat "Cara input lain" berisi: preset kota, tempel koordinat atau link, ketik lintang dan bujur manual, zona waktu.

### Kartu 2: Sumber Cuaca

- Pilihan sumber: PVGIS v5.3 TMY atau berkas unggahan.
- Kolom unggah hanya muncul bila sumbernya berkas kustom.
- Tombol tarik data atau validasi di kartu ini.

### Kartu 3: Hasil

- Sebelum data ditarik: status kosong yang jelas dengan ajakan menekan tombol di Kartu 2.
- Sesudahnya: 4 KPI lalu grafik bulanan, sama seperti sekarang.

## Yang tidak boleh berubah

- Seluruh teks tiga bahasa (EN, ID, JA) tetap utuh.
- Status memuat, status kosong, dan status galat tetap ada di tiap bagian.
- Frontend tidak menghitung ulang metrik, hanya menata tampilan.
- Fokus keyboard terlihat, label aksesibel, kontras teks kecil minimal 4,5 banding 1.
- Tanpa em dash di teks tampilan.
- Tanpa dependensi baru.

## Kriteria selesai

- Pengguna bisa dari buka halaman sampai melihat hasil tanpa bantuan.
- Semua kontrol diklik dan dicoba: cari kota, pilih preset, tempel link, ketik manual, unggah berkas, tarik cuaca.
- `cd apps/web && npm test && npm run typecheck && npm run build` lulus.
- Perubahan lewat cabang baru dan PR, tidak push ke `main`.
