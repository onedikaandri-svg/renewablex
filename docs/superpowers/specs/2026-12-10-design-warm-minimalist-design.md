# Spec: Revisi DESIGN.md ke Sistem UI Warm Minimalist Berlapis

**Tanggal:** 2026-12-10
**Cabang:** `feat/design-warm-minimalist`

## Tujuan
Mengubah `DESIGN.md` menjadi acuan tunggal untuk seluruh 10 langkah alur kerja RenewableX (`1 Proyek` sampai `10 Ekspor`) dengan pendekatan Warm Minimalist, ringkas, dan hasil dulu guna mengurangi kelelahan visual serta memaksimalkan ruang data di atas lipatan (*above the fold*).

## Goals
1. Menetapkan token warna terang dan gelap bernuansa hangat yang lolos kontras WCAG AA (`>= 4,5:1` teks, `>= 3:1` batas input dan seri grafik).
2. Menerapkan model 3 lapis di seluruh 10 langkah: Lapis 1 (Visual), Lapis 2 (Edit via drawer kiri), Lapis 3 (Lanjutan via akordeon tertutup).
3. Mendefinisikan spesifikasi komponen, aturan Do's & Don'ts, serta checklist migrasi bertahap dengan Step 3 (`Profil Beban`) sebagai pilot pertama.

## Non-Goals
- Tidak mengubah rumus, model data, *simulation engine*, maupun kontrak API/database.
- Tidak menambah dependensi baru (seperti Tailwind CSS) pada PR ini.
- Tidak mengimplementasikan perubahan kode UI di `apps/web/` dalam PR dokumen ini.

## Pendekatan yang Dipertimbangkan
1. **Perilaku Drawer Parameter:**
   - *Overlay murni:* selalu melayang di atas grafik; ditolak karena melanggar aturan `AGENTS.md` agar toolbar tidak menutupi kanvas/grafik.
   - *Adaptif (dipilih):* pada layar desktop lebar (`>= 1280px`), drawer mendorong ruang kerja ke kanan tanpa backdrop; pada `< 1280px`, drawer tampil sebagai modal overlay dengan focus trap.
2. **Implementasi Styling:**
   - *Memasang Tailwind CSS:* ditolak untuk PR ini karena aplikasi memakai CSS custom properties di `apps/web/app/globals.css` dan penambahan dependensi wajib lewat PR terpisah.
   - *Tetap CSS custom properties (dipilih):* token baru dipetakan ke variabel CSS yang sudah ada, dengan padanan kelas Tailwind dicatat sebagai referensi baca saja.

## Keputusan Desain dari Diskusi
- **Mode gelap:** menggunakan palet arang hangat (`#1A1816` / `#24211E`) dengan kontrol aktif dibalik (`#F5F3EF` teks `#1C1917`).
- **Teks pudar & batas input:** memakai `#57534E` (menggantikan `#78716C` dari brief yang gagal 4,5:1) dan token baru `--field` (`#8C857D` terang / `#78716C` gelap).
- **Status & sumber nilai:** memakai ikon dengan `aria-label`/teks tersembunyi serta tooltip yang aktif saat hover, fokus keyboard, dan ketuk; tiap parameter di drawer menampilkan ikon sumber nilai (pengguna, default, atau eksternal).
- **Tipografi & tanda hubung:** tetap tanpa em dash/en dash sesuai `AGENTS.md`; rentang waktu/jarak memakai tanda hubung biasa (contoh: `18:00-22:00`, `Senin-Jumat`).
- **Lokalisasi & perangkat:** opsi bahasa `EN/ID/JA` dipertahankan di dropdown profil; desktop diprioritaskan, dan di layar `< 768px` stepper diringkas menjadi pemilih kompak.
