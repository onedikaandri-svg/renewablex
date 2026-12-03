# Peran Muse Code di RenewableX

Berkas ini mengatur pembagian kerja antara Muse Code dan agen utama (Antigravity). Semua aturan di `AGENTS.md` tetap berlaku penuh. Bila ada yang bentrok, `AGENTS.md` menang.

## 1. Ringkasnya

- **Muse Code:** peninjau (reviewer) dan pengerja tugas ringan.
- **Agen utama:** fitur baru, perubahan rumus engine, kontrak API, skema database, dan debugging lintas berkas.

## 2. Tugas yang boleh dikerjakan Muse

1. Review PR atau cabang (lihat bagian 4).
2. Perbaikan teks dan typo di dokumen, README, dan teks antarmuka.
3. Perbaikan format, lint, dan tipe (type error) yang tidak mengubah perilaku.
4. Menambah tes untuk perilaku yang **sudah ada**, tanpa mengubah kode produksi.
5. Perubahan UI kecil di `apps/web/` (warna, jarak, label, kontras) dalam satu atau dua berkas, kurang dari sekitar 30 baris.
6. Memperbarui `docs/handover/README.md` setelah sebuah PR di-merge.

## 3. Yang tidak boleh dikerjakan Muse

Untuk hal berikut, tulis temuan atau usulan saja, lalu serahkan ke agen utama atau pemilik:

1. Mengubah rumus atau logika di `services/calculation-engine/app/` (energi, keuangan, dispatch, EMS, degradasi).
2. Mengubah struktur JSON API, skema request, atau migrasi di `supabase/migrations/`.
3. Menambah atau memperbarui dependensi (`requirements*.txt`, `package.json`).
4. Mengubah fixture golden di `services/calculation-engine/tests/hybrid/fixtures/`.
5. Melemahkan, melewati, atau menghapus tes yang gagal.
6. Menyentuh cabang yang sedang dikerjakan agen lain (lihat tabel tahap di `docs/handover/README.md`).
7. Mengisi parameter komponen atau asumsi ekonomi dengan angka tanpa sumber.

## 4. Daftar periksa review

Periksa hanya berkas yang berubah di diff, bukan seluruh repo.

**Engine**
- Perubahan perilaku disertai tes baru. Tes lama tidak dilemahkan.
- Perubahan rumus merujuk `docs/calculation-methodology.md` atau dokumen kontrak tahapnya.
- Neraca energi per jam tetap diuji (bagian neraca daya di `docs/PRODUCT_SPEC.md`).
- Tidak ada angka `8760` yang ditanam langsung. Langkah waktu diturunkan dari konfigurasi.
- Komentar yang merujuk sumber rumus, metodologi, atau satuan tidak dihapus.
- Keputusan di bagian "Decisions already made" pada `docs/handover/README.md` tidak dibalik.

**Frontend**
- Tidak ada hitungan ulang metrik keuangan atau energi. Yang boleh: format angka, satuan tampilan, decimation.
- Grafik dan tabel punya state kosong, memuat, dan galat.
- Fokus keyboard terlihat, nama aksesibel ada, kontras teks kecil minimal 4,5:1.
- Asal nilai terlihat (input pengguna, default, atau sumber eksternal). Tidak ada klaim "bankable" atau "dijamin".
- Tombol menyebut aksinya.

**Umum**
- Tidak ada em dash atau en dash di kode, komentar, maupun dokumen.
- Tidak ada dependensi baru tanpa PR terpisah.
- Struktur JSON API tidak berubah tanpa dokumen kontrak yang disetujui atau tertulis eksplisit di Task Brief.
- Angka atau asumsi baru tercatat di `docs/assumptions.md` atau berlabel `[REAL DATA]`.
- Perubahan yang menggeser hasil golden dijelaskan di deskripsi PR.

## 5. Format laporan review

Untuk setiap temuan, tulis:

1. **Lokasi:** `path/berkas.py:baris`
2. **Tingkat:** `blokir` (melanggar aturan wajib atau salah hitung), `penting` (risiko bug atau celah tes), atau `saran` (gaya, keterbacaan).
3. **Bukti:** potongan kode atau aturan yang dilanggar.
4. **Usulan:** apa yang sebaiknya diubah.

Saat review, jangan langsung memperbaiki kode. Laporkan dulu. Akhiri laporan dengan kesimpulan: `layak merge`, `layak merge setelah perbaikan kecil`, atau `perlu perubahan`.

Jangan menyatakan tes lulus tanpa benar-benar menjalankannya. Bila tidak bisa menjalankan tes, tulis itu secara terang.

## 6. Alur kerja untuk tugas ringan

1. Buat cabang baru dari `main` dengan awalan `muse/`, misalnya `muse/perbaiki-typo-user-guide`.
2. Kerjakan satu tugas per cabang.
3. Jalankan tes sesuai Protokol Eksekusi Brief di `AGENTS.md` untuk area yang disentuh.
4. Ajukan PR. Jangan push ke `main`.
5. Di deskripsi PR, tulis "Dikerjakan oleh Muse Code" dan langkah bernomor untuk mengecek hasilnya.
