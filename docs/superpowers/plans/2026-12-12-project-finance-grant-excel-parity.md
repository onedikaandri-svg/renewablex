# Paritas Model Keuangan Project Finance, Hibah Generik, Ekspor Audit XLSX, dan Pemeliharaan Biomass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Meningkatkan mesin Project Finance, pemodelan pemeliharaan/overhaul Biomass, sensitivitas, ekspor audit `.xlsx`, dan antarmuka Economics RenewableX agar setara dengan model Excel rujukan v14 (dengan instrumen hibah generik: JCM, Global South, NEDO, custom) tanpa memutus kompatibilitas mundur.

**Architecture:** Mengembangkan `services/calculation-engine/app/hybrid/project_finance.py`, `finance.py`, `biomass.py`, `sensitivity.py`, dan `excel_export.py` secara bertahap (1 fase = 1 PR dari branch baru `feat/...` berbasis `origin/main`), lalu menghubungkannya ke skema API (`app/api/hybrid_schemas.py`) dan antarmuka Next.js (`apps/web/`). Seluruh perhitungan tetap deterministik di backend Python.

**Tech Stack:** Python 3.11+, FastAPI, Pydantic v2, NumPy, OpenPyXL, Pytest; TypeScript, Next.js 16, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-12-project-finance-grant-excel-parity-design.md`

---

## Global Constraints

- Dilarang menggunakan em dash atau en dash di kode, komentar, pesan galat, dokumen, maupun teks UI (pakai koma, titik, titik dua, atau tanda kurung).
- Semua rumus energi, kelistrikan, emisi, dan finansial wajib di `services/calculation-engine/`; frontend hanya format angka/satuan.
- Payload lama dan Mode Ringkas (`topology_mode == "simple"`, `finance_mode == "simple"`) wajib tetap backward-compatible dan lulus seluruh golden test lama tanpa perubahan angka.
- Tidak ada angka default aturan per program hibah (JCM/Global South/NEDO) yang dikarang tanpa sumber di `docs/assumptions.md`.
- Dilarang `push` langsung ke `main`; setiap fase dikerjakan pada branch `feat/...` dari `origin/main`.
- Verifikasi wajib sebelum selesai: Backend `.\.venv\Scripts\python.exe -m pytest`, Frontend `npm test && npm run build`.

## Review Focus

1. **Konflik `grant` vs `jcm_grant_ratio` pada payload lama dan UI:** Jika payload mengirim `grant` dan `jcm_grant_ratio` bersamaan dengan nilai berbeda, resolver memprioritaskan `grant` tanpa melempar galat 422, dan `jcm_grant_ratio` hanya dipetakan saat `grant is None`. (Diuji di Task 1).
2. **`effective_grant_ratio + equity_ratio > 1.0`:** Bila target/batas hibah + ekuitas sponsor melebihi 100%, validasi wajib menolak dengan `EngineError("invalid_finance_config", ...)` dan UI `fundingRatioError` menampilkan pesan jelas (bukan menghasilkan `debt_ratio` negatif). (Diuji di Task 1 & Task 5).
3. **Pencairan hibah di tahun konstruksi terakhir (`reimbursement_years_after_cod == 0`) dan `construction_years == 0`:** Pada `reimbursement_years_after_cod == 0` dengan `construction_years == 2`, *bridge loan* menarik bunga konstruksi di Tahun 1 dan Tahun 2 lalu lunas di akhir Tahun 2 dengan `bridge_interest_expensed == 0` di operasi; pada `construction_years == 0` dan `reimbursement_years_after_cod == 0`, *bridge facility* = `0.0`. (Diuji di Task 1).
4. **Overhaul/maintenance melewati batas hari ke-365 dan lintas tahun operasi:** Penjadwalan maintenance di akhir Desember (`start_day + duration - 1 > 365`) dipecah menjadi dua jendela (`start..365` dan `1..sisa`), dan sisa *downtime* overhaul yang melintasi Tahun `y` ke Tahun `y+1` terbawa utuh tanpa error validasi. (Diuji di Task 2).
5. **Ekspor `.xlsx` pada `simulation_result` lama atau proyek tanpa Biomass:** `build_hybrid_excel_bytes` tidak boleh crash (`KeyError`) saat membaca `simulation_result` tersimpan lama yang belum memiliki field audit `Operations` atau `driver_sensitivity`, melainkan memakai fallback aman/kosong. (Diuji di Task 4).

---

### Task 1: Fase 1 - Instrumen Hibah Generik, Bridge Loan, Mode Akuntansi, dan Paritas Excel v14

**Files:**
- Modify: `services/calculation-engine/app/hybrid/project_finance.py`
- Modify: `services/calculation-engine/app/hybrid/finance.py:108-230,327-368,1214-1232,1346-1379`
- Modify: `services/calculation-engine/app/api/hybrid_schemas.py:406-435`
- Test: `services/calculation-engine/tests/hybrid/test_project_finance_grant.py` (create)
- Regression check: `services/calculation-engine/tests/hybrid/test_project_finance.py`

**Interfaces:**
- Produces in `project_finance.py`:
  - `GrantProgram = Literal["jcm", "global_south", "nedo", "custom"]`
  - `GrantTiming = Literal["construction", "reimbursement"]`
  - `GrantAccountingMode = Literal["none", "reduce_depreciable_base", "deferred_income", "income_at_receipt"]`
  - `@dataclass(frozen=True) class GrantConfig`: `program`, `program_label`, `target_ratio`, `eligible_share`, `max_rate`, `cap_amount`, `timing`, `reimbursement_years_after_cod`, `advance_fraction`, `bridge_loan_interest_rate`, `accounting_mode`
  - Tambahan field pada `ProjectFinanceSummary`, `IncomeStatementRow`, `DebtScheduleRow`, `EquityCashFlowRow` sesuai Spec Bagian 4e.
- Produces in `finance.py`:
  - `FinanceConfig.grant: GrantConfig | None = None`
  - `resolve_finance_config` memetakan `grant` (prioritas) atau `jcm_grant_ratio` (fallback saat `grant is None`).
- Produces in `hybrid_schemas.py`:
  - `HybridGrantInput(HybridStrictModel)` dan `HybridFinanceInput.grant: HybridGrantInput | None = None`.

- [ ] **Step 1: Tulis failing test paritas Excel v14 dan edge case di `test_project_finance_grant.py`**

```python
def test_excel_v14_sei_mangkei_parity() -> None:
    # YearlyTechnicalResult sintetis: Konstruksi 2 thn, Operasi 25 thn
    # Op Yr 1: 76_547_332.8 kWh, 183_781.982713568 ton; Op Yr 2..25: 85_052_592.0 kWh, 204_202.203015075 ton
    # GrantConfig(program="jcm", target_ratio=0.20, eligible_share=1.0, max_rate=0.50, cap_amount=0.0,
    #             timing="reimbursement", reimbursement_years_after_cod=1, advance_fraction=0.0,
    #             bridge_loan_interest_rate=0.08, accounting_mode="reduce_depreciable_base")
    assert s.total_capex_excl_idc == pytest.approx(445_375_000_000.0, rel=1e-6)
    assert s.senior_idc == pytest.approx(23_382_187_500.0, rel=1e-6)
    assert s.bridge_idc == pytest.approx(10_689_000_000.0, rel=1e-6)
    assert s.total_idc == pytest.approx(34_071_187_500.0, rel=1e-6)
    assert s.total_capex_incl_idc == pytest.approx(479_446_187_500.0, rel=1e-6)
    assert s.grant_amount == pytest.approx(89_075_000_000.0, rel=1e-6)
    assert s.depreciable_base == pytest.approx(390_371_187_500.0, rel=1e-6)
    assert s.working_capital_amount == pytest.approx(4_980_382_743.36, rel=1e-5)
    assert s.min_dscr == pytest.approx(1.8365902567, rel=1e-5)
    assert s.avg_dscr == pytest.approx(2.9609117853, rel=1e-5)
    assert s.project_irr == pytest.approx(0.1389157404, rel=1e-5)
    assert s.project_npv_at_wacc == pytest.approx(286_751_422_656.775, rel=1e-5)
    assert s.project_payback_years == pytest.approx(8.6525591687, rel=1e-4)
    assert s.project_irr_net_of_grant == pytest.approx(0.1645784428, rel=1e-5)
    assert s.project_npv_at_wacc_net_of_grant == pytest.approx(363_544_916_051.63, rel=1e-5)
    assert s.equity_irr == pytest.approx(0.2152860085, rel=1e-5)
    assert s.equity_npv_at_coe == pytest.approx(114_708_083_566.315, rel=1e-5)
    assert s.equity_payback_years == pytest.approx(6.9517304496, rel=1e-4)
    assert s.average_roe_operation_years == pytest.approx(0.3183370020, rel=1e-5)
    assert s.lcoe_project_finance == pytest.approx(1294.4773359, rel=1e-5)
```

Sertakan juga tes dalam file yang sama untuk:
- `test_grant_accounting_modes_deferred_and_receipt` (`"deferred_income"` dan `"income_at_receipt"`, memverifikasi `grant_income_recognized`, `tax_outflow`, deduksi non-kas di `FCFE`, serta `grant_tax_outflow` di `FCFF_net_of_grant`).
- `test_grant_reimbursement_year_zero_and_cap_amount` (`reimbursement_years_after_cod=0`, `construction_years=0`, `advance_fraction=0.25`, dan `cap_amount > 0`).
- `test_grant_conflict_and_overfunding_validation` (`grant` menang atas `jcm_grant_ratio`, dan `effective_grant_ratio + equity_ratio > 1.0` melempar `EngineError("invalid_finance_config")`).

- [ ] **Step 2: Jalankan pytest untuk memastikan tes gagal**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_project_finance_grant.py -v`
Expected: FAIL (atribut/class `GrantConfig` belum ada).

- [ ] **Step 3: Implementasikan `GrantConfig`, logika *bridge loan*, 4 mode akuntansi, dan dual Project IRR di `project_finance.py`, `finance.py`, dan `hybrid_schemas.py`**

Ikuti rumus persis pada Spec Bagian 4a sampai 4e:
- Pisahkan `insurance_base` (`total_capex_incl_idc`) dari `depreciable_base` (`total_capex_incl_idc - grant_amount` jika `accounting_mode == "reduce_depreciable_base"`).
- Pada `SubsidySensitivityScenario`, gunakan IDC masing-masing skenario untuk `depreciable_base` saat fitur v14 aktif, sementara pemanggilan legacy (`grant is None`, `timing == "construction"`, `accounting_mode == "none"`) tetap mempertahankan `operating_capex_incl_idc_override=summary.total_capex_incl_idc`.
- Perbarui `HybridFinanceInput` di `hybrid_schemas.py` dengan `HybridGrantInput`.

- [ ] **Step 4: Jalankan pytest baru dan seluruh suite regresi**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_project_finance_grant.py tests/hybrid/test_project_finance.py tests/test_hybrid_api.py -v`
Expected: PASS seluruh kasus tanpa mengubah angka pada `test_project_finance.py`.

- [ ] **Step 5: Commit Fase 1**

```bash
git add services/calculation-engine/app/hybrid/project_finance.py services/calculation-engine/app/hybrid/finance.py services/calculation-engine/app/api/hybrid_schemas.py services/calculation-engine/tests/hybrid/test_project_finance_grant.py
git commit -m "feat(finance): add generic grant, bridge loan, accounting modes, and v14 parity"
```

---

### Task 2: Fase 2 - Pemeliharaan & Overhaul Biomass 2 Mode dan Pelacakan Audit Operasi

**Files:**
- Modify: `services/calculation-engine/app/hybrid/biomass.py`
- Modify: `services/calculation-engine/app/hybrid/lifetime.py`
- Modify: `services/calculation-engine/app/hybrid/simulator.py` (ringkasan `BiomassSummary` tahunan)
- Modify: `services/calculation-engine/app/hybrid/finance.py:1308-1343`
- Modify: `services/calculation-engine/app/api/hybrid_schemas.py:286-333`
- Test: `services/calculation-engine/tests/hybrid/test_biomass_overhaul_modes.py` (create)

**Interfaces:**
- Produces in `biomass.py`:
  - `OverhaulScheduleMode = Literal["operating_hours", "fixed_years"]`
  - Field baru `BiomassConfig`: `overhaul_schedule_mode: OverhaulScheduleMode = "operating_hours"`, `overhaul_interval_years: int | None = None`, `overhaul_first_year: int | None = None`, `overhaul_start_day: int = 1`, `overhaul_downtime_days: float = 0.0`.
  - Helper `wrap_day_window(start_day: int, duration_days: float) -> tuple[ScheduledOutageWindow, ...]` untuk memecah jendela yang melewati hari 365.
  - `prepare_outage_masks(self, time_config: TimeConfig, year: int = 1)` memperhitungkan `fixed_years` per tahun.
- Produces in `lifetime.py` (`YearlyTechnicalResult` & `to_summary_dict()`):
  - `scheduled_outage_hours: float = 0.0`, `overhaul_downtime_hours: float = 0.0`, `unplanned_outage_hours: float = 0.0`, `biomass_operating_hours: float = 0.0`, `biomass_gross_generation_kwh: float = 0.0`, `effective_heat_rate_kj_per_kwh: float = 0.0`, `effective_lhv_mj_per_kg: float = 0.0`.

- [ ] **Step 1: Tulis failing test untuk 2 mode overhaul, downtime lintas tahun, mode cepat, jembatan energi, dan lintas skala**

Sertakan tes di `test_biomass_overhaul_modes.py`:
- `test_operating_hours_default_backward_compatible` (`overhaul_downtime_days=0.0` identik dengan perilaku lama).
- `test_fixed_years_overhaul_downtime_and_cross_year_wrap` (memverifikasi `overhaul_interval_years=5`, `overhaul_start_day=355`, `overhaul_downtime_days=20` menghentikan pembangkit di Tahun 5 dan sisa hari di awal Tahun 6 serta mencatat `LifecycleEvent("biomass_overhaul")`).
- `test_scaled_and_degraded_proportional_overhaul_scaling` (memverifikasi Opsi A: pada tahun overhaul, energi dan bahan bakar Biomass diskalakan `(8760 - jam_henti_overhaul) / 8760`).
- `test_biomass_energy_bridge_and_cross_scale_300kw_15mw` (baseload 12 MW aux 10% HR 17991,2 kJ/kWh LHV 1791 kcal/kg; plus uji skala 300 kW dan 15 MW).

- [ ] **Step 2: Jalankan pytest untuk memastikan tes gagal**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_biomass_overhaul_modes.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementasikan 2 mode overhaul, mask per tahun, pelacakan jam operasi/outage, dan penskalaan mode cepat**

- Update `BiomassConfig`, `resolve_biomass_config`, `BiomassComponent.prepare_outage_masks`, dan `step` di `biomass.py` (mendukung *carryover* sisa jam henti overhaul lewat `state` antar tahun pada `full_hourly`).
- Update `simulator.py`, `lifetime.py` (`run_lifetime_simulation`, `run_scaled_lifetime_from_year_1`, `run_degraded_lifetime_from_year_1`), `resolve_lifetime_config` di `finance.py`, dan `HybridBiomassInput` di `hybrid_schemas.py`.

- [ ] **Step 4: Jalankan pytest baru dan seluruh tes biomass/lifetime**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_biomass_overhaul_modes.py tests/hybrid/test_biomass.py tests/hybrid/test_finance_and_lifetime.py -v`
Expected: PASS.

- [ ] **Step 5: Commit Fase 2**

```bash
git add services/calculation-engine/app/hybrid/biomass.py services/calculation-engine/app/hybrid/lifetime.py services/calculation-engine/app/hybrid/simulator.py services/calculation-engine/app/hybrid/finance.py services/calculation-engine/app/api/hybrid_schemas.py services/calculation-engine/tests/hybrid/test_biomass_overhaul_modes.py
git commit -m "feat(biomass): add 2-mode overhaul schedule, downtime, and audit operation tracking"
```

---

### Task 3: Fase 3 - Sensitivitas Project Finance (Tarif, Total Fuel, dan Dual-Mode CAPEX)

**Files:**
- Modify: `services/calculation-engine/app/hybrid/project_finance.py`
- Modify: `services/calculation-engine/app/hybrid/finance.py:692-699`
- Modify: `services/calculation-engine/app/hybrid/sensitivity.py`
- Modify: `services/calculation-engine/app/api/hybrid_schemas.py:608-615`
- Test: `services/calculation-engine/tests/hybrid/test_project_finance_sensitivity.py` (create)

**Interfaces:**
- Produces in `project_finance.py`:
  - `CapexSensitivityMode = Literal["scale_with_capex", "hold_financing_constant"]`
  - `@dataclass(frozen=True) class DriverSensitivityPoint`: `variable`, `shift`, `input_value`, `project_irr`, `project_npv_at_wacc`, `project_irr_net_of_grant`, `project_npv_at_wacc_net_of_grant`, `equity_irr`, `equity_npv_at_coe`, `min_dscr`, `avg_dscr`, `lcoe_project_finance`
  - `ProjectFinanceResult.driver_sensitivity: tuple[DriverSensitivityPoint, ...]` dan `FinanceResult.to_summary_dict()` mengekspor `"driver_sensitivity"`.
- Produces in `sensitivity.py` & `hybrid_schemas.py`:
  - `HybridSensitivityRequest.capex_sensitivity_mode: CapexSensitivityMode = "scale_with_capex"`
  - `_apply_finance_shift` untuk `"biomass_fuel_price"` menggeser `biomass_fuel_cost` DAN `biomass_logistics_cost` (Harga Total); untuk `"capex_total"` menggeser seluruh pos CAPEX pre-IDC termasuk `land_and_site_capex`, `development_and_consultancy_capex`, `component_capex_breakdown`, `boq_packages`, dan SLD electrical.
  - Respons `POST /v1/hybrid/sensitivity` menyertakan blok opsional `"project_finance_sensitivity"` saat `finance_mode == "project_finance"`.

- [ ] **Step 1: Tulis failing test paritas sheet `Sensitivity Analysis` Excel v14 & total fuel shift**

```python
def test_excel_v14_driver_sensitivity_parity() -> None:
    # Verifikasi baseline Sei Mangkei v14:
    # Tariff -10%: Project IRR 0.1127765, Equity IRR 0.1660633
    # Tariff +10%: Project IRR 0.1636595, Equity IRR 0.2645519
    # Fuel -10%: Equity IRR 0.2325314; Fuel +10%: Equity IRR 0.1981306
    # CAPEX -10% (scale_with_capex): Project IRR 0.1541684, Equity IRR 0.2449581
    # CAPEX +10% (scale_with_capex): Project IRR 0.1259823, Equity IRR 0.1908267
```

Sertakan tes untuk `"hold_financing_constant"`, `biomass_fuel_price` menggeser `fuel + logistics`, dan `POST /v1/hybrid/sensitivity` menjaga struktur respons lama + menambah `project_finance_sensitivity`.

- [ ] **Step 2: Jalankan pytest untuk memastikan tes gagal**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_project_finance_sensitivity.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementasikan `driver_sensitivity` di `project_finance.py` dan pembaruan `sensitivity.py`**

- [ ] **Step 4: Jalankan pytest baru dan tes sensitivitas lama**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_project_finance_sensitivity.py tests/hybrid/test_sensitivity.py -v`
Expected: PASS.

- [ ] **Step 5: Commit Fase 3**

```bash
git add services/calculation-engine/app/hybrid/project_finance.py services/calculation-engine/app/hybrid/finance.py services/calculation-engine/app/hybrid/sensitivity.py services/calculation-engine/app/api/hybrid_schemas.py services/calculation-engine/tests/hybrid/test_project_finance_sensitivity.py
git commit -m "feat(sensitivity): add project finance driver sensitivity and total biomass fuel shock"
```

---

### Task 4: Fase 4 - Ekspor Audit XLSX (8 Sheet Project Finance & Operasi)

**Files:**
- Modify: `services/calculation-engine/app/hybrid/excel_export.py`
- Test: `services/calculation-engine/tests/hybrid/test_excel_export_pf.py` (create)

**Interfaces:**
- Consumes: `simulation_result["finance"]["project_finance_summary"]`, `income_statement_schedule`, `debt_schedule`, `equity_cashflow_schedule`, `subsidy_sensitivity`, `driver_sensitivity`, `lifetime_summary["yearly"]`, dan `project_config`.
- Produces in `excel_export.py`:
  - Saat `project_finance_summary` hadir di `simulation_result`, menambahkan 8 sheet audit nilai statis terformat dengan satuan eksplisit: `Operations`, `Income_Statement`, `Debt_Schedule`, `Project_CF`, `Equity_CF`, `LCOE_PF`, `Sensitivitas_PF`, dan `Asumsi_Keuangan` (beserta kolom `Sumber Nilai` dan catatan non-bankable).

- [ ] **Step 1: Tulis failing test di `test_excel_export_pf.py`**

Verifikasi:
- Workbook mengandung 8 sheet baru saat `project_finance` aktif.
- Sheet `Operations` menampilkan baris kapasitas gross/aux/net, jam henti, heat rate, LHV, konsumsi bahan bakar per tahun (plus fallback aman jika `simulation_result` berasal dari format lama).
- Sheet `Debt_Schedule`, `Income_Statement`, `Project_CF`, `Equity_CF`, `LCOE_PF`, `Sensitivitas_PF`, `Asumsi_Keuangan` terbaca bersih oleh `openpyxl` dan angkanya sesuai `simulation_result`.
- Mode `simple` tanpa `project_finance` tetap menghasilkan 6 sheet lama tanpa regresi.

- [ ] **Step 2: Jalankan pytest untuk memastikan tes gagal**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_excel_export_pf.py -v`
Expected: FAIL.

- [ ] **Step 3: Implementasikan 8 sheet audit Project Finance di `excel_export.py`**

- [ ] **Step 4: Jalankan pytest ekspor `.xlsx`**

Run: `cd services/calculation-engine; .\.venv\Scripts\python.exe -m pytest tests/hybrid/test_excel_export_pf.py tests/test_hybrid_api.py -v`
Expected: PASS.

- [ ] **Step 5: Commit Fase 4**

```bash
git add services/calculation-engine/app/hybrid/excel_export.py services/calculation-engine/tests/hybrid/test_excel_export_pf.py
git commit -m "feat(export): add 8 audit xlsx sheets for project finance and biomass operations"
```

---

### Task 5: Fase 5 - Antarmuka Pengguna (Halaman Economics & ComponentInspector)

**Files:**
- Modify: `apps/web/lib/hybrid-types.ts`
- Modify: `apps/web/lib/economics-helpers.ts`
- Modify: `apps/web/lib/hybrid-api.ts`
- Modify: `apps/web/lib/hybrid-storage.ts`
- Modify: `apps/web/app/hybrid/[projectId]/economics/page.tsx`
- Modify: `apps/web/components/hybrid/ComponentInspector.tsx`
- Test: `apps/web/lib/economics-helpers.test.ts`

**Interfaces:**
- Consumes: skema `HybridGrantInput`, `HybridBiomassInput` (overhaul 2-mode & outage), dan `project_finance` response dari Tasks 1-3.
- Produces:
  - `computeEffectiveGrantRatio(finance, capexExclIdc)` di `economics-helpers.ts` dan pembaruan `deriveDebtRatio` / `fundingRatioError`.
  - Panel "Subsidy / Grant & Bridge Loan" pada `economics/page.tsx` dengan sumber nilai jelas (tanpa kata `bankable` dan tanpa em/en dash).
  - Sub-bagian "Maintenance & Overhaul" pada `ComponentInspector.tsx` (wajib memilih `operating_hours` vs `fixed_years`, input scheduled maintenance windows dengan auto-wrap hari 365, unplanned outage rate %, dan MTTR).

- [ ] **Step 1: Tulis failing unit test di `apps/web/lib/economics-helpers.test.ts`**

Uji `computeEffectiveGrantRatio` dengan `eligible_share`, `max_rate`, dan `cap_amount`, uji `deriveDebtRatio` dan `fundingRatioError` untuk rasio melebihi 100%, serta uji migrasi proyek lama (`jcm_grant_ratio` -> `grant`).

- [ ] **Step 2: Jalankan vitest untuk memastikan tes gagal**

Run: `cd apps/web; npm test -- lib/economics-helpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan tipe, helper, API mapper, form Economics, dan sub-bagian Maintenance & Overhaul di `ComponentInspector.tsx`**

- [ ] **Step 4: Jalankan unit test, build production, dan E2E smoke test**

Run: `cd apps/web; npm test; npm run build`
Run (jika mengubah halaman/kontrol utama): `cd apps/web; npm run test:e2e`
Expected: PASS dan build bersih tanpa error.

- [ ] **Step 5: Commit Fase 5**

```bash
git add apps/web/lib/ apps/web/app/hybrid/ apps/web/components/hybrid/
git commit -m "feat(web): add generic grant/bridge UI and biomass maintenance & overhaul controls"
```

---

## Self-Review Checklist (Terpenuhi)
- Cakupan spec: Bagian 4a-4i & Bagian 5-9 dari spec tercakup penuh dalam Tasks 1-5.
- Tidak ada langkah menggantung (`TBD` / `handle edge cases`).
- Konsistensi nama tipe & field antar tugas terverifikasi (`GrantConfig`, `overhaul_schedule_mode`, `capex_sensitivity_mode`, `driver_sensitivity`, 8 sheet `.xlsx`).
- Bebas em dash dan en dash.
