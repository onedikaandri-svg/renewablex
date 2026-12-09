# Spesifikasi Produk & Arsitektur Teknis RenewableX

Dokumen ini memuat spesifikasi jangka panjang untuk produk, mesin kalkulasi, arsitektur data, UI/UX, tahapan pengembangan, serta daftar keputusan pemilik untuk RenewableX. Aturan kerja harian, larangan wajib, dan protokol eksekusi berada di `AGENTS.md`.

---

## 1. Arah Produk: Desain Sistem Hybrid

RenewableX adalah alat desain dan analisis sistem energi hybrid untuk pengembang energi di Indonesia. Mode cepat screening kelayakan PV tetap tersedia. Posisinya:

- **Alur desain terstruktur:** pengguna menyusun sistem dari komponen, menjalankan simulasi, membandingkan banyak konfigurasi, dan melihat hasil yang diurutkan.
- **Kedalaman hitung rekayasa:** model fisik per komponen yang detail, dengan semua asumsi dan rugi-rugi terlihat dan bisa diubah.
- **EMS yang bisa dikustomisasi:** strategi dispatch bawaan dan aturan kustom berbasis konfigurasi JSON terversi.

Tiga sasaran utama:

1. **Kalkulasi lengkap dari jam sampai tahun.** Simulasi per jam (8760 langkah per tahun), diagregasi ke harian, bulanan, tahunan, dan umur proyek.
2. **Desain hybrid.** Komponen aktif saat ini mencakup **PV, BESS, Biomass, Diesel, Grid, dan EMS**, lengkap dengan jaringan kelistrikan **SLD Detail** (Single Line Diagram multi-tegangan), **Preset Beban Indonesia**, **Tarif PLN WBP/LWBP**, kebijakan **Zero-Export**, **Degradasi 25 Tahun**, dan **Emisi Regional ESDM**. Arsitektur harus memungkinkan komponen baru (wind, hidro, dan lainnya) ditambah melalui kontrak komponen yang sama tanpa menulis ulang mesin.
3. **UI/UX maksimal.** Grafik analisis lengkap, skema sistem dan SLD interaktif, serta kualitas desain yang konsisten dan aksesibel.

Aturan keras dan protokol eksekusi di `AGENTS.md` tetap berlaku penuh untuk seluruh isi spesifikasi ini.

---

## 2. Mesin Kalkulasi (`services/calculation-engine`)

### 2.1 Waktu dan Pipeline
- Langkah dasar 1 jam (8760 langkah per tahun). Jangan menanam angka `8760` di banyak tempat, turunkan dari konfigurasi supaya langkah 15 atau 30 menit bisa ditambah nanti. Kebijakan tahun kabisat saat ini: buang 29 Februari (`ignore_feb_29`, 365 x 24 langkah per tahun), dengan zona waktu default `Asia/Jakarta`.
- Alur: muat konfigurasi, siapkan cuaca dan beban, hitung potensi sumber per jam (vektorisasi), jalankan dispatch per langkah (berurutan karena ada state), hitung rugi jaringan kelistrikan SLD jika mode detail aktif, catat neraca daya, agregasi, hitung metrik teknis, emisi regional ESDM, dan keuangan, lalu simpan hasil.
- Agregasi keluaran: jam, hari, bulan, tahun, dan umur proyek (default 25 tahun, bisa diubah) dengan proyeksi degradasi PV/BESS dan penggantian komponen.
- Ukur dulu sebelum mengoptimasi performa.

### 2.2 Data Masukan
- **Cuaca:** lewat adaptor yang bisa diganti (PVGIS TMY, NASA POWER, berkas TMY/EPW atau JSON unggahan pengguna). Catat lisensi dan batas tiap penyedia di `docs/providers.md`.
- **Beban:** unggah CSV per jam, preset beban Indonesia berdasarkan golongan PLN (R-1/R-2/R-3, B-2/B-3, I-2/I-3/I-4, Mikrogrid 3T) dengan skala `peak_kw` atau `monthly_kwh` dan faktor akhir pekan, atau bangun profil dari parameter (beban dasar, pola harian, pola musiman, derau dengan seed tetap). Validasi panjang deret, nilai negatif, dan nilai hilang dengan pesan galat berkode stabil.
- **Lokasi:** lintang, bujur, elevasi, zona waktu, serta pemilihan grid regional Indonesia untuk faktor emisi ESDM.

### 2.3 Model PV (Kedalaman Rekayasa Detail)
Rantai hitung, tiap tahap modelnya bisa dipilih:
1. Posisi matahari, dekomposisi irradiansi (GHI ke DNI dan DHI) bila perlu.
2. Transposisi ke bidang panel (POA): isotropik, Hay-Davies, Perez, dengan albedo.
3. Geometri array: tilt, azimuth, tracking (tetap, 1 sumbu, 2 sumbu), backtracking.
4. Rugi pantulan (IAM), soiling bulanan, salju (opsional).
5. Suhu sel: NOCT dan Faiman atau SAPM.
6. Daya DC modul: model efisiensi sederhana (gaya PVWatts) dan model satu-dioda dengan parameter datasheet, plus koefisien suhu.
7. Rugi sistem: mismatch, kabel DC, shading, ketersediaan, LID, degradasi tahunan.
8. Inverter: kurva efisiensi, DC/AC ratio, clipping, konsumsi malam.

Tiap rugi disimpan per tahap agar bisa ditampilkan sebagai diagram rugi (waterfall). Penambahan dependensi baru seperti `pvlib` di runtime mengikuti aturan Diet Paket di `AGENTS.md`.

### 2.4 Model BESS
- State: SOC, kapasitas efektif, jumlah siklus. Parameter: kapasitas (kWh), daya charge dan discharge maks atau C-rate, efisiensi, SOC min dan maks, rugi PCS, konsumsi tambahan.
- Degradasi kalender plus siklus (terdokumentasi di `docs/assumptions.md`). Penggantian saat kapasitas mencapai batas akhir umur (parameter, mis. 80 persen).
- Tidak boleh charge dan discharge bersamaan pada satu langkah. SOC tidak boleh keluar batas.

### 2.5 Model Biomass dan Diesel
- **Biomass:** kapasitas, beban minimum, ramp rate, waktu start dan stop, minimum up dan down time, kurva konsumsi bahan bakar atau heat rate beban parsial, bahan bakar (LHV, kadar air, harga, batas pasokan per periode, biaya logistik), ketersediaan terjadwal dan tak terjadwal, O&M tetap dan variabel, overhaul, serta faktor emisi bersumber. CHP disiapkan di antarmuka komponen.
- **Diesel:** terintegrasi melalui antarmuka komponen yang sama dengan kapasitas, beban minimum, kurva konsumsi bahan bakar (slope liter/kWh dan intercept), harga solar, interval overhaul, serta faktor emisi solar bersumber.
- Jika parameter tidak punya sumber yang jelas, tanya pemilik atau rujuk `docs/assumptions.md`. Jangan menebak kurva generator.

### 2.6 Grid, Tarif PLN, Zero-Export, dan SLD Kelistrikan
- **Grid & Tarif PLN:** mendukung impor/ekspor grid, golongan tarif PLN (WBP jam 18:00 sampai 22:00 dan LWBP jam 22:00 sampai 18:00), opsi Rekening Minimum 40 jam nyala, serta strategi WBP peak shaving.
- **Kebijakan Ekspor:** `allow_export`, `zero_export` (mengacu Permen ESDM No. 2/2024 dengan opsi minimum impor), dan `zero_credit_export`, disertai pencatatan curtailment per langkah.
- **SLD Detail (Jaringan Kelistrikan Multi-Tegangan):** topologi ringkas (`topology_mode == "simple"`) tetap didukung penuh untuk kompatibilitas mundur, dan mode detail (`lv_simple`, `hybrid_20kv_full`, atau graf dinamis) mengevaluasi rugi trafo, rugi kabel, pembebanan, proteksi standar IEC, serta Bill of Quantities (BoQ) dan CAPEX kelistrikan.

### 2.7 Antarmuka Komponen dan Neraca Daya
Setiap komponen mengikuti kontrak yang sama: validasi parameter, daya yang tersedia per langkah, satu langkah simulasi (state masuk, state keluar, aliran energi), serta biaya dan kejadian umur (penggantian).

Neraca tiap jam harus tertutup: pembangkitan + discharge + impor = beban + charge + ekspor + curtailment + rugi. Unmet load dicatat eksplisit. Uji neraca ini wajib ada di `pytest`.

### 2.8 EMS dan Dispatch
Dua lapis:

**A. Strategi bawaan:** load following, cycle charging, self-consumption, peak shaving (termasuk WBP peak shaving), dan time-of-use arbitrage.

**B. EMS kustom berbasis konfigurasi (JSON terversi):**
- EMS adalah **data** (JSON terversi), bukan kode. Dilarang `eval` atau eksekusi kode dari pengguna.
- Variabel yang boleh dipakai aturan berasal dari daftar putih (SOC, surplus PV, beban, jam, bulan, harga, status generator, dan sejenisnya).
- Validator menolak konfigurasi tidak valid dengan pesan dan kode galat yang jelas.
- Mode jejak keputusan (trace): untuk jam tertentu, tunjukkan aturan mana yang aktif dan alasannya.

Contoh bentuk struktur JSON aturan EMS:

```json
{
  "ems_version": "0.1",
  "name": "contoh",
  "params": { "soc_min": 0.2, "soc_max": 0.95 },
  "priority": ["pv", "bess", "biomass"],
  "rules": [
    {
      "id": "r1",
      "priority": 10,
      "when": { "all": [ { "var": "pv_surplus", "op": ">", "value": 0 } ] },
      "then": [ { "action": "charge_bess", "limit": "max" } ]
    }
  ]
}
```

### 2.9 Keuangan, Emisi, dan Analisis
- **Dua mode keuangan:**
  - **Mode Ringkas (`simple`):** arus kas tahunan (CAPEX per komponen, O&M, bahan bakar, penggantian, nilai sisa, pajak, insentif, inflasi, suku diskonto, eskalasi), NPV, IRR, payback sederhana dan terdiskonto, LCOE, dan total net present cost.
  - **Mode Project Finance (`project_finance`, kontrak v0.8):** konstruksi dan operasi bertahap, ramp-up tahun pertama, CAPEX lahan dan perizinan, contingency, PPN, modal kerja, struktur pendanaan (ekuitas, pinjaman, subsidi/hibah JCM), IDC, jadwal utang, DSCR, depresiasi, tax holiday, laporan laba rugi, FCFF/FCFE, Equity IRR/NPV, ROE, serta sensitivitas subsidi.
- **Emisi:** faktor emisi grid regional ESDM dan emisi bahan bakar Biomass/Diesel, plus proyeksi degradasi dan emisi selama 25 tahun.
- **Metrik teknis:** produksi per sumber, pangsa energi terbarukan, kapasitas faktor, unmet load, curtailment, siklus baterai, jam operasi generator, dan ringkasan WBP/LWBP.
- **Sapuan dan Sensitivitas:** sapuan parameter multi-ukuran sebagai job asinkron dan analisis sensitivitas (tornado).
- **Mata uang:** default IDR (`Rp`), mendukung USD dan JPY pada Project Finance dan tampilan.

### 2.10 Validasi dan Golden Tests
Angka toleransi adalah target pengujian, bukan klaim akurasi. Catat hasil aktual apa adanya.
- Tes unit per model, tes kekekalan energi per jam dan per tahun, tes properti (SOC dalam batas, deterministik untuk seed yang sama).
- Uji banding PV terhadap pvlib terdokumentasi di `docs/pv-benchmark-report.md`.
- Kasus acuan ("golden") disimpan di repo dan dijalankan di CI, termasuk kasus uji silang `project_finance` (Sei Mangkei) dan kompatibilitas mundur payload lama. Perubahan model yang menggeser hasil harus dijelaskan di PR.
- Jangan melaporkan angka akurasi atau kecepatan yang tidak diukur.

---

## 3. Arsitektur dan Data

- Engine bisa dijalankan dari baris perintah (CLI) dan tes tanpa web.
- Simulasi panjang dan sapuan berjalan sebagai job asinkron dengan status (antri, berjalan, selesai, gagal) dan progres. Instance gratis di Render bisa tidur, jadi UI menampilkan pesan cold start yang jujur.
- Hasil menyimpan versi engine, versi kontrak, dan parameter konfigurasi agar bisa direproduksi.
- Entitas inti persistensi hybrid di Supabase telah diimplementasikan melalui migrasi `0003` sampai `0006` (`hybrid_projects`, `hybrid_project_members`, `hybrid_simulation_runs`, `hybrid_analysis_artifacts`, `organizations`, `organization_members`, `project_comments`, `project_activity_logs`, `organization_invite_links`, `project_share_links`, serta bucket Storage `hybrid-artifacts`) dengan Row Level Security (RLS) dan trigger penguncian review/ACC aktif.
- Mode lokal (`localStorage`) tetap dipertahankan sebagai cadangan untuk sesi lokal/tamu sebelum sinkronisasi ke workspace cloud. Perubahan skema database/API tetap mengikuti aturan kontrak dan PR terpisah di `AGENTS.md`.

---

## 4. UI/UX (`apps/web/`)

Tujuan: alat analisis yang padat data namun enak dibaca, merujuk `DESIGN.md` dan acuan awal `docs/reference/kiyo.html`. Seluruh aturan aksesibilitas, token semantik, palet grafik, dan bahasa UI mengacu pada `DESIGN.md` dan `AGENTS.md`.

### 4.1 Alur Halaman Hybrid
1. **Proyek (`/hybrid`):** daftar, buat baru, duplikat.
2. **Lokasi dan Sumber Daya (`/hybrid/[projectId]/location`):** pilih titik di peta, ringkasan cuaca, pilih grid regional ESDM, unggah berkas cuaca sendiri.
3. **Beban (`/hybrid/[projectId]/load`):** editor profil (preset golongan PLN Indonesia, CSV, atau parameter sintetis), skala `peak_kw` atau `monthly_kwh`, metrik WBP/LWBP, pratinjau grafik harian dan peta panas tahunan.
4. **Desain Sistem (`/hybrid/[projectId]/system`):** kanvas skema topologi ringkas dan editor SLD Detail multi-tegangan (mode layar penuh, inspektor kelistrikan, auto-sizing IEC, diagnostik, undo/redo, ekspor SLD, BoQ), serta panel parameter komponen (PV, BESS, Biomass, Diesel, Grid).
5. **EMS (`/hybrid/[projectId]/ems`):** pilih strategi bawaan (termasuk WBP peak shaving dan kebijakan Zero-Export) atau editor aturan JSON visual, impor/ekspor JSON, dan uji trace pada jam tertentu.
6. **Ekonomi (`/hybrid/[projectId]/economics`):** Mode Ringkas dan Mode Project Finance 5 sub-tab, CAPEX per komponen aktif, tarif PLN WBP/LWBP dan Rekening Minimum 40 jam nyala, diskonto, pajak, dan pendanaan.
7. **Jalankan (`/hybrid/[projectId]/run`):** ringkasan konfigurasi, tombol "Jalankan simulasi", status dan progres job.
8. **Hasil (`/hybrid/[projectId]/results`):** dasbor KPI, energi bulanan, peta panas, dispatch, SOC, kurva durasi, Sankey, waterfall rugi PV, proyeksi degradasi 25 tahun, kartu emisi ESDM, laporan rugi distribusi dan BoQ SLD, arus kas, serta metrik/jadwal Project Finance.
9. **Bandingkan (`/hybrid/[projectId]/compare`):** perbandingan skenario berdampingan, hasil sapuan, sensitivitas tornado.
10. **Ekspor (`/hybrid/[projectId]/export`):** unduh laporan `.xlsx`, PDF/cetak, JSON, dan CSV deret waktu.

### 4.2 Katalog Grafik dan Visual Hasil
Semua grafik memakai data nyata dari engine, punya judul dan satuan, serta state kosong, memuat, dan galat:
- Energi bulanan per sumber (batang bertumpuk).
- Peta panas jam x hari untuk beban, produksi PV, SOC, unmet load.
- Profil harian rata-rata per bulan.
- Dispatch satu hari atau minggu terpilih (area bertumpuk, dengan penggeser waktu).
- Kurva SOC dan siklus baterai.
- Kurva durasi beban dan pembangkitan.
- Diagram aliran energi (Sankey).
- Diagram rugi PV (waterfall dari irradiansi sampai AC).
- Proyeksi degradasi kapasitas dan produksi 25 tahun.
- Arus kas tahunan dan kumulatif, titik payback, serta jadwal utang/pendapatan Project Finance.
- Rincian biaya, BoQ kelistrikan, dan rincian LCOE.
- Konsumsi bahan bakar dan jam operasi Biomass dan Diesel.
- Tabel perbandingan skenario dan hasil sapuan (filter dan pengurutan), serta tornado sensitivitas.
- Skema sistem dan SLD hasil kanvas dalam SVG rapi dengan aliran daya dan diagnostik.

Frontend hanya menampilkan angka dari engine (format angka, pilihan satuan tampilan, dan decimation grafik), tanpa menghitung ulang metrik energi atau keuangan.

### 4.3 Kualitas Wajib UI
- Responsif mulai lebar 360px tanpa overflow horizontal; kanvas SLD dan grafik besar punya mode ringkas atau fullscreen yang bersih tanpa toolbar menutupi area gambar.
- Navigasi keyboard, indikator fokus jelas, nama aksesibel, `aria-pressed` pada toggle, `role="tab"`/`tabpanel` pada tab, kontras minimal WCAG AA pada Mode Terang dan Gelap.
- Palet seri grafik mengikuti `DESIGN.md` dengan pembeda non-warna (label, legenda, atau pola garis).
- Dwibahasa/multibahasa (ID, EN, JA) dengan angka `tabular-nums`, tombol aksi spesifik, tanpa kata promosi kosong atau aset/angka karangan.

---

## 5. Tahapan Pengembangan

Tahap berikut menjadi acuan urutan pengerjaan dan pelacakan status di `docs/handover/README.md`:

1. **Tahap 1: Fondasi engine.** Struktur waktu, antarmuka komponen, neraca daya, PV tingkat PVWatts, beban dari CSV, agregasi bulanan dan tahunan, CLI. *(Selesai)*
2. **Tahap 2: PV detail dan BESS.** Transposisi Perez, suhu sel, satu-dioda, inverter, rugi lengkap, BESS dengan degradasi, strategi dispatch bawaan, uji banding pvlib. *(Selesai)*
3. **Tahap 3: Biomass dan EMS kustom.** Model Biomass dan interpreter aturan EMS dengan validator dan trace. *(Selesai)*
4. **Tahap 4: Keuangan dan umur proyek.** Arus kas, LCOE, NPV, IRR, payback, degradasi dan penggantian, emisi. *(Selesai)*
5. **Tahap 5: UI inti.** Alur halaman langkah 1 sampai 7 dan dasbor dasar dengan tiga state. *(Selesai)*
6. **Tahap 6: Kanvas skema dan editor EMS visual.** Kanvas sistem (6A) dan editor aturan EMS visual trilingual (6B). *(Selesai)*
7. **Tahap 7: Sapuan, perbandingan, sensitivitas, ekspor.** Sapuan asinkron, perbandingan skenario, sensitivitas tornado, ekspor `.xlsx`/CSV/PDF. *(Selesai)*
8. **Tahap 8: Pemolesan, aksesibilitas, dokumen, Diesel, dan ekstensi domain Indonesia.** Performa, aksesibilitas WCAG AA, user guide EN/ID (8A), komponen Diesel (8B), serta SLD Detail multi-tegangan, Preset Beban Indonesia, Tarif PLN WBP/LWBP, Zero-Export, Degradasi 25 Tahun, dan Emisi Regional ESDM. *(Selesai)*
9. **Tahap 9: Project Finance & redesign Ekonomi.** Mesin Project Finance v0.8 dan UI Ekonomi 5 sub-tab serta dasbor Project Finance. *(Selesai)*
10. **Tahap 10 sampai 12: Persistensi Cloud, Organisasi, & Kolaborasi.** Supabase Auth, persistensi proyek hybrid dan riwayat run (`0003`-`0004`), workspace organisasi multi-peran (`0005`), serta optimistic locking, review/ACC, komentar, audit trail append-only, tautan berbagi klien, dan branding PDF organisasi (`0006`). *(Selesai)*
11. **Tahap 13 dan 14: Ketidakpastian Cuaca & Auto-Sizing Pareto.** Analisis risiko P50/P75/P90/P99 (`POST /v1/hybrid/uncertainty`) serta optimasi kapasitas PV + BESS dengan kurva Pareto (`POST /v1/hybrid/autosize`). *(Selesai)*
12. **Tahap Lanjutan (Berikutnya):** Pengamanan API produksi (autentikasi dan rate limiting), antrean job persisten, pengujian E2E browser, komponen tambahan (Wind, Hidro, CHP), simulasi sub-hourly, dan katalog datasheet nyata sesuai prioritas pemilik.

---

## 6. Definisi Selesai dan Larangan Tambahan

Sebuah PR selesai bila:
- Seluruh tes di `AGENTS.md` (Protokol Eksekusi Brief) lulus dan CI hijau, dengan tes baru untuk perilaku baru.
- Asumsi dan sumber parameter baru tercatat di `docs/assumptions.md`.
- Untuk UI: aplikasi sudah dijalankan, kontrol utama diklik, konsol bersih, tampilan mobile (mulai 360px) serta Mode Terang dan Gelap dicek, dan laporan verifikasi dilampirkan. Jika skill antislop aktif, laporan Delivery Gate dilampirkan.
- Tidak ada angka, klaim, testimoni, atau aset karangan.
- Deskripsi PR menyertakan langkah cek bernomor yang singkat dan mudah diikuti pemilik.

Larangan tambahan:
- **Dependensi baru** wajib lewat PR terpisah berisi alasan, lisensi, dan alternatif bawaan yang sudah dipertimbangkan, lalu menunggu persetujuan pemilik.
- Dilarang menanam strategi EMS di kode tanpa jalur kustomisasi atau menjalankan kode dari konfigurasi pengguna.
- Dilarang mengisi parameter komponen dengan angka tebakan tanpa sumber atau label `[REAL DATA]` di dokumentasi/fixture.

---

## 7. Masukan yang Tetap Perlu Konfirmasi Pemilik

Untuk hal berikut, agen tidak boleh menebak dan harus meminta konfirmasi pemilik bila menyentuh area terkait:
1. Skema final EMS kustom jangka panjang (jika ada perluasan dari skema v0.1 saat ini).
2. Sumber data cuaca produksi yang disetujui (lisensi komersial/kuota) dan wilayah target prioritas.
3. Parameter komponen referensi dari datasheet nyata untuk katalog standar proyek (modul PV, inverter, baterai, biomass, diesel, trafo/kabel).
4. Asumsi ekonomi default proyek Indonesia yang bersifat final serta skema kontrak persistensi Supabase.
5. Logo resmi, nama produk final, dan aset gambar khusus (sebelum dikonfirmasi, pakai placeholder berlabel).
