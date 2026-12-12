# Desain: Paritas Model Keuangan Project Finance, Hibah Generik, Ekspor Audit XLSX, dan Pemeliharaan Biomass

**Tanggal:** 2026-12-12  
**Status:** Disetujui pemilik  
**Acuan rujukan:** `Biomass_Power_Plant_Financial_Model_Sei_Mangkei_v14_20261211_FINAL.xlsx` (model v14, studi kasus PLTBm Sei Mangkei 12 MW EFB)

---

## 1. Maksud & Alasan

RenewableX perlu mendukung analisis keuangan Project Finance selevel model spreadsheet profesional yang dipakai pengembang energi dan pemberi pinjaman (khususnya skema proyek biomassa dan hybrid di Indonesia dengan dukungan hibah lembaga internasional dari Jepang seperti JCM, Global South, NEDO, atau skema custom).

Selama ini, mesin `project_finance.py` baru mengadopsi sekitar 75% sampai 80% logika model rujukan v14, sedangkan bagian hibah masih terkunci ke satu field `jcm_grant_ratio` tanpa mekanisme *reimbursement*, *bridge loan*, perlakuan akuntansi hibah, maupun sudut pandang IRR *net-of-grant*. Selain itu, ekspor `.xlsx` belum menyertakan laporan keuangan tahunan Project Finance dan rincian asal angka operasi energi agar auditor dapat mencocokkan perhitungan secara manual baris per baris. Di sisi teknis biomassa, parameter pemeliharaan terencana, gangguan tak terencana, dan opsi penjadwalan overhaul belum terekspos lengkap di antarmuka.

---

## 2. Keputusan Pengguna (Final)

1. **Pendekatan arsitektur (Pilihan A):** Mengembangkan mesin `services/calculation-engine/app/hybrid/project_finance.py` yang sudah ada (bukan membuat modul khusus biomassa terpisah dan bukan menulis ulang seluruh pipeline keuangan).
2. **Sumber produksi energi:** Tetap menggunakan hasil simulasi per jam (8.760 jam/tahun) dari repo, bukan rumus faktor kapasitas sederhana di Excel. Dasar penurunan angka energi (kapasitas gross, pemakaian sendiri, jam henti, heat rate, LHV, konsumsi bahan bakar) wajib ditampilkan jelas di keluaran dan ekspor.
3. **Level auditabilitas ekspor `.xlsx` (Pilihan a):** Ekspor menyajikan nilai statis terhitung per baris dan per tahun secara transparan (tanpa menulis rumus hidup Excel di dalam sel), lengkap dengan satuan dan dasar asumsi agar auditor dapat mencocokkan perhitungan secara manual.
4. **Satu instrumen hibah:** Mendukung satu instrumen hibah per skenario terlebih dahulu (bisa memilih program JCM, Global South, NEDO, atau custom). Penumpukan beberapa hibah sekaligus menjadi non-goal untuk fase berikutnya.
5. **Arti penyesuaian terhadap Excel rujukan:** Seluruh logika akuntansi dan keuangan mengikuti Excel rujukan v14. Perbedaan keluaran energi berasal dari simulasi per jam dan parameter teknis repo (karena Excel menghitung energi secara sederhana).
6. **Penjadwalan overhaul biomassa:** Menyediakan tepat 2 opsi mode penjadwalan dan pengguna wajib memilih salah satu (`operating_hours` berbasis jam operasi atau `fixed_years` berbasis interval tahun tetap).

---

## 3. Kondisi Sekarang (Temuan Kode)

Rujukan kode saat ini pada repo:
- **`services/calculation-engine/app/hybrid/project_finance.py`:**
  - Fungsi `_simulate_project_finance_scenario` (baris 230-677) dan `run_project_finance_analysis` (baris 680-864) sudah memiliki: tahun konstruksi (`construction_years`) dan operasi (`operation_years`), konvensi diskonto `t = year - 1`, IDC senior debt 100% dibiayai ekuitas, penarikan utang pro-rata, *grace period* dan cicilan pokok rata (*equal principal repayment*), DSCR = `EBITDA / (bunga + pokok)`, depresiasi garis lurus 2 kelompok aset (*main equipment* dan *other assets*), modal kerja (*working capital*) berbasis N bulan OPEX Tahun 1, pajak 3 tingkat (`tax_exempt_years`, `reduced_tax_years`, `corporate_tax_rate`) tanpa kompensasi rugi fiskal (`max(ebt, 0) * rate`), FCFF, FCFE, LCOE, serta 5 skenario sensitivitas subsidi (0% sampai 40%).
  - Kekurangan: hanya ada field tunggal `jcm_grant_ratio` yang langsung mengurangi porsi utang sejak konstruksi. Belum ada konsep `eligible_share`, `max_rate`, `cap_amount`, mode pencairan `reimbursement`, uang muka (*advance*), fasilitas *bridge loan* beserta bunga konstruksi/operasinya, 4 mode perlakuan akuntansi hibah, maupun metrik `Project IRR/NPV` versi *net-of-grant*.
- **`services/calculation-engine/app/hybrid/finance.py` & `app/api/hybrid_schemas.py`:**
  - `FinanceConfig` (baris 109-229) dan `HybridFinanceInput` (baris 361-465) menyimpan parameter Project Finance (Tahap 9) serta parameter Mode Ringkas (`finance_mode == "simple"`, termasuk `capital_grant_amount` dan `capital_grant_fraction`).
  - `resolve_lifetime_config` (baris 1308-1343) sudah membaca `scaled_biomass_overhaul_interval_years` untuk simulasi umur panjang mode `scaled_year_1`.
- **`services/calculation-engine/app/hybrid/sensitivity.py`:**
  - Mendukung analisis Tornado dan Matriks 2D (tarif listrik, harga bahan bakar, CAPEX, dll.), tetapi hanya mengembalikan metrik mode `simple` (NPV/IRR/LCOE proyek umum). Belum mengeluarkan `equity_irr`, `equity_npv_at_coe`, `min_dscr`, `avg_dscr`, maupun opsi penskalaan struktur pembiayaan saat CAPEX berubah.
- **`services/calculation-engine/app/hybrid/excel_export.py`:**
  - `build_hybrid_excel_bytes` (baris 88-486) saat ini menghasilkan 6 sheet (`Ringkasan`, `Energi_Bulanan`, `Arus_Kas_Tahunan`, `Asumsi_Konfigurasi`, dan opsional `Hasil_Sapuan`, `Sensitivitas`). Belum mengekspor sheet `Operations`, `Income_Statement`, `Debt_Schedule`, `Project_CF`, `Equity_CF`, `LCOE` Project Finance, maupun rincian sensitivitas Project Finance.
- **`services/calculation-engine/app/hybrid/biomass.py` & `apps/web/components/hybrid/ComponentInspector.tsx`:**
  - `BiomassComponent.step` (baris 1096-1112) mencatat `LifecycleEvent` bertipe `biomass_overhaul` beserta `overhaul_cost` saat `hours_since_overhaul >= overhaul_interval_operating_hours`, namun **tidak menghentikan pembangkit** (produksi pada langkah tersebut tetap berjalan).
  - Parameter `scheduled_outage_windows`, `unplanned_outage_rate`, dan `mean_time_to_repair_hours` sudah ada di `BiomassConfig` (`biomass.py` baris 196-198) dan `HybridBiomassInput` (`hybrid_schemas.py` baris 312-314), tetapi **belum diekspos di UI** `ComponentInspector.tsx` (yang saat ini baru mengekspos `overhaul_interval_operating_hours` dan `overhaul_cost` di baris 1821-1848).
  - `BiomassComponent.prepare_outage_masks` (baris 696-740) melakukan *caching* mask gangguan berdasarkan `(steps_per_year, timezone)` saja, bukan berdasarkan tahun operasi (`year`).

---

## 4. Desain Lengkap

### 4a. Objek `grant` di `FinanceConfig` dan Skema API (`HybridFinanceInput`)

Menambahkan struktur objek `grant` (di Python sebagai dataclass `GrantConfig` pada `finance.py`/`project_finance.py`, dan di Pydantic sebagai `HybridGrantInput` pada `hybrid_schemas.py`):

| Field | Tipe & Batas | Deskripsi |
| :--- | :--- | :--- |
| `program` | `"jcm" \| "global_south" \| "nedo" \| "custom"` | Pengenal program hibah (label kategori, default `"jcm"`). |
| `program_label` | `str \| None` | Nama tampilan bebas saat memilih `"custom"` atau keterangan tambahan program (opsional). |
| `target_ratio` | `float`, `[0, 1]` | Target rasio hibah terhadap `total_capex_excl_idc` (ekuivalen `Assumptions!D55`, contoh baseline 0.20). |
| `eligible_share` | `float`, `[0, 1]` | Porsi `total_capex_excl_idc` yang memenuhi syarat program hibah (`Assumptions!D110`, default `1.0`). |
| `max_rate` | `float`, `[0, 1]` | Batas persentase subsidi maksimum atas biaya eligible (`Assumptions!D111`, default `1.0`). |
| `cap_amount` | `float`, `>= 0` | Batas nominal absolut maksimum hibah dalam mata uang proyek (`0.0` berarti tanpa batas cap; `Assumptions!D112`). |
| `timing` | `"construction" \| "reimbursement"` | Waktu pencairan: `"construction"` = cair pro-rata saat konstruksi (`D113=1`); `"reimbursement"` = cair setelah konstruksi/COD dengan fasilitas *bridge loan* (`D113=2`). Default `"construction"`. |
| `reimbursement_years_after_cod` | `int`, `>= 0` | Khusus `"reimbursement"` (`D114`). `0` = cair pada tahun konstruksi terakhir; `k >= 1` = cair pada tahun proyek ke-`min(construction_years + k, total_project_years)` (`Assumptions!D118`). Default `1`. |
| `advance_fraction` | `float`, `[0, 1]` | Khusus `"reimbursement"` (`D115`). Porsi hibah yang dibayar di muka selama konstruksi sehingga tidak perlu ditalangi *bridge loan*. Default `0.0`. |
| `bridge_loan_interest_rate` | `float`, `>= 0` | Suku bunga tahunan *bridge loan* (`Assumptions!D116`, default `0.0`). |
| `accounting_mode` | `"none" \| "reduce_depreciable_base" \| "deferred_income" \| "income_at_receipt"` | Perlakuan akuntansi/pajak hibah sesuai `Assumptions!D117` (kode `0`, `1`, `2`, `3`). Default `"none"`. |

**Aturan perhitungan dana efektif (mengikuti `Assumptions!D56..D62` & `D118..D123`):**
- `grant_amount`:
  - Jika `cap_amount > 0`: `min(C * target_ratio, C * eligible_share * max_rate, cap_amount)`, dengan `C = total_capex_excl_idc`.
  - Jika `cap_amount == 0`: `min(C * target_ratio, C * eligible_share * max_rate)`.
- `effective_grant_ratio = grant_amount / C` (bila `C > 0`, selain itu `0.0`).
- **Ekuitas tetap, Utang sebagai residual:** `equity_ratio` tetap milik sponsor; jika `debt_ratio is None`, maka `debt_ratio = 1.0 - effective_grant_ratio - equity_ratio`. Validasi wajib menolak jika `debt_ratio < -1e-6` (artinya `effective_grant_ratio + equity_ratio > 100%`). Jika `debt_ratio` diisi eksplisit, `effective_grant_ratio + debt_ratio + equity_ratio` wajib berjumlah `1.0` (toleransi `1e-6`).
- **Tidak ada tabel aturan/angka default khusus per program** di kode kecuali sumber angkanya tercatat di `docs/assumptions.md`. Pilihan `program` hanya berfungsi sebagai pengenal dan label agar tidak ada angka program hibah karangan.

### 4b. Kompatibilitas Mundur (*Backward Compatibility*)

- **(Keputusan builder)** Prioritas resolusi konflik payload: jika objek `grant` dikirim eksplisit (`grant is not None`), resolver menggunakan `grant` dan mengabaikan `jcm_grant_ratio` (agar payload frontend/API yang masih menyertakan `jcm_grant_ratio` sebagai field transisi tidak memicu galat 422). Mapping otomatis dari `jcm_grant_ratio` hanya aktif saat `grant is None`.
- Payload lama yang hanya mengirim `jcm_grant_ratio` (dan `grant=None`) dipetakan otomatis di resolver menjadi:
  `GrantConfig(program="jcm", target_ratio=jcm_grant_ratio, eligible_share=1.0, max_rate=1.0, cap_amount=0.0, timing="construction", reimbursement_years_after_cod=0, advance_fraction=0.0, bridge_loan_interest_rate=0.0, accounting_mode="none")`.
- Seluruh *golden test* Tahap 9 dan proyek tersimpan lama wajib menghasilkan angka identik tanpa mengubah tes yang ada. Mode `finance_mode == "simple"` dengan `capital_grant_amount` / `capital_grant_fraction` **tidak disentuh**.

### 4c. *Bridge Loan* dan IDC (Mengikuti `Debt Schedule!C20:AF26`)

Untuk `timing == "reimbursement"`:
- `grant_cash_during_construction = grant_amount * advance_fraction` (untuk `timing == "construction"`, bernilai `grant_amount`).
- `grant_reimbursement_at_receipt = grant_amount * (1.0 - advance_fraction)` (untuk `timing == "construction"`, bernilai `0.0`).
- `bridge_facility = grant_reimbursement_at_receipt` (jika `construction_years == 0` dan `reimbursement_years_after_cod == 0`, maka diterima instan di awal proyek sehingga *bridge facility* = `0.0`).
- `receipt_year = min(construction_years + reimbursement_years_after_cod, total_years)` (bila `reimbursement_years_after_cod == 0` dan `construction_years > 0`, jatuh di tahun konstruksi terakhir).
- Untuk setiap tahun proyek `y = 1 .. total_years`:
  - **Penarikan (`bridge_drawdown`):** pro-rata `bridge_facility / construction_years` selama `y <= construction_years` (jika `construction_years == 0` dan `bridge_facility > 0`, penuh di `y == 1`).
  - **Bunga masa konstruksi (`bridge_idc`):** jika `y <= construction_years`, `(opening + bridge_drawdown) * bridge_loan_interest_rate`. Total `bridge_idc` ditambahkan ke `total_idc` bersama `senior_idc` dan **100% dibiayai ekuitas** (sesuai `Equity CF & IRR!C12`).
  - **Bunga masa operasi (`bridge_interest_expensed`):** jika `y > construction_years`, `opening * bridge_loan_interest_rate`. Dibebankan pada `EBT` di Laporan Laba Rugi (`Income statement!C39`), dan **tidak** dimasukkan ke penyebut DSCR Senior Debt (`Debt Schedule!C18`).
  - **Pelunasan pokok *bridge* (`bridge_principal_repayment`):** jika `y == receipt_year`, melunasi `opening + bridge_drawdown` penuh dengan kas dari pencairan *reimbursement* hibah (`Debt Schedule!C25`).
  - **Saldo penutup:** `opening + bridge_drawdown - bridge_principal_repayment`.
- Cek keseimbangan sumber dan penggunaan dana konstruksi: `grant_cash_during_construction + bridge_facility + debt_amount + equity_capex_amount == total_capex_excl_idc`.

### 4d. Mode Akuntansi Hibah (Mengikuti `Income statement!C20:C38`, `Project CF & IRR!C20:C22`, `Equity CF & IRR!C20:C22`)

Empat nilai `accounting_mode`:
1. **`"none"` (`0`):** Dasar depresiasi aset = `total_capex_incl_idc`. Tidak ada pendapatan hibah di Laba Rugi.
2. **`"reduce_depreciable_base"` (`1`):** Dasar depresiasi aset = `max(total_capex_incl_idc - grant_amount, 0.0)` (`Assumptions!D119`). Pajak atas pendapatan operasional lebih besar karena penyusutan berkurang. Tidak ada baris pendapatan hibah di Laba Rugi.
3. **`"deferred_income"` (`2`):** Dasar depresiasi aset tetap `total_capex_incl_idc`. Selama tahun operasi `op_y = 1 .. main_equipment_useful_life_years`, diakui `grant_income_pnl = grant_amount / main_equipment_useful_life_years` (`Income statement!C38`).
4. **`"income_at_receipt"` (`3`):** Dasar depresiasi aset tetap `total_capex_incl_idc`. Seluruh `grant_amount` diakui sebagai `grant_income_pnl` pada satu tahun proyek yaitu `max(receipt_year, construction_years + 1)` (`Income statement!C38`).

Dampak `grant_income_pnl` dan `bridge_interest_expensed` di Laporan Laba Rugi dan Arus Kas:
- **Dasar Asuransi (`insurance_exp`):** Mengikuti Excel v14 (`Income statement!E15` yang merujuk `Assumptions!$D$49`), asuransi **selalu** dihitung dari `total_capex_incl_idc * insurance_fraction_of_capex_incl_idc`, dan **tidak** ikut berkurang saat `accounting_mode == "reduce_depreciable_base"`. Variabel `insurance_base` dan `depreciable_base` harus dipisahkan di `project_finance.py`.
- **EBT:** `ebt = ebit - senior_interest_expense - bridge_interest_expensed + grant_income_pnl` (`Income statement!C25`).
- **Pajak Badan:** `income_tax = max(ebt, 0.0) * effective_tax_rate`, sehingga `eat = ebt - income_tax`.
- **FCFE (`Equity CF & IRR`):** `fcfe = -equity_capex_and_idc - wc_outflow + eat + total_dep - senior_principal_repayment + grant_reimbursement_received - bridge_principal_repayment - grant_income_pnl`. (Uang muka atau hibah saat konstruksi tidak masuk sebagai arus kas masuk ke ekuitas karena langsung menutup CAPEX konstruksi dan mengurangi fasilitas utang/bridge; `grant_income_pnl` dikeluarkan karena non-kas, sementara efek pajaknya sudah tercermin dalam `eat`).
- **FCFF Versi *Net-of-Grant* (`Project CF & IRR` baris 20-29):**
  - `grant_cash_received(y)` = `(grant_cash_during_construction / construction_years)` selama masa konstruksi (atau penuh di Tahun 1 jika `construction_years == 0`) ditambah `grant_reimbursement_at_receipt` pada `y == receipt_year`.
  - `grant_income_tax(y)` = `grant_income_pnl(y) * effective_tax_rate(y)` untuk tahun operasi (`Project CF & IRR!C21`).
  - `fcff_after_grant(y) = fcff_gross(y) + grant_cash_received(y) - grant_income_tax(y)`.

### 4e. Tambahan Output pada `ProjectFinanceSummary` dan Jadwal

Menambah field pada `ProjectFinanceSummary` (tetap mempertahankan seluruh field lama beserta artinya):
- `grant_program`, `grant_program_label`, `grant_effective_ratio`, `grant_amount` (tetap mengisi `jcm_grant_amount = grant_amount` demi kompatibilitas).
- `grant_cash_during_construction`, `grant_reimbursement_at_receipt`, `grant_receipt_year`.
- `bridge_loan_facility`, `senior_idc`, `bridge_idc` (dengan `total_idc = senior_idc + bridge_idc`).
- `depreciable_base` (`total_capex_incl_idc` dikurangi `grant_amount` jika `accounting_mode == "reduce_depreciable_base"`).
- `project_irr_net_of_grant`, `project_irr_net_of_grant_status`, `project_npv_at_wacc_net_of_grant`, `project_payback_years_net_of_grant`, `project_irr_uplift_from_grant`.
- Tambahan kolom pada jadwal per tahun:
  - `IncomeStatementRow`: `bridge_interest_expense`, `grant_income_recognized`.
  - `DebtScheduleRow`: `bridge_drawdown`, `bridge_opening_balance`, `bridge_idc`, `bridge_interest_expense`, `bridge_principal_repayment`, `bridge_closing_balance`.
  - `EquityCashFlowRow`: `grant_cash_received`, `grant_tax_outflow`, `fcff_net_of_grant`, `cumulative_fcff_net_of_grant`, `bridge_principal_repayment`, `grant_income_non_cash_deduction`.

### 4f. Sensitivitas Project Finance (`sensitivity.py` dan `project_finance.py`)

Menambahkan keluaran analisis sensitivitas khusus Project Finance saat `finance_mode == "project_finance"`:
- **(Keputusan builder) Kontrak API & keterisian `Sensitivitas_PF` otomatis:**
  - `run_project_finance_analysis` menghitung otomatis `driver_sensitivity` (3 variabel x 5 titik `(-0.10, -0.05, 0.0, +0.05, +0.10)`) langsung di dalam `ProjectFinanceResult` (sama seperti `subsidy_sensitivity`, tanpa perlu menjalankan simulasi ulang 8.760 jam), sehingga sheet `Sensitivitas_PF` di `excel_export.py` **selalu terisi** dari `simulation_result` meskipun pengguna belum membuka tab Sensitivitas secara terpisah.
  - Pada `POST /v1/hybrid/sensitivity` (`HybridSensitivityRequest` / `sensitivity.py`), kontrak lama (`base`, `variables`, `matrix`) **dipertahankan utuh** agar tidak merusak Mode Ringkas maupun `SensitivityTab.tsx`; ditambahkan field opsional `capex_sensitivity_mode` pada request dan blok opsional `project_finance_sensitivity` pada respons saat `finance_mode == "project_finance"`.
- **Variabel shock 1 arah:** Tarif PPA (`electricity_tariff`), Harga bahan bakar (`biomass_fuel_price` yang menggeser total harga mendarat `fuel_price_per_ton + logistics_cost_per_ton`, dan `diesel_fuel_price`), serta Investasi awal (`capex_total`), dengan rentang bawaan mengikuti Excel `(-0.10, -0.05, 0.0, +0.05, +0.10)`.
- **Cakupan pos saat shock `capex_total`:** Menggeser seluruh pos CAPEX pre-IDC secara seragam (`pv`, `bess`, `biomass`, `diesel`, `electrical` SLD, `land_and_site`, `development_and_consultancy`, `bos_and_other`, `component_capex_breakdown`, `boq_packages`), sedangkan `grant.cap_amount` tetap dalam nilai nominal absolut mata uang proyek (mengikuti `Assumptions!D112`).
- **Dua mode shock CAPEX (`capex_sensitivity_mode`):**
  1. `"scale_with_capex"` (default, mengikuti Excel v14): perubahan CAPEX ikut menskalakan nominal hibah (mengikuti `eligible_share`, `max_rate`, `cap_amount`), nominal *debt*, *bridge*, *equity*, IDC, depresiasi, dan asuransi.
  2. `"hold_financing_constant"` **(Keputusan builder)**: nilai nominal utang, hibah, IDC, depresiasi, dan asuransi ditahan konstan pada base case (`summary.total_capex_incl_idc` / `depreciable_base`), sehingga selisih biaya investasi ditanggung ekuitas.
- **Metrik keluaran per titik shock:** `project_irr`, `project_npv_at_wacc`, `project_irr_net_of_grant`, `project_npv_at_wacc_net_of_grant`, `equity_irr`, `equity_npv_at_coe`, `min_dscr`, `avg_dscr`, dan `lcoe_project_finance`.
- **Tabel sensitivitas struktur subsidi (0%, 10%, 20%, 30%, 40%):** tetap menggunakan `SubsidySensitivityScenario`, diperbarui agar menjalankan seluruh aturan `GrantConfig` (batas `eligible_share`, `max_rate`, `cap_amount`, *bridge loan*, dan `accounting_mode`), dan ikut mengeluarkan `project_irr_net_of_grant` serta `project_npv_at_wacc_net_of_grant`.
  - **Depreciable base & asuransi pada skenario subsidi:** Mengikuti Excel v14 (`Sensitivity Analysis!O64:O68`), tiap skenario 0%..40% menghitung `depreciable_base` menggunakan IDC masing-masing skenario dikurangi `grant_amount` skenario (bila `accounting_mode == "reduce_depreciable_base"`), sementara asuransi tetap pada base case. Khusus pemanggilan legacy tanpa fitur v14 (`grant is None` dan hanya `jcm_grant_ratio`, dengan `timing == "construction"` dan `accounting_mode == "none"`), `operating_capex_incl_idc_override` tetap ditahan pada `summary.total_capex_incl_idc` agar *golden test* Tahap 9 tidak berubah.

### 4g. Pemeliharaan & Overhaul Biomass (`biomass.py` dan `ComponentInspector.tsx`)

1. **Dua mode penjadwalan overhaul wajib pilih (`overhaul_schedule_mode`):**
   - `overhaul_schedule_mode: Literal["operating_hours", "fixed_years"] = "operating_hours"` (default `"operating_hours"` untuk menjaga kompatibilitas payload lama; pada UI baru di form Biomass, dropdown/radio wajib menampilkan dan meminta pemilihan salah satu mode).
   - **Mode `"operating_hours"`:** memakai `overhaul_interval_operating_hours`, `overhaul_cost`, ditambah parameter opsional baru `overhaul_downtime_days: float = 0.0` (default `0.0` agar simulasi lama tanpa downtime tidak berubah). Ketika jam operasi tercapai dan `overhaul_downtime_days > 0`, unit otomatis memicu keadaan henti (`outage`) selama `overhaul_downtime_days * 24` jam ke depan sambil mencatat `LifecycleEvent("biomass_overhaul", ...)`.
   - **Mode `"fixed_years"`:** memakai `overhaul_interval_years: int` (misal setiap 5 tahun), `overhaul_first_year: int | None` (default sama dengan `overhaul_interval_years`), `overhaul_start_day: int = 1` (hari dalam tahun `1..365`), `overhaul_downtime_days: float` (misal 15 atau 30 hari), dan `overhaul_cost: float`. Pada setiap tahun proyek yang jatuh tempo (`year >= first_year` dan `(year - first_year) % interval_years == 0`), jendela downtime overhaul menghentikan unit selama `overhaul_downtime_days` hari mulai `overhaul_start_day` dan mencatat `LifecycleEvent("biomass_overhaul", ...)` dengan biaya `overhaul_cost`.
   - **Catatan implementasi mask outage, lintas tahun, dan mode cepat `(Keputusan builder)`:**
     - `BiomassComponent.prepare_outage_masks` diperluas untuk menerima parameter `year` sehingga jadwal `fixed_years` maupun *carryover* sisa jam henti overhaul yang melintasi batas tahun ke-`y` -> `y+1` (pada mode `"operating_hours"` dengan `initial_biomass_state` maupun `"fixed_years"` yang dimulai akhir Desember) diproses secara persis tanpa melanggar batas hari `1..365` pada `ScheduledOutageWindow`.
     - Jika pengguna memasukkan tanggal mulai + durasi hari untuk `scheduled_outage_windows` di bulan Desember yang melewati hari ke-365, UI/resolver otomatis memecahnya (*wrap*) menjadi dua jendela (`start..365` dan `1..sisa`).
   - **Sinkronisasi mode `scaled_year_1` dan `enable_multi_year_degradation`:** di `resolve_lifetime_config` dan `lifetime.py` (`run_scaled_lifetime_from_year_1` dan `run_degraded_lifetime_from_year_1`), kedua jalur cepat diperbarui agar mendukung `overhaul_schedule_mode == "fixed_years"` beserta `overhaul_first_year`, `overhaul_cost`, dan `overhaul_downtime_days`. Pada tahun overhaul di mode cepat, produksi dan konsumsi bahan bakar Biomass diskalakan proporsional dengan `(8760 - jam_henti_overhaul) / 8760` agar eksekusi tetap cepat (sedangkan mode `full_hourly` memodelkan *backfill* Grid/BESS per jam).
   - **Pelacakan metrik audit per tahun (Fase 2 -> Fase 4) `(Keputusan builder)`:** Menambah field `scheduled_outage_hours`, `overhaul_downtime_hours`, `unplanned_outage_hours`, `biomass_operating_hours`, `biomass_gross_generation_kwh`, `effective_heat_rate_kj_per_kwh`, dan `effective_lhv_mj_per_kg` pada `BiomassSummary`, `YearlyTechnicalResult`, serta serialisasi `lifetime_summary.yearly` (dengan nilai fallback `None` / turunan kapasitas untuk `simulation_result` proyek tersimpan lama).

2. **Eksposur parameter Maintenance di UI (`ComponentInspector.tsx`):**
   Menambahkan sub-bagian **"Maintenance & Overhaul"** di panel konfigurasi Biomass berisi:
   - Pemeliharaan terencana tahunan (*Scheduled Maintenance*): daftar jendela pemeliharaan berbasis hari mulai dan durasi hari (default 1 baris; mendukung beberapa baris serta mempertahankan jendela berbasis `start_hour_of_year` bila ada dari konfigurasi lama agar tidak tertimpa diam-diam) yang dipetakan ke `scheduled_outage_windows` **(Keputusan builder)**.
   - Gangguan tak terencana (*Unplanned Outage*): input `unplanned_outage_rate` (dalam %) dan `mean_time_to_repair_hours` (dalam jam).
   - Pemilih mode Overhaul (`Per Jam Operasi` vs `Per Tahun Tetap`) beserta field spesifik mode aktif (`overhaul_interval_operating_hours` vs `overhaul_interval_years`, `overhaul_first_year`, `overhaul_start_day`), `overhaul_downtime_days`, dan `overhaul_cost`.

### 4h. Ekspor Audit XLSX (`excel_export.py`)

Ketika hasil simulasi memiliki blok `project_finance` (atau mode biomass PF aktif), `build_hybrid_excel_bytes` menambahkan sheet audit dengan nilai terhitung per baris per tahun (format angka rapi, satuan eksplisit, tanpa rumus Excel hidup):
1. **`Operations` `(Keputusan builder: merujuk unit Biomass + kolom ringkasan sistem Hybrid)`:** Per tahun (`1..total_years`, menandai Konstruksi vs Operasi Yr N): untuk unit Biomass (jika aktif) menampilkan kapasitas terpasang gross (kW & MW), pemakaian sendiri (% & kW), kapasitas neto (kW & MW), jam kalender (8.760), jam henti maintenance terencana, jam henti overhaul, jam gangguan tak terencana, jam operasi efektif, faktor ramp-up (%), faktor kapasitas efektif (%), produksi energi gross dan neto (kWh & MWh), *heat rate* efektif (kcal/kWh & kJ/kWh), LHV efektif bahan bakar (kcal/kg & MJ/kg), konsumsi bahan bakar (kg/kWh & ton/tahun), serta laju umpan rata-rata (ton/jam); ditambah kolom ringkasan sistem Hybrid (PV kWh, BESS discharge kWh, Diesel kWh, Grid import/export kWh, Total beban terlayani kWh) bila komponen tersebut aktif.
2. **`Income_Statement`:** Pendapatan listrik/penghematan, beban bahan bakar, O&M tetap, O&M variabel, asuransi, PPN O&M tidak dapat dikreditkan, Total OPEX, EBITDA, Depresiasi (aset utama, aset lain, total), EBIT, Bunga Senior Debt, Bunga Bridge Loan (operasi), Pendapatan Hibah Diakui (mode 2/3), EBT, Tarif Pajak Efektif (%), PPh Badan, Laba Bersih (EAT), dan ROE (%).
3. **`Debt_Schedule`:** Bagian Senior Debt (Drawdown, Opening, IDC, Bunga Operasi, Angsuran Pokok, Closing, Debt Service, DSCR) dan Bagian Bridge Loan Hibah (Drawdown, Opening, IDC Bridge, Bunga Operasi Bridge, Pelunasan saat pencairan hibah, Closing).
4. **`Project_CF`:** Bagian Unlevered Gross CAPEX (CAPEX excl. IDC, Working Capital, NOPAT, Add-back Depresiasi, FCFF, Kumulatif FCFF) dan Bagian Net-of-Grant (Pencairan Kas Hibah, Pajak atas Pendapatan Hibah, FCFF After-Grant, Kumulatif FCFF After-Grant), plus blok ringkasan IRR, NPV @ WACC, dan Payback untuk kedua sudut pandang.
5. **`Equity_CF`:** Ekuitas CAPEX + 100% IDC (Senior + Bridge), Modal Kerja, EAT, Add-back Depresiasi, Pengurangan Pokok Utang Senior, Penyesuaian Hibah & Bridge (Pencairan Reimbursement, Pelunasan Pokok Bridge, Deduksi Non-Kas Pendapatan Hibah), FCFE, Kumulatif FCFE, serta ringkasan Equity IRR, Equity NPV @ Cost of Equity, Equity Payback, dan Avg ROE.
6. **`LCOE_PF`:** Diskonto WACC nominal, faktor diskonto `(1/(1+r)^(year-1))`, rincian biaya tahunan (CAPEX excl. IDC, Fuel, Fixed O&M, Var O&M, Insurance, Working Capital, Non-rec O&M VAT), energi terjual/neto (kWh & MWh), PV biaya, PV energi, serta hasil LCOE per kWh dan per MWh.
7. **`Sensitivitas_PF`:** Tabel hasil shock 1 arah (Tarif PPA, Harga Fuel, CAPEX) beserta metrik Project IRR (Gross & Net-of-Grant), Project NPV, Equity IRR, Equity NPV, Min DSCR, Avg DSCR, dan LCOE; ditambah tabel 5 skenario rasio subsidi (0% sampai 40%).
8. **`Asumsi_Keuangan`:** Daftar lengkap seluruh parameter aktif (mata uang, kurs FX, timeline, teknis, CAPEX/PPN, modal kerja, struktur dana, hibah & bridge loan, tarif & eskalasi, O&M, depresiasi, pajak 3-tier), lengkap dengan nilai, satuan, dan **kolom Sumber Nilai** (`Input Pengguna`, `Default Sistem`, atau `Preset Referensi`) serta catatan non-bankable sesuai aturan UI/produk.

### 4i. Antarmuka Pengguna (`apps/web`)

- Halaman **Economics** (`apps/web/app/hybrid/[projectId]/economics/page.tsx`):
  - Saat `finance_mode === "project_finance"`, tampilkan formulir terstruktur selevel sheet `Assumptions`: Mata Uang & Kurs Referensi (IDR/USD, JPY/USD), Timeline & Ramp-up, Rincian CAPEX & PPN, Modal Kerja, Struktur Pendanaan (Equity tetap, Utang residual), Panel **Subsidy / Grant & Bridge Loan** (pilihan program JCM/Global South/NEDO/Custom, target ratio, eligible share, max rate, cap, timing construction vs reimbursement, tahun pasca-COD, advance %, bunga bridge loan, mode akuntansi), Asuransi, PPN O&M, Depresiasi 2 kelompok, dan Pajak 3-tier.
  - Seluruh kalkulasi tetap dilakukan di backend (`services/calculation-engine/`); frontend hanya melakukan format tampilan mata uang/kurs dan menampilkan label sumber nilai (input pengguna / default / eksternal) tanpa klaim *bankable*.
- Pembaruan tipe & persistensi (`apps/web/lib/hybrid-types.ts`, `hybrid-api.ts`, `hybrid-storage.ts`, `project-persistence.ts`, `economics-helpers.ts`):
  - Pemetaan state lokal <-> payload API mengikuti aturan `stableJsonStringify` (karena Postgres `jsonb` mengurutkan ulang key) dan tetap mendukung proyek tersimpan versi lama.
  - Helper UI `deriveDebtRatio` dan `fundingRatioError` di `economics-helpers.ts` diperbarui agar menghitung `effective_grant_ratio` (memperhitungkan `eligible_share`, `max_rate`, dan `cap_amount`) sehingga pratinjau utang residual dan validasi rasio di halaman Economics 100% cocok dengan backend. Saat pengguna mengubah parameter hibah di Economics, `grant.target_ratio` diperbarui sekaligus menjaga sinkronisasi atau migrasi nilai dari `jcm_grant_ratio` proyek lama.

---

## 5. Strategi Verifikasi & Tes

1. **Tes Kesetaraan Keuangan Excel v14 (`services/calculation-engine/tests/hybrid/test_project_finance_grant.py`):**
   - Menyuntikkan `YearlyTechnicalResult` sintetis yang identik dengan angka operasi Excel v14 (Konstruksi 2 tahun, Operasi 25 tahun; Op Yr 1 = `76.547,3328 MWh` & `183.781,9827 ton`, Op Yr 2..25 = `85.052,5920 MWh` & `204.202,2030 ton`), dengan CAPEX, FX, pajak 3-tier, dan `GrantConfig` v14 baseline (`program="jcm"`, `target_ratio=0.20`, `eligible_share=1.0`, `max_rate=0.50`, `cap_amount=0`, `timing="reimbursement"`, `reimbursement_years_after_cod=1`, `advance_fraction=0.0`, `bridge_loan_interest_rate=0.08`, `accounting_mode="reduce_depreciable_base"`).
   - Memverifikasi nilai penuh hasil `openpyxl data_only=True`:
     - `total_capex_excl_idc`: `445.375,00` M IDR
     - `senior_idc`: `23.382,1875` M IDR, `bridge_idc`: `10.689,00` M IDR, `total_idc`: `34.071,1875` M IDR
     - `total_capex_incl_idc`: `479.446,1875` M IDR
     - `grant_amount`: `89.075,00` M IDR, `bridge_loan_facility`: `89.075,00` M IDR
     - `debt_amount`: `222.687,50` M IDR, `equity_capex_amount`: `133.612,50` M IDR, `total_equity_commitment`: `167.683,6875` M IDR
     - `working_capital_amount`: `4.980,3827` M IDR
     - `depreciable_base`: `390.371,1875` M IDR
     - `min_dscr`: `1,83659x`, `avg_dscr`: `2,96091x`
     - `project_irr` (Gross CAPEX): `13,8916%`, `project_npv_at_wacc`: `286.751,4227` M IDR, `project_payback_years`: `8,6526` tahun
     - `project_irr_net_of_grant`: `16,4578%`, `project_npv_at_wacc_net_of_grant`: `363.544,9161` M IDR
     - `equity_irr`: `21,5286%`, `equity_npv_at_coe`: `114.708,0836` M IDR, `equity_payback_years`: `6,9517` tahun, `average_roe_operation_years`: `31,8337%`
     - `lcoe_project_finance`: `1.294,4773` IDR/kWh
   - Juga menguji variasi `accounting_mode` (`"none"`, `"deferred_income"`, `"income_at_receipt"`), `advance_fraction > 0`, `reimbursement_years_after_cod = 0`, dan `cap_amount > 0`.
2. **Tes Jembatan Energi Biomass (`test_biomass_energy_bridge`):**
   - Menjalankan simulasi 8.760 jam untuk profil baseload 12.000 kW, `auxiliary_consumption_fraction = 0.10`, `plant_heat_rate_kj_per_kwh = 17.991,2` (4.300 kcal/kWh), LHV `1.791 kcal/kg`, dan memverifikasi konsistensi aljabar antara jam operasi, faktor kapasitas efektif, konsumsi bahan bakar, dan dampak *scheduled maintenance* / *outage*.
3. **Uji Lintas Skala (aturan `AGENTS.md`):**
   - Menjalankan simulasi + Project Finance di dua ekstrem kapasitas: skala kecil (`300 kW`) dan skala besar (`15.000 kW` / 15 MW).
4. **Tes Overhaul 2 Mode:**
   - Memastikan mode default (`"operating_hours"`, `overhaul_downtime_days=0.0`) identik dengan perilaku sebelumnya.
   - Memverifikasi bahwa saat `overhaul_downtime_days > 0` (di mode `"operating_hours"` maupun `"fixed_years"`), output kWh tahun terjadinya overhaul turun secara proporsional dan `LifecycleEvent("biomass_overhaul")` tercatat di tahun yang tepat.
5. **Tes Sensitivitas, Ekspor XLSX, dan Regresi:**
   - Menguji angka sensitivitas terhadap baseline Excel (`Tariff +-10%`, `Fuel +-10%`, `CAPEX +-10%`, serta 5 skenario subsidi 0% sampai 40%).
   - Menguji pembuatan bytes `.xlsx` dengan sheet baru (`Operations`, `Income_Statement`, `Debt_Schedule`, `Project_CF`, `Equity_CF`, `LCOE_PF`, `Sensitivitas_PF`, `Asumsi_Keuangan`) tanpa error saat dibaca kembali oleh `openpyxl`.
   - Seluruh *golden test* lama dan Mode Ringkas (`topology_mode == "simple"`, `finance_mode == "simple"`) wajib lulus tanpa perubahan angka.

---

## 6. Non-Goals

- Penumpukan beberapa hibah sekaligus dalam satu proyek (*grant stacking*).
- Penulisan rumus hidup Excel (`=SUM(...)`, `=IRR(...)`) di dalam file `.xlsx` ekspor.
- Perubahan perhitungan atau perilaku pada mode keuangan sederhana (`finance_mode == "simple"`).
- Pengambilan data aturan resmi subsidi per program hibah dari API eksternal atau memasukkan angka aturan program secara sepihak tanpa referensi `docs/assumptions.md`.
- Memindahkan rumus kalkulasi finansial, pajak, atau energi ke frontend.

---

## 7. Anti-Goals

- Mengubah hasil angka proyek lama secara tidak sengaja (merusak *backward compatibility*).
- Menampilkan klaim bahwa hasil simulasi awal sudah *bankable* atau dijamin secara komersial di UI maupun laporan ekspor.
- Mengisi batas `max_rate` atau `cap_amount` bawaan program Global South / NEDO secara karangan tanpa sumber resmi yang terdokumentasi.

---

## 8. Pendekatan yang Dipertimbangkan

- **Pendekatan A (Dipilih):** Mengembangkan `services/calculation-engine/app/hybrid/project_finance.py` yang sudah ada. Dipilih karena ~75% struktur Project Finance sudah terimplementasi dan teruji, serta menjaga satu mesin keuangan yang melayani pembangkit Biomass tunggal maupun sistem Hybrid PV+BESS+Biomass+Diesel+Grid.
- **Pendekatan B (Ditolak):** Membuat modul keuangan baru khusus Biomass yang terpisah dari `project_finance.py`. Ditolak karena menciptakan dua mesin keuangan paralel yang rawan menyimpang dan membuat proyek hybrid tidak mendapatkan fitur hibah/bridge loan.
- **Pendekatan C (Ditolak):** Menulis ulang seluruh mesin keuangan `finance.py` dan `project_finance.py` menjadi satu pipeline baru bergaya spreadsheet. Ditolak karena berisiko tinggi memecahkan Mode Ringkas dan seluruh *golden test* yang sudah stabil.

---

## 9. Kontrak API & Database

- Dokumen ini menetapkan kontrak penambahan field pada `HybridFinanceInput` (objek opsional `grant`, opsi sensitivitas PF), `HybridBiomassInput` (`overhaul_schedule_mode`, `overhaul_interval_years`, `overhaul_first_year`, `overhaul_start_day`, `overhaul_downtime_days`), serta struktur keluaran baru pada `ProjectFinanceSummary`, baris jadwal (`IncomeStatementRow`, `DebtScheduleRow`, `EquityCashFlowRow`), respons sensitivitas PF, dan sheet ekspor `.xlsx`.
- **Database Supabase (`supabase/migrations/0003_hybrid_persistence.sql`):** Tabel `public.hybrid_projects` menyimpan seluruh konfigurasi proyek di kolom `config_json jsonb` (baris 29-30) dan hasil eksekusi di `hybrid_simulation_runs` / `hybrid_analysis_artifacts`. Karena berbasis `jsonb`, penambahan parameter baru bersifat *additive* dan opsional sehingga **tidak memerlukan migrasi kolom tabel SQL baru**, dengan syarat komponen UI/persistensi memakai nilai default aman saat memuat proyek versi lama dan memakai `stableJsonStringify` saat membandingkan konfigurasi lokal vs cloud.

---

## 10. Fase Implementasi Usulan (1 Fase = 1 PR)

1. **Fase 1 (PR Kontrak & Mesin Keuangan Inti):** `GrantConfig`, pemetaan `jcm_grant_ratio`, *bridge loan*, 4 mode akuntansi hibah, metrik *net-of-grant*, skema `HybridFinanceInput`, plus tes kesetaraan Excel v14 dan regresi *golden test*.
2. **Fase 2 (Teknis Pemeliharaan & Overhaul Biomass):** 2 mode overhaul (`operating_hours` vs `fixed_years`) termasuk downtime per tahun di `biomass.py`, sinkronisasi `lifetime.py`, tes jembatan energi, tes lintas skala (300 kW dan 15 MW), dan tes kedua mode overhaul.
3. **Fase 3 (Sensitivitas Project Finance):** Ekstensi `sensitivity.py` dan `SubsidySensitivityScenario` dengan opsi `capex_sensitivity_mode` serta metrik Equity IRR/NPV dan DSCR, plus tes sensitivitas terhadap baseline Excel.
4. **Fase 4 (Ekspor Audit XLSX):** Penambahan 8 sheet audit (`Operations`, `Income_Statement`, `Debt_Schedule`, `Project_CF`, `Equity_CF`, `LCOE_PF`, `Sensitivitas_PF`, `Asumsi_Keuangan`) di `excel_export.py` plus tes ekspor.
5. **Fase 5 (Antarmuka Web):** Form input Grant & Project Finance di halaman Economics (`apps/web/app/hybrid/[projectId]/economics/page.tsx`), sub-bagian "Maintenance & Overhaul" di `ComponentInspector.tsx`, tipe/API/persistensi, dan verifikasi E2E Mode Terang & Gelap.

---

## 11. Diserahkan ke Builder

- Penamaan persis kode kolom, urutan baris/kolom internal, dan format angka desimal pada sheet baru di `excel_export.py` (selama lengkap dengan satuan, periode, dan nilai per tahun).
- Penentuan nama internal helper/field DTO minor dan struktur komponen UI pembantu di halaman Economics maupun `ComponentInspector.tsx`.
- Pengaturan toleransi numerik spesifik dalam tes kesetaraan Excel (`pytest.approx` dengan toleransi wajar sesuai presisi *floating-point*).

---

## 12. Hasil Verifikasi Rumus Excel (Langkah 1) & Pertanyaan Terbuka

Seluruh rumus kunci pada file rujukan v14 telah diverifikasi langsung menggunakan `openpyxl` (`data_only=False` dan `data_only=True`):
- `Assumptions!D59` menghitung hibah efektif dengan `IF(D112>0, MIN(D47*D55, D47*D110*D111, D112), MIN(D47*D55, D47*D110*D111))`; nilai baseline `89.075` M IDR.
- `Assumptions!D113=2` (reimbursement), `D114=1` (cair tahun proyek ke-3), `D115=0` (advance 0%), `D116=0.08` (bunga bridge 8%/thn), `D117=1` (kurangi basis depresiasi dari `479.446,1875` menjadi `390.371,1875` M IDR).
- `Debt Schedule!C21:AF26` memverifikasi penarikan pro-rata *bridge loan*, kapitalisasi bunga konstruksi ke IDC (`3.563` + `7.126` = `10.689` M IDR), pembebanan bunga pasca-COD ke P&L (`7.126` M IDR di Thn 3), dan pelunasan penuh saat `y == D118`.
- `Sensitivity Analysis` memverifikasi shock tarif, bahan bakar, dan CAPEX pada rentang `-10%`, `-5%`, `0%`, `+5%`, `+10%`, serta blok subsidi `0%..40%` yang mempertahankan `equity_ratio = 30%`.

**Keputusan final pemilik atas pertanyaan terbuka:**

1. **Dampak `overhaul_downtime_days > 0` pada mode cepat (`scaled_year_1` & `enable_multi_year_degradation`):** Dipilih **Opsi 1 (Penskalaan Proporsional)**, yaitu energi dan bahan bakar Biomass pada tahun overhaul di mode cepat diskalakan proporsional `(8760 - jam_henti_overhaul) / 8760` agar simulasi tetap cepat. Simulasi penuh per jam tetap tersedia jika pengguna memilih `full_hourly`.
2. **Cakupan shock harga bahan bakar (`biomass_fuel_price`):** Dipilih **Harga Total (`fuel_price_per_ton + logistics_cost_per_ton`)**, sehingga shock `+-5% / +-10%` pada sensitivitas Biomass menggeser `biomass_fuel_cost` dan `biomass_logistics_cost` secara bersamaan (selaras dengan satu angka `Fuel price at COD` pada Excel rujukan).
