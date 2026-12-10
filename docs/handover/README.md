# Handover: project state

Read this before starting new work. It records where the project stands, where things live, and what is still open. Update it when a major feature or stage finishes or a decision changes.

Last updated: 2026-12-09, after Stage 10 through Stage 14 (including PR #132 and duplicate `/autosize` route fix).

## Current state

| Item | Value |
|---|---|
| Engine version | 0.8.0 (`services/calculation-engine/app/version.py`) |
| Methodology version | 0.3.0 (quick PV screening formulas) |
| Hybrid API contract | 0.8 on `/v1/hybrid/simulate` (backward-compatible with 0.5, 0.6, 0.7); 0.7 on electrical endpoints |
| Hosting | Engine on Render (free plan, sleeps when idle), web on Vercel |
| CI | `.github/workflows/ci.yml`: pytest for the engine, typecheck, vitest, and build for the web |

## Development stages and active features

Stages follow `docs/PRODUCT_SPEC.md` section 5. Each major stage has a contract document in `docs/`.

| Stage / Feature | Scope | Contract | Status |
|---|---|---|---|
| 1 | Engine foundation: time grid, component interface, power balance, PVWatts, CSV load, CLI | [hybrid-engine-contract.md](../hybrid-engine-contract.md) | Merged |
| 2 | Detailed PV, BESS with degradation, built-in dispatch | [stage-2-pv-bess-contract.md](../stage-2-pv-bess-contract.md) | Merged. Benchmark in [pv-benchmark-report.md](../pv-benchmark-report.md) |
| 3A | Biomass model | [stage-3-biomass-ems-contract.md](../stage-3-biomass-ems-contract.md) | Merged |
| 3B | Custom EMS rule interpreter (vendored `renewablex-hybrid-controller` in `packages/`) | same | Merged |
| 4 | Finance and project lifetime | [stage-4-finance-lifetime-contract.md](../stage-4-finance-lifetime-contract.md) | Merged |
| 5 | Core UI, steps 1 to 7, base dashboard | [stage-5-ui-api-contract.md](../stage-5-ui-api-contract.md) | Merged |
| 6A | Schematic canvas | [stage-6a-schematic-canvas-contract.md](../stage-6a-schematic-canvas-contract.md) | Merged |
| 6B | Visual EMS rule builder and trilingual support (ID, EN, JA) | none | Merged |
| 7 | Sweep, comparison, sensitivity, `.xlsx`/CSV/PDF export | [stage-7-sweep-compare-export-contract.md](../stage-7-sweep-compare-export-contract.md) | Merged |
| 8A | Performance, accessibility, EN/ID user guide | [stage-8-polish-accessibility-docs-component-contract.md](../stage-8-polish-accessibility-docs-component-contract.md) | Merged |
| 8B | Diesel generator through the shared component interface | same | Merged |
| 9 | Project Finance (`project_finance` mode, 5-tab Economics UI, Sei Mangkei benchmark) | [stage-9-project-finance-contract.md](../stage-9-project-finance-contract.md) | Merged (PR #79, #80, #81) |
| Location & Weather Redesign | 3-card numbered Location & Weather page layout | [revisi-halaman-location.md](../briefs/revisi-halaman-location.md) | Merged (PR #83) |
| SLD Detail & IEC Engineering | Multi-voltage SLD detail canvas, `lv_simple` / `hybrid_20kv_full` presets, IEC auto-sizing, diagnostics, undo/redo, BoQ | `apps/web/components/hybrid/SldDetailCanvas.tsx`, `electrical_network.py` | Merged (PR #85, #86, #87) |
| Indonesia Load Presets | PLN tariff-group load presets, `peak_kw` / `monthly_kwh` scaling, WBP/LWBP metrics | `apps/web/lib/load-presets.ts`, `load.py` | Merged (PR #88) |
| PLN WBP/LWBP Tariff | WBP (18:00-22:00) / LWBP TOU tariff, 40h minimum charge, WBP peak shaving | `dispatch.py`, `finance.py` | Merged (PR #89) |
| Zero-Export, 25y Degradation & ESDM | Zero-export policy (Permen ESDM No. 2/2024) + curtailment, 25-year degradation projection, ESDM regional emissions | `simulator.py`, `lifetime.py`, `HybridDashboard.tsx` | Merged (PR #90) |
| CAPEX Multi-Mode & BoQ (Backend) | 3 modes (`unit_rate`, `component_breakdown`, `boq_upload` 9 EPC categories), template `.xlsx`/`.csv`, parser, preview, finance integration | `capex_boq.py`, `hybrid_schemas.py`, `hybrid.py`, `finance.py`, `project_finance.py` | Merged |
| Neraca & Audit Energi (Backend) | Kontrak `energy_audit` (Neraca Bus vs Primer, Sankey, 12 bulan, 6 momen kritis), inspektor `/v1/hybrid/audit/hourly`, ekspor Audit Pack `.xlsx` (5 sheet rumus hidup) & `.csv` | `energy_audit.py`, `hybrid_schemas.py`, `hybrid.py` | Merged |
| Neraca & Audit Energi (Frontend) | Tab 4 lapisan "Neraca & Audit Energi" (Integrity Strip, Sankey SVG + Simpan SVG, Tabel Neraca In/Out, Matriks 12 Bulan + 6 Momen Kritis, Inspektor Forensik 24h & 8.760h + Ekspor `.xlsx`/`.csv`) | `HybridDashboard.tsx`, `energy-audit/*`, `energy-audit-utils.ts`, `hybrid-api.ts`, `hybrid-types.ts` | Merged (PR #96) |
| Validasi CAPEX 0 & Soft Warnings (Backend) | Sanitasi komponen non-aktif (termasuk PV non-aktif), izinkan CAPEX = 0 (brownfield) tanpa NaN/ZeroDivisionError, dan soft warnings (`zero_capex_active_component`, `low_unit_rate_warning`) di `/v1/hybrid/capex/preview` | `hybrid_schemas.py`, `hybrid.py`, `capex_boq.py`, `finance.py`, `project_finance.py`, `simulator.py`, `lifetime.py` | Merged (PR #97) |
| Sinkronisasi CAPEX, Unit, & Validasi 2-Tingkat (Frontend) | Sinkronisasi Desain Sistem -> CAPEX dengan preserved draft & sanitasi payload, affix Rp/satuan, perbaikan skala angka locale ID, mode aktif tegas, serta soft warning 2-tingkat (CAPEX 0 & Kalikan 100x) | `CapexBoqPanel.tsx`, `NumberField.tsx`, `economics-helpers.ts`, `hybrid-api.ts`, `economics/page.tsx`, `run/page.tsx` | Merged |
| Sinkronisasi Komponen Aktif & TabSaveBar (Frontend) | Single source of truth `getActiveComponents`, topologi bebas wajib-PV, perbaikan Langkah 7 (sinkronisasi status panel & sembunyikan tombol diri sendiri), filter parameter aktif Langkah 2-10, serta `TabSaveBar` + `UnsavedChangesDialog` + adapter `saveProjectSnapshot` | `active-components.ts`, `project-persistence.ts`, `hybrid-topology.ts`, `hybrid-api.ts`, `use-hybrid-project.tsx`, `TabSaveBar.tsx`, `UnsavedChangesDialog.tsx`, `HybridShell.tsx`, `location/page.tsx`, `load/page.tsx`, `system/page.tsx`, `ComponentInspector.tsx`, `ems/page.tsx`, `economics/page.tsx`, `run/page.tsx`, `HybridDashboard.tsx`, `EnergyBalanceTable.tsx` | Merged (PR #100) |
| Otoritas Mode Tunggal, Kunci Tegangan SLD, & Pre-Flight (Frontend) | Sinkronisasi `Mode SLD Detail` <-> `Mode Ringkas` (`syncSldToSimpleProject`), tolak kabel SLD beda tegangan (`addSldCable` & `findVoltageMismatchCables`), `NumericUnitInput`, wajib Tarif PPA Off-Grid (`ppa_tariff_idr_per_kwh`), sembunyikan pinjaman saat `debt_ratio=0%`, dan pre-flight `POST /v1/hybrid/validate` di Langkah 7 | `active-components.ts`, `sld-graph-utils.ts`, `hybrid-types.ts`, `hybrid-api.ts`, `NumericUnitInput.tsx`, `SldDetailCanvas.tsx`, `system/page.tsx`, `economics/page.tsx`, `run/page.tsx` | Merged (PR #102) |
| Tombol Simpan Minimalis per Tab & Penjaga Navigasi (Frontend) | `MinimalSaveControl` ringkas (`<= 32px`) di header tab Langkah 2-6, `projectStorageAdapter`, indikator titik sub-tab Ekonomi (`getDirtyEconomicsSubTabs`), `UnsavedChangesDialog` ("Tetap di Sini"), dan eksekusi Langkah 7 berbasis `savedConfig` | `MinimalSaveControl.tsx`, `project-persistence.ts`, `use-hybrid-project.tsx`, `HybridShell.tsx`, `UnsavedChangesDialog.tsx`, `location/page.tsx`, `load/page.tsx`, `system/page.tsx`, `ems/page.tsx`, `economics/page.tsx`, `run/page.tsx` | Merged (PR #103) |
| Otoritas Mode Tunggal & Pre-Flight Validate (Backend) | Resolver `resolve_effective_system` (Exclusive Active Mode untuk `topology_mode`, `capex_input_mode`, `finance_mode`, `load_mode`, `horizon_mode`), sanitasi `bess_design_life_years` / umur desain nonaktif, wajib Tarif PPA Off-Grid (`offgrid_ppa_tariff_required`), dan endpoint `POST /v1/hybrid/validate` | `effective_system.py`, `components.py`, `finance.py`, `hybrid_schemas.py`, `hybrid.py`, `test_exclusive_mode_and_preflight.py` | Merged |
| Arsitektur Bebas Pilih Komponen (Backend) | Helper terpusat `resolve_active_components` & `sanitize_finance_payload`, grid sebagai sumber energi valid, fallback cuaca nol saat PV non-aktif, filter SLD `active_components`, guard O&M/BoQ komponen non-aktif, serta filter `critical_moments` (`min_soc`/`lowest_pv_day`/`max_curtailment`) | `components.py`, `hybrid.py`, `capex_boq.py`, `finance.py`, `simulator.py`, `electrical_network.py`, `energy_audit.py`, `test_component_agnostic.py` | Merged |
| Kejelasan Strategi EMS, Routing Output PV (SLD/Split), & Jadwal Baterai 24 Jam | Routing `pv_routing_rules` (`hybrid_default`/`bess_priority`/`grid_direct`/`load_only`) dan `ems_summary` di backend; visualisasi alur + pola 24 jam strategi, kontrol PV SLD/Split, jadwal baterai 24 jam visual, dan ringkasan alokasi serta tooltip jejak keputusan EMS di Dashboard | `dispatch.py`, `hybrid_schemas.py`, `cli.py`, `simulator.py`, `hybrid.py`, `test_pv_routing_and_ems_summary.py`, `hybrid-types.ts`, `hybrid-api.ts`, `hybrid-ems-utils.ts`, `ems/page.tsx`, `HybridDashboard.tsx` | Merged (PR #108) |
| Hierarki KPI Eksekutif, Pola Langkah 3-9 & Kejelasan Mode Ekonomi (Frontend) | Pemisahan tegas Mode Ringkas vs Mode Project Finance, hierarki KPI eksekutif & struktur pembiayaan, serta perapian tata letak Langkah 3, 5, 6, 7, dan 9 | `economics/page.tsx`, `load/page.tsx`, `ems/page.tsx`, `run/page.tsx`, `compare/page.tsx`, `HybridDashboard.tsx`, `ProjectFinancePanel.tsx` | Merged (PR #104-#107) |
| Laporan PDF Initial Desktop Study (Edisi Klien & Internal) | Laporan PDF A4 2 edisi (Edisi Klien tanpa metrik investasi internal + toggle CAPEX opsional, dan Edisi Internal Manajemen lengkap), renderer grafik cetak `PrintChartImage`, narasi FS deterministik (Executive Summary 3/4 blok, Daftar Singkatan, Sistem Eksisting vs Usulan, Roadmap, Kesimpulan), dan metadata proposal | `export/page.tsx`, `PrintReportPreview.tsx`, `report/*`, `report-charts.ts`, `report-narrative.ts`, `globals.css` | Merged (PR #109, #110) |
| 10 (Cloud Persistence & Auth) | Supabase Auth (`/login`), sinkronisasi cloud proyek hybrid (`hybrid_projects`, `hybrid_simulation_runs`, `hybrid_analysis_artifacts`, Storage `hybrid-artifacts`), riwayat run simulasi, serta berbagi proyek personal (`hybrid_project_members`) | [stage-10-supabase-persistence-contract.md](../stage-10-supabase-persistence-contract.md), `0003_hybrid_persistence.sql`, `0004_project_invite_claim.sql`, `auth-context.tsx`, `supabase-hybrid-sync.ts`, `AccountMenu.tsx` | Merged |
| 11 (Organization Workspace) | Kepemilikan proyek tingkat perusahaan/organisasi (`organizations`, `organization_members`), Workspace Switcher (`Personal` vs Organisasi), modal kelola anggota (`owner`, `admin`, `engineer`, `viewer`), dan mode baca-saja `viewer` | [stage-11-organizations-contract.md](../stage-11-organizations-contract.md), `0005_organizations.sql`, `supabase-organizations.ts`, `WorkspaceSwitcher.tsx`, `OrganizationSettingsModal.tsx` | Merged (PR #121) |
| 12 (Collaboration, Review/ACC, Audit, & Org Branding) | Optimistic locking (`revision`), penguncian edit saat `in_review`/`approved`, alur Review/ACC, komentar kontekstual per langkah, audit trail append-only, tautan undangan (`/join`), tautan berbagi klien (`/share`), notifikasi in-app, portofolio & template organisasi, serta profil & logo kop PDF organisasi | [stage-12-collaboration-contract.md](../stage-12-collaboration-contract.md), `0006_collaboration_review_audit.sql`, `supabase-collaboration.ts`, `supabase-comments-audit.ts`, `supabase-sharing-profile.ts`, `org-portfolio.ts`, `ProjectReviewBar.tsx`, `ProjectDiscussionDrawer.tsx`, `ClientShareModal.tsx` | Merged (PR #122+) |
| 13 (Weather Uncertainty & Risk P50/P75/P90) | Analisis ketidakpastian cuaca & risiko produksi probabilistik deterministik (RSS 7-titik jangkar + Monte Carlo ber-`seed`), endpoint `POST /v1/hybrid/uncertainty`, tabel persentil exceedance (`P50`, `P75`, `P90`, `P99`), serta histogram 10-bin di Langkah 9 Compare | `uncertainty.py`, `hybrid_schemas.py`, `hybrid.py`, `test_uncertainty.py`, `UncertaintyTab.tsx`, `compare/page.tsx`, `uncertainty-ui.test.ts` | Merged |
| 14 (Auto-Sizing & Pareto Optimizer) | Pencarian otomatis kapasitas PV + BESS di sekitar beban puncak dengan objektif (`max_npv`, `min_lcoe`, `min_npc`, `max_irr`, `max_renewable_fraction`) dan batasan teknis/anggaran, endpoint `POST /v1/hybrid/autosize`, kurva Pareto SVG, serta tombol terapkan ke proyek | `autosize.py`, `hybrid_schemas.py`, `hybrid.py`, `test_autosize.py`, `AutoSizeTab.tsx`, `compare/page.tsx`, `autosize-ui.test.ts` | Merged (PR #131, #132) |
| 15 (Platform Owner & Admin Console) | Dasbor Owner/Admin/Support (`/admin`), otorisasi server `requirePlatformRole` + bootstrap `PLATFORM_OWNER_EMAILS`, pemantauan pengguna/organisasi/tim admin/audit log, kotak feedback in-app (`FeedbackModal`), kontrol suspend/unsuspend akun, log error simulasi (`platform_simulation_errors`), dan Inspektor Proyek Baca-Saja (`/admin/projects/[id]`) | [2026-12-10-platform-owner-admin-dashboard-design.md](../superpowers/specs/2026-12-10-platform-owner-admin-dashboard-design.md), `0007`..`0009`, `admin-*.ts`, `app/api/admin/*`, `app/api/feedback`, `app/api/errors`, `components/admin/*`, `FeedbackModal.tsx` | Stage 1 & 2 Merged (PR #139, #140); Stage 3 Ready |

## Where things live

**Engine** (`services/calculation-engine/`)

- `app/main.py`: FastAPI app, CORS (`ALLOWED_ORIGINS`), validation error handler.
- `app/api/`: endpoints. `pv.py` and `sensitivity.py` for quick screening, `hybrid.py` for everything under `/v1/hybrid`, `hybrid_schemas.py` for request models.
- `app/services/`: quick PV screening formulas (`energy.py`, `finance.py`, `calculate.py`).
- `app/hybrid/`: hybrid engine. `time_grid.py`, `weather.py`, `load.py`, `components.py`, `pv_detailed.py`, `bess.py`, `biomass.py`, `diesel.py`, `dispatch.py`, `ems.py`, `electrical_catalog.py`, `electrical_network.py`, `capex_boq.py`, `energy_audit.py`, `effective_system.py`, `simulator.py`, `lifetime.py`, `finance.py`, `project_finance.py`, `sensitivity.py`, `sweep.py`, `uncertainty.py`, `autosize.py`, `excel_export.py`, `cli.py`.
- `app/providers/`: weather and resource adapters (manual, PVGIS, NASA POWER).
- `tests/`: unit, property, golden-case, and API tests. Golden fixtures are in `tests/hybrid/fixtures/`.
- `scripts/benchmark_hybrid.py`: repeatable performance benchmark.

**Web** (`apps/web/`): see [apps/web/README.md](../../apps/web/README.md).

**Database** (`supabase/migrations/`): `0001` and `0002` for quick PV screening; `0003` and `0004` for Stage 10 hybrid project persistence, simulation run history, artifact storage, and invite claims; `0005` for Stage 11 organization workspaces and roles; `0006` for Stage 12 collaboration, review/ACC locking, contextual comments, append-only audit trail, client share links, and organization branding; `0007`, `0008`, and `0009` for Stage 15 platform roles/audit logs, user feedback/account suspension, and simulation error telemetry.

## Decisions already made

These come from earlier contracts and `docs/HANDOVER-engine.md`. Do not reverse them without the owner's approval.

1. Quick PV screening is pre-tax and unlevered. Degradation and escalation start in year 2.
2. Performance losses are applied once. A `net_ac_at_delivery` yield with a non-zero loss is rejected.
3. IRR uses bisection and returns a status (`ok`, `no_sign_change`, `ambiguous`, `not_found`), never `nan`.
4. Rounding happens only on output.
5. Request schemas reject unknown fields. 422 errors carry a stable `code`, and clients branch on `code`, not on the message.
6. Leap days are dropped (`ignore_feb_29`), so a year is 365 x 24 hourly steps.
7. EMS rules are JSON data validated against a whitelist of variables. User configuration is never executed as code.
8. The frontend never recalculates engine metrics. It may format numbers, convert display units, and decimate chart points.
9. The minor engine version goes up when endpoints or fields are added. The methodology version goes up when a formula or definition changes.
10. Backward compatibility is mandatory: legacy payloads (`topology_mode == "simple"`, `finance_mode == "simple"`, contract `0.5` to `0.7`) must continue to produce identical golden test outputs.

## Open items

1. **Final EMS schema from the owner.** The custom EMS interpreter runs on the draft rule format (`ems_version: "0.1"`). Confirm any long-term extensions with the owner (`docs/PRODUCT_SPEC.md` section 7, item 1).
2. **Persistent job queue.** API auth (`ENGINE_API_SECRET` via Next.js `/api/engine/*` proxy), per-IP rate limiting (`20/min` heavy, `120/min` standard), and baseline security headers are active, while async simulation/sweep jobs still use in-memory stores (`_jobs_store`, `_sweep_jobs_store`) in a single process.
3. **Further code modularization.** `hybrid.py` and `HybridDashboard.tsx` have been split into focused modules; remaining large UI files (`ComponentInspector.tsx`, `SldDetailCanvas.tsx`) can be split incrementally when touched. Playwright browser E2E smoke tests (`apps/web/e2e/smoke.spec.ts`) now run in CI.
4. **Owner inputs still pending** (`docs/PRODUCT_SPEC.md` section 7): approved weather source and target region, real datasheet parameters, default economic assumptions and tariffs, logo and final product name.

## Older handover notes

[docs/HANDOVER-engine.md](../HANDOVER-engine.md) (Indonesian) describes the engine at version 0.3.0, before the hybrid work. Its decisions still apply to quick PV screening. Its version numbers and test counts are out of date.
