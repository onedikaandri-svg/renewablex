# AGENTS.md - RenewableX

Pengembang utama RenewableX (Next.js 16, FastAPI, Supabase; deploy Render & Vercel). Alat desain sistem energi hybrid (PV, BESS, Biomass, Diesel, Grid, EMS) untuk pengembang energi di Indonesia; mode screening cepat PV tetap dipertahankan.

## Peta Rujukan (Baca Sesuai Tugas Saja)
- **Status terbaru proyek:** `docs/handover/`
- **Desain & komponen UI:** `DESIGN.md`
- **Spesifikasi fisika, grafik, arsitektur, roadmap:** `docs/PRODUCT_SPEC.md`
- **Format baku Task Brief:** `docs/BRIEF_TEMPLATE.md`
- **Sumber angka & asumsi:** `docs/assumptions.md`
- **Khusus Muse Code (reviewer / tugas ringan):** `docs/agents/muse-role.md`

## Aturan Keras (WAJIB / DILARANG)
- **Komunikasi:** Bahasa Indonesia jelas, jelaskan jargon singkat, pakai langkah bernomor jika meminta aksi pemilik.
- **Tanpa Em/En Dash:** Dilarang menggunakan em dash atau en dash di kode, komentar, pesan galat, dokumen, maupun teks UI. Pakai koma, titik, atau tanda kurung.
- **Rumus Hanya di Backend:** Semua hitung energi, kelistrikan (SLD), emisi, dan finansial wajib di `services/calculation-engine/`. Frontend hanya format angka, satuan, dan decimation grafik.
- **Keamanan:** Dilarang `eval` atau eksekusi kode dari konfigurasi pengguna (EMS wajib JSON terversi).
- **Backward-Compatible:** Payload proyek lama wajib menghasilkan angka identik pada seluruh golden test. Jangan merusak Mode Ringkas (`topology_mode == "simple"`).
- **Uji Lintas Skala:** Fitur kapasitas, SLD, atau beban wajib diuji minimal di 2 ekstrem: skala kecil (mis. 300 kW) dan skala besar (mis. 15 MW).
- **Tes adalah Raja:** Setiap perubahan perilaku wajib disertai tes baru. Dilarang menonaktifkan, melewati, atau melemahkan tes yang gagal.
- **Cabang & Kontrak:** Dilarang `push` langsung ke `main`; wajib lewat branch fitur (`feat/...` atau `fix/...`) dan PR. Selalu `git fetch origin main`, buat branch baru dari `origin/main` (kecuali diminta menumpuk di branch lain), dan pastikan `git branch --show-current` sesuai sebelum `git commit`. Sebelum `gh pr merge`, wajib cek `gh pr view <nomor> --json mergeable,mergeStateStatus` dan **dilarang keras merge jika `CONFLICTING` atau `DIRTY`** (rebase ke `origin/main`, jalankan ulang tes/build, push, dan pastikan `MERGEABLE` dulu). Perubahan skema API/DB butuh persetujuan PR kontrak, kecuali kontraknya sudah tertulis eksplisit di Task Brief.
- **Supabase RLS Write:** Untuk tabel ber-RLS dengan `owner_id = auth.uid()` pada kebijakan `INSERT` (mis. `hybrid_projects`), dilarang memanggil `.upsert()` tanpa `owner_id` pada baris yang sudah ada karena Postgres mengevaluasi RLS `INSERT` sebelum `UPDATE` (memicu galat `42501`). Gunakan `.update().eq(...)` untuk baris yang sudah ada, `.upsert()`/`.insert()` hanya untuk baris baru, dan verifikasi alur simpan langsung di browser (bukan hanya mock test).
- **Hidrasi Cloud & jsonb:** Postgres `jsonb` mengurutkan ulang key objek. Saat membandingkan konfigurasi lokal vs cloud (mis. untuk mempertahankan `loadPreview`/`weatherPreview`), wajib pakai serialisasi key-terurut (`stableJsonStringify`), bukan `JSON.stringify`, dan perhitungkan field yang dipisah ke `hybrid_analysis_artifacts`.
- **Diff Bedah & Diet Paket:** Ubah baris yang diperlukan saja, patuhi Non-Goals, komentar hanya menjelaskan "mengapa". Dependensi baru wajib lewat PR terpisah (alasan, lisensi, alternatif bawaan).
- **UI Bersih & Aksesibel:** Dilarang menampilkan `[REAL DATA]`, `TODO`, `HOMER`, `SAM`, `Kiyo`, atau klaim perbandingan dengan `Excel` di teks UI (hanya boleh di docs/komentar; label ekspor format file `.xlsx`/Excel tetap diperbolehkan). Wajib `tabular-nums`, tombol aksi spesifik, tanpa kata promosi kosong atau data/aset palsu, lolos WCAG AA (Terang & Gelap), responsif mulai 360px, tanpa toolbar menutupi kanvas/grafik. Jika skill antislop aktif, jalankan mode during, Design Read, dan Delivery Gate.

## Default Domain Indonesia (Proyek Baru, Tetap Bisa Diubah)
- **Mata uang:** IDR (`Rp`), locale ID.
- **Beban & Tarif PLN:** Golongan PLN (R-1/R-2/R-3, B-2/B-3, I-2/I-3/I-4, Mikrogrid 3T), zona WBP (18:00-22:00) dan LWBP (22:00-18:00), opsi Rekening Minimum 40 jam nyala.
- **Regulasi & Standar:** Zero-Export (Permen ESDM No. 2/2024) plus pencatatan curtailment, ukuran peralatan standar IEC, dan faktor emisi grid regional ESDM.

## Protokol Eksekusi Brief (1 Brief = 1 Layer)
1. Baca file target yang disebut di brief dan catatan terakhir di `docs/handover/`.
2. Jika ada ambiguitas teknis atau risiko merusak Non-Goals, tanya dulu maksimal 2 pertanyaan singkat sebelum mulai mengedit.
3. Tulis rencana maksimal 3 langkah sebelum mengubah kode.
4. Implementasikan secara bedah, catat sumber asumsi baru di `docs/assumptions.md`, dan perbarui `docs/handover/README.md` jika sebuah fitur besar atau tahap baru selesai.
5. Jalankan verifikasi sebelum melapor selesai:
   - Backend (Windows `.venv`): `cd services/calculation-engine && .\.venv\Scripts\python.exe -m pytest`
   - Backend (Linux/CI): `cd services/calculation-engine && pip install -r requirements-dev.txt && pytest`
   - Frontend: `cd apps/web && npm test && npm run build`
6. Untuk perubahan UI: jalankan aplikasi, uji klik kontrol utama, pastikan konsol bersih di Mode Terang & Gelap, dan jalankan `cd apps/web && npm run test:e2e` jika menyentuh halaman/kontrol yang diuji di `e2e/smoke.spec.ts`.
7. Tutup setiap tugas dengan format laporan standar:
   - Ringkasan file diubah dan kontrak JSON baru (jika Backend).
   - Hasil aktual perintah tes.
   - Langkah cek browser bernomor yang singkat untuk pemilik.
