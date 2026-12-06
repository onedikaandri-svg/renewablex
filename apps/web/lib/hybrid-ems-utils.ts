import type {
  DispatchStrategyId,
  HybridEmsRuleAction,
  HybridEmsRuleItem,
  HybridEmsRulePreset,
  HybridEmsRuleSet,
  HybridPresetsResponse,
  HybridProjectConfig,
  HybridPvRoutingGroupRule,
  PvRoutingTarget,
} from "./hybrid-types";
import { type LangCode, tr } from "./preferences";

export type VisualConditionCombinator = "all" | "any";
export type VisualConditionOperator = "==" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "not_in";
export type VisualActionKind =
  | "charge_bess"
  | "discharge_bess"
  | "hold_bess"
  | "start_biomass"
  | "stop_biomass"
  | "set_biomass_target"
  | "start_and_target_biomass"
  | "curtail_pv"
  | "enforce_export_limit"
  | "follow_export_target";

export interface VisualEmsConditionClause {
  variable: string;
  operator: VisualConditionOperator;
  valueText: string;
}

export interface VisualEmsRuleDraft {
  id: string;
  priority: number;
  enabled: boolean;
  combinator: VisualConditionCombinator;
  conditions: VisualEmsConditionClause[];
  actionType: VisualActionKind;
  actionArgText: string;
}

export interface EmsVariableSpec {
  id: string;
  valueType: "float" | "int" | "bool" | "str";
  isFraction?: boolean;
  labelEn: string;
  labelId: string;
  labelJa: string;
}

export const EMS_VARIABLE_SPECS: readonly EmsVariableSpec[] = [
  {
    id: "pv_surplus_kw",
    valueType: "float",
    labelEn: "PV Surplus (kW)",
    labelId: "Surplus Surya (kW)",
    labelJa: "太陽光余剰電力 (kW)",
  },
  {
    id: "net_load_kw",
    valueType: "float",
    labelEn: "Net Load after PV (kW)",
    labelId: "Beban Bersih setelah PV (kW)",
    labelJa: "PV控除後純負荷 (kW)",
  },
  {
    id: "local_load_kw",
    valueType: "float",
    labelEn: "Local Load (kW)",
    labelId: "Beban Listrik (kW)",
    labelJa: "構内電力負荷 (kW)",
  },
  {
    id: "pv_available_kw",
    valueType: "float",
    labelEn: "Available PV Power (kW)",
    labelId: "Daya PV Tersedia (kW)",
    labelJa: "利用可能PV出力 (kW)",
  },
  {
    id: "bess_soc_fraction",
    valueType: "float",
    isFraction: true,
    labelEn: "Battery SOC",
    labelId: "SOC Baterai",
    labelJa: "蓄電池SOC",
  },
  {
    id: "bess_max_charge_kw",
    valueType: "float",
    labelEn: "BESS Max Charge (kW)",
    labelId: "Daya Charge Maks BESS (kW)",
    labelJa: "BESS最大充電電力 (kW)",
  },
  {
    id: "bess_max_discharge_kw",
    valueType: "float",
    labelEn: "BESS Max Discharge (kW)",
    labelId: "Daya Discharge Maks BESS (kW)",
    labelJa: "BESS最大放電電力 (kW)",
  },
  {
    id: "biomass_available_kw",
    valueType: "float",
    labelEn: "Available Biomass Power (kW)",
    labelId: "Daya Biomass Tersedia (kW)",
    labelJa: "利用可能バイオマス出力 (kW)",
  },
  {
    id: "hour_of_day",
    valueType: "int",
    labelEn: "Hour of Day (0 to 23)",
    labelId: "Jam Operasi (0 sampai 23)",
    labelJa: "時間帯 (0〜23時)",
  },
  {
    id: "month",
    valueType: "int",
    labelEn: "Month (1 to 12)",
    labelId: "Bulan (1 sampai 12)",
    labelJa: "月 (1〜12月)",
  },
  {
    id: "grid_connected",
    valueType: "bool",
    labelEn: "Grid Connected Status",
    labelId: "Status Grid Terhubung",
    labelJa: "系統連系状態",
  },
  {
    id: "biomass_can_start",
    valueType: "bool",
    labelEn: "Biomass Ready to Start",
    labelId: "Biomass Siap Menyala",
    labelJa: "バイオマス起動可能",
  },
  {
    id: "biomass_can_stop",
    valueType: "bool",
    labelEn: "Biomass Ready to Stop",
    labelId: "Biomass Siap Berhenti",
    labelJa: "バイオマス停止可能",
  },
  {
    id: "biomass_status",
    valueType: "str",
    labelEn: "Biomass Operating Status",
    labelId: "Status Operasi Biomass",
    labelJa: "バイオマス運転状態",
  },
];

export interface EmsActionSpec {
  id: VisualActionKind;
  argKind: "none" | "limit" | "target";
  defaultArg: string;
  labelEn: string;
  labelId: string;
  labelJa: string;
}

export const EMS_ACTION_SPECS: readonly EmsActionSpec[] = [
  {
    id: "charge_bess",
    argKind: "limit",
    defaultArg: "pv_surplus_kw",
    labelEn: "Charge BESS",
    labelId: "Isi Baterai (Charge BESS)",
    labelJa: "蓄電池を充電 (Charge BESS)",
  },
  {
    id: "discharge_bess",
    argKind: "limit",
    defaultArg: "net_load_kw",
    labelEn: "Discharge BESS",
    labelId: "Kuras Baterai (Discharge BESS)",
    labelJa: "蓄電池を放電 (Discharge BESS)",
  },
  {
    id: "hold_bess",
    argKind: "none",
    defaultArg: "",
    labelEn: "Hold BESS",
    labelId: "Tahan Baterai (Hold)",
    labelJa: "蓄電池待機 (Hold)",
  },
  {
    id: "start_and_target_biomass",
    argKind: "target",
    defaultArg: "net_load_kw",
    labelEn: "Start Biomass & Set Target",
    labelId: "Nyalakan & Atur Target Daya Biomass",
    labelJa: "バイオマス起動・目標出力設定",
  },
  {
    id: "start_biomass",
    argKind: "none",
    defaultArg: "",
    labelEn: "Start Biomass Generator",
    labelId: "Nyalakan Pembangkit Biomass",
    labelJa: "バイオマス発電機を起動",
  },
  {
    id: "stop_biomass",
    argKind: "none",
    defaultArg: "",
    labelEn: "Stop Biomass Generator",
    labelId: "Matikan Pembangkit Biomass",
    labelJa: "バイオマス発電機を停止",
  },
  {
    id: "set_biomass_target",
    argKind: "target",
    defaultArg: "net_load_kw",
    labelEn: "Set Biomass Power Target",
    labelId: "Atur Target Daya Biomass",
    labelJa: "バイオマス目標出力を設定",
  },
  {
    id: "curtail_pv",
    argKind: "limit",
    defaultArg: "local_load_kw",
    labelEn: "Curtail PV Output",
    labelId: "Batasi Keluaran PV (Curtail)",
    labelJa: "PV出力抑制 (Curtail)",
  },
  {
    id: "enforce_export_limit",
    argKind: "limit",
    defaultArg: "$params.grid_export_limit_kw",
    labelEn: "Enforce Grid Export Limit",
    labelId: "Terapkan Batas Ekspor Grid",
    labelJa: "系統逆潮流上限を適用",
  },
  {
    id: "follow_export_target",
    argKind: "target",
    defaultArg: "grid_export_target_kw",
    labelEn: "Follow Grid Export Target",
    labelId: "Ikuti Target Ekspor Grid",
    labelJa: "系統逆潮流目標に追従",
  },
];

const PARAM_META: Record<
  string,
  { labelEn: string; labelId: string; labelJa: string; isPercent: boolean; unit: string }
> = {
  reserve_soc_fraction: {
    labelEn: "Battery Reserve SOC Threshold",
    labelId: "Batas Cadangan SOC Baterai",
    labelJa: "蓄電池予備SOC下限",
    isPercent: true,
    unit: "%",
  },
  soc_min_fraction: {
    labelEn: "Minimum Battery SOC Floor",
    labelId: "Batas Minimum SOC Baterai",
    labelJa: "蓄電池最小SOC下限",
    isPercent: true,
    unit: "%",
  },
  soc_max_fraction: {
    labelEn: "Maximum Charge SOC Ceiling",
    labelId: "Batas Maksimum Pengisian SOC",
    labelJa: "蓄電池最大充電SOC上限",
    isPercent: true,
    unit: "%",
  },
  peak_reserve_soc: {
    labelEn: "Peak Hours Reserve SOC Floor",
    labelId: "Batas Bawah SOC Jam Sibuk",
    labelJa: "ピーク時間帯SOC下限",
    isPercent: true,
    unit: "%",
  },
  daytime_hold_soc: {
    labelEn: "Daytime Hold SOC Target",
    labelId: "Target Tahan SOC Siang Hari",
    labelJa: "日中保持SOC目標",
    isPercent: true,
    unit: "%",
  },
  grid_export_limit_kw: {
    labelEn: "Grid Export Power Limit",
    labelId: "Batas Daya Ekspor Jaringan",
    labelJa: "系統逆潮流上限電力",
    isPercent: false,
    unit: "kW",
  },
};

const STRATEGY_JA: Record<DispatchStrategyId, { name: string; description: string }> = {
  self_consumption: {
    name: "自家消費優先 (Self-Consumption)",
    description: "PV余剰電力を優先して蓄電池へ充電し、不足時は蓄電池、次にバイオマスで負荷を賄います。",
  },
  load_following: {
    name: "負荷追従 (Load Following)",
    description: "PV控除後の残余負荷を埋めるように蓄電池とバイオマスの出力を調整します。",
  },
  cycle_charging: {
    name: "サイクル充電 (Cycle Charging)",
    description: "バイオマス等の稼働時に、目標SOCに達するまで蓄電池への充電も同時に行います。",
  },
  peak_shaving: {
    name: "ピークカット (Peak Shaving)",
    description: "設定したピーク上限を超える負荷を蓄電池とバイオマスで抑制します。",
  },
  time_of_use_arbitrage: {
    name: "時間帯別料金裁定 (Time-of-Use)",
    description: "オフピーク時間帯やPV余剰時に充電し、ピーク料金時間帯に優先放電します。",
  },
  wbp_peak_shaving: {
    name: "WBPピークカット優先 (18:00-22:00)",
    description: "18:00前にPV余剰またはLWBP電力で充電し、高単価のWBP時間帯(18:00-22:00)に優先放電します。",
  },
  custom_ems: {
    name: "カスタム監視EMSルール (Supervisory Controller)",
    description:
      "優先度付きの条件・アクションルール（SOC、時間帯、PV余剰、純負荷、逆潮流上限）を安全監視付きで実行します。",
  },
};

const PRESET_JA: Record<string, { name: string; description: string }> = {
  peak_cut_daytime: {
    name: "ピークカット＆日中太陽光バッファ (Peak-Cut)",
    description:
      "日中のPV余剰を蓄電池に蓄え、系統電力ピークを抑えながら予備SOCを確保します。",
  },
  islanded_reserve_protection: {
    name: "オフグリッド予備容量保護 (Islanded Reserve)",
    description:
      "自立マイクログリッドの安定性を優先し、PV余剰充電、最小SOC保護、高負荷時のバイオマス起動を行います。",
  },
  tou_industrial_hybrid: {
    name: "産業用夕方ピーク支援 (Evening Peak Support)",
    description:
      "日中の太陽光で蓄電池を満たし、夕方〜夜間のピーク時間帯 (17:00〜22:00) に放電とバイオマス支援を優先します。",
  },
};

export function formatEmsStrategyMeta(
  strategy: HybridPresetsResponse["dispatch_strategies"][number],
  lang: LangCode,
): { name: string; description: string } {
  if (lang === "id") {
    return { name: strategy.name_id, description: strategy.description_id };
  }
  if (lang === "ja") {
    const ja = STRATEGY_JA[strategy.id];
    if (ja) return ja;
  }
  return { name: strategy.name_en, description: strategy.description_en };
}

export function formatEmsPresetMeta(
  preset: HybridEmsRulePreset,
  lang: LangCode,
): { name: string; description: string } {
  if (lang === "id") {
    return { name: preset.name_id, description: preset.description_id };
  }
  if (lang === "ja") {
    const ja = PRESET_JA[preset.id];
    if (ja) return ja;
  }
  return { name: preset.name_en, description: preset.description_en };
}

export function formatEmsParamMeta(
  key: string,
  lang: LangCode,
): { label: string; isPercent: boolean; unit: string } {
  const entry = PARAM_META[key];
  if (!entry) {
    return { label: key, isPercent: false, unit: "" };
  }
  return {
    label: tr(lang, entry.labelEn, entry.labelId, entry.labelJa),
    isPercent: entry.isPercent,
    unit: entry.unit,
  };
}

export function formatEmsVarLabel(varName: string, lang: LangCode): string {
  const spec = EMS_VARIABLE_SPECS.find((v) => v.id === varName);
  if (!spec) return varName;
  return tr(lang, spec.labelEn, spec.labelId, spec.labelJa);
}

export function formatEmsActionLabel(actionName: string, lang: LangCode): string {
  const spec = EMS_ACTION_SPECS.find((a) => a.id === actionName);
  if (!spec) return actionName;
  return tr(lang, spec.labelEn, spec.labelId, spec.labelJa);
}

export function formatEmsConditionSummary(
  node: Record<string, unknown>,
  params: Record<string, number> | undefined,
  lang: LangCode,
): string {
  if (Array.isArray(node.all)) {
    const joiner = tr(lang, " AND ", " DAN ", " かつ ");
    return (node.all as Array<Record<string, unknown>>)
      .map((child) => formatEmsConditionSummary(child, params, lang))
      .join(joiner);
  }
  if (Array.isArray(node.any)) {
    const joiner = tr(lang, " OR ", " ATAU ", " または ");
    return (node.any as Array<Record<string, unknown>>)
      .map((child) => formatEmsConditionSummary(child, params, lang))
      .join(joiner);
  }
  if (typeof node.not === "object" && node.not !== null) {
    const prefix = tr(lang, "NOT (", "BUKAN (", "否定 (");
    return `${prefix}${formatEmsConditionSummary(node.not as Record<string, unknown>, params, lang)})`;
  }

  const rawVar = String(node.var ?? "");
  const varLabel = formatEmsVarLabel(rawVar, lang);
  const op = String(node.op ?? "==");
  const rawVal = node.value;
  let valText = String(rawVal ?? "");

  if (typeof rawVal === "string" && rawVal.startsWith("$params.")) {
    const key = rawVal.slice("$params.".length);
    const paramMeta = formatEmsParamMeta(key, lang);
    const numVal = params?.[key];
    if (typeof numVal === "number" && PARAM_META[key]) {
      valText = paramMeta.isPercent ? `${Math.round(numVal * 100)}%` : `${numVal} ${paramMeta.unit}`;
    } else {
      valText = key;
    }
  } else if (Array.isArray(rawVal)) {
    valText = rawVal
      .map((v) => (rawVar === "hour_of_day" ? `${String(v).padStart(2, "0")}:00` : String(v)))
      .join(", ");
  } else if (typeof rawVal === "boolean") {
    valText = rawVal ? tr(lang, "Yes", "Ya", "はい") : tr(lang, "No", "Tidak", "いいえ");
  } else if (typeof rawVal === "number" && rawVar === "bess_soc_fraction" && rawVal <= 1) {
    valText = `${Math.round(rawVal * 100)}%`;
  }

  const opLabel =
    op === "in"
      ? tr(lang, "in", "pada", "∈")
      : op === "not_in"
        ? tr(lang, "not in", "di luar", "∉")
        : op;
  return `${varLabel} ${opLabel} ${valText}`;
}

export function formatEmsActionSummary(
  actions: HybridEmsRuleAction[],
  params: Record<string, number> | undefined,
  lang: LangCode,
): string {
  return actions
    .map((a) => {
      const base = formatEmsActionLabel(a.action, lang);
      const arg = a.limit ?? a.target;
      if (arg === undefined) return base;
      if (typeof arg === "string" && arg.startsWith("$params.")) {
        const key = arg.slice("$params.".length);
        const meta = formatEmsParamMeta(key, lang);
        const numVal = params?.[key];
        if (typeof numVal === "number" && PARAM_META[key]) {
          return `${base} (${meta.isPercent ? `${Math.round(numVal * 100)}%` : `${numVal} ${meta.unit}`})`;
        }
      }
      if (typeof arg === "string" && EMS_VARIABLE_SPECS.some((v) => v.id === arg)) {
        const byWord = tr(lang, "up to", "sebesar", "上限:");
        return `${base} (${byWord} ${formatEmsVarLabel(arg, lang)})`;
      }
      if (typeof arg === "number") {
        return `${base} (${arg} kW)`;
      }
      return `${base} (${String(arg)})`;
    })
    .join(" + ");
}

function parseConditionValue(
  variable: string,
  operator: VisualConditionOperator,
  valueText: string,
): unknown {
  const trimmed = valueText.trim();
  if (trimmed.startsWith("$params.")) {
    return trimmed;
  }
  const spec = EMS_VARIABLE_SPECS.find((v) => v.id === variable);
  const valType = spec?.valueType ?? "float";

  if (operator === "in" || operator === "not_in") {
    const parts = trimmed
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (valType === "int" || valType === "float") {
      return parts.map((p) => {
        const n = Number(p);
        return Number.isFinite(n) ? (valType === "int" ? Math.trunc(n) : n) : 0;
      });
    }
    return parts;
  }

  if (valType === "bool") {
    return trimmed.toLowerCase() === "true" || trimmed === "1" || trimmed.toLowerCase() === "ya";
  }
  if (valType === "str") {
    return trimmed || "off";
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return 0;
  if (valType === "int") return Math.trunc(num);
  // Jika pengguna mengetik angka persen > 1 pada variabel SOC (misalnya 30 untuk 30%), konversi ke fraksi 0.30
  if (spec?.isFraction && num > 1 && num <= 100) {
    return Math.round((num / 100) * 10000) / 10000;
  }
  return num;
}

function parseActionArgument(argText: string, fallback: string): string | number {
  const trimmed = argText.trim() || fallback;
  if (trimmed.startsWith("$params.") || EMS_VARIABLE_SPECS.some((v) => v.id === trimmed)) {
    return trimmed;
  }
  const num = Number(trimmed);
  if (Number.isFinite(num) && num >= 0) {
    return num;
  }
  return fallback;
}

export function buildEmsRuleFromVisualDraft(draft: VisualEmsRuleDraft): HybridEmsRuleItem {
  const cleanId = draft.id.trim().replace(/[^a-zA-Z0-9_-]/g, "_") || "r_custom_rule";
  const cleanPriority = Number.isFinite(draft.priority) ? Math.max(1, Math.trunc(draft.priority)) : 25;
  const validClauses =
    draft.conditions.length > 0
      ? draft.conditions
      : [{ variable: "pv_surplus_kw", operator: ">" as const, valueText: "0" }];

  const leafNodes = validClauses.map((clause) => ({
    var: clause.variable,
    op: clause.operator,
    value: parseConditionValue(clause.variable, clause.operator, clause.valueText),
  }));

  const whenNode: Record<string, unknown> =
    leafNodes.length === 1 ? leafNodes[0] : { [draft.combinator]: leafNodes };

  let thenActions: HybridEmsRuleAction[];
  if (draft.actionType === "start_and_target_biomass") {
    const targetVal = parseActionArgument(draft.actionArgText, "net_load_kw");
    thenActions = [
      { action: "start_biomass" },
      { action: "set_biomass_target", target: targetVal },
    ];
  } else {
    const spec = EMS_ACTION_SPECS.find((a) => a.id === draft.actionType) ?? EMS_ACTION_SPECS[0];
    if (spec.argKind === "none") {
      thenActions = [{ action: spec.id }];
    } else if (spec.argKind === "limit") {
      thenActions = [
        {
          action: spec.id,
          limit: parseActionArgument(draft.actionArgText, spec.defaultArg),
        },
      ];
    } else {
      thenActions = [
        {
          action: spec.id,
          target: parseActionArgument(draft.actionArgText, spec.defaultArg),
        },
      ];
    }
  }

  return {
    id: cleanId,
    enabled: draft.enabled,
    priority: cleanPriority,
    mode_scope: ["*"],
    when: whenNode,
    then: thenActions,
  };
}

function extractLeafClause(node: Record<string, unknown>): VisualEmsConditionClause | null {
  if (typeof node.var !== "string" || typeof node.op !== "string") return null;
  const rawVal = node.value;
  let valueText = "";
  if (Array.isArray(rawVal)) {
    valueText = rawVal.join(", ");
  } else if (rawVal !== undefined && rawVal !== null) {
    valueText = String(rawVal);
  }
  return {
    variable: node.var,
    operator: node.op as VisualConditionOperator,
    valueText,
  };
}

export function extractVisualDraftFromRule(rule: HybridEmsRuleItem): VisualEmsRuleDraft | null {
  let combinator: VisualConditionCombinator = "all";
  let conditions: VisualEmsConditionClause[] = [];

  if (Array.isArray(rule.when.all)) {
    combinator = "all";
    for (const child of rule.when.all) {
      if (typeof child === "object" && child !== null) {
        const leaf = extractLeafClause(child as Record<string, unknown>);
        if (!leaf) return null;
        conditions.push(leaf);
      }
    }
  } else if (Array.isArray(rule.when.any)) {
    combinator = "any";
    for (const child of rule.when.any) {
      if (typeof child === "object" && child !== null) {
        const leaf = extractLeafClause(child as Record<string, unknown>);
        if (!leaf) return null;
        conditions.push(leaf);
      }
    }
  } else {
    const single = extractLeafClause(rule.when);
    if (!single) return null;
    conditions = [single];
  }

  if (conditions.length === 0) return null;

  let actionType: VisualActionKind = "charge_bess";
  let actionArgText = "pv_surplus_kw";

  if (
    rule.then.length === 2 &&
    rule.then[0].action === "start_biomass" &&
    rule.then[1].action === "set_biomass_target"
  ) {
    actionType = "start_and_target_biomass";
    actionArgText = String(rule.then[1].target ?? "net_load_kw");
  } else if (rule.then.length === 1) {
    const act = rule.then[0];
    const matched = EMS_ACTION_SPECS.find((s) => s.id === act.action);
    if (!matched) return null;
    actionType = matched.id;
    const rawArg = act.limit ?? act.target;
    actionArgText = rawArg !== undefined ? String(rawArg) : matched.defaultArg;
  } else {
    return null;
  }

  return {
    id: rule.id,
    priority: rule.priority,
    enabled: rule.enabled !== false,
    combinator,
    conditions,
    actionType,
    actionArgText,
  };
}

export function addVisualEmsRule(
  ruleSet: HybridEmsRuleSet,
  draft: VisualEmsRuleDraft,
): HybridEmsRuleSet {
  const built = buildEmsRuleFromVisualDraft(draft);
  let uniqueId = built.id;
  let suffix = 2;
  const existingIds = new Set(ruleSet.rules.map((r) => r.id));
  while (existingIds.has(uniqueId)) {
    uniqueId = `${built.id}_${suffix}`;
    suffix += 1;
  }
  return {
    ...ruleSet,
    rules: [...ruleSet.rules, { ...built, id: uniqueId }],
  };
}

export function updateVisualEmsRule(
  ruleSet: HybridEmsRuleSet,
  originalId: string,
  draft: VisualEmsRuleDraft,
): HybridEmsRuleSet {
  const built = buildEmsRuleFromVisualDraft(draft);
  const otherIds = new Set(ruleSet.rules.filter((r) => r.id !== originalId).map((r) => r.id));
  const finalId = otherIds.has(built.id) ? originalId : built.id;
  return {
    ...ruleSet,
    rules: ruleSet.rules.map((r) =>
      r.id === originalId
        ? {
            ...built,
            id: finalId,
            mode_scope: r.mode_scope && r.mode_scope.length > 0 ? r.mode_scope : ["*"],
          }
        : r,
    ),
  };
}

export function removeEmsRuleById(ruleSet: HybridEmsRuleSet, ruleId: string): HybridEmsRuleSet {
  return {
    ...ruleSet,
    rules: ruleSet.rules.filter((r) => r.id !== ruleId),
  };
}

export interface EmsRuleSummaryRow {
  id: string;
  priority: number;
  enabled: boolean;
  conditionText: string;
  actionText: string;
}

export interface ActiveEmsRuleSetSummary {
  name: string;
  schemaVersion: string;
  enabledCount: number;
  totalCount: number;
  paramsSummary: Array<{ key: string; label: string; valueText: string }>;
  rows: EmsRuleSummaryRow[];
}

export function summarizeActiveEmsRuleSet(
  ruleSet: HybridEmsRuleSet | null | undefined,
  lang: LangCode,
): ActiveEmsRuleSetSummary {
  if (!ruleSet) {
    return {
      name: "custom_ems",
      schemaVersion: "0.1",
      enabledCount: 0,
      totalCount: 0,
      paramsSummary: [],
      rows: [],
    };
  }
  const sorted = [...ruleSet.rules].sort((a, b) => a.priority - b.priority);
  const rows: EmsRuleSummaryRow[] = sorted.map((rule) => ({
    id: rule.id,
    priority: rule.priority,
    enabled: rule.enabled !== false,
    conditionText: formatEmsConditionSummary(rule.when, ruleSet.params, lang),
    actionText: formatEmsActionSummary(rule.then, ruleSet.params, lang),
  }));
  const paramsSummary = Object.entries(ruleSet.params ?? {}).map(([key, val]) => {
    const meta = formatEmsParamMeta(key, lang);
    const num = Number(val);
    const valueText = meta.isPercent ? `${Math.round(num * 100)}%` : `${num} ${meta.unit}`.trim();
    return { key, label: meta.label, valueText };
  });
  return {
    name: ruleSet.name,
    schemaVersion: ruleSet.ems_schema_version || "0.1",
    enabledCount: rows.filter((r) => r.enabled).length,
    totalCount: rows.length,
    paramsSummary,
    rows,
  };
}

export type BessHourAction = "charge_pv" | "charge_grid" | "hold" | "discharge";

export interface EmsStrategyVisualPoint {
  hour: number;
  pv: number;
  load: number;
  bessMode: BessHourAction;
}

export interface EmsStrategyVisualSpec {
  shortFlow: string;
  priorityFlow: string[];
  bestFor: string;
  illustrative24h: EmsStrategyVisualPoint[];
}

const PV_BELL_CURVE_24H = [
  0, 0, 0, 0, 0, 2, 12, 32, 56, 78, 92, 100, 98, 90, 74, 52, 28, 10, 1, 0, 0, 0, 0, 0,
];
const LOAD_COMMERCIAL_24H = [
  32, 30, 28, 28, 30, 36, 46, 58, 70, 76, 80, 82, 78, 80, 82, 78, 74, 84, 92, 95, 86, 68, 50, 38,
];

function buildIllustrative24h(modeSelector: (hour: number, pv: number, load: number) => BessHourAction): EmsStrategyVisualPoint[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const pv = PV_BELL_CURVE_24H[hour] ?? 0;
    const load = LOAD_COMMERCIAL_24H[hour] ?? 40;
    return { hour, pv, load, bessMode: modeSelector(hour, pv, load) };
  });
}

export function getEmsStrategyVisualSpec(
  strategyId: DispatchStrategyId,
  lang: LangCode,
): EmsStrategyVisualSpec {
  switch (strategyId) {
    case "self_consumption":
      return {
        shortFlow: tr(lang, "PV -> Load -> BESS -> Grid", "PV -> Beban -> Baterai -> Grid", "PV -> 負荷 -> 蓄電池 -> 系統"),
        priorityFlow: [
          tr(lang, "1. PV covers Load", "1. PV tutup Beban", "1. PVで負荷を供給"),
          tr(lang, "2. Surplus charges BESS", "2. Surplus isi Baterai", "2. 余剰で蓄電池を充電"),
          tr(lang, "3. Deficit uses BESS / Biomass", "3. Defisit pakai Baterai / Biomass", "3. 不足時は蓄電池・バイオマス"),
          tr(lang, "4. Remaining to Grid", "4. Sisa ke/dari Grid", "4. 残余を系統へ連系"),
        ],
        bestFor: tr(
          lang,
          "Maximizing own solar usage and cutting daytime grid purchases.",
          "Memaksimalkan pemakaian listrik surya sendiri dan menekan pembelian listrik Grid.",
          "太陽光エネルギーの自家消費率を最大化し、買電量を抑えたい場合に適しています。",
        ),
        illustrative24h: buildIllustrative24h((_h, pv, load) =>
          pv > load + 5 ? "charge_pv" : pv < load - 5 ? "discharge" : "hold",
        ),
      };
    case "load_following":
      return {
        shortFlow: tr(lang, "PV -> Load -> Exact Deficit", "PV -> Beban -> Tutup Selisih", "PV -> 負荷 -> 不足分のみ追従"),
        priorityFlow: [
          tr(lang, "1. PV covers Load", "1. PV tutup Beban", "1. PVで負荷を供給"),
          tr(lang, "2. Surplus charges BESS", "2. Surplus PV isi Baterai", "2. 余剰PVで蓄電池を充電"),
          tr(lang, "3. Generators match residual load", "3. Baterai/Biomass hanya tutup sisa beban", "3. 残余負荷分のみ放電・発電"),
          tr(lang, "4. Grid covers unmet gap", "4. Grid tutup kekurangan akhir", "4. 残りは系統から受電"),
        ],
        bestFor: tr(
          lang,
          "Hybrid plants with diesel/biomass so fuel generators never run just to charge the battery.",
          "Sistem hybrid dengan genset/biomass agar pembangkit bahan bakar tidak boros mengisi baterai.",
          "発電機による無駄な蓄電池充電を避け、燃料消費を抑えたいハイブリッド構成に最適です。",
        ),
        illustrative24h: buildIllustrative24h((_h, pv, load) =>
          pv > load + 5 ? "charge_pv" : pv < load - 10 ? "discharge" : "hold",
        ),
      };
    case "cycle_charging":
      return {
        shortFlow: tr(lang, "Generator -> Load + Charge BESS", "Pembangkit -> Beban + Isi Baterai", "発電機 -> 負荷 + 蓄電池充電"),
        priorityFlow: [
          tr(lang, "1. PV covers Load", "1. PV tutup Beban", "1. PVで負荷を供給"),
          tr(lang, "2. Deficit starts Generator / Grid", "2. Defisit nyalakan Pembangkit / Grid", "2. 不足時に発電機・系統を起動"),
          tr(lang, "3. Excess output charges BESS to target", "3. Sisa daya isi Baterai ke target SOC", "3. 余剰出力で目標SOCまで充電"),
          tr(lang, "4. BESS discharges once charged", "4. Baterai bantu beban setelah terisi", "4. 充電完了後は蓄電池で支援"),
        ],
        bestFor: tr(
          lang,
          "Running diesel/biomass at higher efficiency points while topping up the battery.",
          "Menjaga pembangkit diesel/biomass bekerja di beban efisien sambil mengisi baterai hingga target.",
          "発電機を高効率運転域で稼働させつつ蓄電池も同時に充電したい場合に適しています。",
        ),
        illustrative24h: buildIllustrative24h((h, pv, load) => {
          if (pv > load + 5) return "charge_pv";
          if (h >= 0 && h <= 4) return "charge_grid";
          return "discharge";
        }),
      };
    case "peak_shaving":
      return {
        shortFlow: tr(lang, "Cap Grid <= Peak Limit", "Batas Grid <= Ambang Puncak", "系統受電 <= ピーク上限"),
        priorityFlow: [
          tr(lang, "1. PV lowers net load", "1. PV turunkan beban bersih", "1. PVで純負荷を低減"),
          tr(lang, "2. Surplus charges BESS", "2. Surplus PV isi Baterai", "2. 余剰PVで蓄電池を充電"),
          tr(lang, "3. BESS shaves load above limit", "3. Baterai pangkas beban di atas batas", "3. 上限超過分を蓄電池でカット"),
          tr(lang, "4. Grid stays below cap", "4. Daya Grid terjaga di bawah batas", "4. 系統受電電力を上限内に維持"),
        ],
        bestFor: tr(
          lang,
          "Cutting peak demand charges by discharging battery only when load exceeds a kW cap.",
          "Menekan biaya beban puncak (demand charge) dengan melepas baterai saat beban melewati batas kW.",
          "契約電力・デマンド料金の抑制を目的に、指定kW超過時のみ放電させたい場合に最適です。",
        ),
        illustrative24h: buildIllustrative24h((h, pv, load) => {
          if (pv > load + 5) return "charge_pv";
          if (h >= 17 && h <= 21) return "discharge";
          return "hold";
        }),
      };
    case "time_of_use_arbitrage":
      return {
        shortFlow: tr(lang, "Off-Peak Charge -> Peak Discharge", "Isi Jam Murah -> Kuras Jam Mahal", "オフピーク充電 -> ピーク放電"),
        priorityFlow: [
          tr(lang, "1. Charge in Off-Peak hours", "1. Isi Baterai di Jam Luar Puncak", "1. 安い時間帯（オフピーク）に充電"),
          tr(lang, "2. Store PV surplus in daytime", "2. Simpan surplus PV di siang hari", "2. 日中のPV余剰も蓄電"),
          tr(lang, "3. Hold SOC before Peak", "3. Tahan SOC menjelang jam mahal", "3. ピーク前までSOCを保持"),
          tr(lang, "4. Discharge during Peak hours", "4. Lepas Baterai di Jam Tarif Puncak", "4. ピーク料金時間帯に優先放電"),
        ],
        bestFor: tr(
          lang,
          "Sites with flexible multi-period TOU tariffs where charging off-peak saves money.",
          "Lokasi dengan tarif listrik bertingkat (TOU) fleksibel untuk arbitrase jam murah ke jam mahal.",
          "時間帯別料金差を活用し、安価な時間帯に充電して高価な時間帯に放電する運用に適しています。",
        ),
        illustrative24h: buildIllustrative24h((h, pv, load) => {
          if (h >= 0 && h <= 5) return "charge_grid";
          if (h >= 17 && h <= 21) return "discharge";
          if (pv > load + 5) return "charge_pv";
          return "hold";
        }),
      };
    case "wbp_peak_shaving":
      return {
        shortFlow: tr(lang, "LWBP Charge -> WBP 18:00-22:00 Discharge", "Isi LWBP -> Pangkas WBP 18:00-22:00", "LWBP充電 -> WBP(18-22時)放電"),
        priorityFlow: [
          tr(lang, "1. PV surplus charges BESS", "1. Surplus PV isi Baterai (LWBP)", "1. 日中はPV余剰で充電"),
          tr(lang, "2. Pre-WBP top-up from LWBP", "2. Top-up LWBP sebelum 18:00", "2. 18時前にLWBP電力で補充電"),
          tr(lang, "3. Hold SOC during non-WBP", "3. Tahan baterai di luar WBP", "3. WBP以外の時間は残量を温存"),
          tr(lang, "4. Discharge at WBP 18:00-22:00", "4. Kuras penuh saat WBP (18:00-22:00)", "4. WBP時間帯(18-22時)に集中放電"),
        ],
        bestFor: tr(
          lang,
          "Indonesian PLN industrial/business customers on WBP/LWBP tariff who want zero waste during WBP.",
          "Pelanggan tarif PLN WBP/LWBP yang ingin memangkas tagihan mahal pada pukul 18:00 sampai 22:00.",
          "インドネシアPLNのWBP/LWBP料金体系において、18:00-22:00の買電コストを削減したい場合に最適です。",
        ),
        illustrative24h: buildIllustrative24h((h, pv, load) => {
          if (h >= 18 && h < 22) return "discharge";
          if (h >= 15 && h < 18) return "charge_grid";
          if (pv > load + 5) return "charge_pv";
          return "hold";
        }),
      };
    case "custom_ems":
    default:
      return {
        shortFlow: tr(lang, "24h Battery Schedule + Supervisory Rules", "Jadwal Baterai 24 Jam + Aturan Kustom", "24時間スケジュール + カスタム監視ルール"),
        priorityFlow: [
          tr(lang, "1. Evaluate hourly schedule & SOC", "1. Cek jadwal jam & batas SOC", "1. 時間帯スケジュールとSOCを評価"),
          tr(lang, "2. Apply PV group routing (SLD/Split)", "2. Jalankan pembagian grup PV", "2. PVグループ別ルーティングを適用"),
          tr(lang, "3. Execute priority rules (1..N)", "3. Jalankan aturan prioritas terurut", "3. 優先度順にルールを実行"),
          tr(lang, "4. Safety envelope guard", "4. Penjaga batas aman otomatis", "4. 安全制約ガードで上下限を保護"),
        ],
        bestFor: tr(
          lang,
          "Full control of battery charge/hold/discharge hours and PV routing to Grid or BESS.",
          "Kontrol penuh kapan baterai mengisi/menahan/mengeluarkan daya serta arah output PV ke Grid atau Baterai.",
          "蓄電池の充放電・待機時間帯やPV出力の系統/蓄電池振り分けを細かく制御したい場合に最適です。",
        ),
        illustrative24h: buildIllustrative24h((h, pv, load) => {
          if (h >= 18 && h <= 22) return "discharge";
          if (pv > load + 5) return "charge_pv";
          return "hold";
        }),
      };
  }
}

export function getDefaultBatterySchedule(): BessHourAction[] {
  return Array.from({ length: 24 }, (_, hr) => {
    if (hr >= 8 && hr <= 15) return "charge_pv";
    if (hr >= 18 && hr <= 21) return "discharge";
    return "hold";
  });
}

export function compileBatteryScheduleToRuleSet(
  schedule: BessHourAction[],
  opts: {
    reserveSoc: number;
    maxSoc: number;
    exportLimitKw?: number;
    existingName?: string;
  },
): HybridEmsRuleSet {
  const normalized: BessHourAction[] = Array.from({ length: 24 }, (_, hr) => schedule[hr] ?? "hold");
  const reserveSoc = Math.min(Math.max(Number.isFinite(opts.reserveSoc) ? opts.reserveSoc : 0.25, 0.05), 0.9);
  const maxSoc = Math.min(Math.max(Number.isFinite(opts.maxSoc) ? opts.maxSoc : 0.95, reserveSoc + 0.05), 1.0);

  const chargePvHours: number[] = [];
  const chargeGridHours: number[] = [];
  const holdHours: number[] = [];
  const dischargeHours: number[] = [];

  normalized.forEach((act, hr) => {
    if (act === "charge_pv") chargePvHours.push(hr);
    else if (act === "charge_grid") chargeGridHours.push(hr);
    else if (act === "discharge") dischargeHours.push(hr);
    else holdHours.push(hr);
  });

  const rules: HybridEmsRuleItem[] = [];
  if (chargePvHours.length > 0) {
    rules.push({
      id: "r_sched_charge_pv",
      enabled: true,
      priority: 10,
      mode_scope: ["*"],
      when: {
        all: [
          { var: "hour_of_day", op: "in", value: chargePvHours },
          { var: "pv_surplus_kw", op: ">", value: 0.0 },
          { var: "bess_soc_fraction", op: "<", value: "$params.soc_max_fraction" },
        ],
      },
      then: [{ action: "charge_bess", limit: "pv_surplus_kw" }],
    });
  }
  if (chargeGridHours.length > 0) {
    rules.push({
      id: "r_sched_charge_grid",
      enabled: true,
      priority: 12,
      mode_scope: ["*"],
      when: {
        all: [
          { var: "hour_of_day", op: "in", value: chargeGridHours },
          { var: "bess_soc_fraction", op: "<", value: "$params.soc_max_fraction" },
        ],
      },
      then: [{ action: "charge_bess", limit: "bess_max_charge_kw" }],
    });
  }
  if (holdHours.length > 0) {
    rules.push({
      id: "r_sched_hold",
      enabled: true,
      priority: 15,
      mode_scope: ["*"],
      when: { var: "hour_of_day", op: "in", value: holdHours },
      then: [{ action: "hold_bess" }],
    });
  }
  if (dischargeHours.length > 0) {
    rules.push({
      id: "r_sched_discharge",
      enabled: true,
      priority: 20,
      mode_scope: ["*"],
      when: {
        all: [
          { var: "hour_of_day", op: "in", value: dischargeHours },
          { var: "net_load_kw", op: ">", value: 0.0 },
          { var: "bess_soc_fraction", op: ">", value: "$params.reserve_soc_fraction" },
        ],
      },
      then: [{ action: "discharge_bess", limit: "net_load_kw" }],
    });
  }

  const params: Record<string, number> = {
    reserve_soc_fraction: Math.round(reserveSoc * 10000) / 10000,
    soc_max_fraction: Math.round(maxSoc * 10000) / 10000,
  };
  if (opts.exportLimitKw !== undefined && Number.isFinite(opts.exportLimitKw) && opts.exportLimitKw >= 0) {
    params.grid_export_limit_kw = opts.exportLimitKw;
  }

  return {
    ems_schema_version: "0.1",
    name: (opts.existingName && opts.existingName.trim()) || "custom_24h_schedule",
    description: "Jadwal operasi baterai 24 jam (otomatis terkompilasi ke skema EMS v0.1).",
    params,
    priority: ["pv", "bess", "biomass"],
    fallback_mode_dispatcher: true,
    rules,
  };
}

function findHourClause(node: Record<string, unknown>): { op: "in" | "not_in" | "=="; hours: number[] } | null {
  if (Array.isArray(node.all)) {
    for (const child of node.all) {
      if (typeof child === "object" && child !== null) {
        const found = findHourClause(child as Record<string, unknown>);
        if (found) return found;
      }
    }
    return null;
  }
  if (node.var === "hour_of_day") {
    if ((node.op === "in" || node.op === "not_in") && Array.isArray(node.value)) {
      const hours = node.value.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 23);
      return { op: node.op, hours };
    }
    if (node.op === "==" && typeof node.value === "number" && Number.isInteger(node.value)) {
      return { op: "==", hours: [node.value] };
    }
  }
  return null;
}

export function extractBatteryScheduleFromRuleSet(
  ruleSet: HybridEmsRuleSet | null | undefined,
): BessHourAction[] | null {
  if (!ruleSet || !Array.isArray(ruleSet.rules) || ruleSet.rules.length === 0) {
    return null;
  }
  const schedule: Array<BessHourAction | null> = Array.from({ length: 24 }, () => null);
  let matchedHourRules = 0;
  let hasUnboundedChargePv = false;

  const sorted = [...ruleSet.rules]
    .filter((r) => r.enabled !== false)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of sorted) {
    const primaryAct = rule.then[0];
    if (!primaryAct) continue;
    let mappedAction: BessHourAction | null = null;
    if (primaryAct.action === "hold_bess") mappedAction = "hold";
    else if (primaryAct.action === "discharge_bess") mappedAction = "discharge";
    else if (primaryAct.action === "charge_bess") {
      mappedAction = primaryAct.limit === "pv_surplus_kw" ? "charge_pv" : "charge_grid";
    }
    if (!mappedAction) continue;

    const hourClause = findHourClause(rule.when);
    if (!hourClause) {
      if (mappedAction === "charge_pv") hasUnboundedChargePv = true;
      continue;
    }
    matchedHourRules += 1;
    const targetHours =
      hourClause.op === "not_in"
        ? Array.from({ length: 24 }, (_, hr) => hr).filter((hr) => !hourClause.hours.includes(hr))
        : hourClause.hours;

    for (const hr of targetHours) {
      if (schedule[hr] === null) {
        schedule[hr] = mappedAction;
      }
    }
  }

  if (matchedHourRules === 0) {
    return null;
  }

  return schedule.map((item, hr) => {
    if (item !== null) return item;
    if (hasUnboundedChargePv && hr >= 7 && hr <= 16) return "charge_pv";
    return "hold";
  });
}

export function deriveSldPvGroups(project: HybridProjectConfig): HybridPvRoutingGroupRule[] {
  if (project.simulation.topology_mode !== "sld_detail") {
    return [];
  }
  const nodes = project.simulation.electrical_network?.source_nodes ?? [];
  const pvNodes = nodes.filter((n) => n.kind === "pv");
  if (pvNodes.length === 0) {
    return [];
  }

  const savedByGroup = new Map<string, PvRoutingTarget>();
  for (const existing of project.simulation.dispatch_params.pv_routing_rules ?? []) {
    savedByGroup.set(existing.group_id, existing.target);
  }

  const weights = pvNodes.map((n) => (typeof n.rated_kw === "number" && n.rated_kw > 0 ? n.rated_kw : 1));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let runningSum = 0;
  return pvNodes.map((node, idx) => {
    let share = 1;
    if (idx === pvNodes.length - 1) {
      share = Math.max(0, Math.round((1 - runningSum) * 10000) / 10000);
    } else {
      share = Math.round(((weights[idx] ?? 1) / (totalWeight > 0 ? totalWeight : pvNodes.length)) * 10000) / 10000;
      runningSum += share;
    }
    const capSuffix = typeof node.rated_kw === "number" && node.rated_kw > 0 ? ` (${Math.round(node.rated_kw)} kW)` : "";
    return {
      group_id: node.id,
      label: `${node.name}${capSuffix}`,
      share_fraction: share,
      target: savedByGroup.get(node.id) ?? "hybrid_default",
    };
  });
}

export function formatPvRoutingTargetLabel(target: PvRoutingTarget, lang: LangCode): string {
  switch (target) {
    case "bess_priority":
      return tr(lang, "Priority: Charge Battery", "Prioritas: Isi Baterai", "蓄電池充電を優先");
    case "grid_direct":
      return tr(lang, "Direct to Grid (Export)", "Langsung ke Grid (Ekspor)", "系統へ直接逆潮流");
    case "load_only":
      return tr(lang, "Local Load Only (No Export)", "Beban Lokal Saja (Tanpa Ekspor)", "構内負荷専用（逆潮流なし）");
    case "hybrid_default":
    default:
      return tr(lang, "Hybrid Normal (Load -> BESS -> Grid)", "Hybrid Normal (Beban -> Baterai -> Grid)", "標準ハイブリッド (負荷 -> 蓄電池 -> 系統)");
  }
}

export function formatEmsDecisionCategoryLabel(category: string, lang: LangCode): string {
  switch (category) {
    case "charge_bess":
      return tr(lang, "Charging Battery", "Mengisi Baterai", "蓄電池への充電");
    case "discharge_bess":
      return tr(lang, "Discharging Battery", "Melepas Daya Baterai", "蓄電池からの放電");
    case "hold_bess":
      return tr(lang, "Hold Battery (Standby)", "Menahan Baterai (Standby)", "蓄電池を待機保持");
    case "grid_direct_export":
      return tr(lang, "Direct Export / Surplus to Grid", "Ekspor / Surplus ke Grid", "系統への余剰売電");
    case "peak_shaving":
      return tr(lang, "Peak Load Shaving", "Pemangkasan Beban Puncak", "ピーク負荷抑制");
    case "wbp_discharge":
      return tr(lang, "WBP Peak Discharge (18:00-22:00)", "Discharge Jam WBP (18:00-22:00)", "WBP時間帯放電 (18:00-22:00)");
    case "balanced_or_other":
    default:
      return tr(lang, "Balanced Supply / Standby", "Pasokan Seimbang / Siaga", "需給バランス運転");
  }
}

export function formatEmsTraceReason(rawReason: string | null | undefined, lang: LangCode): string {
  if (!rawReason || !rawReason.trim()) {
    return tr(lang, "Normal dispatch", "Operasi dispatch normal", "通常ディスパッチ運転");
  }

  let routingNote = "";
  let core = rawReason.trim();
  const routingMatch = core.match(/;\s*pv_routing\(([^)]+)\)/);
  if (routingMatch) {
    core = core.replace(routingMatch[0], "").trim();
    const detail = routingMatch[1];
    routingNote = tr(
      lang,
      ` [PV Routing: ${detail}]`,
      ` [Pembagian PV: ${detail}]`,
      ` [PV振り分け: ${detail}]`,
    );
  }

  const low = core.toLowerCase();
  if (core.startsWith("mode=")) {
    const activeRulesMatch = core.match(/rules=\[([^\]]*)\]/);
    const rulesList = activeRulesMatch && activeRulesMatch[1].trim() ? activeRulesMatch[1].trim() : "";
    let actionDesc = tr(lang, "Custom supervisory rule active", "Aturan EMS kustom aktif", "カスタムEMSルール作動");
    if (low.includes("r_sched_charge_pv") || (low.includes("charge_bess") && low.includes("pv_surplus"))) {
      actionDesc = tr(lang, "Scheduled PV surplus charging battery", "Jadwal EMS: surplus PV mengisi baterai", "EMSスケジュール: PV余剰で充電");
    } else if (low.includes("r_sched_charge_grid") || low.includes("charge_bess")) {
      actionDesc = tr(lang, "Scheduled battery charging (PV/Grid)", "Jadwal EMS: mengisi baterai (PV/Grid)", "EMSスケジュール: 蓄電池を充電");
    } else if (low.includes("r_sched_hold") || low.includes("hold_bess")) {
      actionDesc = tr(lang, "Scheduled battery hold (surplus to Load/Grid)", "Jadwal EMS: baterai ditahan (surplus ke Beban/Grid)", "EMSスケジュール: 蓄電池待機（余剰は負荷/系統へ）");
    } else if (low.includes("r_sched_discharge") || low.includes("discharge_bess")) {
      actionDesc = tr(lang, "Scheduled battery discharge supporting load", "Jadwal EMS: baterai melepas daya menutup beban", "EMSスケジュール: 蓄電池放電で負荷支援");
    }
    const suffix = rulesList ? ` (${rulesList})` : "";
    return `${actionDesc}${suffix}${routingNote}`;
  }

  if (lang === "id") {
    return `${core}${routingNote}`;
  }

  if (low.includes("surplus pv mengisi bess")) {
    return `${tr(lang, "PV surplus charges battery", "Surplus PV mengisi baterai", "PV余剰で蓄電池を充電")}${routingNote}`;
  }
  if (low.includes("discharge menutup defisit")) {
    return `${tr(lang, "Battery discharges to cover deficit", "Baterai discharge menutup defisit", "蓄電池放電で不足を補填")}${routingNote}`;
  }
  if (low.includes("jam wbp")) {
    return `${tr(lang, "WBP peak hours battery discharge", "Jam WBP: baterai discharge memangkas beban", "WBP時間帯: 蓄電池放電でピーク削減")}${routingNote}`;
  }
  return `${core}${routingNote}`;
}
