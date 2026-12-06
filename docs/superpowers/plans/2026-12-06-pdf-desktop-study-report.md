# PDF Initial Desktop Study Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the A4 PDF export in `apps/web` into a comprehensive, print-ready Initial Desktop Study report with two distinct editions (Client Edition and Internal Management Edition), full simulation charts, SVG diagrams, and a Client CAPEX toggle.

**Architecture:** Build pure light-theme ECharts option builders and edition visibility helpers in `apps/web/lib/report-charts.ts` (reusing `apps/web/lib/hybrid-charts.ts`), render charts offscreen at A4 print width via `PrintChartImage.tsx` into crisp `<img>` elements, and split the report layout into `ReportCoverPage.tsx`, `ClientDesktopStudyReport.tsx`, and `InternalDesktopStudyReport.tsx` wired through `PrintReportPreview.tsx` and `export/page.tsx`.

**Tech Stack:** Next.js 16, React 19, TypeScript, ECharts 6 (`CanvasRenderer` offscreen `getDataURL` at `pixelRatio: 2`), Vitest.

**Spec:** [docs/superpowers/specs/2026-12-06-pdf-desktop-study-report-design.md](../specs/2026-12-06-pdf-desktop-study-report-design.md)

## Global Constraints
- Zero new npm or Python dependencies.
- Never recalculate engine formulas in frontend; format and chart backend response values only.
- No em dash or en dash anywhere in code, comments, UI copy, or docs.
- Never display `[REAL DATA]`, `TODO`, `HOMER`, `SAM`, `Kiyo`, or `Excel` comparisons in UI text.
- Client Edition must never expose IRR, NPV, WACC/discount rate, internal LCOE, Payback, Total NPC, DSCR, LLCR, debt/equity schedules, or income statements.
- Client CAPEX toggle (`includeClientCapex`) defaults to `false`.
- All numeric tables and KPI values must use `tabular-nums`.

## Review Focus
- Inactive components (e.g. PV off, BESS off, Biomass off, Diesel off) must hide their dedicated charts and rows without NaN or empty chart boxes.
- Legacy simulation responses missing `hourly_year_1`, `energy_audit`, `electrical_summary`, `tariff_breakdown`, or `project_finance_summary` must render cleanly without runtime errors.
- Small-scale (300 kW) and large-scale (15 MW) projects must format energy (MWh/kWh), power (kW/MW), and currency values legibly.
- Client Edition output must contain zero developer-internal financial terms or metrics regardless of `finance_mode`.
- Dark mode active in the app UI must never bleed dark backgrounds or light text into the A4 print report or chart images.

---

### Task 1: Pure Chart Builders & Edition Visibility Helpers (`report-charts.ts`)

**Files:**
- Create: `apps/web/lib/report-charts.ts`
- Test: `apps/web/lib/report-charts.test.ts`

**Interfaces:**
- Consumes: `getChartThemeColors`, `EChartsOption` from `@/components/hybrid/EChart`; `buildMonthlyDiurnalProfile`, `buildDurationCurveSeries`, `buildMonthlyGeneratorOperations`, `buildDegradationSeries` from `@/lib/hybrid-charts`; `getActiveComponents` from `@/lib/active-components`; `HybridProjectConfig`, `HybridSimulateResponse`, `HybridSweepResult`, `HybridSensitivityResponse` from `@/lib/hybrid-types`; `LangCode` from `@/lib/preferences`.
- Produces:
  - `export type ReportEdition = "client" | "internal";`
  - `export interface ReportCapabilities { hasPv: boolean; hasBess: boolean; hasBiomass: boolean; hasDiesel: boolean; hasHourly: boolean; hasAudit: boolean; hasElectrical: boolean; hasTariffBreakdown: boolean; hasProjectFinance: boolean; hasSweep: boolean; hasSensitivity: boolean; hasLifetimeYearly: boolean; }`
  - `export function getReportCapabilities(project: HybridProjectConfig, result: HybridSimulateResponse, sweepResult: HybridSweepResult | null, sensitivityResult: HybridSensitivityResponse | null): ReportCapabilities`
  - `export function buildMonthlyEnergyBarOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption`
  - `export function buildPvLossWaterfallOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildDiurnalProfileOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildDurationCurveOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildSampleDispatchOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildSampleSocOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildGeneratorOpsOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildHeatmapOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildLifetimeTrendOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildDegradationOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildCashflowOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildLcoeBreakdownOption(result: HybridSimulateResponse, lang: LangCode): EChartsOption | null`
  - `export function buildTornadoOption(sensitivity: HybridSensitivityResponse, lang: LangCode): EChartsOption | null`
  - `export function buildSweepParetoOption(sweep: HybridSweepResult, lang: LangCode): EChartsOption | null`

- [ ] **Step 1: Write failing tests in `apps/web/lib/report-charts.test.ts`**
  Cover:
  1. `getReportCapabilities` for active/inactive components and optional payloads (legacy response without `hourly_year_1`, `energy_audit`, `electrical_summary`).
  2. All chart builders return valid `EChartsOption` with `animation: false` and light theme colors (`#FFFFFF` / `#0B1F3A` / `#5A687D`) on both 300 kW and 15 MW sample projects.
  3. Conditional builders return `null` when required data is missing or component is inactive (e.g., `buildPvLossWaterfallOption` returns `null` when PV is disabled; `buildSampleSocOption` returns `null` when BESS is disabled; `buildGeneratorOpsOption` returns `null` when Biomass and Diesel are both disabled).
  4. `buildSweepParetoOption` and `buildTornadoOption` return valid options when data exists and `null` when empty.

- [ ] **Step 2: Run test to verify it fails**
  Run: `cd apps/web; npx vitest run lib/report-charts.test.ts`
  Expected: FAIL because `lib/report-charts.ts` does not exist yet.

- [ ] **Step 3: Implement `apps/web/lib/report-charts.ts`**
  Implement all light-theme (`getChartThemeColors("light")`) chart option builders with `animation: false` (critical for immediate offscreen PNG capture), clean margins for A4 width, `tabular-nums` friendly axis formatting, and `getReportCapabilities`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `cd apps/web; npx vitest run lib/report-charts.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**
  `git add apps/web/lib/report-charts.ts apps/web/lib/report-charts.test.ts`
  `git commit -m "feat(export): add light-theme A4 report chart builders and capability helpers"`

---

### Task 2: Offscreen Light-Theme Chart Renderer (`PrintChartImage.tsx`) & Report Cover (`ReportCoverPage.tsx`)

**Files:**
- Create: `apps/web/components/hybrid/report/PrintChartImage.tsx`
- Create: `apps/web/components/hybrid/report/ReportCoverPage.tsx`

**Interfaces:**
- Consumes: `EChartsOption` from `@/components/hybrid/EChart`; `ReportEdition` from `@/lib/report-charts`; `HybridProjectConfig`, `HybridSimulateResponse` from `@/lib/hybrid-types`.
- Produces:
  - `PrintChartImage({ option, width = 760, height = 270, title, caption, alt }: ...)` rendering an offscreen `echarts.init(div, undefined, { renderer: "canvas", width, height })` with `backgroundColor: "#FFFFFF"`, capturing `chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#FFFFFF" })`, disposing immediately, and rendering `<figure className="print-chart-figure"><figcaption .../><img>...</figure>`.
  - `ReportCoverPage({ project, result, edition, lang }: ...)` rendering the full A4 cover page with edition badge, project metadata, active system configuration summary, and (for Internal only) viability status + `config_hash` + `engine_version`.

- [ ] **Step 1: Implement `apps/web/components/hybrid/report/PrintChartImage.tsx`**
- [ ] **Step 2: Implement `apps/web/components/hybrid/report/ReportCoverPage.tsx`**
- [ ] **Step 3: Run typecheck to verify interfaces**
  Run: `cd apps/web; npm run typecheck`
  Expected: PASS (0 errors).
- [ ] **Step 4: Commit**
  `git add apps/web/components/hybrid/report/PrintChartImage.tsx apps/web/components/hybrid/report/ReportCoverPage.tsx`
  `git commit -m "feat(export): add offscreen print chart image renderer and A4 cover page"`

---

### Task 3: Client Edition & Internal Management Edition Report Components

**Files:**
- Create: `apps/web/components/hybrid/report/ClientDesktopStudyReport.tsx`
- Create: `apps/web/components/hybrid/report/InternalDesktopStudyReport.tsx`
- Test: `apps/web/lib/report-editions.test.ts`

**Interfaces:**
- Produces:
  - `export interface ClientReportSections { executive: boolean; locationAndSystem: boolean; energyAndOperations: boolean; lifetimeAndEsg: boolean; clientEconomics: boolean; }`
  - `export interface InternalReportSections { executive: boolean; systemAndElectrical: boolean; energyAndAudit: boolean; financeAndCashflow: boolean; sensitivityAndSweep: boolean; appendix: boolean; }`
  - `ClientDesktopStudyReport({ project, result, sections, includeClientCapex, lightSchematicSvg, lightSankeySvg, lang }: ...)`
  - `InternalDesktopStudyReport({ project, result, sweepResult, sensitivityResult, sections, lightSchematicSvg, lightSankeySvg, lang }: ...)`

- [ ] **Step 1: Write failing test in `apps/web/lib/report-editions.test.ts`**
  Use `react-dom/server` (`renderToStaticMarkup`) to render `ClientDesktopStudyReport` and `InternalDesktopStudyReport` with a full sample project + simulation result:
  1. Assert `ClientDesktopStudyReport` markup does NOT contain `"IRR"`, `"NPV"`, `"WACC"`, `"DSCR"`, `"LLCR"`, `"Total NPC"`, `"Payback"`, or `"[REAL DATA]"`.
  2. Assert `ClientDesktopStudyReport` with `includeClientCapex={false}` hides CAPEX, and with `includeClientCapex={true}` shows the indicative total CAPEX.
  3. Assert `InternalDesktopStudyReport` includes executive KPIs (NPV, IRR, LCOE, Payback), energy audit, BoQ/SLD summary (when present), cashflow table, and warnings, without `"[REAL DATA]"`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `cd apps/web; npx vitest run lib/report-editions.test.ts`
  Expected: FAIL because components do not exist yet.

- [ ] **Step 3: Implement `ClientDesktopStudyReport.tsx` and `InternalDesktopStudyReport.tsx`**
  - Reuse `PrintChartImage` for all active charts in each chapter.
  - Reuse `lightSchematicSvg` and `lightSankeySvg` inside `.print-svg-frame`.
  - Keep all tables `tabular-nums`, clean light-theme borders, and `break-inside: avoid` on cards/figures.

- [ ] **Step 4: Run test to verify it passes**
  Run: `cd apps/web; npx vitest run lib/report-editions.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**
  `git add apps/web/components/hybrid/report/ClientDesktopStudyReport.tsx apps/web/components/hybrid/report/InternalDesktopStudyReport.tsx apps/web/lib/report-editions.test.ts`
  `git commit -m "feat(export): add Client and Internal Management desktop study report editions"`

---

### Task 4: Wire `PrintReportPreview.tsx`, `export/page.tsx`, and A4 Print Styles in `globals.css`

**Files:**
- Modify: `apps/web/components/hybrid/PrintReportPreview.tsx`
- Modify: `apps/web/app/hybrid/[projectId]/export/page.tsx`
- Modify: `apps/web/app/globals.css:1783-1917`

- [ ] **Step 1: Update `PrintReportPreview.tsx`**
  - Accept `edition: ReportEdition`, `clientSections`, `internalSections`, `includeClientCapex`, `sensitivityResult`.
  - Render hidden light-theme `SystemSchematicSvg` and `AuditSankeySvg` hosts to serialize crisp light-theme SVGs (`serializeSchematicSvgWithLightTheme`).
  - Render `ReportCoverPage` + either `ClientDesktopStudyReport` or `InternalDesktopStudyReport` + clean indicative study footer.
  - Remove all `[REAL DATA]` strings.

- [ ] **Step 2: Update `apps/web/app/hybrid/[projectId]/export/page.tsx`**
  - Add Edition selector (`Edisi Klien` vs `Edisi Internal Manajemen`).
  - Add `Sertakan Estimasi Indikatif Total CAPEX` toggle (default `false`) shown when `edition === "client"`.
  - Render dynamic chapter checklist matching the active edition.
  - Remove `[REAL DATA]` from UI labels in `export/page.tsx` (e.g. Excel card and PDF card).

- [ ] **Step 3: Enhance `.print-fs-*` and `@media print` rules in `apps/web/app/globals.css`**
  - Add cover page styling (`.print-cover-page` with `break-after: page`), chapter header styling (`.print-chapter`), `.print-chart-figure` & `.print-chart-img` (`max-width: 100%; height: auto; display: block;`), `.print-two-col`, and `.print-footer-disclaimer`.

- [ ] **Step 4: Run full frontend verification**
  Run: `cd apps/web; npm run typecheck; npm test; npm run build`
  Expected: All typechecks, Vitest tests, and Next.js production build PASS.

- [ ] **Step 5: Commit**
  `git add apps/web/components/hybrid/PrintReportPreview.tsx apps/web/app/hybrid/[projectId]/export/page.tsx apps/web/app/globals.css`
  `git commit -m "feat(export): wire dual-edition desktop study PDF report and A4 print styles"`
