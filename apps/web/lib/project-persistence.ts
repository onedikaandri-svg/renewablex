import {
  syncProjectSaveInBackground,
  syncSimulationResultInBackground,
} from "@/lib/cloud-sync-bridge";
import {
  getProject,
  getSimulationResult,
  saveProject,
  saveSimulationResult,
} from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";

export type HybridConfigTabKey = "project" | "location" | "load" | "system" | "ems" | "economics";
export type EconomicsSubTabKey = "general" | "capex" | "financing" | "tariffs" | "tax";

export interface SavedSnapshotResult {
  project: HybridProjectConfig;
  lastSavedAt: string;
}

export interface ProjectStorageAdapter {
  load: (projectId: string) => HybridProjectConfig | null;
  save: (projectId: string, config: HybridProjectConfig) => SavedSnapshotResult;
  loadSimulationResult: (projectId: string) => HybridSimulateResponse | null;
  saveSimulationResult: (projectId: string, result: HybridSimulateResponse) => void;
}

/**
 * Adapter persistensi terpusat di atas localStorage.
 * Didesain modular agar mudah diarahkan ke Supabase pada tahap berikutnya.
 */
export const projectStorageAdapter: ProjectStorageAdapter = {
  load(projectId: string): HybridProjectConfig | null {
    return getProject(projectId);
  },
  save(projectId: string, config: HybridProjectConfig): SavedSnapshotResult {
    const saved = saveProject({ ...config, id: projectId });
    syncProjectSaveInBackground(saved);
    return {
      project: saved,
      lastSavedAt: saved.updatedAt,
    };
  },
  loadSimulationResult(projectId: string): HybridSimulateResponse | null {
    return getSimulationResult(projectId);
  },
  saveSimulationResult(projectId: string, result: HybridSimulateResponse): void {
    saveSimulationResult(projectId, result);
    syncSimulationResultInBackground(projectId, result, getProject(projectId) ?? undefined);
  },
};

export function saveProjectSnapshot(
  projectId: string,
  config: HybridProjectConfig,
): SavedSnapshotResult {
  return projectStorageAdapter.save(projectId, config);
}

export function getTabSlice(project: HybridProjectConfig, tabKey: HybridConfigTabKey): unknown {
  switch (tabKey) {
    case "project":
      return {
        project_name: project.project.project_name,
        currency_code: project.project.currency_code,
      };
    case "location":
      return {
        latitude: project.project.latitude,
        longitude: project.project.longitude,
        elevation_m: project.project.elevation_m,
        timezone: project.project.timezone,
        weather_source: project.simulation.weather_source,
        weather_data: project.simulation.weather_data,
        weather_filename: project.simulation.weather_filename,
        weatherPreview: project.weatherPreview ?? null,
      };
    case "load":
      return {
        load_profile: project.load_profile,
        loadPreview: project.loadPreview ?? null,
      };
    case "system":
      return {
        components: project.components,
        topology: project.topology ?? null,
        topology_mode: project.simulation.topology_mode ?? "simple",
        electrical_network: project.simulation.electrical_network ?? null,
      };
    case "ems":
      return {
        dispatch_strategy: project.simulation.dispatch_strategy,
        dispatch_params: project.simulation.dispatch_params,
      };
    case "economics":
      return {
        finance: project.finance,
        project_lifetime_years: project.simulation.project_lifetime_years,
        multi_year_mode: project.simulation.multi_year_mode,
        export_policy: project.simulation.dispatch_params.export_policy ?? null,
        allow_grid_export: project.simulation.dispatch_params.allow_grid_export,
        zero_export_min_import_pct: project.simulation.dispatch_params.zero_export_min_import_pct ?? 0,
      };
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export function isTabDirty(
  draft: HybridProjectConfig | null,
  saved: HybridProjectConfig | null,
  tabKey: HybridConfigTabKey,
): boolean {
  if (!draft || !saved) return false;
  return stableStringify(getTabSlice(draft, tabKey)) !== stableStringify(getTabSlice(saved, tabKey));
}

function getEconomicsSubTabSlice(project: HybridProjectConfig, subTab: EconomicsSubTabKey): unknown {
  const f = project.finance;
  switch (subTab) {
    case "general":
      return {
        currency_code: project.project.currency_code,
        finance_currency: f.currency_code,
        finance_mode: f.finance_mode,
        tax_model: f.tax_model,
        revenue_mode: f.revenue_mode,
        project_lifetime_years: project.simulation.project_lifetime_years,
        multi_year_mode: project.simulation.multi_year_mode,
        construction_years: f.construction_years,
        operation_years: f.operation_years,
        year_1_ramp_up_fraction: f.year_1_ramp_up_fraction,
        discount_rate: f.discount_rate,
        general_inflation_rate: f.general_inflation_rate,
        wacc_override: f.wacc_override,
        cost_of_equity: f.cost_of_equity,
        fx_idr_per_usd: f.fx_idr_per_usd,
        fx_jpy_per_usd: f.fx_jpy_per_usd,
        enable_multi_year_degradation: f.enable_multi_year_degradation ?? null,
        pv_degradation_pct_per_year: f.pv_degradation_pct_per_year ?? null,
        bess_degradation_pct_per_year: f.bess_degradation_pct_per_year ?? null,
      };
    case "capex":
      return {
        capex_input_mode: f.capex_input_mode ?? null,
        component_capex_breakdown: f.component_capex_breakdown ?? null,
        boq_packages: f.boq_packages ?? null,
        fx_jpy_to_idr: f.fx_jpy_to_idr ?? null,
        pv_capex: f.pv_capex ?? null,
        pv_capex_per_kwp: f.pv_capex_per_kwp,
        bess_capex: f.bess_capex ?? null,
        bess_capex_per_kwh: f.bess_capex_per_kwh,
        biomass_capex: f.biomass_capex ?? null,
        biomass_capex_per_kw: f.biomass_capex_per_kw,
        diesel_capex: f.diesel_capex ?? null,
        diesel_capex_per_kw: f.diesel_capex_per_kw,
        bos_and_other_capex: f.bos_and_other_capex,
        land_and_site_capex: f.land_and_site_capex,
        development_and_consultancy_capex: f.development_and_consultancy_capex,
        contingency_fraction_of_epc: f.contingency_fraction_of_epc,
        vat_rate: f.vat_rate,
        capex_vat_creditable_fraction: f.capex_vat_creditable_fraction,
        working_capital_months_of_yr1_opex: f.working_capital_months_of_yr1_opex,
        inverter_replacement_year: f.inverter_replacement_year,
        inverter_replacement_cost: f.inverter_replacement_cost,
        bess_replacement_year: f.bess_replacement_year ?? null,
        bess_replacement_cost_pct: f.bess_replacement_cost_pct ?? null,
        residual_salvage_fraction_of_capex: f.residual_salvage_fraction_of_capex ?? null,
      };
    case "financing":
      return {
        jcm_grant_ratio: f.jcm_grant_ratio,
        grant: f.grant ?? null,
        capital_grant_amount: f.capital_grant_amount,
        capital_grant_fraction: f.capital_grant_fraction ?? null,
        debt_ratio: f.debt_ratio,
        equity_ratio: f.equity_ratio,
        debt_interest_rate: f.debt_interest_rate,
        loan_tenor_years: f.loan_tenor_years,
        grace_period_years: f.grace_period_years,
      };
    case "tariffs":
      return {
        electricity_tariff_per_kwh: f.electricity_tariff_per_kwh,
        grid_import_tariff_per_kwh: f.grid_import_tariff_per_kwh,
        grid_export_tariff_per_kwh: f.grid_export_tariff_per_kwh,
        ppa_tariff_idr_per_kwh: f.ppa_tariff_idr_per_kwh ?? null,
        unmet_load_penalty_per_kwh: f.unmet_load_penalty_per_kwh ?? null,
        tariff_mode: f.tariff_mode ?? null,
        lwbp_tariff_idr_per_kwh: f.lwbp_tariff_idr_per_kwh ?? null,
        wbp_multiplier_k: f.wbp_multiplier_k ?? null,
        wbp_tariff_idr_per_kwh: f.wbp_tariff_idr_per_kwh ?? null,
        wbp_start_hour: f.wbp_start_hour ?? null,
        wbp_end_hour: f.wbp_end_hour ?? null,
        apply_minimum_charge: f.apply_minimum_charge ?? null,
        contracted_power_kva: f.contracted_power_kva ?? null,
        minimum_charge_hours: f.minimum_charge_hours ?? null,
        tariff_escalation_rate: f.tariff_escalation_rate,
        tariff_escalation_pct_per_year: f.tariff_escalation_pct_per_year ?? null,
        export_policy: project.simulation.dispatch_params.export_policy ?? null,
        allow_grid_export: project.simulation.dispatch_params.allow_grid_export,
        zero_export_min_import_pct: project.simulation.dispatch_params.zero_export_min_import_pct ?? 0,
        pv_om_fraction_of_capex: f.pv_om_fraction_of_capex,
        bess_fixed_om_per_kwh_year: f.bess_fixed_om_per_kwh_year,
        om_escalation_rate: f.om_escalation_rate,
        om_escalation_pct_per_year: f.om_escalation_pct_per_year ?? null,
        fuel_escalation_rate: f.fuel_escalation_rate,
        fuel_escalation_step_years: f.fuel_escalation_step_years,
        fuel_escalation_pct_per_year: f.fuel_escalation_pct_per_year ?? null,
        insurance_fraction_of_capex_incl_idc: f.insurance_fraction_of_capex_incl_idc,
        om_vat_creditable_fraction: f.om_vat_creditable_fraction,
        grid_emission_factor_kg_co2e_per_kwh: f.grid_emission_factor_kg_co2e_per_kwh,
        grid_emission_region: f.grid_emission_region ?? null,
        custom_grid_emission_factor_kg_per_kwh: f.custom_grid_emission_factor_kg_per_kwh ?? null,
        carbon_price_idr_per_tco2: f.carbon_price_idr_per_tco2 ?? null,
      };
    case "tax":
      return {
        corporate_tax_rate: f.corporate_tax_rate,
        tax_credit_fraction: f.tax_credit_fraction,
        depreciation_years: f.depreciation_years ?? null,
        main_equipment_capex_share: f.main_equipment_capex_share,
        main_equipment_useful_life_years: f.main_equipment_useful_life_years,
        other_assets_useful_life_years: f.other_assets_useful_life_years,
        tax_exempt_years: f.tax_exempt_years,
        reduced_tax_years: f.reduced_tax_years,
        reduced_tax_rate: f.reduced_tax_rate,
      };
  }
}

export function getDirtyEconomicsSubTabs(
  draft: HybridProjectConfig | null,
  saved: HybridProjectConfig | null,
): Set<EconomicsSubTabKey> {
  const dirty = new Set<EconomicsSubTabKey>();
  if (!draft || !saved) return dirty;
  const subTabs: EconomicsSubTabKey[] = ["general", "capex", "financing", "tariffs", "tax"];
  for (const st of subTabs) {
    if (stableStringify(getEconomicsSubTabSlice(draft, st)) !== stableStringify(getEconomicsSubTabSlice(saved, st))) {
      dirty.add(st);
    }
  }
  return dirty;
}

export function discardTabChanges(
  draft: HybridProjectConfig,
  saved: HybridProjectConfig,
  tabKey: HybridConfigTabKey,
): HybridProjectConfig {
  const savedCopy = structuredClone(saved);
  switch (tabKey) {
    case "project":
      return {
        ...draft,
        project: {
          ...draft.project,
          project_name: savedCopy.project.project_name,
          currency_code: savedCopy.project.currency_code,
        },
      };
    case "location":
      return {
        ...draft,
        project: {
          ...draft.project,
          latitude: savedCopy.project.latitude,
          longitude: savedCopy.project.longitude,
          elevation_m: savedCopy.project.elevation_m,
          timezone: savedCopy.project.timezone,
        },
        simulation: {
          ...draft.simulation,
          weather_source: savedCopy.simulation.weather_source,
          weather_data: savedCopy.simulation.weather_data,
          weather_filename: savedCopy.simulation.weather_filename,
        },
        weatherPreview: savedCopy.weatherPreview ?? null,
      };
    case "load":
      return {
        ...draft,
        load_profile: savedCopy.load_profile,
        loadPreview: savedCopy.loadPreview ?? null,
      };
    case "system":
      return {
        ...draft,
        components: savedCopy.components,
        topology: savedCopy.topology,
        simulation: {
          ...draft.simulation,
          topology_mode: savedCopy.simulation.topology_mode,
          electrical_network: savedCopy.simulation.electrical_network,
        },
      };
    case "ems":
      return {
        ...draft,
        simulation: {
          ...draft.simulation,
          dispatch_strategy: savedCopy.simulation.dispatch_strategy,
          dispatch_params: savedCopy.simulation.dispatch_params,
        },
      };
    case "economics":
      return {
        ...draft,
        finance: savedCopy.finance,
        simulation: {
          ...draft.simulation,
          project_lifetime_years: savedCopy.simulation.project_lifetime_years,
          multi_year_mode: savedCopy.simulation.multi_year_mode,
          dispatch_params: {
            ...draft.simulation.dispatch_params,
            export_policy: savedCopy.simulation.dispatch_params.export_policy,
            allow_grid_export: savedCopy.simulation.dispatch_params.allow_grid_export,
            zero_export_min_import_pct: savedCopy.simulation.dispatch_params.zero_export_min_import_pct,
          },
        },
      };
  }
}

export function formatSavedTimeHHMM(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "";
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return "";
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}
