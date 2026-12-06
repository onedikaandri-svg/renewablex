# Desain: Kejelasan Strategi EMS, Routing Output PV (SLD / Split), Jadwal Baterai 24 Jam, dan Jejak Keputusan Dashboard

Tanggal: 2026-12-06
Branch: `feat/ems-clarity-and-pv-routing`
Status: Disetujui pengguna (Opsi B)

## 1. Tujuan & Non-Goals

### Tujuan
1. Membuat fungsi dan perbedaan setiap strategi dispatch (bawaan maupun Aturan EMS Kustom) langsung dipahami di Tab EMS maupun di Output Dashboard melalui diagram alur prioritas, ilustrasi pola 24 jam, dan penjelasan kontekstual.
2. Memungkinkan pengaturan arah aliran output PV (langsung ke Grid, prioritas mengisi Baterai, Hybrid normal, atau Beban lokal saja):
   - Di Mode SLD Detail: membaca otomatis daftar grup/node PV dari kanvas SLD beserta kapasitas dan proporsi daya masing-masing.
   - Di Mode Ringkas: menyediakan pengaturan pembagian persentase (split Baterai vs langsung ke Grid).
3. Memungkinkan pengguna mengatur jadwal operasi Baterai 24 jam (Isi dari PV, Isi dari PV + Grid, Tahan/Standby, Discharge) secara visual tanpa harus menulis aturan JSON atau variabel teknis secara manual, sambil tetap menyediakan Mode Lanjutan (Tabel Aturan Visual & Editor JSON).
4. Menampilkan jejak keputusan EMS di Dashboard Hasil (alasan keputusan per jam pada tooltip grafik Dispatch, ringkasan alokasi energi PV tahunan, rincian per grup PV, dan ringkasan jam kerja EMS).

### Non-Goals
- Tidak merombak simulator menjadi simulasi aliran daya multi-bus fisika penuh per feeder DC/AC terpisah.
- Tidak mengubah hasil simulasi proyek lama: semua field baru bersifat opsional dengan default `None`, dan payload lama harus menghasilkan angka identik pada seluruh golden test.
- Tidak mengizinkan eksekusi kode arbitrer dari input pengguna (jadwal 24 jam dikompilasi ke skema JSON murni EMS v0.1 yang divalidasi oleh `renewablex_controller`).

## 2. Kontrak Backend (Tahap 1)

Seluruh kalkulasi deterministik berada di `services/calculation-engine/`.

### A. Input Baru Opsional pada `simulation.dispatch_params`
- `pv_routing_rules`: daftar grup routing PV (`list[PvRoutingGroupRuleInput] | None = None`). Setiap item berisi:
  - `group_id`: pengenal grup atau ID node PV dari SLD (`str`, 1..64 karakter).
  - `label`: nama tampilan grup (`str`, maksimal 120 karakter).
  - `share_fraction`: porsi kapasitas daya grup (`float`, `0.0 <= share_fraction <= 1.0`). Total seluruh item harus `1.0` (toleransi `1e-3`).
  - `target`: tujuan aliran daya grup, salah satu dari:
    - `hybrid_default`: alur normal (Beban -> Baterai -> Grid).
    - `bess_priority`: memprioritaskan pengisian Baterai terlebih dahulu hingga batas daya/SOC, baru ke Beban atau Grid.
    - `grid_direct`: dialirkan langsung ke Grid/ekspor tanpa melewati prioritas pengisian Baterai (selama kebijakan ekspor mengizinkan).
    - `load_only`: hanya digunakan untuk menutup beban lokal; kelebihannya dipangkas (curtailment).
- Aturan Keselamatan Regulasi: apabila `export_policy == "zero_export"` (Permen ESDM No. 2/2024) atau `allow_grid_export == False`, ekspor fisik tetap `0 kW` dan kelebihan porsi `grid_direct` tercatat sebagai `curtailment_kw`.

### B. Output Baru Opsional pada `/v1/hybrid/simulate`
- `hourly_year_1.trace_reasons`: daftar teks alasan keputusan EMS per jam (`list[str]`, sepanjang `steps_count`). Tetap menjaga field lama `trace_reason` untuk backward compatibility.
- `ems_summary`: objek ringkasan tahunan dari backend:
  - `pv_allocation_kwh`: `{"to_load_kwh", "to_bess_kwh", "to_grid_direct_kwh", "curtailed_kwh"}`.
  - `pv_group_breakdown`: daftar `[{"group_id", "label", "target", "share_fraction", "energy_kwh"}]` saat `pv_routing_rules` aktif (atau `[]` bila tidak aktif).
  - `decision_hours`: daftar kategori keputusan EMS terurut dari jumlah jam terbanyak (`[{"category", "hours", "share_pct"}]`).

## 3. Desain UI Tab EMS & Dashboard (Tahap 2)

### A. Tab EMS (`apps/web/app/hybrid/[projectId]/ems/page.tsx`)
1. **Daftar Strategi Dispatch:** Setiap kartu strategi dilengkapi badge alur singkat (misal `PV -> Beban -> BESS -> Grid`).
2. **Panel Ringkasan Visual Strategi Terpilih:** Menampilkan diagram alur prioritas, keterangan "Cocok untuk...", dan grafik mini SVG pola 24 jam konseptual dengan label jelas "Ilustrasi Pola 24 Jam (Konseptual)".
3. **Panel Kontrol Aliran Output PV:**
   - Saat `topology_mode === "sld_detail"` dan node PV tersedia di SLD: daftar otomatis grup PV SLD (nama, kWp, porsi `%` `tabular-nums`) dengan pilihan target per grup.
   - Saat `topology_mode === "simple"`: toggle split persentase Baterai vs Langsung ke Grid (`0%` sampai `100%`).
   - Peringatan eksplisit bila target `grid_direct` dipilih sementara Zero-Export aktif atau ekspor Grid dimatikan.
4. **Panel Jadwal Operasi Baterai 24 Jam (untuk `custom_ems`):**
   - Preset cepat tetap tersedia di bagian atas.
   - Pemilih kuas aksi (`Isi dari PV`, `Isi dari PV + Grid`, `Tahan`, `Discharge`) + grid tombol 24 jam (`00:00` sampai `23:00`) berkode warna + input batas SOC Bawah (`%`) dan SOC Atas (`%`).
   - Perubahan jadwal otomatis dikompilasi ke aturan JSON EMS v0.1 yang sah.
   - Tabel Aturan Prioritas, Perakit Aturan Visual, dan Editor JSON ditempatkan di dalam panel lipat **"Mode Lanjutan (Aturan Detail & JSON)"**.

### B. Output Dashboard (`apps/web/components/hybrid/HybridDashboard.tsx`)
- Kartu **"Ringkasan Alokasi & Keputusan EMS"** di tab Dispatch: menampilkan proporsi alokasi energi PV (Ke Beban, Ke Baterai, Ke Grid, Curtailment), tabel per grup PV jika `pv_group_breakdown` tersedia, dan ringkasan jam operasi EMS (`decision_hours`).
- Tooltip grafik **Dispatch**: menampilkan baris **"Keputusan EMS"** yang diterjemahkan dari `trace_reasons` per jam.

## 4. Strategi Verifikasi
- Backend: uji unit & integrasi di `pytest` (backward compatibility tanpa `pv_routing_rules`, split 50/50 `bess_priority` vs `grid_direct`, Zero-Export override, uji lintas skala 300 kW dan 15 MW, validasi error `share_fraction`, dan kontrak `/v1/hybrid/simulate`).
- Frontend: unit test Vitest untuk compiler jadwal 24 jam, derivasi grup PV SLD, dan formatter jejak keputusan EMS; serta `npm run build` dan pemeriksaan UI Mode Terang & Gelap.
