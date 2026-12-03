import { formatNumber } from "@/lib/format";
import { buildSampleProject, DEFAULT_DIESEL_COMPONENT } from "@/lib/hybrid-storage";
import { isKindConnectedToBus, resolveProjectTopology } from "@/lib/hybrid-topology";
import type {
  BiomassPresetId,
  DispatchStrategyId,
  HybridPresetsResponse,
  HybridProjectConfig,
  TopologyNodeKind,
  TopologyValidationResult,
} from "@/lib/hybrid-types";
import { tr, type LangCode } from "@/lib/preferences";

const DEFAULT_FUEL_LHV_MJ_PER_KG: Record<BiomassPresetId, number> = {
  efb: 8.5,
  wood_pellet: 17.5,
  pks: 16.5,
  woodchip: 12.2,
  rice_husk: 13.5,
};

const FULL_LOAD_HEAT_RATE_KJ_PER_KWH = {
  sample_gasifier_250kw: 13500,
  sample_steam_turbine_1000kw: 14400,
} as const;

export function stripRealDataTag(text: string): string {
  return text.replace(/\s*\[REAL DATA\]/gi, "").trim();
}

export function formatDispatchStrategyLabel(
  strategy: DispatchStrategyId,
  lang: LangCode,
  short = false,
): string {
  switch (strategy) {
    case "self_consumption":
      return tr(
        lang,
        short ? "EMS: Self-Consump." : "EMS: Self-Consumption",
        short ? "EMS: Konsumsi" : "EMS: Konsumsi Sendiri",
        "EMS: 自家消費",
      );
    case "load_following":
      return tr(
        lang,
        short ? "EMS: Load Follow" : "EMS: Load Following",
        short ? "EMS: Ikut Beban" : "EMS: Mengikuti Beban",
        "EMS: 負荷追従",
      );
    case "cycle_charging":
      return tr(
        lang,
        short ? "EMS: Cycle Charge" : "EMS: Cycle Charging",
        short ? "EMS: Siklus Cas" : "EMS: Pengisian Siklus",
        "EMS: サイクル充電",
      );
    case "peak_shaving":
      return tr(
        lang,
        "EMS: Peak Shaving",
        short ? "EMS: Pangkas Puncak" : "EMS: Pemangkasan Puncak",
        "EMS: ピークカット",
      );
    case "time_of_use_arbitrage":
      return tr(
        lang,
        "EMS: TOU Arbitrage",
        "EMS: Arbitrase TOU",
        "EMS: 時間帯裁定",
      );
    case "wbp_peak_shaving":
      return tr(
        lang,
        short ? "EMS: WBP Shave" : "EMS: WBP Peak Shaving",
        short ? "EMS: Pangkas WBP" : "EMS: Prioritas Pangkas WBP",
        "EMS: WBPピークカット",
      );
    case "custom_ems":
      return tr(
        lang,
        short ? "EMS: Custom" : "EMS: Custom Rules",
        short ? "EMS: Kustom" : "EMS: Aturan Kustom",
        "EMS: カスタム",
      );
  }
}

export function formatPowerKwOrMw(kw: number, lang: LangCode): string {
  if (!Number.isFinite(kw) || kw <= 0) return `0 kW`;
  if (kw >= 1000) {
    return `${formatNumber(kw / 1000, lang, 2)} MW`;
  }
  return `${formatNumber(kw, lang, 1)} kW`;
}

export function formatEnergyKwhOrMwh(kwh: number, lang: LangCode): string {
  if (!Number.isFinite(kwh) || kwh <= 0) return `0 kWh`;
  if (kwh >= 1000) {
    return `${formatNumber(kwh / 1000, lang, 2)} MWh`;
  }
  return `${formatNumber(kwh, lang, 0)} kWh`;
}

function parseCsvPeakLoadKw(csvText: string): number | null {
  if (!csvText.trim()) return null;
  let maxKw = 0;
  let found = false;
  const lines = csvText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/[,;\t]/);
    const candidate = Number(cols[cols.length - 1]?.trim());
    if (Number.isFinite(candidate) && candidate >= 0) {
      if (!found || candidate > maxKw) {
        maxKw = candidate;
        found = true;
      }
    }
  }
  return found ? maxKw : null;
}

export interface SystemSummaryMetrics {
  totalGenerationKw: number;
  generationBreakdown: string;
  bessActive: boolean;
  bessNominalKwh: number;
  bessDischargeKw: number;
  peakLoadKw: number | null;
  peakLoadLabel: string;
  firstIssueNodeId: string;
}

export function computeSystemSummaryMetrics(
  project: HybridProjectConfig,
  validation: TopologyValidationResult,
  lang: LangCode,
): SystemSummaryMetrics {
  const topo = resolveProjectTopology(project);
  const pvActive = isKindConnectedToBus(topo, "pv");
  const bessActive = isKindConnectedToBus(topo, "bess");
  const bioActive = isKindConnectedToBus(topo, "biomass");
  const dieselActive = isKindConnectedToBus(topo, "diesel");

  const pvKwp = pvActive ? Math.max(0, project.components.pv.capacity_kwp) : 0;
  const bioKw = bioActive ? Math.max(0, project.components.biomass.rated_capacity_kw) : 0;
  const dieselKw = dieselActive ? Math.max(0, project.components.diesel.rated_capacity_kw) : 0;

  const totalGenerationKw = pvKwp + bioKw + dieselKw;
  const parts: string[] = [];
  if (pvActive) parts.push(`PV ${formatNumber(pvKwp, lang, 0)} kWp`);
  if (bioActive) parts.push(`Biomass ${formatPowerKwOrMw(bioKw, lang)}`);
  if (dieselActive) parts.push(`Diesel ${formatPowerKwOrMw(dieselKw, lang)}`);

  const generationBreakdown =
    parts.length > 0
      ? parts.join(" + ")
      : tr(lang, "No active generation", "Belum ada pembangkit aktif", "有効な発電設備なし");

  let peakLoadKw: number | null = null;
  if (project.loadPreview?.summary?.peak_load_kw && project.loadPreview.summary.peak_load_kw > 0) {
    peakLoadKw = project.loadPreview.summary.peak_load_kw;
  } else if (project.load_profile.mode === "csv") {
    peakLoadKw = parseCsvPeakLoadKw(project.load_profile.csv_text);
  } else if (Number.isFinite(project.load_profile.peak_load_kw)) {
    peakLoadKw = project.load_profile.peak_load_kw;
  }

  const peakLoadLabel =
    peakLoadKw !== null
      ? formatPowerKwOrMw(peakLoadKw, lang)
      : project.load_profile.mode === "csv"
        ? tr(lang, "CSV not parsed", "CSV belum diproses", "CSV未解析")
        : tr(lang, "Not set", "Belum diatur", "未設定");

  const firstIssueNodeId =
    validation.errors[0]?.nodeId ??
    validation.warnings[0]?.nodeId ??
    "node-ac-bus";

  return {
    totalGenerationKw,
    generationBreakdown,
    bessActive,
    bessNominalKwh: project.components.bess.nominal_capacity_kwh,
    bessDischargeKw: project.components.bess.max_discharge_kw,
    peakLoadKw,
    peakLoadLabel,
    firstIssueNodeId,
  };
}

export interface PvLivePreview {
  dcAcRatio: number | null;
  isNormalRange: boolean;
}

export function computePvLivePreview(pv: HybridProjectConfig["components"]["pv"]): PvLivePreview {
  if (!Number.isFinite(pv.capacity_kwp) || !Number.isFinite(pv.inverter_ac_kw) || pv.inverter_ac_kw <= 0) {
    return { dcAcRatio: null, isNormalRange: false };
  }
  const dcAcRatio = pv.capacity_kwp / pv.inverter_ac_kw;
  return {
    dcAcRatio,
    isNormalRange: dcAcRatio >= 0.8 && dcAcRatio <= 1.6,
  };
}

export interface BessLivePreview {
  usableCapacityKwh: number;
  dischargeDurationHours: number | null;
  effectiveCRate: number | null;
}

export function computeBessLivePreview(bess: HybridProjectConfig["components"]["bess"]): BessLivePreview {
  const usableFraction = Math.max(0, bess.soc_max_fraction - bess.soc_min_fraction);
  const usableCapacityKwh = Math.max(0, bess.nominal_capacity_kwh) * usableFraction;
  const dischargeDurationHours =
    bess.max_discharge_kw > 0 ? usableCapacityKwh / bess.max_discharge_kw : null;
  const effectiveCRate =
    bess.nominal_capacity_kwh > 0 ? bess.max_discharge_kw / bess.nominal_capacity_kwh : null;
  return {
    usableCapacityKwh,
    dischargeDurationHours,
    effectiveCRate,
  };
}

export interface BiomassLivePreview {
  moistureOverridden: boolean;
  heatRateKjPerKwh: number;
  lhvMjPerKg: number;
  sfcKgPerKwh: number | null;
  fullLoadTonsPerHour: number | null;
  fullLoadTonsPerMonth: number | null;
  supplyWarning: boolean;
}

export function computeBiomassLivePreview(
  biomass: HybridProjectConfig["components"]["biomass"],
  presets: HybridPresetsResponse | null,
): BiomassLivePreview {
  const sampleKey = biomass.plant_sample ?? "sample_gasifier_250kw";
  const heatRateKjPerKwh = FULL_LOAD_HEAT_RATE_KJ_PER_KWH[sampleKey] ?? 13500;
  const presetLhv = presets?.fuel_presets?.[biomass.fuel_preset]?.lhv_mj_per_kg;
  const lhvMjPerKg =
    typeof presetLhv === "number" && Number.isFinite(presetLhv) && presetLhv > 0
      ? presetLhv
      : DEFAULT_FUEL_LHV_MJ_PER_KG[biomass.fuel_preset] ?? 8.5;

  if (biomass.moisture_fraction !== null) {
    return {
      moistureOverridden: true,
      heatRateKjPerKwh,
      lhvMjPerKg,
      sfcKgPerKwh: null,
      fullLoadTonsPerHour: null,
      fullLoadTonsPerMonth: null,
      supplyWarning: false,
    };
  }

  const sfcKgPerKwh = heatRateKjPerKwh / 1000 / lhvMjPerKg;
  const fullLoadTonsPerHour = (Math.max(0, biomass.rated_capacity_kw) * sfcKgPerKwh) / 1000;
  const fullLoadTonsPerMonth = fullLoadTonsPerHour * 730;

  let requiredForPeriod = 0;
  if (biomass.supply_period === "daily") requiredForPeriod = fullLoadTonsPerHour * 24;
  else if (biomass.supply_period === "monthly") requiredForPeriod = fullLoadTonsPerMonth;
  else if (biomass.supply_period === "annual") requiredForPeriod = fullLoadTonsPerHour * 8760;

  const supplyWarning =
    biomass.supply_period !== "unlimited" &&
    Number.isFinite(biomass.supply_limit_tons) &&
    biomass.supply_limit_tons < requiredForPeriod;

  return {
    moistureOverridden: false,
    heatRateKjPerKwh,
    lhvMjPerKg,
    sfcKgPerKwh,
    fullLoadTonsPerHour,
    fullLoadTonsPerMonth,
    supplyWarning,
  };
}

export interface DieselLivePreview {
  fullLoadLitersPerHour: number;
}

export function computeDieselLivePreview(diesel: HybridProjectConfig["components"]["diesel"]): DieselLivePreview {
  if (!Number.isFinite(diesel.rated_capacity_kw) || diesel.rated_capacity_kw <= 0) {
    return { fullLoadLitersPerHour: 0 };
  }
  const noLoad = diesel.no_load_fuel_liters_per_hour ?? 0.08 * diesel.rated_capacity_kw;
  const fullLoadLitersPerHour = noLoad + diesel.slope_liters_per_kwh * diesel.rated_capacity_kw;
  return { fullLoadLitersPerHour };
}

export function resetComponentToDefaults(
  project: HybridProjectConfig,
  kind: "pv" | "bess" | "biomass" | "diesel",
): HybridProjectConfig {
  const defaults = buildSampleProject("defaults").components;
  if (kind === "pv") {
    return {
      ...project,
      components: {
        ...project.components,
        pv: { ...defaults.pv, enabled: project.components.pv.enabled },
      },
    };
  }
  if (kind === "bess") {
    return {
      ...project,
      components: {
        ...project.components,
        bess: { ...defaults.bess, enabled: project.components.bess.enabled },
      },
    };
  }
  if (kind === "biomass") {
    return {
      ...project,
      components: {
        ...project.components,
        biomass: { ...defaults.biomass, enabled: project.components.biomass.enabled },
      },
    };
  }
  return {
    ...project,
    components: {
      ...project.components,
      diesel: { ...DEFAULT_DIESEL_COMPONENT, enabled: project.components.diesel.enabled },
    },
  };
}

function differs(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a === null || a === undefined) return b !== null && b !== undefined;
  if (b === null || b === undefined) return true;
  return Math.abs(a - b) > 1e-6;
}

export function countModifiedAdvancedParams(
  project: HybridProjectConfig,
  kind: TopologyNodeKind,
): number {
  const defaults = buildSampleProject("defaults").components;
  let count = 0;

  if (kind === "pv") {
    const pv = project.components.pv;
    const def = defaults.pv;
    if (differs(pv.annual_degradation_fraction, def.annual_degradation_fraction)) count++;
    if (differs(pv.inverter_efficiency, def.inverter_efficiency)) count++;
    if (differs(pv.temp_coeff_per_c ?? -0.004, def.temp_coeff_per_c ?? -0.004)) count++;
    if (differs(pv.albedo ?? 0.2, def.albedo ?? 0.2)) count++;

    if (pv.model === "pvwatts_v1") {
      if (differs(pv.noct_c ?? 45.0, def.noct_c ?? 45.0)) count++;
      return count;
    }

    if (pv.transposition_model !== def.transposition_model) count++;
    if (pv.tracking_mode !== def.tracking_mode) count++;
    if (pv.cell_temp_model !== def.cell_temp_model) count++;
    if (pv.cell_temp_model === "noct") {
      if (differs(pv.noct_c ?? 45.0, def.noct_c ?? 45.0)) count++;
    } else {
      if (differs(pv.faiman_u0 ?? 25.0, def.faiman_u0 ?? 25.0)) count++;
      if (differs(pv.faiman_u1 ?? 6.84, def.faiman_u1 ?? 6.84)) count++;
    }
    if (pv.dc_model !== def.dc_model) count++;
    if (pv.dc_model === "single_diode") {
      if (differs(pv.i_sc ?? 13.8, def.i_sc ?? 13.8)) count++;
      if (differs(pv.v_oc ?? 49.5, def.v_oc ?? 49.5)) count++;
      if (differs(pv.i_mp ?? 13.0, def.i_mp ?? 13.0)) count++;
      if (differs(pv.v_mp ?? 41.5, def.v_mp ?? 41.5)) count++;
      if (differs(pv.alpha_sc ?? 0.0069, def.alpha_sc ?? 0.0069)) count++;
      if (differs(pv.beta_voc ?? -0.1386, def.beta_voc ?? -0.1386)) count++;
      if (differs(pv.cells_in_series ?? 72, def.cells_in_series ?? 72)) count++;
    }
    if (differs(pv.iam_b0 ?? 0.05, def.iam_b0 ?? 0.05)) count++;
    const soilingAvg =
      Array.isArray(pv.soiling_monthly) && pv.soiling_monthly.length === 12
        ? pv.soiling_monthly.reduce((acc, v) => acc + v, 0) / 12
        : 0.02;
    if (differs(soilingAvg, 0.02)) count++;
    if (differs(pv.mismatch_fraction ?? 0.02, def.mismatch_fraction ?? 0.02)) count++;
    if (differs(pv.dc_wiring_fraction ?? 0.02, def.dc_wiring_fraction ?? 0.02)) count++;
    if (differs(pv.shading_fraction ?? 0.0, def.shading_fraction ?? 0.0)) count++;
    if (differs(pv.availability_fraction ?? 0.01, def.availability_fraction ?? 0.01)) count++;
    if (differs(pv.lid_fraction ?? 0.015, def.lid_fraction ?? 0.015)) count++;
    if (differs(pv.night_tare_kw ?? 0.0, def.night_tare_kw ?? 0.0)) count++;
    return count;
  }

  if (kind === "bess") {
    const bess = project.components.bess;
    const def = defaults.bess;
    if (differs(bess.initial_soc_fraction, def.initial_soc_fraction)) count++;
    if (differs(bess.charge_efficiency, def.charge_efficiency)) count++;
    if (differs(bess.discharge_efficiency, def.discharge_efficiency)) count++;
    if (differs(bess.pcs_loss_fraction, def.pcs_loss_fraction)) count++;
    if (differs(bess.aux_load_kw ?? 0.0, def.aux_load_kw ?? 0.0)) count++;
    if (differs(bess.calendar_fade_per_year, def.calendar_fade_per_year)) count++;
    if (differs(bess.cycle_fade_per_efc, def.cycle_fade_per_efc)) count++;
    if (differs(bess.eol_capacity_fraction, def.eol_capacity_fraction)) count++;
    if (differs(bess.replacement_cost, def.replacement_cost)) count++;
    return count;
  }

  if (kind === "biomass") {
    const bio = project.components.biomass;
    const def = defaults.biomass;
    if (differs(bio.min_load_fraction, def.min_load_fraction)) count++;
    if (differs(bio.moisture_fraction, def.moisture_fraction)) count++;
    if (differs(bio.fuel_price_per_ton, def.fuel_price_per_ton)) count++;
    if (differs(bio.logistics_cost_per_ton, def.logistics_cost_per_ton)) count++;
    if (differs(bio.fixed_om_per_kw_year, def.fixed_om_per_kw_year)) count++;
    if (differs(bio.variable_om_per_kwh, def.variable_om_per_kwh)) count++;
    if (differs(bio.overhaul_interval_operating_hours, def.overhaul_interval_operating_hours)) count++;
    if (differs(bio.overhaul_cost, def.overhaul_cost)) count++;
    return count;
  }

  if (kind === "diesel") {
    const d = project.components.diesel;
    const def = DEFAULT_DIESEL_COMPONENT;
    if (differs(d.slope_liters_per_kwh, def.slope_liters_per_kwh)) count++;
    if (differs(d.emission_factor_kg_co2e_per_liter, def.emission_factor_kg_co2e_per_liter)) count++;
    if (differs(d.min_run_time_hours, def.min_run_time_hours)) count++;
    if (differs(d.min_down_time_hours, def.min_down_time_hours)) count++;
    if (differs(d.fixed_om_per_kw_year, def.fixed_om_per_kw_year)) count++;
    if (differs(d.overhaul_interval_operating_hours, def.overhaul_interval_operating_hours)) count++;
    if (differs(d.overhaul_cost, def.overhaul_cost)) count++;
    return count;
  }

  return 0;
}
