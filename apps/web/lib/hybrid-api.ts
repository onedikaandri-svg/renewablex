import { API_URL, ApiError, engineHttpErrorMessage, NetworkError, parseProblems } from "@/lib/api";
import { getActiveComponents } from "@/lib/active-components";
import type { LangCode } from "@/lib/preferences";
import type {
  AutoSizeObjective,
  AuditFilterMode,
  BoqParseResponse,
  CapexPreviewResponse,
  ElectricalAutoSizeResponse,
  ElectricalNetworkConfig,
  ElectricalPresetsResponse,
  ElectricalValidateResponse,
  HybridAuditHourlyResponse,
  HybridAutoSizeResponse,
  HybridEmsRuleSet,
  HybridEmsValidationResponse,
  HybridJobStatusResponse,
  HybridLoadPreviewResponse,
  HybridPresetsResponse,
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSensitivityVariableId,
  HybridSimulateResponse,
  HybridSweepJobResponse,
  HybridSweepRequestInput,
  HybridSweepResult,
  HybridUncertaintyResponse,
  HybridValidateResponse,
  HybridWeatherPreviewResponse,
} from "@/lib/hybrid-types";

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (res.status === 422 || res.status === 413) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (res.status === 404) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(engineHttpErrorMessage(res));
  }
  return res.json();
}

export async function fetchHybridPresets(): Promise<HybridPresetsResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/presets`);
  } catch {
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal memuat preset hybrid (HTTP ${res.status}).`);
  }
  return res.json();
}

export async function previewHybridWeather(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<HybridWeatherPreviewResponse> {
  const isCustom = cfg.simulation.weather_source === "custom_json";
  return postJson<HybridWeatherPreviewResponse>(
    "/v1/hybrid/weather/preview",
    {
      latitude: cfg.project.latitude,
      longitude: cfg.project.longitude,
      timezone: cfg.project.timezone,
      weather_source: cfg.simulation.weather_source,
      step_minutes: cfg.simulation.step_minutes,
      ...(isCustom && cfg.simulation.weather_data ? { weather_data: cfg.simulation.weather_data } : {}),
    },
    signal,
  );
}

function buildLoadProfilePayload(lp: HybridProjectConfig["load_profile"]): Record<string, unknown> {
  if (lp.mode === "csv") {
    return { mode: "csv", csv_text: lp.csv_text };
  }
  const scalingMode = lp.scaling_mode === "monthly_kwh" ? "monthly_kwh" : "peak_kw";
  return {
    mode: "synthetic",
    base_load_kw: lp.base_load_kw,
    peak_load_kw: lp.peak_load_kw,
    seed: lp.seed,
    noise_fraction: lp.noise_fraction,
    ...(lp.preset_id ? { preset_id: lp.preset_id } : {}),
    ...(typeof lp.weekend_factor === "number" ? { weekend_factor: lp.weekend_factor } : {}),
    ...(scalingMode === "monthly_kwh"
      ? { scaling_mode: "monthly_kwh", target_monthly_kwh: lp.target_monthly_kwh ?? 150000 }
      : {}),
    ...(Array.isArray(lp.daily_profile) && lp.daily_profile.length === 24
      ? { daily_profile: lp.daily_profile }
      : {}),
    ...(Array.isArray(lp.monthly_factors) && lp.monthly_factors.length === 12
      ? { monthly_factors: lp.monthly_factors }
      : {}),
  };
}

export async function previewHybridLoad(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<HybridLoadPreviewResponse> {
  return postJson<HybridLoadPreviewResponse>(
    "/v1/hybrid/load/preview",
    {
      step_minutes: cfg.simulation.step_minutes,
      timezone: cfg.project.timezone,
      load_profile: buildLoadProfilePayload(cfg.load_profile),
    },
    signal,
  );
}

export function buildHybridSimulatePayload(cfg: HybridProjectConfig): Record<string, unknown> {
  const { pv, bess, biomass, diesel } = cfg.components;
  const lp = cfg.load_profile;
  const isCustomWeather = cfg.simulation.weather_source === "custom_json";

  const active = getActiveComponents(cfg);
  const pvActive = active.pvSimActive;
  const bessActive = active.bessSimActive;
  const bioActive = active.biomassSimActive;
  const dieselActive = active.dieselSimActive;

  const bioPayload: Record<string, unknown> = bioActive
    ? {
        enabled: true,
        plant_sample: biomass.plant_sample,
        rated_capacity_kw: biomass.rated_capacity_kw,
        min_load_fraction: biomass.min_load_fraction,
        fuel_preset: biomass.fuel_preset,
        supply_period: biomass.supply_period,
        ...(biomass.supply_period === "unlimited" ? {} : { supply_limit_tons: biomass.supply_limit_tons }),
        ...(biomass.fuel_price_per_ton !== null ? { fuel_price_per_ton: biomass.fuel_price_per_ton } : {}),
        ...(biomass.logistics_cost_per_ton !== null ? { logistics_cost_per_ton: biomass.logistics_cost_per_ton } : {}),
        ...(biomass.moisture_fraction !== null ? { moisture_fraction: biomass.moisture_fraction } : {}),
        auxiliary_consumption_fraction: biomass.auxiliary_consumption_fraction ?? 0,
        ...(biomass.plant_heat_rate_kj_per_kwh != null
          ? { plant_heat_rate_kj_per_kwh: biomass.plant_heat_rate_kj_per_kwh }
          : {}),
        ...(biomass.lhv_mj_per_kg != null ? { lhv_mj_per_kg: biomass.lhv_mj_per_kg } : {}),
        fixed_om_per_kw_year: biomass.fixed_om_per_kw_year,
        variable_om_per_kwh: biomass.variable_om_per_kwh,
        overhaul_schedule_mode: biomass.overhaul_schedule_mode ?? "operating_hours",
        overhaul_interval_operating_hours: biomass.overhaul_interval_operating_hours,
        ...(biomass.overhaul_schedule_mode === "fixed_years"
          ? {
              overhaul_interval_years: biomass.overhaul_interval_years ?? 5,
              overhaul_first_year: biomass.overhaul_first_year ?? biomass.overhaul_interval_years ?? 5,
              overhaul_start_day: biomass.overhaul_start_day ?? 1,
            }
          : {}),
        overhaul_downtime_days: biomass.overhaul_downtime_days ?? 0,
        overhaul_cost: biomass.overhaul_cost,
        ...(Array.isArray(biomass.scheduled_outage_windows) && biomass.scheduled_outage_windows.length > 0
          ? { scheduled_outage_windows: biomass.scheduled_outage_windows }
          : {}),
        unplanned_outage_rate: biomass.unplanned_outage_rate ?? 0,
        mean_time_to_repair_hours: biomass.mean_time_to_repair_hours ?? 0,
      }
    : { enabled: false };

  const dieselPayload: Record<string, unknown> = dieselActive && diesel
    ? {
        enabled: true,
        rated_capacity_kw: diesel.rated_capacity_kw,
        min_load_fraction: diesel.min_load_fraction,
        fuel_curve_model: diesel.fuel_curve_model,
        ...(diesel.no_load_fuel_liters_per_hour !== null
          ? { no_load_fuel_liters_per_hour: diesel.no_load_fuel_liters_per_hour }
          : {}),
        slope_liters_per_kwh: diesel.slope_liters_per_kwh,
        min_run_time_hours: diesel.min_run_time_hours,
        min_down_time_hours: diesel.min_down_time_hours,
        fuel_price_per_liter: diesel.fuel_price_per_liter,
        fixed_om_per_kw_year: diesel.fixed_om_per_kw_year,
        variable_om_per_operating_hour: diesel.variable_om_per_operating_hour,
        startup_cost: diesel.startup_cost,
        overhaul_interval_operating_hours: diesel.overhaul_interval_operating_hours,
        overhaul_cost: diesel.overhaul_cost,
        emission_factor_kg_co2e_per_liter: diesel.emission_factor_kg_co2e_per_liter,
        is_renewable: false,
      }
    : { enabled: false };

  return {
    contract_version: "0.8",
    project: {
      project_name: cfg.project.project_name,
      latitude: cfg.project.latitude,
      longitude: cfg.project.longitude,
      elevation_m: cfg.project.elevation_m,
      timezone: cfg.project.timezone,
      currency_code: cfg.project.currency_code,
    },
    simulation: {
      step_minutes: cfg.simulation.step_minutes,
      leap_day_policy: cfg.simulation.leap_day_policy,
      weather_source: cfg.simulation.weather_source,
      ...(isCustomWeather && cfg.simulation.weather_data ? { weather_data: cfg.simulation.weather_data } : {}),
      ...(cfg.simulation.topology_mode === "sld_detail" && cfg.simulation.electrical_network
        ? {
            topology_mode: "sld_detail",
            electrical_network: cfg.simulation.electrical_network,
          }
        : {}),
      dispatch_strategy: cfg.simulation.dispatch_strategy,
      dispatch_params: {
        allow_grid_import: cfg.simulation.dispatch_params.allow_grid_import,
        allow_grid_export: cfg.simulation.dispatch_params.allow_grid_export,
        ...(cfg.simulation.dispatch_params.export_policy
          ? { export_policy: cfg.simulation.dispatch_params.export_policy }
          : {}),
        ...(cfg.simulation.dispatch_params.zero_export_min_import_kw != null
          ? { zero_export_min_import_kw: cfg.simulation.dispatch_params.zero_export_min_import_kw }
          : {}),
        ...(cfg.simulation.dispatch_params.zero_export_min_import_pct != null
          ? { zero_export_min_import_pct: cfg.simulation.dispatch_params.zero_export_min_import_pct }
          : {}),
        target_soc_fraction: cfg.simulation.dispatch_params.target_soc_fraction,
        peak_limit_kw: cfg.simulation.dispatch_params.peak_limit_kw,
        peak_hours: cfg.simulation.dispatch_params.peak_hours,
        off_peak_hours: cfg.simulation.dispatch_params.off_peak_hours,
        tou_charge_soc_target: cfg.simulation.dispatch_params.tou_charge_soc_target,
        tou_discharge_soc_floor: cfg.simulation.dispatch_params.tou_discharge_soc_floor,
        ...(cfg.simulation.dispatch_params.wbp_start_hour != null
          ? { wbp_start_hour: cfg.simulation.dispatch_params.wbp_start_hour }
          : {}),
        ...(cfg.simulation.dispatch_params.wbp_end_hour != null
          ? { wbp_end_hour: cfg.simulation.dispatch_params.wbp_end_hour }
          : {}),
        ...(cfg.simulation.dispatch_strategy === "custom_ems" && cfg.simulation.dispatch_params.ems_rules
          ? { ems_rules: cfg.simulation.dispatch_params.ems_rules }
          : {}),
        ...(pvActive &&
        cfg.simulation.dispatch_params.pv_routing_rules &&
        cfg.simulation.dispatch_params.pv_routing_rules.length > 0
          ? { pv_routing_rules: cfg.simulation.dispatch_params.pv_routing_rules }
          : {}),
      },
      project_lifetime_years: cfg.simulation.project_lifetime_years,
      multi_year_mode: cfg.simulation.multi_year_mode,
    },
    load_profile: buildLoadProfilePayload(lp),
    components: {
      pv: pvActive
        ? {
            enabled: true,
            model: pv.model,
            capacity_kwp: pv.capacity_kwp,
            inverter_ac_kw: pv.inverter_ac_kw,
            transposition_model: pv.transposition_model,
            albedo: pv.albedo ?? 0.2,
            tracking_mode: pv.tracking_mode,
            tilt_degrees: pv.tilt_degrees,
            azimuth_degrees: pv.azimuth_degrees,
            iam_b0: pv.iam_b0 ?? 0.05,
            ...(Array.isArray(pv.soiling_monthly) && pv.soiling_monthly.length === 12
              ? { soiling_monthly: pv.soiling_monthly }
              : {}),
            cell_temp_model: pv.cell_temp_model,
            noct_c: pv.noct_c ?? 45.0,
            faiman_u0: pv.faiman_u0 ?? 25.0,
            faiman_u1: pv.faiman_u1 ?? 6.84,
            dc_model: pv.dc_model,
            temp_coeff_per_c: pv.temp_coeff_per_c ?? -0.004,
            i_sc: pv.i_sc ?? 13.8,
            v_oc: pv.v_oc ?? 49.5,
            i_mp: pv.i_mp ?? 13.0,
            v_mp: pv.v_mp ?? 41.5,
            alpha_sc: pv.alpha_sc ?? 0.0069,
            beta_voc: pv.beta_voc ?? -0.1386,
            cells_in_series: pv.cells_in_series ?? 72,
            system_loss_fraction: pv.system_loss_fraction,
            mismatch_fraction: pv.mismatch_fraction ?? 0.02,
            dc_wiring_fraction: pv.dc_wiring_fraction ?? 0.02,
            shading_fraction: pv.shading_fraction ?? 0.0,
            availability_fraction: pv.availability_fraction ?? 0.01,
            lid_fraction: pv.lid_fraction ?? 0.015,
            annual_degradation_fraction: pv.annual_degradation_fraction,
            inverter_efficiency: pv.inverter_efficiency,
            night_tare_kw: pv.night_tare_kw ?? 0.0,
          }
        : {
            enabled: false,
            model: pv.model,
            capacity_kwp: 0,
            inverter_ac_kw: 0,
          },
      bess: bessActive
        ? {
            enabled: true,
            nominal_capacity_kwh: bess.nominal_capacity_kwh,
            max_charge_kw: bess.max_charge_kw,
            max_discharge_kw: bess.max_discharge_kw,
            soc_min_fraction: bess.soc_min_fraction,
            soc_max_fraction: bess.soc_max_fraction,
            initial_soc_fraction: bess.initial_soc_fraction,
            charge_efficiency: bess.charge_efficiency,
            discharge_efficiency: bess.discharge_efficiency,
            pcs_loss_fraction: bess.pcs_loss_fraction,
            aux_load_kw: bess.aux_load_kw ?? 0.0,
            calendar_fade_per_year: bess.calendar_fade_per_year,
            cycle_fade_per_efc: bess.cycle_fade_per_efc,
            eol_capacity_fraction: bess.eol_capacity_fraction,
            replacement_cost: bess.replacement_cost,
          }
        : { enabled: false },
      biomass: bioPayload,
      diesel: dieselPayload,
    },
    finance: {
      ...(cfg.finance.currency_code ? { currency_code: cfg.finance.currency_code } : {}),
      tax_model: cfg.finance.tax_model,
      revenue_mode: cfg.finance.revenue_mode,
      discount_rate: cfg.finance.discount_rate,
      general_inflation_rate: cfg.finance.general_inflation_rate ?? 0.0,
      tariff_escalation_rate: cfg.finance.tariff_escalation_rate,
      om_escalation_rate: cfg.finance.om_escalation_rate,
      fuel_escalation_rate: cfg.finance.fuel_escalation_rate,
      replacement_escalation_rate: cfg.finance.replacement_escalation_rate,
      electricity_tariff_per_kwh: cfg.finance.electricity_tariff_per_kwh,
      ...(cfg.finance.ppa_tariff_idr_per_kwh != null
        ? { ppa_tariff_idr_per_kwh: cfg.finance.ppa_tariff_idr_per_kwh }
        : {}),
      grid_import_tariff_per_kwh: cfg.finance.grid_import_tariff_per_kwh,
      grid_export_tariff_per_kwh: cfg.finance.grid_export_tariff_per_kwh,
      pv_capex_per_kwp: pvActive ? cfg.finance.pv_capex_per_kwp : 0.0,
      bess_capex_per_kwh: bessActive ? cfg.finance.bess_capex_per_kwh : 0.0,
      biomass_capex_per_kw: bioActive ? cfg.finance.biomass_capex_per_kw : 0.0,
      diesel_capex_per_kw: dieselActive ? (cfg.finance.diesel_capex_per_kw ?? 4_500_000.0) : 0.0,
      bos_and_other_capex: cfg.finance.bos_and_other_capex,
      pv_om_fraction_of_capex: pvActive ? cfg.finance.pv_om_fraction_of_capex : 0.0,
      bess_fixed_om_per_kwh_year: bessActive ? cfg.finance.bess_fixed_om_per_kwh_year : 0.0,
      capital_grant_amount: cfg.finance.capital_grant_amount,
      tax_credit_fraction: cfg.finance.tax_credit_fraction,
      corporate_tax_rate: cfg.finance.corporate_tax_rate,
      inverter_replacement_year: pvActive ? cfg.finance.inverter_replacement_year : null,
      inverter_replacement_cost: pvActive ? cfg.finance.inverter_replacement_cost : 0.0,
      bess_design_life_years: cfg.finance.bess_design_life_years,
      inverter_design_life_years: cfg.finance.inverter_design_life_years,
      biomass_overhaul_life_years: cfg.finance.biomass_overhaul_life_years,
      diesel_overhaul_life_years: cfg.finance.diesel_overhaul_life_years ?? 5.0,
      grid_emission_factor_kg_co2e_per_kwh: cfg.finance.grid_emission_factor_kg_co2e_per_kwh,
      ...(cfg.finance.unmet_load_penalty_per_kwh != null
        ? { unmet_load_penalty_per_kwh: cfg.finance.unmet_load_penalty_per_kwh }
        : {}),
      ...(pvActive && cfg.finance.pv_capex != null ? { pv_capex: cfg.finance.pv_capex } : {}),
      ...(bessActive && cfg.finance.bess_capex != null ? { bess_capex: cfg.finance.bess_capex } : {}),
      ...(bioActive && cfg.finance.biomass_capex != null ? { biomass_capex: cfg.finance.biomass_capex } : {}),
      ...(dieselActive && cfg.finance.diesel_capex != null ? { diesel_capex: cfg.finance.diesel_capex } : {}),
      ...(cfg.finance.capital_grant_fraction != null
        ? { capital_grant_fraction: cfg.finance.capital_grant_fraction }
        : {}),
      ...(cfg.finance.depreciation_years != null ? { depreciation_years: cfg.finance.depreciation_years } : {}),
      ...(cfg.finance.residual_salvage_fraction_of_capex != null
        ? { residual_salvage_fraction_of_capex: cfg.finance.residual_salvage_fraction_of_capex }
        : {}),
      finance_mode: cfg.finance.finance_mode ?? "simple",
      fx_idr_per_usd: cfg.finance.fx_idr_per_usd ?? 17500.0,
      fx_jpy_per_usd: cfg.finance.fx_jpy_per_usd ?? 155.0,
      fx_jpy_to_idr: cfg.finance.fx_jpy_to_idr ?? 107.58,
      capex_input_mode: cfg.finance.capex_input_mode ?? "unit_rate",
      ...(cfg.finance.component_capex_breakdown != null
        ? { component_capex_breakdown: cfg.finance.component_capex_breakdown }
        : {}),
      ...(cfg.finance.boq_packages != null ? { boq_packages: cfg.finance.boq_packages } : {}),
      construction_years: cfg.finance.construction_years ?? 0,
      operation_years: cfg.finance.operation_years ?? null,
      year_1_ramp_up_fraction: cfg.finance.year_1_ramp_up_fraction ?? 1.0,
      land_and_site_capex: cfg.finance.land_and_site_capex ?? 0.0,
      development_and_consultancy_capex: cfg.finance.development_and_consultancy_capex ?? 0.0,
      contingency_fraction_of_epc: cfg.finance.contingency_fraction_of_epc ?? 0.0,
      vat_rate: cfg.finance.vat_rate ?? 0.0,
      capex_vat_creditable_fraction: cfg.finance.capex_vat_creditable_fraction ?? 1.0,
      working_capital_months_of_yr1_opex: cfg.finance.working_capital_months_of_yr1_opex ?? 0.0,
      jcm_grant_ratio: cfg.finance.grant
        ? cfg.finance.grant.target_ratio
        : (cfg.finance.jcm_grant_ratio ?? 0.0),
      ...(cfg.finance.grant != null ? { grant: cfg.finance.grant } : {}),
      equity_ratio: cfg.finance.equity_ratio ?? 1.0,
      debt_ratio: cfg.finance.debt_ratio ?? null,
      debt_interest_rate: cfg.finance.debt_interest_rate ?? 0.0,
      loan_tenor_years: cfg.finance.loan_tenor_years ?? 0,
      grace_period_years: cfg.finance.grace_period_years ?? null,
      cost_of_equity: cfg.finance.cost_of_equity ?? null,
      wacc_override: cfg.finance.wacc_override ?? null,
      fuel_escalation_step_years: cfg.finance.fuel_escalation_step_years ?? 1,
      insurance_fraction_of_capex_incl_idc: cfg.finance.insurance_fraction_of_capex_incl_idc ?? 0.0,
      om_vat_creditable_fraction: cfg.finance.om_vat_creditable_fraction ?? 1.0,
      main_equipment_capex_share: cfg.finance.main_equipment_capex_share ?? 1.0,
      main_equipment_useful_life_years: cfg.finance.main_equipment_useful_life_years ?? 20,
      other_assets_useful_life_years: cfg.finance.other_assets_useful_life_years ?? 15,
      tax_exempt_years: cfg.finance.tax_exempt_years ?? 0,
      reduced_tax_years: cfg.finance.reduced_tax_years ?? 0,
      reduced_tax_rate: cfg.finance.reduced_tax_rate ?? 0.0,
      tariff_mode: cfg.finance.tariff_mode ?? "flat",
      ...(cfg.finance.lwbp_tariff_idr_per_kwh != null
        ? { lwbp_tariff_idr_per_kwh: cfg.finance.lwbp_tariff_idr_per_kwh }
        : {}),
      wbp_multiplier_k: cfg.finance.wbp_multiplier_k ?? 1.4,
      ...(cfg.finance.wbp_tariff_idr_per_kwh != null
        ? { wbp_tariff_idr_per_kwh: cfg.finance.wbp_tariff_idr_per_kwh }
        : {}),
      wbp_start_hour: cfg.finance.wbp_start_hour ?? 18,
      wbp_end_hour: cfg.finance.wbp_end_hour ?? 22,
      apply_minimum_charge: cfg.finance.apply_minimum_charge ?? false,
      ...(cfg.finance.contracted_power_kva != null
        ? { contracted_power_kva: cfg.finance.contracted_power_kva }
        : {}),
      minimum_charge_hours: cfg.finance.minimum_charge_hours ?? 40.0,
      ...(cfg.finance.enable_multi_year_degradation != null
        ? { enable_multi_year_degradation: cfg.finance.enable_multi_year_degradation }
        : {}),
      ...(cfg.finance.pv_degradation_pct_per_year != null
        ? { pv_degradation_pct_per_year: pvActive ? cfg.finance.pv_degradation_pct_per_year : 0.0 }
        : {}),
      ...(cfg.finance.bess_degradation_pct_per_year != null
        ? { bess_degradation_pct_per_year: bessActive ? cfg.finance.bess_degradation_pct_per_year : 0.0 }
        : {}),
      ...(bessActive && cfg.finance.bess_replacement_year != null
        ? { bess_replacement_year: cfg.finance.bess_replacement_year }
        : {}),
      ...(cfg.finance.bess_replacement_cost_pct != null
        ? { bess_replacement_cost_pct: bessActive ? cfg.finance.bess_replacement_cost_pct : 0.0 }
        : {}),
      ...(cfg.finance.tariff_escalation_pct_per_year != null
        ? { tariff_escalation_pct_per_year: cfg.finance.tariff_escalation_pct_per_year }
        : {}),
      ...(cfg.finance.fuel_escalation_pct_per_year != null
        ? { fuel_escalation_pct_per_year: cfg.finance.fuel_escalation_pct_per_year }
        : {}),
      ...(cfg.finance.om_escalation_pct_per_year != null
        ? { om_escalation_pct_per_year: cfg.finance.om_escalation_pct_per_year }
        : {}),
      ...(cfg.finance.grid_emission_region != null
        ? { grid_emission_region: cfg.finance.grid_emission_region }
        : {}),
      ...(cfg.finance.custom_grid_emission_factor_kg_per_kwh != null
        ? { custom_grid_emission_factor_kg_per_kwh: cfg.finance.custom_grid_emission_factor_kg_per_kwh }
        : {}),
      ...(cfg.finance.diesel_emission_factor_kg_per_liter != null
        ? { diesel_emission_factor_kg_per_liter: cfg.finance.diesel_emission_factor_kg_per_liter }
        : {}),
      ...(cfg.finance.biomass_emission_factor_kg_per_kwh != null
        ? { biomass_emission_factor_kg_per_kwh: cfg.finance.biomass_emission_factor_kg_per_kwh }
        : {}),
      ...(cfg.finance.carbon_price_idr_per_tco2 != null
        ? { carbon_price_idr_per_tco2: cfg.finance.carbon_price_idr_per_tco2 }
        : {}),
    },
    output_options: {
      include_hourly: true,
      include_daily: false,
      include_trace_reasons: true,
    },
  };
}

export async function validateHybridPreflight(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<HybridValidateResponse> {
  return postJson<HybridValidateResponse>(
    "/v1/hybrid/validate",
    buildHybridSimulatePayload(cfg),
    signal,
  );
}

export async function runHybridSimulate(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<HybridSimulateResponse> {
  return postJson<HybridSimulateResponse>("/v1/hybrid/simulate", buildHybridSimulatePayload(cfg), signal);
}

export async function validateHybridEmsRules(
  emsRules: HybridEmsRuleSet,
  signal?: AbortSignal,
): Promise<HybridEmsValidationResponse> {
  return postJson<HybridEmsValidationResponse>("/v1/hybrid/ems/validate", { ems_rules: emsRules }, signal);
}

export async function fetchElectricalPresets(
  componentPeakKw?: Record<string, number>,
): Promise<ElectricalPresetsResponse> {
  const params = new URLSearchParams();
  if (componentPeakKw) {
    if (componentPeakKw.pv != null) params.set("pv_kw", String(componentPeakKw.pv));
    if (componentPeakKw.bess != null) params.set("bess_kw", String(componentPeakKw.bess));
    if (componentPeakKw.biomass != null) params.set("biomass_kw", String(componentPeakKw.biomass));
    if (componentPeakKw.diesel != null) params.set("diesel_kw", String(componentPeakKw.diesel));
    if (componentPeakKw.load != null) params.set("load_kw", String(componentPeakKw.load));
  }
  const qs = params.toString();
  const url = `${API_URL}/v1/hybrid/electrical/presets${qs ? `?${qs}` : ""}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal memuat preset jaringan SLD (HTTP ${res.status}).`);
  }
  return res.json();
}

export async function validateElectricalNetwork(
  electricalNetwork: ElectricalNetworkConfig,
  componentPeakKw?: Record<string, number>,
  signal?: AbortSignal,
): Promise<ElectricalValidateResponse> {
  return postJson<ElectricalValidateResponse>(
    "/v1/hybrid/electrical/validate",
    {
      electrical_network: electricalNetwork,
      ...(componentPeakKw ? { component_peak_kw: componentPeakKw } : {}),
    },
    signal,
  );
}

export async function autoSizeElectricalNetwork(
  electricalNetwork: ElectricalNetworkConfig,
  componentPeakKw?: Record<string, number>,
  targetId?: string,
  signal?: AbortSignal,
): Promise<ElectricalAutoSizeResponse> {
  return postJson<ElectricalAutoSizeResponse>(
    "/v1/hybrid/electrical/auto-size",
    {
      electrical_network: electricalNetwork,
      ...(componentPeakKw ? { component_peak_kw: componentPeakKw } : {}),
      ...(targetId ? { target_id: targetId } : {}),
    },
    signal,
  );
}

export function getBoqTemplateUrl(
  format: "xlsx" | "csv",
  fxIdrPerUsd = 17500,
  fxIdrPerJpy = 107.58,
): string {
  const qs = new URLSearchParams({
    format,
    fx_idr_per_usd: String(fxIdrPerUsd),
    fx_idr_per_jpy: String(fxIdrPerJpy),
  });
  return `${API_URL}/v1/hybrid/boq/template?${qs.toString()}`;
}

export async function parseBoqFile(
  file: File,
  fxIdrPerUsd = 17500,
  fxIdrPerJpy = 107.58,
  signal?: AbortSignal,
): Promise<BoqParseResponse> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("fx_idr_per_usd", String(fxIdrPerUsd));
  fd.append("fx_idr_per_jpy", String(fxIdrPerJpy));

  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/boq/parse`, {
      method: "POST",
      body: fd,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (res.status === 422) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal memproses file BoQ (HTTP ${res.status}).`);
  }
  return res.json();
}

export async function parseBoqText(
  rawText: string,
  fxIdrPerUsd = 17500,
  fxIdrPerJpy = 107.58,
  signal?: AbortSignal,
): Promise<BoqParseResponse> {
  return postJson<BoqParseResponse>(
    "/v1/hybrid/boq/parse",
    {
      raw_text: rawText,
      fx_idr_per_usd: fxIdrPerUsd,
      fx_idr_per_jpy: fxIdrPerJpy,
    },
    signal,
  );
}

export async function previewHybridCapex(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<CapexPreviewResponse> {
  const f = cfg.finance;
  const c = cfg.components;
  const active = getActiveComponents(cfg);
  const pvActive = active.pvSimActive;
  const bessActive = active.bessSimActive;
  const bioActive = active.biomassSimActive;
  const dieselActive = active.dieselSimActive;
  const bessKw = bessActive
    ? Math.max(c.bess.max_charge_kw ?? 0, c.bess.max_discharge_kw ?? 0)
    : 0;
  return postJson<CapexPreviewResponse>(
    "/v1/hybrid/capex/preview",
    {
      pv_kwp: pvActive ? c.pv.capacity_kwp : 0,
      bess_kwh: bessActive ? c.bess.nominal_capacity_kwh : 0,
      bess_kw: bessKw,
      biomass_kwe: bioActive ? c.biomass.rated_capacity_kw : 0,
      diesel_kwe: dieselActive ? c.diesel.rated_capacity_kw : 0,
      capex_input_mode: f.capex_input_mode ?? "unit_rate",
      pv_capex: pvActive ? (f.pv_capex ?? null) : 0,
      pv_capex_per_kwp: pvActive ? f.pv_capex_per_kwp : 0,
      bess_capex: bessActive ? (f.bess_capex ?? null) : 0,
      bess_capex_per_kwh: bessActive ? f.bess_capex_per_kwh : 0,
      biomass_capex: bioActive ? (f.biomass_capex ?? null) : 0,
      biomass_capex_per_kw: bioActive ? f.biomass_capex_per_kw : 0,
      diesel_capex: dieselActive ? (f.diesel_capex ?? null) : 0,
      diesel_capex_per_kw: dieselActive ? f.diesel_capex_per_kw : 0,
      bos_and_other_capex: f.bos_and_other_capex,
      land_and_site_capex: f.land_and_site_capex,
      development_and_consultancy_capex: f.development_and_consultancy_capex,
      fx_idr_per_usd: f.fx_idr_per_usd ?? 17500,
      fx_jpy_to_idr: f.fx_jpy_to_idr ?? 107.58,
      contingency_fraction_of_epc: f.contingency_fraction_of_epc,
      vat_rate: f.vat_rate,
      capex_vat_creditable_fraction: f.capex_vat_creditable_fraction,
      ...(f.component_capex_breakdown != null
        ? { component_capex_breakdown: f.component_capex_breakdown }
        : {}),
      ...(f.boq_packages != null ? { boq_packages: f.boq_packages } : {}),
    },
    signal,
  );
}

export async function submitHybridJob(
  cfg: HybridProjectConfig,
  signal?: AbortSignal,
): Promise<HybridJobStatusResponse> {
  return postJson<HybridJobStatusResponse>("/v1/hybrid/jobs", buildHybridSimulatePayload(cfg), signal);
}

export async function getHybridJob(jobId: string, signal?: AbortSignal): Promise<HybridJobStatusResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/jobs/${encodeURIComponent(jobId)}`, { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (res.status === 404 || res.status === 422) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal memeriksa status simulasi (HTTP ${res.status}).`);
  }
  return res.json();
}

function buildCompactBaseRequest(cfg: HybridProjectConfig): Record<string, unknown> {
  const payload = buildHybridSimulatePayload(cfg);
  return {
    ...payload,
    output_options: {
      include_hourly: false,
      include_daily: false,
      include_trace_reasons: false,
    },
  };
}

export async function submitHybridSweepJob(
  cfg: HybridProjectConfig,
  sweepInput: HybridSweepRequestInput,
  signal?: AbortSignal,
): Promise<HybridSweepJobResponse> {
  return postJson<HybridSweepJobResponse>(
    "/v1/hybrid/sweep/jobs",
    {
      contract_version: "0.7",
      base_request: buildCompactBaseRequest(cfg),
      sweep: {
        pv_capacity_kwp_values: sweepInput.pv_capacity_kwp_values,
        bess_capacity_kwh_values: sweepInput.bess_capacity_kwh_values,
        biomass_capacity_kw_values: sweepInput.biomass_capacity_kw_values,
        ...(sweepInput.diesel_capacity_kw_values
          ? { diesel_capacity_kw_values: sweepInput.diesel_capacity_kw_values }
          : {}),
        pv_inverter_sizing_mode: sweepInput.pv_inverter_sizing_mode,
        scale_replacement_costs: sweepInput.scale_replacement_costs,
      },
      constraints: {
        max_unmet_load_fraction: sweepInput.max_unmet_load_fraction,
        min_renewable_fraction: sweepInput.min_renewable_fraction,
      },
      ranking: {
        sort_by: sweepInput.sort_by,
        feasible_first: sweepInput.feasible_first,
      },
    },
    signal,
  );
}

export async function getHybridSweepJob(jobId: string, signal?: AbortSignal): Promise<HybridSweepJobResponse> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/sweep/jobs/${encodeURIComponent(jobId)}`, { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }
  if (res.status === 404 || res.status === 422) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal memeriksa status sapuan (HTTP ${res.status}).`);
  }
  return res.json();
}

export async function cancelHybridSweepJob(jobId: string): Promise<HybridSweepJobResponse> {
  return postJson<HybridSweepJobResponse>(`/v1/hybrid/sweep/jobs/${encodeURIComponent(jobId)}/cancel`, {});
}

export async function runHybridSensitivity(
  cfg: HybridProjectConfig,
  options: {
    variables?: HybridSensitivityVariableId[];
    shifts?: number[];
    matrix?: {
      x_variable: HybridSensitivityVariableId;
      x_shifts: number[];
      y_variable: HybridSensitivityVariableId;
      y_shifts: number[];
    } | null;
  } = {},
  signal?: AbortSignal,
): Promise<HybridSensitivityResponse> {
  return postJson<HybridSensitivityResponse>(
    "/v1/hybrid/sensitivity",
    {
      contract_version: "0.7",
      base_request: buildCompactBaseRequest(cfg),
      ...(options.variables ? { variables: options.variables } : {}),
      ...(options.shifts ? { shifts: options.shifts } : {}),
      ...(options.matrix ? { matrix: options.matrix } : {}),
    },
    signal,
  );
}

export async function runHybridUncertainty(
  cfg: HybridProjectConfig,
  options: {
    interannual_irradiance_cv?: number;
    model_uncertainty_cv?: number;
    availability_uncertainty_cv?: number;
    n_samples?: number;
    seed?: number;
  } = {},
  signal?: AbortSignal,
): Promise<HybridUncertaintyResponse> {
  return postJson<HybridUncertaintyResponse>(
    "/v1/hybrid/uncertainty",
    {
      contract_version: "0.8",
      base_request: buildCompactBaseRequest(cfg),
      ...(options.interannual_irradiance_cv !== undefined
        ? { interannual_irradiance_cv: options.interannual_irradiance_cv }
        : {}),
      ...(options.model_uncertainty_cv !== undefined
        ? { model_uncertainty_cv: options.model_uncertainty_cv }
        : {}),
      ...(options.availability_uncertainty_cv !== undefined
        ? { availability_uncertainty_cv: options.availability_uncertainty_cv }
        : {}),
      ...(options.n_samples !== undefined ? { n_samples: options.n_samples } : {}),
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
    },
    signal,
  );
}

export async function runHybridAutoSize(
  cfg: HybridProjectConfig,
  options: {
    objective?: AutoSizeObjective;
    pv_min_kwp?: number | null;
    pv_max_kwp?: number | null;
    bess_min_kwh?: number | null;
    bess_max_kwh?: number | null;
    grid_steps?: number;
    min_renewable_fraction_pct?: number;
    max_unmet_load_pct?: number;
    max_capex_budget?: number | null;
  } = {},
  signal?: AbortSignal,
): Promise<HybridAutoSizeResponse> {
  return postJson<HybridAutoSizeResponse>(
    "/v1/hybrid/autosize",
    {
      contract_version: "0.8",
      base_request: buildCompactBaseRequest(cfg),
      ...(options.objective !== undefined ? { objective: options.objective } : {}),
      ...(options.pv_min_kwp != null ? { pv_min_kwp: options.pv_min_kwp } : {}),
      ...(options.pv_max_kwp != null ? { pv_max_kwp: options.pv_max_kwp } : {}),
      ...(options.bess_min_kwh != null ? { bess_min_kwh: options.bess_min_kwh } : {}),
      ...(options.bess_max_kwh != null ? { bess_max_kwh: options.bess_max_kwh } : {}),
      ...(options.grid_steps !== undefined ? { grid_steps: options.grid_steps } : {}),
      ...(options.min_renewable_fraction_pct !== undefined
        ? { min_renewable_fraction_pct: options.min_renewable_fraction_pct }
        : {}),
      ...(options.max_unmet_load_pct !== undefined
        ? { max_unmet_load_pct: options.max_unmet_load_pct }
        : {}),
      ...(options.max_capex_budget != null ? { max_capex_budget: options.max_capex_budget } : {}),
    },
    signal,
  );
}

export async function downloadHybridExcelReport(
  params: {
    cfg: HybridProjectConfig;
    result: HybridSimulateResponse;
    language: LangCode;
    sweepResult?: HybridSweepResult | null;
    sensitivityResult?: HybridSensitivityResponse | null;
  },
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  const { hourly_year_1: _hourly, daily: _daily, ...compactResult } = params.result as HybridSimulateResponse & {
    daily?: unknown;
  };
  const backendLang: "id" | "en" = params.language === "id" ? "id" : "en";
  const body = {
    contract_version: "0.7",
    language: backendLang,
    project_config: buildCompactBaseRequest(params.cfg),
    simulation_result: compactResult,
    sweep_result: params.sweepResult ?? null,
    sensitivity_result: params.sensitivityResult ?? null,
  };

  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/export/excel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }

  if (res.status === 422 || res.status === 413 || res.status === 404) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal membuat berkas Excel di mesin hitung (HTTP ${res.status}).`);
  }

  const disposition = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? "laporan-hybrid.xlsx";
  const blob = await res.blob();
  return { blob, filename };
}

export async function fetchHybridAuditHourly(
  cfg: HybridProjectConfig,
  options: {
    day_of_year?: number | null;
    month?: number | null;
    filter_mode?: AuditFilterMode;
    offset?: number;
    limit?: number;
  } = {},
  signal?: AbortSignal,
): Promise<HybridAuditHourlyResponse> {
  const base = buildCompactBaseRequest(cfg);
  return postJson<HybridAuditHourlyResponse>(
    "/v1/hybrid/audit/hourly",
    {
      ...base,
      day_of_year: options.day_of_year ?? null,
      month: options.month ?? null,
      filter_mode: options.filter_mode ?? "all",
      offset: options.offset ?? 0,
      limit: options.limit ?? 100,
    },
    signal,
  );
}

export async function downloadHybridAuditExport(
  cfg: HybridProjectConfig,
  format: "xlsx" | "csv",
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string }> {
  const body = buildCompactBaseRequest(cfg);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1/hybrid/audit/export?format=${encodeURIComponent(format)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new NetworkError(`Tidak bisa terhubung ke mesin hitung di ${API_URL}.`);
  }

  if (res.status === 422 || res.status === 413 || res.status === 404) {
    const data = await res.json();
    throw new ApiError(parseProblems(data.detail));
  }
  if (!res.ok) {
    throw new NetworkError(`Gagal membuat Audit Pack (${format.toUpperCase()}) di mesin hitung (HTTP ${res.status}).`);
  }

  const disposition = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const fallback = format === "csv" ? "audit-8760.csv" : "audit-pack.xlsx";
  const filename = match?.[1] ?? fallback;
  const blob = await res.blob();
  return { blob, filename };
}
