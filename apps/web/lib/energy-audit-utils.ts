import { formatNumber } from "@/lib/format";
import type { EnergyAuditCriticalMoment } from "@/lib/hybrid-types";
import type { LangCode } from "@/lib/preferences";

export type AuditDisplayUnit = "kwh" | "mwh" | "pct";
export type AuditTimeScope = "year1" | "lifetime";

const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

export function representativeDayOfMonth(month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) return 1;
  return DAYS_BEFORE_MONTH[month - 1] + 15;
}

export function formatAuditEnergyValue(
  kwh: number,
  unit: AuditDisplayUnit,
  denominatorKwh: number,
  lang: LangCode,
): string {
  const locale = lang === "id" ? "id-ID" : lang === "ja" ? "ja-JP" : "en-US";
  if (unit === "pct") {
    const pct = denominatorKwh > 0 ? (kwh / denominatorKwh) * 100 : 0;
    return `${pct.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  }
  if (unit === "mwh") {
    const mwh = kwh / 1000;
    return `${mwh.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MWh`;
  }
  return `${formatNumber(kwh, lang === "id" ? "id" : "en", 0)} kWh`;
}

export function formatAuditPowerValue(kw: number, lang: LangCode, digits = 2): string {
  const locale = lang === "id" ? "id-ID" : lang === "ja" ? "ja-JP" : "en-US";
  return `${kw.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })} kW`;
}

const NODE_LABELS: Record<string, { id: string; en: string; ja: string }> = {
  pv_potential: { id: "Potensi PV (AC)", en: "PV Potential (AC)", ja: "PV発電ポテンシャル" },
  biomass: { id: "Biomassa", en: "Biomass", ja: "バイオマス" },
  diesel: { id: "Diesel", en: "Diesel", ja: "ディーゼル" },
  bess_discharge: { id: "BESS Discharge", en: "BESS Discharge", ja: "蓄電池放電" },
  grid_import: { id: "Impor Grid", en: "Grid Import", ja: "系統買電" },
  ac_bus: { id: "Bus AC Utama", en: "Main AC Bus", ja: "主ACバス" },
  load_served: { id: "Beban Terlayani", en: "Load Served", ja: "供給負荷" },
  bess_charge: { id: "BESS Charge", en: "BESS Charge", ja: "蓄電池充電" },
  grid_export: { id: "Ekspor Grid", en: "Grid Export", ja: "系統売電" },
  pv_curtailed: { id: "PV Curtailment", en: "PV Curtailment", ja: "PV出力抑制" },
  system_losses: { id: "Rugi Sistem", en: "System Losses", ja: "システム損失" },
};

export function getAuditNodeLabel(id: string, lang: LangCode): string {
  const entry = NODE_LABELS[id];
  if (!entry) return id;
  return entry[lang] ?? entry.id;
}

const MOMENT_TITLES: Record<EnergyAuditCriticalMoment["id"], { id: string; en: string; ja: string }> = {
  peak_load: { id: "Beban Puncak", en: "Peak Load", ja: "最大負荷" },
  max_curtailment: { id: "Curtailment Tertinggi", en: "Peak Curtailment", ja: "最大出力抑制" },
  min_soc: { id: "SOC BESS Terendah", en: "Lowest BESS SOC", ja: "最小蓄電池SOC" },
  max_wbp_saving: { id: "Penghematan WBP Tertinggi", en: "Peak WBP Saving", ja: "WBP最大削減" },
  lowest_pv_day: { id: "Hari PV Terendah", en: "Lowest PV Day", ja: "最小PV発電日" },
  max_unmet_load: { id: "Jam Defisit / Unmet", en: "Peak Unmet Load", ja: "最大不足負荷" },
};

export function getCriticalMomentTitle(id: EnergyAuditCriticalMoment["id"], lang: LangCode): string {
  const entry = MOMENT_TITLES[id];
  return entry ? (entry[lang] ?? entry.id) : id;
}

export function getAuditMonthName(month: number, lang: LangCode): string {
  const idMonths = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const enMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const jaMonths = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];
  const idx = Math.max(0, Math.min(11, month - 1));
  if (lang === "en") return enMonths[idx];
  if (lang === "ja") return jaMonths[idx];
  return idMonths[idx];
}
