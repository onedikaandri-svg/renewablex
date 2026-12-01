# Kontrak Tahap 9: Project Finance & Redesign Tab Ekonomi

**Status dokumen:** Draf usulan kontrak (menunggu persetujuan pemilik proyek sebelum implementasi kode).  
**Cakupan:**  
1. Perluasan mesin hitung keuangan di backend (`services/calculation-engine/`) untuk mendukung **Mode Ringkas** (`simple`, kompatibel mundur 100% dengan kontrak v0.5 sampai v0.7) dan **Mode Project Finance** (`project_finance`).  
2. Redesign Halaman 6 Tab Ekonomi (`apps/web/app/hybrid/[projectId]/economics/page.tsx`) menjadi **5 sub-tab terstruktur** dengan *Economics Summary Strip* dan CAPEX yang tetap **dipisah per komponen aktif** (PV, BESS, Biomass, Diesel).  
3. Perluasan Halaman 8 Dasbor Hasil (`apps/web/components/hybrid/HybridDashboard.tsx`) untuk menampilkan metrik dan jadwal keuangan *Project Finance* (*Equity IRR/NPV*, *ROE*, *DSCR*, *Income Statement*, *Debt Schedule*, dan *Subsidy Sensitivity*).  

**Pembagian Kerja Paralel:**  
- **Antigravity (Backend):** `services/calculation-engine/` (skema Pydantic, modul `project_finance` / `finance.py`, endpoint `/v1/hybrid/simulate` & `/v1/hybrid/jobs`, serta pengujian `pytest` terhadap kasus acuan Sei Mangkei).  
- **Muse (Frontend):** `apps/web/` (tipe data TypeScript, payload builder, Halaman 6 Tab Ekonomi 5 sub-tab, Halaman 8 Dasbor Hasil, serta pengujian Vitest + Next.js build).

---

## 1. Prinsip Kompatibilitas dan Aturan Wajib

1. **CAPEX Terpisah per Komponen Aktif:**  
   Input CAPEX untuk komponen **PV**, **BESS**, **Biomass**, dan **Diesel** tetap terpisah dan berdiri sendiri di Tab Ekonomi (tidak digabung menjadi satu input EPC tunggal). Total biaya peralatan (*EPC CAPEX*) adalah penjumlahan otomatis dan transparan dari komponen yang aktif pada skema sistem saat ini.
2. **Kompatibilitas Mundur 100%:**  
   Seluruh endpoint `/v1/hybrid/*` tetap memakai `extra="forbid"`. Semua field input baru memiliki nilai default aman sehingga payload lama (`contract_version: "0.5"`, `"0.6"`, `"0.7"`) yang memakai `finance_mode: "simple"` tetap berjalan identik tanpa perubahan angka hasil.
3. **Rumus Hanya di Backend:**  
   Seluruh perhitungan *IDC*, *Debt Schedule*, *DSCR*, *Depreciation*, *Tax Holiday*, *FCFF*, *FCFE*, *IRR*, *NPV*, *LCOE*, dan *Subsidy Sensitivity* dihitung deterministik di backend Python. Frontend hanya boleh menjumlahkan tampilan ringkasan input (misal rasio sumber dana `100% - JCM% - Equity%` atau total CAPEX komponen untuk pratinjau UI sebelum simulasi dijalankan).
4. **Tanpa Em Dash atau En Dash:**  
   Kode, komentar, label UI, dan dokumen kontrak wajib bebas dari karakter em dash maupun en dash.

---

## 2. Kontrak Input JSON (`finance` pada `HybridSimulateRequest`, v0.8)

Seluruh field di bawah berada di objek `finance` (selain field eksisting v0.7 yang tetap dipertahankan utuh):

### 2.1 Mode Keuangan, Mata Uang & Kurs
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `finance_mode` | `"simple" \| "project_finance"` | `"simple"` | Memilih mode evaluasi sederhana atau Project Finance penuh. |
| `currency_code` | `"IDR" \| "USD" \| "JPY" \| null` | `null` (ikut proyek) | Mendukung IDR, USD, dan JPY pada tingkat simulasi & tampilan. |
| `fx_idr_per_usd` | `float (> 0)` | `17500.0` | Kurs acuan IDR per 1 USD untuk konversi tampilan/referensi. |
| `fx_jpy_per_usd` | `float (> 0)` | `155.0` | Kurs acuan JPY per 1 USD untuk konversi tampilan/referensi. |

### 2.2 Timeline Proyek
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `construction_years` | `int (0..10)` | `0` | Lama masa konstruksi sebelum COD (Tahun 1..`construction_years`). |
| `operation_years` | `int \| null (1..40)` | `null` | Lama masa operasi setelah konstruksi. Jika `null`, mengikuti `simulation.project_lifetime_years`. Total `construction_years + operation_years <= 40`. |
| `year_1_ramp_up_fraction` | `float ((0, 1])` | `1.0` | Faktor *ramp-up* keluaran energi dan pendapatan pada Tahun 1 operasi (misal `0.90` untuk 90%). |

### 2.3 CAPEX Terpisah per Komponen Aktif, Biaya Tambahan, PPN & Modal Kerja
Field eksisting per komponen dipertahankan terpisah:
- **PV:** `pv_capex: float | null`, `pv_capex_per_kwp: float`
- **BESS:** `bess_capex: float | null`, `bess_capex_per_kwh: float`
- **Biomass:** `biomass_capex: float | null`, `biomass_capex_per_kw: float`
- **Diesel:** `diesel_capex: float | null`, `diesel_capex_per_kw: float`

Field tambahan pada `finance`:
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `land_and_site_capex` | `float (>= 0)` | `0.0` | Biaya pengadaan lahan dan penyiapan tapak. |
| `development_and_consultancy_capex` | `float (>= 0)` | `0.0` | Biaya perizinan, studi, dan konsultasi pengembangan proyek. |
| `bos_and_other_capex` | `float (>= 0)` | `0.0` | Biaya Balance of System (BOS) dan lainnya (eksisting). |
| `contingency_fraction_of_epc` | `float (>= 0, < 1)` | `0.0` | Persentase cadangan biaya (*contingency*) dihitung dari `epc_capex`. |
| `vat_rate` | `float (>= 0, < 1)` | `0.0` | Tarif PPN / VAT standar (misal `0.11` untuk 11%). |
| `capex_vat_creditable_fraction` | `float (0..1)` | `1.0` | Porsi PPN CAPEX yang dapat dikreditkan (`1.0` = 100% dapat dikreditkan, sehingga non-recoverable VAT = 0). |
| `working_capital_months_of_yr1_opex` | `float (>= 0)` | `0.0` | Cakupan modal kerja dalam satuan bulan biaya OPEX Tahun 1 operasi (didanai 100% oleh ekuitas saat COD). |

**Rumus Agregasi CAPEX (Dihitung di Backend):**
- `epc_capex = pv_capex_total + bess_capex_total + biomass_capex_total + diesel_capex_total` (hanya komponen dengan `enabled = true`).
- `contingency_amount = epc_capex * contingency_fraction_of_epc`
- `subtotal_capex_pre_vat = epc_capex + land_and_site_capex + development_and_consultancy_capex + bos_and_other_capex + contingency_amount`
- `non_recoverable_capex_vat = subtotal_capex_pre_vat * vat_rate * (1.0 - capex_vat_creditable_fraction)`
- `total_capex_excl_idc = subtotal_capex_pre_vat + non_recoverable_capex_vat`

### 2.4 Pembiayaan 3 Sumber, Utang & Diskonto
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `jcm_grant_ratio` | `float (0..1)` | `0.0` | Porsi hibah non-repayable (misal JCM) terhadap `total_capex_excl_idc`. |
| `equity_ratio` | `float (0..1)` | `1.0` | Porsi komitmen ekuitas tetap sponsor terhadap `total_capex_excl_idc`. |
| `debt_ratio` | `float \| null (0..1)` | `null` | Jika `null`, dihitung otomatis sebagai `1.0 - jcm_grant_ratio - equity_ratio`. Validasi menolak jika jumlah rasio tidak sama dengan `1.0` (toleransi `1e-6`) atau ada rasio di luar `[0, 1]`. |
| `debt_interest_rate` | `float (>= 0)` | `0.0` | Suku bunga pinjaman nominal tahunan. |
| `loan_tenor_years` | `int (0..40)` | `0` | Tenor pelunasan pokok utang sejak COD (angsuran pokok tetap per tahun). Wajib `>= 1` bila `debt_ratio > 0` pada mode `project_finance`. |
| `grace_period_years` | `int \| null (0..10)` | `null` | Masa tenggang pokok pinjaman (default mengikuti `construction_years`). |
| `cost_of_equity` | `float \| null (> -1)` | `null` | Biaya ekuitas nominal untuk mendiskonto *FCFE* dan menghitung *Equity NPV*. Jika `null`, mengikuti `discount_rate`. |
| `wacc_override` | `float \| null (> -1)` | `null` | Jika diisi, dipakai sebagai tingkat diskonto *FCFF* dan *LCOE* Project Finance; jika `null`, pada mode `project_finance` dihitung otomatis `debt_ratio * debt_interest_rate + equity_ratio * effective_cost_of_equity`. |

**Aturan Penarikan Dana Konstruksi & IDC (Backend):**
- Penarikan dana JCM, Utang, dan Ekuitas dibagi merata (*pro-rata*) sepanjang `construction_years` (jika `construction_years == 0`, penarikan terjadi pada Tahun 0).
- Untuk setiap tahun konstruksi `t`:
  - `drawdown_t = debt_amount / construction_years`
  - `cumulative_debt_t = opening_balance_t + drawdown_t`
  - `idc_t = cumulative_debt_t * debt_interest_rate`
- Seluruh `IDC` didanai 100% oleh **Ekuitas** (tidak dikapitalisasi ke pokok pinjaman), sehingga `total_equity_commitment = equity_capex_amount + total_idc`.

### 2.5 Tarif, Eskalasi Bertahap, Asuransi & PPN O&M
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `fuel_escalation_step_years` | `int (>= 1)` | `1` | Interval tahun kenaikan harga bahan bakar (`1` = naik tiap tahun, `5` = naik bertahap setiap 5 tahun operasi memakai `floor((op_year - 1) / step_years)`). |
| `insurance_fraction_of_capex_incl_idc` | `float (>= 0, < 1)` | `0.0` | Biaya asuransi tahunan sebagai fraksi dari `total_capex_incl_idc`. |
| `om_vat_creditable_fraction` | `float (0..1)` | `1.0` | Porsi PPN O&M yang dapat dikreditkan. Porsi tak dapat dikreditkan menjadi pos beban tahunan `non_recoverable_om_vat`. |

### 2.6 Depresiasi & Pajak 3 Tingkat (*Tax Holiday*)
| Field JSON | Tipe | Default | Keterangan |
|---|---|---|---|
| `main_equipment_capex_share` | `float (0..1)` | `1.0` | Porsi `total_capex_incl_idc` yang dikelompokkan sebagai peralatan utama (*main equipment*). Sisanya (`1 - share`) masuk ke aset lain (*other assets*). |
| `main_equipment_useful_life_years` | `int (1..40)` | `20` | Masa manfaat depresiasi garis lurus peralatan utama. |
| `other_assets_useful_life_years` | `int (1..40)` | `15` | Masa manfaat depresiasi garis lurus aset lainnya. |
| `tax_exempt_years` | `int (0..40)` | `0` | Jumlah tahun awal masa operasi dengan tarif pajak `0%` (bebas pajak). |
| `reduced_tax_years` | `int (0..40)` | `0` | Jumlah tahun setelah masa bebas pajak yang memakai `reduced_tax_rate`. |
| `reduced_tax_rate` | `float (0..1)` | `0.0` | Tarif pajak diskon selama periode `reduced_tax_years`. |
| `corporate_tax_rate` | `float (0..1)` | `0.22` | Tarif PPh Badan standar setelah periode insentif berakhir. |

---

## 3. Kontrak Output JSON (`HybridSimulateResponse`)

Field eksisting (`finance_summary`, `cashflow_schedule`, `lcoe_breakdown`) tetap dipertahankan. Lima blok baru berikut ditambahkan pada root respons (`null` jika `finance_mode == "simple"`):

### 3.1 `project_finance_summary`
```json
{
  "finance_mode": "project_finance",
  "currency_code": "IDR",
  "construction_years": 2,
  "operation_years": 25,
  "total_project_years": 27,
  "total_capex_excl_idc": 445375000000.0,
  "total_idc": 23382187500.0,
  "total_capex_incl_idc": 468757187500.0,
  "working_capital_amount": 7972226389.22,
  "jcm_grant_amount": 89075000000.0,
  "debt_amount": 222687500000.0,
  "equity_capex_amount": 133612500000.0,
  "total_equity_commitment": 156994687500.0,
  "wacc_nominal": 0.077,
  "wacc_real": 0.045631,
  "cost_of_equity_nominal": 0.14,
  "cost_of_equity_real": 0.106796,
  "project_irr": 0.139998,
  "project_irr_status": "ok",
  "project_npv_at_wacc": 299795120692.25,
  "project_payback_years": 8.7009,
  "equity_irr": 0.229872,
  "equity_irr_status": "ok",
  "equity_npv_at_coe": 132658686698.2,
  "equity_payback_years": 6.6549,
  "average_roe_operation_years": 0.337877,
  "min_dscr": 1.7957,
  "avg_dscr": 2.9809,
  "lcoe_project_finance": 1772.7711,
  "capex_breakdown": {
    "pv": 0.0,
    "bess": 0.0,
    "biomass": 402500000000.0,
    "diesel": 0.0,
    "land_and_site": 14000000000.0,
    "development_and_consultancy": 8750000000.0,
    "bos_and_other": 0.0,
    "contingency": 20125000000.0,
    "non_recoverable_vat": 0.0,
    "idc": 23382187500.0
  }
}
```

### 3.2 `income_statement_schedule` (Array per Tahun, Tahun 1..Total)
Field per item:
`year`, `period_type` (`"construction" | "operation"`), `operation_year` (`int | null`), `net_generation_kwh`, `revenue`, `fuel_expense`, `fixed_om_expense`, `variable_om_expense`, `insurance_expense`, `non_recoverable_om_vat`, `total_opex`, `ebitda`, `depreciation_main`, `depreciation_other`, `total_depreciation`, `ebit`, `interest_expense`, `ebt`, `effective_tax_rate`, `income_tax`, `net_income_eat`, `roe`.

### 3.3 `debt_schedule` (Array per Tahun)
Field per item:
`year`, `period_type`, `operation_year`, `drawdown`, `opening_balance`, `idc`, `interest_expense`, `principal_repayment`, `closing_balance`, `debt_service`, `dscr` (`float | null`).

### 3.4 `equity_cashflow_schedule` (Array per Tahun)
Field per item:
`year`, `period_type`, `operation_year`, `capex_excl_idc_outflow`, `nopat`, `depreciation_addback`, `working_capital_outflow`, `fcff`, `cumulative_fcff`, `equity_capex_and_idc`, `net_income_eat`, `principal_repayment`, `fcfe`, `cumulative_fcfe`.

### 3.5 `subsidy_sensitivity` (Array 5 Skenario Subsidi)
5 skenario standar: `0%` (No Subsidy), `10%`, `20%` (Base atau nilai tetap), `30%`, `40%` JCM grant, dengan **`equity_ratio` tetap** sesuai input pengguna dan `debt_ratio = 1 - subsidy_ratio - equity_ratio` sebagai residual (menggunakan WACC & Cost of Equity baseline sesuai catatan referensi).  
Field per item: `label`, `subsidy_ratio`, `debt_ratio`, `equity_ratio`, `project_irr`, `project_npv_at_wacc`, `equity_irr`, `equity_npv_at_coe`, `min_dscr`, `avg_dscr`, `equity_payback_years`.

---

## 4. Kasus Uji Acuan (*Golden Benchmark* Sei Mangkei)

Digunakan sebagai tes wajib `pytest` pada backend (`services/calculation-engine/tests/hybrid/test_project_finance.py`):

- **Parameter Proyek:** Biomass 12 MW gross, auxiliary 10% (`10,8 MW` net), ketersediaan / CF `89,9%` (`7.875,24` jam/thn, generasi penuh `85.052,592 MWh/thn`), Tahun 1 operasi ramp-up `90%` (`76.547,3328 MWh`).
- **Timeline:** Konstruksi `2` tahun, Operasi `25` tahun (Total `27` tahun).
- **CAPEX:** EPC Biomass `402.500 M. IDR` (`23 M. USD * 17.500`), Land `14.000 M. IDR`, Development `8.750 M. IDR`, Contingency `5%` (`20.125 M. IDR`), VAT `11%` dengan `100%` dapat dikreditkan, Working Capital `1` bulan OPEX Tahun 1.
- **Pembiayaan:** JCM `20%`, Debt `50%`, Equity `30%`, bunga utang `7,0%`, tenor `12` tahun, Cost of Equity `14,0%`, inflasi acuan `3,0%`, WACC `7,7%`.
- **Pendapatan & Biaya:** Tarif PPA `2.050,782234 IDR/kWh`, eskalasi tarif `1%/thn`; Heat rate `4.300 kcal/kWh`, LHV `1.791 kcal/kg`, harga bahan bakar `437.500 IDR/ton`, eskalasi bahan bakar `1%` tiap `5` tahun; Fixed O&M `700.000.000 IDR/MW/thn` (eskalasi `1,5%/thn`), Variable O&M `70.000 IDR/MWh`, Asuransi `0,5%` dari CAPEX incl. IDC.
- **Depresiasi & Pajak:** Main equipment `100%` umur `20` tahun; Tax holiday `0` thn bebas pajak, `10` thn tarif `10%`, lalu `22%`.

**Target Hasil Verifikasi (`pytest`):**
- `Total CAPEX excl. IDC`: `445.375,00 M. IDR`
- `Total IDC`: `23.382,19 M. IDR`
- `Total CAPEX incl. IDC`: `468.757,19 M. IDR`
- `Total Equity Commitment`: `156.994,69 M. IDR`
- `Working Capital`: `7.972,23 M. IDR`
- `Project IRR`: `14,00%` (`0.139998`) | `Project NPV @ WACC`: `299.795,12 M. IDR` | `Project Payback`: `8,70 tahun`
- `Equity IRR`: `22,99%` (`0.229872`) | `Equity NPV @ CoE`: `132.658,69 M. IDR` | `Equity Payback`: `6,65 tahun`
- `Average ROE (Operation)`: `33,79%` (`0.337877`)
- `Min DSCR`: `1,80x` (`1.7957`) | `Avg DSCR`: `2,98x` (`2.9809`)
- `LCOE`: `1.772,77 IDR/kWh`

---

## 5. Rancangan UI Halaman 6 (Tab Ekonomi) & Halaman 8 (Dasbor Hasil)

### 5.1 Halaman 6: Tab Ekonomi (`apps/web/app/hybrid/[projectId]/economics/page.tsx`)
- **Economics Summary Strip** di bagian atas halaman (di bawah `HybridShell`) menampilkan:
  1. **Mode Keuangan:** Toggle `Mode Ringkas` vs `Mode Project Finance`.
  2. **Total CAPEX (Pre-IDC):** Penjumlahan otomatis dari CAPEX komponen aktif (`PV + BESS + Biomass + Diesel`) + lahan + development + BOS + contingency.
  3. **Struktur Pendanaan:** `JCM % / Utang % / Ekuitas %` (atau `100% Ekuitas` pada mode ringkas).
  4. **Timeline & Diskonto:** Lama konstruksi + operasi, serta `WACC` / `Cost of Equity`.
- **5 Sub-Tab Terstruktur (`role="tablist"`):**
  1. `Umum & Timeline`: Mata uang (`IDR`, `USD`, `JPY`), kurs tukar (`IDR/USD`, `JPY/USD`), inflasi acuan, masa konstruksi, masa operasi, faktor ramp-up Tahun 1.
  2. `CAPEX & PPN`: Kartu/blok **terpisah** untuk masing-masing komponen aktif (**CAPEX PV**, **CAPEX BESS**, **CAPEX Biomass**, **CAPEX Diesel**), ditambah blok **Biaya Pengembangan & Lahan** (Lahan, Development, BOS, Contingency %), **PPN CAPEX**, dan **Modal Kerja**.
  3. `Pembiayaan & Utang`: Rasio JCM/Hibah (%), Rasio Ekuitas (%), Rasio Utang otomatis (`100% - JCM% - Ekuitas%`, validasi langsung jika `< 0%`), suku bunga utang, tenor, *grace period*, Cost of Equity, dan WACC (otomatis atau override).
  4. `Tarif, O&M & Asuransi`: Mode pendapatan, tarif PPA/acuan, tarif impor/ekspor grid, eskalasi tarif & O&M, eskalasi bahan bakar + interval tahun langkah (`1` atau `5` tahun), O&M PV & BESS, asuransi tahunan, PPN O&M, penggantian inverter, umur desain nilai sisa, dan faktor emisi grid.
  5. `Depresiasi & Pajak`: Model pajak, porsi & masa manfaat depresiasi *main equipment* dan *other assets*, *tax holiday* 3 tingkat (`tax_exempt_years`, `reduced_tax_years`, `reduced_tax_rate`, `corporate_tax_rate`), serta kredit pajak investasi.

### 5.2 Halaman 8: Dasbor Hasil (`apps/web/components/hybrid/HybridDashboard.tsx`)
Ketika hasil simulasi memuat `project_finance_summary` (tidak `null`):
- Strip KPI Keuangan menampilkan kartu **Project IRR / NPV / Payback**, **Equity IRR / NPV / Payback**, **Average ROE**, **Min & Avg DSCR**, serta **Total CAPEX incl. IDC & Equity Commitment**.
- Menambahkan tab/bagian laporan:
  - **Income Statement:** Tabel tahunan Revenue, Fuel, O&M, Insurance, EBITDA, Depreciation, EBIT, Interest, Tax, Net Income (EAT), dan ROE.
  - **Debt & Equity Cash Flow:** Tabel tahunan Drawdown, IDC, Interest, Principal, DSCR, FCFF, dan FCFE.
  - **Subsidy Sensitivity:** Tabel perbandingan 5 skenario rasio subsidi (`0%` sampai `40%`).

---

## 6. Batas Kepemilikan File (Antigravity vs Muse)

Agar pengerjaan paralel bebas konflik merge:

| Agen | Cabang Git Disarankan | File yang Menjadi Tanggung Jawab Eksklusif |
|---|---|---|
| **Antigravity (Backend)** | `feat/stage-9-project-finance-backend` | `services/calculation-engine/app/api/hybrid_schemas.py`, `services/calculation-engine/app/api/hybrid.py`, `services/calculation-engine/app/hybrid/finance.py`, `services/calculation-engine/app/hybrid/project_finance.py` (baru), `services/calculation-engine/tests/hybrid/test_project_finance.py` (baru), `services/calculation-engine/tests/test_hybrid_api.py`. |
| **Muse (Frontend)** | `feat/stage-9-economics-ui` | `apps/web/lib/hybrid-types.ts`, `apps/web/lib/hybrid-api.ts`, `apps/web/lib/hybrid-storage.ts`, `apps/web/lib/economics-helpers.ts` (baru), `apps/web/app/globals.css`, `apps/web/app/hybrid/[projectId]/economics/page.tsx`, `apps/web/components/hybrid/EconomicsTabs.tsx` (atau sub-komponen tab), `apps/web/components/hybrid/HybridDashboard.tsx`, serta file tes Vitest di `apps/web/lib/`. |
