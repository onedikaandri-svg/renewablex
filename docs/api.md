# Calculation Engine API (Engine 0.7.0, Methodology 0.3.0, Hybrid Contract 0.8)

The engine serves two groups of endpoints:

- **Quick PV screening** (`/v1/pv/*`): preliminary, pre-tax, unlevered PV screening. Results are estimates from user-entered assumptions. Not bankable.
- **Hybrid system design** (`/v1/hybrid/*`): hourly PV, BESS, biomass, diesel, grid, and EMS simulation, multi-voltage SLD electrical evaluation, PLN WBP/LWBP tariffs, Zero-Export policy, 25-year degradation projection, ESDM regional emissions, Project Finance (`contract_version: "0.8"`), sweeps, sensitivity, and `.xlsx` export.

`GET /health` returns `{ "status": "ok", "service": "renewablex-calculation-engine", "engine_version": "0.7.0" }`.

## Run Locally

```bash
cd services/calculation-engine
python -m venv .venv
# Windows: .venv\Scripts\Activate.ps1
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

In a second terminal, from the repository root:

```bash
curl -X POST http://127.0.0.1:8000/v1/pv/preliminary \
  -H "Content-Type: application/json" \
  -d @examples/sample-pv-project.json
```

Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`. The expected response for the sample is in `examples/sample-pv-response.json` (`calculated_at` differs on every run).

To run tests on Windows (`.venv`):

```powershell
cd services/calculation-engine
.\.venv\Scripts\python.exe -m pytest
```

## Quick PV Screening Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Service status and running `engine_version` |
| POST | `/v1/pv/preliminary` | Energy, NPV, IRR, and simple payback for one set of PV assumptions |
| POST | `/v1/pv/sensitivity` | One-at-a-time sensitivity of NPV, IRR, and payback |

### Quick PV Request (`POST /v1/pv/preliminary`)

The body has `project`, `technical`, `financial`, and optional `notes`. Every field is required unless a default is shown. Unknown fields are rejected (`extra="forbid"`), so an assumption is never ignored silently. `app/models/schemas.py` is the source of truth.

A request body larger than 65,536 bytes on PV endpoints is rejected with HTTP 413 (`BodyLimit` middleware; `/v1/hybrid/*` allows larger time-series payloads).

| Field | Type or unit | Allowed values |
|---|---|---|
| `project.project_name` | text | 1 to 120 characters |
| `project.technology` | fixed | `solar_pv` |
| `project.project_type` | choice | `ground_mounted`, `rooftop`, `floating`, `carport` |
| `project.country_code` | ISO 3166-1 alpha-2 | two capital letters, for example `ID` |
| `project.location_name` | text, optional | up to 200 characters |
| `project.capacity_kwp` | kWp | greater than 0, up to 10,000,000 |
| `project.lifetime_years` | years | integer, 1 to 40 |
| `project.currency_code` | ISO 4217 | three capital letters, for example `IDR` |
| `technical.energy_method` | choice | `manual_specific_yield`, `location_based` |
| `technical.resource_source` | choice, default `pvgis` | `pvgis` (supported), `nasa` (422 unavailable) |
| `technical.specific_yield_kwh_per_kwp_year` | kWh/kWp/year | Required for `manual_specific_yield`. Ignored for `location_based` |
| `technical.yield_boundary` | choice | `net_ac_at_delivery` or `gross_pre_loss` |
| `technical.performance_loss_fraction` | fraction, default 0 | 0 to below 1. Must be 0 when manual yield is already net |
| `technical.degradation_fraction_per_year` | fraction | 0 to below 1 |
| `technical.latitude` | degrees | -90 to 90. Required for `location_based` |
| `technical.longitude` | degrees | -180 to 180. Required for `location_based` |
| `technical.tilt_degrees` | degrees, default 0 | 0 to 90 |
| `technical.azimuth_degrees` | degrees, default 180 | -180 to 180 (180 is North) |
| `financial.capex_amount` | currency | 0 to 10^18 |
| `financial.annual_opex_amount` | currency per year | 0 to 10^18 |
| `financial.revenue_method` | choice | `fixed_tariff` (supported), `self_consumption_savings` (422) |
| `financial.tariff_per_kwh` | currency per kWh | 0 to 1,000,000,000 |
| `financial.discount_rate_fraction` | fraction | greater than -1, up to 1 |
| `financial.annual_tariff_escalation_fraction` | fraction, default 0 | greater than -1, up to 1 |
| `financial.annual_opex_escalation_fraction` | fraction, default 0 | greater than -1, up to 1 |
| `financial.tax_model` | fixed | `pre_tax` |
| `notes` | text, optional | up to 2,000 characters |

### Quick PV Response

| Field | Meaning |
|---|---|
| `npv_amount` | NPV at the discount rate, year 0 to N, in project currency |
| `project_irr_fraction` | IRR as a fraction, or `null` when `irr_status` is not `ok` |
| `irr_status` | `ok`, `no_sign_change`, `ambiguous`, or `not_found` |
| `simple_payback_years` | First year cumulative undiscounted cash flow reaches zero, or `null` |
| `payback_status` | `recovered` or `not_recovered` |
| `annual_results` | Year 0 to N: energy, revenue, OPEX, cash flow, cumulative cash flow |
| `warnings`, `warning_codes` | Non-fatal warnings with stable codes (`high_specific_yield`, `resource_data_fetched`) |
| `resource_metadata` | Provider, dataset, version, period, and retrieval timestamp when `location_based` |
| `inputs`, `engine_version`, `methodology_version`, `calculated_at` | Provenance of the run |

### Quick PV Sensitivity (`POST /v1/pv/sensitivity`)

Runs the same calculation as `/v1/pv/preliminary` across parameter shifts:
- `base`: full `/v1/pv/preliminary` request body.
- `variables`: optional, 1 to 5 distinct values from `specific_yield`, `tariff`, `capex`, `opex`, `discount_rate`.
- `shifts`: optional, 1 to 9 distinct fractions from -0.9 to 1.0 (excluding 0).

Conventions:
- Degradation and escalation apply from year 2.
- Performance losses are applied once (net yield with non-zero loss is rejected).
- When `location_based`, PVGIS is called once and reused across sensitivity cases.

---

## Standard Error Contract

Invalid input returns HTTP `422` with `detail` (list of items). Clients must branch on the stable `code` field, never on `msg`. All schemas reject unknown fields (`extra="forbid"`).

Common engine error codes (others match Pydantic defaults):

| `code` | When |
|---|---|
| `location_required` | `energy_method` is `location_based` but latitude or longitude is missing |
| `resource_source_unavailable` | `resource_source` is `nasa` (not implemented yet) |
| `yield_required` | `specific_yield_kwh_per_kwp_year` is missing for `manual_specific_yield` |
| `double_counted_loss` | `performance_loss_fraction` above 0 with a manual net yield |
| `unsupported_revenue_method` | `revenue_method` other than `fixed_tariff` |
| `out_of_coverage` | PVGIS rejected the location (for example, over the sea) |
| `provider_unavailable`, `provider_timeout`, `provider_invalid_response` | Weather provider HTTP/network/parsing failure |
| `non_finite_result` | Inputs so extreme that a result is not finite |
| `duplicate_variables`, `duplicate_shifts`, `shift_out_of_bounds`, `shift_out_of_range` | Sensitivity input errors |

---

## Hybrid System Endpoints (`/v1/hybrid/*`)

All paths start with `/v1/hybrid`. Request schemas are defined in `services/calculation-engine/app/api/hybrid_schemas.py` (`extra="forbid"`).

- **Hybrid API contract:** `0.8` on `/v1/hybrid/simulate` (backward-compatible with `0.5`, `0.6`, and `0.7`).
- **Electrical SLD endpoints:** `0.7`.
- **Sweep, sensitivity, and export endpoints:** `0.6` and `0.7`.

| Method | Path | Request model | Purpose |
|---|---|---|---|
| GET | `/v1/hybrid/presets` | none | Fuel presets, sample generators, EMS strategies, PLN load presets, ESDM grid emission factors, and sample locations |
| POST | `/v1/hybrid/weather/preview` | `HybridWeatherPreviewRequest` | Fetch hourly weather (`pvgis_tmy`) or validate uploaded weather (`custom_json`), summarized per year and month |
| POST | `/v1/hybrid/load/preview` | `HybridLoadPreviewRequest` | Validate synthetic, CSV, or Indonesia PLN preset (`preset_id`, `scaling_mode`) load profile with WBP/LWBP metrics |
| POST | `/v1/hybrid/ems/validate` | `HybridEMSValidateRequest` | Validate a custom JSON EMS rule document (`ems_rules`) without running a simulation |
| GET | `/v1/hybrid/electrical/presets` | query params (`pv_kw`, `bess_kw`, `biomass_kw`, `diesel_kw`, `load_kw`) | Return SLD multi-voltage presets (`hybrid_20kv_full`, `lv_simple`) and IEC cable cross-sections (`contract_version: "0.7"`) |
| POST | `/v1/hybrid/electrical/validate` | `HybridElectricalValidateRequest` | Validate SLD network topology and compute distribution loss preview and BoQ (`contract_version: "0.7"`) |
| POST | `/v1/hybrid/electrical/auto-size` | `HybridElectricalAutoSizeRequest` | Auto-size SLD cables, transformers, and protection to IEC standards (`contract_version: "0.7"`) |
| POST | `/v1/hybrid/simulate` | `HybridSimulateRequest` | Run one hybrid simulation and return full technical, SLD, emissions, and finance results (`0.5` to `0.8`) |
| POST | `/v1/hybrid/jobs` | `HybridSimulateRequest` | Queue a hybrid simulation as an async job (HTTP 202) |
| GET | `/v1/hybrid/jobs/{job_id}` | none | Poll async simulation job status, progress, and result |
| POST | `/v1/hybrid/sweep/jobs` | `HybridSweepJobRequest` | Queue a multi-size sweep over PV, BESS, biomass, and diesel combinations (HTTP 202) |
| GET | `/v1/hybrid/sweep/jobs/{job_id}` | none | Poll sweep job status, progress, and ranked results |
| POST | `/v1/hybrid/sweep/jobs/{job_id}/cancel` | none | Request cancellation of a running sweep job |
| POST | `/v1/hybrid/sensitivity` | `HybridSensitivityRequest` | Run tornado and 5 x 5 matrix sensitivity around a base hybrid case |
| POST | `/v1/hybrid/export/excel` | `HybridExcelExportRequest` | Generate multi-sheet `.xlsx` report (`id` or `en` labels) |

### Top-Level Request Models & Supported Capabilities

| Model | Fields |
|---|---|
| `HybridSimulateRequest` | `contract_version` (`"0.5"`, `"0.6"`, `"0.7"`, or `"0.8"`, default `"0.5"`), `project`, `simulation`, `load_profile`, `components`, optional `finance`, `output_options` |
| `HybridSweepJobRequest` | `contract_version` (`"0.6"` or `"0.7"`), `base_request` (`HybridSimulateRequest`), `sweep`, `constraints`, `ranking` |
| `HybridSensitivityRequest` | `contract_version` (`"0.6"` or `"0.7"`), `base_request`, optional `variables`, `shifts`, `matrix` |
| `HybridExcelExportRequest` | `contract_version` (`"0.6"` or `"0.7"`), `language` (`"id"` or `"en"`), `project_config`, `simulation_result`, optional `sweep_result`, `sensitivity_result` |

Active capabilities supported through `/v1/hybrid/simulate` and preview endpoints:
- **Components (`components`):** `pv`, optional `bess`, `biomass`, `diesel`.
- **SLD Detail (`simulation.topology_mode`):** `"simple"` (backward-compatible) or `"sld_detail"` with `electrical_network` for multi-voltage distribution loss and electrical CAPEX/BoQ integration.
- **Indonesia Load Presets (`load_profile`):** `preset_id` (PLN tariff groups), `weekend_factor`, `scaling_mode` (`"peak_kw"` or `"monthly_kwh"`), `target_monthly_kwh`.
- **PLN WBP/LWBP Tariff & Dispatch (`simulation.dispatch_strategy` / `dispatch_params` / `finance`):** `"wbp_peak_shaving"`, WBP window (`wbp_start_hour` 18 to `wbp_end_hour` 22), LWBP hours, and 40-hour minimum charge options.
- **Zero-Export Policy (`dispatch_params.export_policy`):** `"allow_export"`, `"zero_export"` (Permen ESDM No. 2/2024 with `zero_export_min_import_kw` / `zero_export_min_import_pct`), or `"zero_credit_export"`, with hourly curtailment tracking.
- **25-Year Degradation & ESDM Regional Emissions:** multi-year degradation projection (`project_lifetime_years`, `pv_annual_degradation_fraction`) and regional Indonesia ESDM grid emission factors.
- **Project Finance (`finance.finance_mode`, contract `0.8`):** `"simple"` (backward-compatible) or `"project_finance"` with construction/operation timeline, separate component CAPEX, contingency, PPN, working capital, debt/equity/JCM subsidy, IDC, DSCR, tax holiday, FCFF/FCFE, Equity IRR/NPV, and subsidy sensitivity.

### Contract Documents

| Contract | Covers |
|---|---|
| [hybrid-engine-contract.md](hybrid-engine-contract.md) | Time grid, component interface, power balance, CLI config |
| [stage-2-pv-bess-contract.md](stage-2-pv-bess-contract.md) | Detailed PV chain, BESS, built-in dispatch |
| [stage-3-biomass-ems-contract.md](stage-3-biomass-ems-contract.md) | Biomass model, custom EMS rule format |
| [stage-4-finance-lifetime-contract.md](stage-4-finance-lifetime-contract.md) | Cash flow, LCOE, NPV, IRR, lifetime, replacements, emissions |
| [stage-5-ui-api-contract.md](stage-5-ui-api-contract.md) | Contract 0.5: simulate, jobs, previews, presets |
| [stage-6a-schematic-canvas-contract.md](stage-6a-schematic-canvas-contract.md) | Schematic canvas |
| [stage-7-sweep-compare-export-contract.md](stage-7-sweep-compare-export-contract.md) | Contract 0.6: sweep, sensitivity, `.xlsx` export |
| [stage-8-polish-accessibility-docs-component-contract.md](stage-8-polish-accessibility-docs-component-contract.md) | Contract 0.7: diesel generator, accessibility, docs |
| [stage-9-project-finance-contract.md](stage-9-project-finance-contract.md) | Contract 0.8: Project Finance engine and Economics UI |

Async jobs are held in the engine's memory. A restart, including the Render free plan going to sleep, drops queued and finished jobs.
