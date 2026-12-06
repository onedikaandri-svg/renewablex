import { getActiveComponents } from "@/lib/active-components";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
} from "@/lib/hybrid-types";
import type { ReportEdition } from "@/lib/report-charts";
import { tr, type LangCode } from "@/lib/preferences";

export type ReportScheme = "epc" | "ppa" | "spc" | "leasing";

export interface ReportProposalMeta {
  preparedBy: string;
  preparedFor: string;
  documentNumber: string;
  projectScheme: ReportScheme;
  keyConditions: string;
}

export interface AbbreviationRow {
  abbr: string;
  fullTerm: string;
  description: string;
}

export interface ComponentSpecRow {
  no: number;
  component: string;
  specification: string;
}

export interface EngineeringDetailRow {
  label: string;
  value: string;
}

const REPORT_META_KEY_PREFIX = "renewablex.reportMeta.";

const SENSITIVITY_DRIVER_NAMES: Record<string, { id: string; en: string }> = {
  capex: { id: "Total CAPEX", en: "Total CAPEX" },
  discount_rate: { id: "WACC / Diskonto", en: "Discount Rate (WACC)" },
  electricity_tariff: { id: "Tarif Listrik", en: "Electricity Tariff" },
  biomass_fuel_price: { id: "Harga Bahan Bakar Biomass", en: "Biomass Fuel Price" },
  diesel_fuel_price: { id: "Harga Bahan Bakar Diesel", en: "Diesel Fuel Price" },
  om_total: { id: "Biaya O&M Total", en: "Total O&M Cost" },
  pv_degradation_rate: { id: "Laju Degradasi PV", en: "PV Degradation Rate" },
  load_scale: { id: "Skala Beban", en: "Load Scale" },
  pv_capacity: { id: "Kapasitas PV", en: "PV Capacity" },
};

export function getSchemeLabel(scheme: ReportScheme, lang: LangCode): string {
  switch (scheme) {
    case "epc":
      return tr(lang, "EPC Turnkey (Client Ownership)", "EPC Turnkey (Kepemilikan Aset oleh Klien)", "EPC一括請負（顧客資産保有）");
    case "ppa":
      return tr(lang, "Corporate PPA / Captive Power", "Corporate PPA / Captive Power", "コーポレートPPA / 自家消費");
    case "spc":
      return tr(lang, "Dedicated Special Purpose Company (SPC)", "Dedicated Special Purpose Company (SPC)", "特別目的会社 (SPC) スキーム");
    case "leasing":
      return tr(lang, "Equipment Leasing / Rental", "Sewa Guna Usaha / Operating Lease", "設備リース・レンタルモデル");
  }
}

export function sanitizeReportText(text: string): string {
  return text.replace(/\s*\[REAL DATA\]\s*/gi, " ").replace(/\s{2,}/g, " ").trim();
}

export function getDefaultProposalMeta(
  project: HybridProjectConfig,
  lang: LangCode,
): ReportProposalMeta {
  return {
    preparedBy: tr(lang, "RenewableX Engineering & Project Development", "Tim Pengembangan Proyek & Engineering", "技術・事業開発チーム"),
    preparedFor: sanitizeReportText(project.project.project_name) || "Client Facility",
    documentNumber: `RX-DS-${project.id.slice(0, 6).toUpperCase()}`,
    projectScheme: "ppa",
    keyConditions: tr(
      lang,
      "Subject to site walkdown, 14 to 30 day actual load logging, structural verification, and utility interconnection approval.",
      "Memerlukan verifikasi survei tapak, pengukuran beban aktual 14 sampai 30 hari, audit struktur/lahan, dan persetujuan interkoneksi jaringan.",
      "現地調査、14～30日間の実負荷計測、構造・用地確認、および系統連系協議を前提とします。",
    ),
  };
}

export function loadProposalMeta(
  projectId: string,
  fallback: ReportProposalMeta,
): ReportProposalMeta {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(`${REPORT_META_KEY_PREFIX}${projectId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ReportProposalMeta>;
    return {
      preparedBy: typeof parsed.preparedBy === "string" && parsed.preparedBy.trim() ? parsed.preparedBy : fallback.preparedBy,
      preparedFor: typeof parsed.preparedFor === "string" && parsed.preparedFor.trim() ? parsed.preparedFor : fallback.preparedFor,
      documentNumber: typeof parsed.documentNumber === "string" && parsed.documentNumber.trim() ? parsed.documentNumber : fallback.documentNumber,
      projectScheme:
        parsed.projectScheme === "epc" ||
        parsed.projectScheme === "ppa" ||
        parsed.projectScheme === "spc" ||
        parsed.projectScheme === "leasing"
          ? parsed.projectScheme
          : fallback.projectScheme,
      keyConditions: typeof parsed.keyConditions === "string" ? parsed.keyConditions : fallback.keyConditions,
    };
  } catch {
    return fallback;
  }
}

export function loadStoredProposalMeta(projectId: string): ReportProposalMeta | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${REPORT_META_KEY_PREFIX}${projectId}`);
    if (!raw) return null;
    return JSON.parse(raw) as ReportProposalMeta;
  } catch {
    return null;
  }
}

export function saveProposalMeta(projectId: string, meta: ReportProposalMeta): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${REPORT_META_KEY_PREFIX}${projectId}`, JSON.stringify(meta));
  } catch {
    // Abaikan error penyimpanan browser
  }
}

export function buildAbbreviationsList(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  edition: ReportEdition,
  lang: LangCode,
  includeClientCapex = false,
): AbbreviationRow[] {
  const active = getActiveComponents(project);
  const list: AbbreviationRow[] = [
    {
      abbr: "AC / DC",
      fullTerm: tr(lang, "Alternating Current / Direct Current", "Arus Bolak-Balik / Arus Searah", "交流 / 直流"),
      description: tr(lang, "Electrical bus and conversion domains in the hybrid plant.", "Domain kelistrikan bus distribusi dan keluaran modul/baterai.", "システムの配電および発電側の電気方式。"),
    },
    {
      abbr: "EMS",
      fullTerm: "Energy Management System",
      description: tr(lang, "Supervisory logic governing dispatch priority and storage cycling.", "Logika pengendali prioritas pembangkitan dan pengisian baterai.", "電源と蓄電池の最適配分を行う制御システム。"),
    },
    {
      abbr: "kW / kWh / MWh",
      fullTerm: "Kilowatt / Kilowatt-hour / Megawatt-hour",
      description: tr(lang, "Units of instantaneous electrical power and cumulative energy.", "Satuan daya listrik sesaat (kW) dan volume energi (kWh, MWh).", "電力 (kW) および電力量 (kWh・MWh) の単位。"),
    },
  ];

  if (active.pvSimActive) {
    list.push({
      abbr: "PV / kWp",
      fullTerm: "Photovoltaic / Kilowatt-peak",
      description: tr(lang, "Solar PV array technology and rated DC peak capacity under STC.", "Pembangkit listrik tenaga surya dan kapasitas puncak DC terpasang.", "太陽光発電および標準試験条件下の定格直流出力。"),
    });
    list.push({
      abbr: "POA",
      fullTerm: "Plane of Array Irradiance",
      description: tr(lang, "Solar irradiance incident on the tilted PV module surface.", "Intensitas radiasi matahari yang jatuh pada bidang miring modul PV.", "傾斜面日射強度。"),
    });
  }

  if (active.bessSimActive) {
    list.push({
      abbr: "BESS",
      fullTerm: "Battery Energy Storage System",
      description: tr(lang, "Rechargeable battery system for peak shaving and solar shifting.", "Sistem penyimpanan energi baterai untuk pergeseran beban dan cadangan.", "ピークカット・余剰吸収用の蓄電システム。"),
    });
    list.push({
      abbr: "SOC / SOH",
      fullTerm: "State of Charge / State of Health",
      description: tr(lang, "Instantaneous battery charge percentage and remaining capacity health.", "Persentase sisa muatan baterai saat ini dan kesehatan kapasitas terhadap kondisi awal.", "蓄電池の充電率および劣化健全度。"),
    });
  }

  if (active.biomassSimActive) {
    list.push({
      abbr: "Biomass",
      fullTerm: tr(lang, "Biomass Power Generator", "Pembangkit Listrik Tenaga Biomassa", "バイオマス発電設備"),
      description: tr(lang, "Dispatchable thermal generator fueled by agricultural/wood residues.", "Pembangkit termal terbarukan berbasis bahan bakar residu biomassa.", "バイオマス燃料を用いた出力調整可能な発電設備。"),
    });
  }

  if (active.dieselSimActive) {
    list.push({
      abbr: "Genset",
      fullTerm: "Diesel Generator Set",
      description: tr(lang, "Backup synchronous generator operating during peak or deficit hours.", "Generator cadangan berbahan bakar solar saat beban puncak atau defisit.", "ピーク・不足時用のディーゼル発電機。"),
    });
  }

  if (active.grid) {
    list.push({
      abbr: "WBP / LWBP",
      fullTerm: "Waktu Beban Puncak / Luar Waktu Beban Puncak",
      description: tr(lang, "Indonesian PLN Time-of-Use tariff windows (peak 18:00-22:00 vs off-peak).", "Zona tarif PLN beban puncak (18:00-22:00) dan luar beban puncak.", "時間帯別電気料金区分（ピーク時間帯・オフピーク時間帯）。"),
    });
  }

  if (result.electrical_summary) {
    list.push({
      abbr: "SLD / IEC",
      fullTerm: "Single Line Diagram / International Electrotechnical Commission",
      description: tr(lang, "Electrical distribution architecture and international sizing standard.", "Diagram satu garis jaringan listrik dan standar ukuran peralatan IEC.", "単線結線図および国際電気標準会議規格。"),
    });
  }

  list.push({
    abbr: "CO2e",
    fullTerm: "Carbon Dioxide Equivalent",
    description: tr(lang, "Standard greenhouse gas emission metric based on regional grid factors.", "Satuan emisi gas rumah kaca mengacu pada faktor emisi jaringan regional.", "二酸化炭素換算の温室効果ガス排出指標。"),
  });

  if (edition === "client") {
    if (includeClientCapex) {
      list.push({
        abbr: "CAPEX",
        fullTerm: "Capital Expenditure",
        description: tr(lang, "Indicative upfront equipment and installation investment estimate.", "Estimasi indikatif belanja modal pengadaan dan konstruksi sistem.", "設備調達・工事費の概算初期投資額。"),
      });
    }
    return list;
  }

  // Istilah finansial investasi khusus Edisi Internal Manajemen
  list.push(
    {
      abbr: "CAPEX / OPEX",
      fullTerm: "Capital Expenditure / Operational Expenditure",
      description: tr(lang, "Upfront investment cost and annual operations, maintenance, and fuel cost.", "Belanja modal awal pembangunan dan biaya operasional serta pemeliharaan tahunan.", "初期投資額および年間運転維持・燃料費。"),
    },
    {
      abbr: "LCOE",
      fullTerm: "Levelized Cost of Energy",
      description: tr(lang, "Discounted lifetime cost per kWh of electricity delivered.", "Biaya pembangkitan listrik rata-rata terdiskonto per kWh sepanjang umur proyek.", "生涯発電単価。"),
    },
    {
      abbr: "NPV / IRR",
      fullTerm: "Net Present Value / Internal Rate of Return",
      description: tr(lang, "Discounted net project value and annualized rate of return.", "Nilai kini bersih arus kas terdiskonto dan tingkat pengembalian investasi tahunan.", "正味現在価値および内部収益率。"),
    },
    {
      abbr: "WACC",
      fullTerm: "Weighted Average Cost of Capital",
      description: tr(lang, "Blended discount rate reflecting debt and equity capital cost.", "Tingkat diskonto tertimbang yang mencerminkan biaya utang dan ekuitas.", "加重平均資本コスト。"),
    },
    {
      abbr: "DSCR / NPC",
      fullTerm: "Debt Service Coverage Ratio / Net Present Cost",
      description: tr(lang, "Cash flow coverage against debt service and total discounted lifetime cost.", "Rasio kecukupan arus kas untuk membayar cicilan utang serta total biaya kini bersih.", "元利金返済カバー率および正味現在費用。"),
    },
  );

  return list;
}

export function buildMainComponentsSpec(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  lang: LangCode,
): ComponentSpecRow[] {
  const active = getActiveComponents(project);
  const rows: ComponentSpecRow[] = [];
  let idx = 1;

  if (active.pvSimActive) {
    rows.push({
      no: idx++,
      component: "Solar PV Array & Inverter",
      specification: `${formatNumber(project.components.pv.capacity_kwp, lang, 0)} kWp DC / ${formatNumber(project.components.pv.inverter_ac_kw, lang, 0)} kW AC (${project.components.pv.tracking_mode}, tilt ${project.components.pv.tilt_degrees} deg, degradasi ${formatPercent(project.components.pv.annual_degradation_fraction, lang, 2)}/thn)`,
    });
  }

  if (active.bessSimActive) {
    rows.push({
      no: idx++,
      component: "Battery Energy Storage (BESS)",
      specification: `${formatNumber(project.components.bess.nominal_capacity_kwh, lang, 0)} kWh (${formatNumber(project.components.bess.max_charge_kw, lang, 0)}/${formatNumber(project.components.bess.max_discharge_kw, lang, 0)} kW chg/dis, SOC ${Math.round(project.components.bess.soc_min_fraction * 100)}%-${Math.round(project.components.bess.soc_max_fraction * 100)}%)`,
    });
  }

  if (active.biomassSimActive) {
    rows.push({
      no: idx++,
      component: "Biomass Power Plant",
      specification: `${formatNumber(project.components.biomass.rated_capacity_kw, lang, 0)} kW (${project.components.biomass.fuel_preset}, ${result.biomass_summary?.fuel_name ?? "Biomass"})`,
    });
  }

  if (active.dieselSimActive && project.components.diesel) {
    rows.push({
      no: idx++,
      component: "Diesel Generator Set",
      specification: `${formatNumber(project.components.diesel.rated_capacity_kw, lang, 0)} kW (model ${project.components.diesel.fuel_curve_model})`,
    });
  }

  rows.push({
    no: idx++,
    component: tr(lang, "Utility Grid & Export Policy", "Interkoneksi Grid & Kebijakan Ekspor", "系統連系・逆潮流制御"),
    specification: active.grid
      ? `${tr(lang, "Connected", "Terhubung", "連系")} (Import: ${active.gridImport ? "On" : "Off"}, Export: ${active.gridExport ? "Allowed" : "Zero-Export"})`
      : tr(lang, "Off-Grid Isolated Microgrid", "Mikrogrid Off-Grid Terisolasi", "独立マイクログリッド"),
  });

  rows.push({
    no: idx++,
    component: "Supervisory EMS",
    specification: `${project.simulation.dispatch_strategy} (${project.simulation.project_lifetime_years} ${tr(lang, "yrs", "thn", "年")}, ${project.simulation.topology_mode === "sld_detail" ? "SLD Detail" : "Simple Topology"})`,
  });

  return rows;
}

export function buildEngineeringDetailsRows(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  lang: LangCode,
): EngineeringDetailRow[] {
  const active = getActiveComponents(project);
  const servedPct =
    result.summary.total_load_kwh > 0
      ? result.summary.served_load_kwh / result.summary.total_load_kwh
      : 1;

  const rows: EngineeringDetailRow[] = [
    {
      label: tr(lang, "Annual Facility Load", "Total Beban Listrik Tahunan", "年間負荷電力量"),
      value: `${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh/thn`,
    },
    {
      label: tr(lang, "Served Load & Reliability", "Beban Terpenuhi & Keandalan", "供給済負荷・信頼度"),
      value: `${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh/thn (${formatPercent(servedPct, lang, 2)})`,
    },
    {
      label: tr(lang, "Renewable Energy Share", "Porsi Energi Terbarukan", "再エネ比率"),
      value: formatPercent(result.summary.renewable_fraction, lang, 1),
    },
  ];

  if (active.pvSimActive && result.summary.pv_generation_kwh > 0) {
    rows.push(
      {
        label: tr(lang, "PV Annual Net AC Yield", "Produksi PV AC Bersih Tahunan", "PV年間正味AC発電量"),
        value: `${formatNumber(result.summary.pv_generation_kwh / 1000, lang, 1)} MWh/thn`,
      },
      {
        label: tr(lang, "PV Specific Yield & Capacity Factor", "Specific Yield & Capacity Factor PV", "PV比発電量・設備利用率"),
        value: `${formatNumber(result.summary.pv_specific_yield_kwh_per_kwp, lang, 0)} kWh/kWp (${formatPercent(result.summary.pv_capacity_factor, lang, 1)})`,
      },
    );
  }

  if (active.bessSimActive && result.bess_summary) {
    rows.push({
      label: tr(lang, "BESS Throughput & Equivalent Cycles", "Energi Discharge BESS & Siklus Ekuivalen", "BESS放電量・等価サイクル数"),
      value: `${formatNumber(result.bess_summary.total_discharge_kwh / 1000, lang, 1)} MWh/thn (${formatNumber(result.bess_summary.equivalent_full_cycles, lang, 0)} EFC/thn)`,
    });
  }

  if (active.biomassSimActive && result.biomass_summary) {
    rows.push({
      label: tr(lang, "Biomass Operation & Fuel", "Operasi Biomass & Kebutuhan Bahan Bakar", "バイオマス稼働・燃料消費"),
      value: `${formatNumber(result.biomass_summary.total_generation_kwh / 1000, lang, 1)} MWh/thn | ${formatNumber(result.biomass_summary.total_operating_hours, lang, 0)} jam | ${formatNumber(result.biomass_summary.total_fuel_tons, lang, 0)} ton`,
    });
  }

  if (active.dieselSimActive && result.diesel_summary) {
    rows.push({
      label: tr(lang, "Diesel Backup Operation & Fuel", "Operasi Diesel & Konsumsi Solar", "ディーゼル稼働・燃料消費"),
      value: `${formatNumber(result.diesel_summary.total_generation_kwh / 1000, lang, 1)} MWh/thn | ${formatNumber(result.diesel_summary.total_operating_hours, lang, 0)} jam | ${formatNumber(result.diesel_summary.total_fuel_liters, lang, 0)} L`,
    });
  }

  rows.push({
    label: tr(lang, "Curtailment & Unmet Load", "Curtailment & Beban Tak Terpenuhi", "出力抑制・未供給負荷"),
    value: `${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh / ${formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} MWh`,
  });

  return rows;
}

export function buildClientExecutiveNarrative(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  meta: ReportProposalMeta,
  includeClientCapex: boolean,
  lang: LangCode,
): {
  projectAndValue: string;
  tariffAndEconomics: string;
  schemeAndConditions: string;
} {
  const active = getActiveComponents(project);
  const parts: string[] = [];
  if (active.pvSimActive) parts.push(`Solar PV ${formatNumber(project.components.pv.capacity_kwp, lang, 0)} kWp`);
  if (active.bessSimActive) parts.push(`BESS ${formatNumber(project.components.bess.nominal_capacity_kwh, lang, 0)} kWh`);
  if (active.biomassSimActive) parts.push(`Biomass ${formatNumber(project.components.biomass.rated_capacity_kw, lang, 0)} kW`);
  if (active.dieselSimActive && project.components.diesel) parts.push(`Diesel ${formatNumber(project.components.diesel.rated_capacity_kw, lang, 0)} kW`);
  const systemText = parts.join(" + ") || tr(lang, "Hybrid Power System", "Sistem Energi Terintegrasi", "ハイブリッド電源システム");

  const cleanMwh = (result.summary.pv_generation_kwh + result.summary.biomass_generation_kwh) / 1000;
  const renPct = formatPercent(result.summary.renewable_fraction, lang, 1);
  const co2Tons = result.emissions_summary
    ? formatNumber(result.emissions_summary.avoided_emissions_tons_co2e, lang, 0)
    : "-";

  const projectAndValue = tr(
    lang,
    `${meta.preparedBy} proposes an integrated ${systemText} solution for ${meta.preparedFor} (${project.project.project_name}). Based on Year 1 hourly simulation, the system supplies ${formatNumber(cleanMwh, lang, 1)} MWh/year of clean electricity, achieves a ${renPct} renewable energy share, and avoids approximately ${co2Tons} tCO2e/year of emissions.`,
    `${meta.preparedBy} mengusulkan pengembangan sistem energi bersih terintegrasi (${systemText}) untuk mendukung operasional ${meta.preparedFor}. Berdasarkan simulasi per jam Tahun 1, sistem ini memasok ${formatNumber(cleanMwh, lang, 1)} MWh/tahun energi bersih dengan porsi energi terbarukan ${renPct}, sekaligus menurunkan emisi sekitar ${co2Tons} ton CO2e per tahun.`,
    `${meta.preparedBy}は、${meta.preparedFor}向けに${systemText}の統合型再エネシステムを提案します。1年目の時間別シミュレーションにより、年間${formatNumber(cleanMwh, lang, 1)} MWhのクリーン電力を供給し、再エネ比率${renPct}、年間約${co2Tons} t-CO2eの排出削減を達成します。`,
  );

  const curr = result.finance_summary?.currency_code ?? project.project.currency_code;
  const tb = result.tariff_breakdown;
  const capexClause =
    includeClientCapex && result.finance_summary
      ? tr(
          lang,
          ` The indicative upfront equipment and installation CAPEX estimate is ${formatCompactCurrency(result.finance_summary.gross_capex, curr, lang)}.`,
          ` Estimasi indikatif total belanja modal (CAPEX) sistem berada pada kisaran ${formatCompactCurrency(result.finance_summary.gross_capex, curr, lang)}.`,
          ` 設備・工事の概算初期投資額（CAPEX）は${formatCompactCurrency(result.finance_summary.gross_capex, curr, lang)}と見込まれます。`,
        )
      : "";

  const tariffAndEconomics = tb
    ? tr(
        lang,
        `Under the current PLN Time-of-Use tariff benchmark, annual electricity costs are projected to decrease from ${formatCompactCurrency(tb.baseline_total_cost_idr, curr, lang)} to ${formatCompactCurrency(tb.hybrid_total_cost_idr, curr, lang)}, delivering indicative annual savings of ${formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)} and reducing peak WBP grid imports by ${formatNumber(tb.wbp_import_reduction_pct, lang, 1)}%.${capexClause}`,
        `Mengacu pada simulasi tarif PLN WBP/LWBP saat ini, biaya listrik tahunan fasilitas diproyeksikan turun dari ${formatCompactCurrency(tb.baseline_total_cost_idr, curr, lang)} menjadi ${formatCompactCurrency(tb.hybrid_total_cost_idr, curr, lang)}, menghasilkan indikasi penghematan sekitar ${formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)} per tahun serta memangkas impor listrik beban puncak (WBP) sebesar ${formatNumber(tb.wbp_import_reduction_pct, lang, 1)}%.${capexClause}`,
        `現行のPLN時間帯別料金を基準とした試算では、年間電気料金が${formatCompactCurrency(tb.baseline_total_cost_idr, curr, lang)}から${formatCompactCurrency(tb.hybrid_total_cost_idr, curr, lang)}へ低減し、年間約${formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)}の削減効果およびピーク買電${formatNumber(tb.wbp_import_reduction_pct, lang, 1)}%削減が見込まれます。${capexClause}`,
      )
    : tr(
        lang,
        `Evaluated against a baseline electricity tariff of ${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh, the hybrid architecture reduces reliance on conventional grid power while stabilizing long-term energy supply.${capexClause}`,
        `Dengan acuan tarif listrik eksisting sebesar ${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh, arsitektur hybrid ini menurunkan ketergantungan pada pasokan grid konvensional dan menjaga keandalan pasokan daya jangka panjang.${capexClause}`,
        `基準電気料金${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWhに対し、系統依存度を低減しながら長期的な電力供給安定性を確保します。${capexClause}`,
      );

  const schemeLabel = getSchemeLabel(meta.projectScheme, lang);
  const schemeAndConditions = tr(
    lang,
    `Proposed collaboration scheme: ${schemeLabel} across a ${project.simulation.project_lifetime_years}-year evaluation horizon. Key prerequisites: ${meta.keyConditions}`,
    `Skema kerja sama yang diusulkan adalah ${schemeLabel} dengan horison evaluasi ${project.simulation.project_lifetime_years} tahun. Prasyarat utama menuju tahap berikutnya: ${meta.keyConditions}`,
    `提案事業スキーム: ${schemeLabel}（評価期間 ${project.simulation.project_lifetime_years}年）。主な前提条件: ${meta.keyConditions}`,
  );

  return {
    projectAndValue,
    tariffAndEconomics,
    schemeAndConditions,
  };
}

export function buildInternalExecutiveNarrative(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  meta: ReportProposalMeta,
  sensitivityResult: HybridSensitivityResponse | null,
  lang: LangCode,
): {
  projectOpportunity: string;
  investmentAndReturn: string;
  sensitivityHighlight: string;
  schemeAndConditions: string;
  sensitivitySummaryRows: Array<{ driver: string; downside: string; base: string; upside: string }>;
} {
  const active = getActiveComponents(project);
  const fin = result.finance_summary;
  const pf = result.project_finance_summary;
  const curr = fin?.currency_code ?? project.project.currency_code;

  const parts: string[] = [];
  if (active.pvSimActive) parts.push(`PV ${formatNumber(project.components.pv.capacity_kwp, lang, 0)} kWp`);
  if (active.bessSimActive) parts.push(`BESS ${formatNumber(project.components.bess.nominal_capacity_kwh, lang, 0)} kWh`);
  if (active.biomassSimActive) parts.push(`Biomass ${formatNumber(project.components.biomass.rated_capacity_kw, lang, 0)} kW`);
  if (active.dieselSimActive && project.components.diesel) parts.push(`Diesel ${formatNumber(project.components.diesel.rated_capacity_kw, lang, 0)} kW`);
  const systemText = parts.join(" + ") || "Grid-tied Hybrid";

  const projectOpportunity = tr(
    lang,
    `${meta.preparedBy} evaluated a ${systemText} configuration for ${meta.preparedFor} (${sanitizeReportText(project.project.project_name)}). Year 1 simulation covers ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh of ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh demand at ${formatPercent(result.summary.renewable_fraction, lang, 1)} renewable share.`,
    `Tim mengevaluasi arsitektur ${systemText} untuk proyek ${sanitizeReportText(project.project.project_name)} (${meta.preparedFor}). Simulasi Tahun 1 melayani ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh dari total beban ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh dengan porsi terbarukan ${formatPercent(result.summary.renewable_fraction, lang, 1)}.`,
    `${meta.preparedFor}（${sanitizeReportText(project.project.project_name)}）向けに${systemText}構成を評価しました。1年目は総需要 ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh のうち ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh を供給し、再エネ比率は ${formatPercent(result.summary.renewable_fraction, lang, 1)} です。`,
  );

  let investmentAndReturn = tr(lang, "Financial metrics are unavailable.", "Ringkasan metrik finansial belum tersedia.", "財務指標が利用できません。");
  if (fin) {
    const irrText = fin.irr !== null ? formatPercent(fin.irr, lang, 2) : tr(lang, "N/A", "Tidak tersedia", "該当なし");
    const pbText = fin.simple_payback_years !== null ? `${formatNumber(fin.simple_payback_years, lang, 1)} thn` : "-";
    const pfClause = pf
      ? tr(
          lang,
          ` Under Project Finance mode, Equity IRR is ${pf.equity_irr !== null ? formatPercent(pf.equity_irr, lang, 2) : "-"} with Min DSCR ${pf.min_dscr !== null ? formatNumber(pf.min_dscr, lang, 2) : "-"}x.`,
          ` Pada mode Project Finance, Equity IRR tercatat ${pf.equity_irr !== null ? formatPercent(pf.equity_irr, lang, 2) : "-"} dengan Min DSCR ${pf.min_dscr !== null ? formatNumber(pf.min_dscr, lang, 2) : "-"}x.`,
          ` プロジェクトファイナンス設定では、エクイティIRR ${pf.equity_irr !== null ? formatPercent(pf.equity_irr, lang, 2) : "-"}、最小DSCR ${pf.min_dscr !== null ? formatNumber(pf.min_dscr, lang, 2) : "-"}x となります。`,
        )
      : "";

    investmentAndReturn = tr(
      lang,
      `Gross CAPEX is ${formatCompactCurrency(fin.gross_capex, curr, lang)} (Net CAPEX ${formatCompactCurrency(fin.net_capex, curr, lang)}). At ${formatPercent(fin.discount_rate, lang, 1)} WACC, the project yields Project IRR ${irrText}, NPV ${formatCompactCurrency(fin.npv, curr, lang)}, LCOE ${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh, and simple payback ${pbText} (${fin.viability_status.toUpperCase()}).${pfClause}`,
      `Kebutuhan CAPEX bruto tercatat ${formatCompactCurrency(fin.gross_capex, curr, lang)} (CAPEX netto ${formatCompactCurrency(fin.net_capex, curr, lang)}). Dengan WACC ${formatPercent(fin.discount_rate, lang, 1)}, proyek menghasilkan Project IRR ${irrText}, NPV ${formatCompactCurrency(fin.npv, curr, lang)}, LCOE ${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh, dan simple payback ${pbText} (status: ${fin.viability_status.toUpperCase()}).${pfClause}`,
      `総CAPEXは${formatCompactCurrency(fin.gross_capex, curr, lang)}（正味${formatCompactCurrency(fin.net_capex, curr, lang)}）です。WACC ${formatPercent(fin.discount_rate, lang, 1)}において、プロジェクトIRR ${irrText}、NPV ${formatCompactCurrency(fin.npv, curr, lang)}、LCOE ${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh、単純回収期間 ${pbText}（判定: ${fin.viability_status.toUpperCase()}）となります。${pfClause}`,
    );
  }

  const sensitivitySummaryRows: Array<{ driver: string; downside: string; base: string; upside: string }> = [];
  if (sensitivityResult && sensitivityResult.variables.length > 0) {
    const activeVars = sensitivityResult.variables.filter((v) => !v.skipped && v.cases.length > 0).slice(0, 4);
    for (const v of activeVars) {
      const sortedByNpv = [...v.cases].sort((a, b) => a.npv - b.npv);
      const down = sortedByNpv[0];
      const up = sortedByNpv[sortedByNpv.length - 1];
      const dName = SENSITIVITY_DRIVER_NAMES[v.variable];
      sensitivitySummaryRows.push({
        driver: dName ? (lang === "en" ? dName.en : dName.id) : v.variable,
        downside: `${formatCompactCurrency(down.npv, curr, lang)} (${down.irr !== null ? formatPercent(down.irr, lang, 1) : "-"})`,
        base: `${formatCompactCurrency(sensitivityResult.base.npv, curr, lang)} (${sensitivityResult.base.irr !== null ? formatPercent(sensitivityResult.base.irr, lang, 1) : "-"})`,
        upside: `${formatCompactCurrency(up.npv, curr, lang)} (${up.irr !== null ? formatPercent(up.irr, lang, 1) : "-"})`,
      });
    }
  }

  const sensitivityHighlight =
    sensitivitySummaryRows.length > 0
      ? tr(
          lang,
          `Sensitivity runs across ${sensitivitySummaryRows.length} key drivers show how NPV and Project IRR respond to downside and upside parameter shifts (see table below).`,
          `Analisis sensitivitas pada ${sensitivitySummaryRows.length} variabel utama menunjukkan rentang perubahan NPV dan Project IRR antara skenario downside dan upside (lihat ringkasan tabel di bawah).`,
          `${sensitivitySummaryRows.length}つの主要変動要因に対する感度分析により、NPVおよびIRRの上下変動幅を確認できます。`,
        )
      : tr(
          lang,
          "No sensitivity sweep has been executed yet. Run Sensitivity Analysis in the Results workspace before Investment Committee review.",
          "Analisis sensitivitas belum dijalankan pada sesi ini. Disarankan menjalankan uji sensitivitas di halaman Hasil sebelum rapat komite investasi.",
          "感度分析がまだ実行されていません。投資委員会提出前に感度分析の実行を推奨します。",
        );

  const schemeLabel = getSchemeLabel(meta.projectScheme, lang);
  const schemeAndConditions = tr(
    lang,
    `Target commercial structure: ${schemeLabel} (${project.simulation.project_lifetime_years}-year horizon). Critical execution prerequisites: ${meta.keyConditions}`,
    `Struktur komersial target: ${schemeLabel} (horison ${project.simulation.project_lifetime_years} tahun). Prasyarat eksekusi dan validasi teknis: ${meta.keyConditions}`,
    `想定事業スキーム: ${schemeLabel}（評価期間 ${project.simulation.project_lifetime_years}年）。事業推進の前提条件: ${meta.keyConditions}`,
  );

  return {
    projectOpportunity,
    investmentAndReturn,
    sensitivityHighlight,
    schemeAndConditions,
    sensitivitySummaryRows,
  };
}

export function buildExistingVsProposedNarrative(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  lang: LangCode,
): {
  existingSystem: string;
  proposedSystem: string;
  energyContribution: string;
} {
  const active = getActiveComponents(project);
  const loadMwh = result.summary.total_load_kwh / 1000;
  const gridMwh = result.monthly.reduce((acc, m) => acc + m.grid_import_kwh, 0) / 1000;
  const pvMwh = result.summary.pv_generation_kwh / 1000;
  const bioMwh = result.summary.biomass_generation_kwh / 1000;
  const dslMwh = (result.summary.diesel_generation_kwh ?? 0) / 1000;

  const existingSystem = active.grid
    ? tr(
        lang,
        `Under the baseline (existing) condition, 100% of facility electrical demand (${formatNumber(loadMwh, lang, 1)} MWh/year) is supplied by the utility grid, exposing the facility to peak WBP tariff charges and grid carbon intensity.`,
        `Pada kondisi eksisting (baseline), seluruh kebutuhan listrik fasilitas sebesar ${formatNumber(loadMwh, lang, 1)} MWh/tahun dipasok sepenuhnya dari jaringan PLN/eksisting, sehingga menanggung penuh beban tarif puncak (WBP) serta intensitas emisi grid.`,
        `現状（ベースライン）では、施設電力需要（年間 ${formatNumber(loadMwh, lang, 1)} MWh）の100%を系統電力に依存しており、ピーク時間帯料金および系統CO2排出係数の影響を受けます。`,
      )
    : tr(
        lang,
        `Under the baseline off-grid condition, facility demand (${formatNumber(loadMwh, lang, 1)} MWh/year) relies on conventional thermal/diesel supply with high fuel exposure.`,
        `Pada kondisi eksisting off-grid, kebutuhan beban fasilitas (${formatNumber(loadMwh, lang, 1)} MWh/tahun) bergantung pada pembangkit konvensional dengan risiko biaya bahan bakar yang fluktuatif.`,
        `独立系統の現状では、施設需要（年間 ${formatNumber(loadMwh, lang, 1)} MWh）を従来型発電機に依存しており、燃料コスト変動リスクを負います。`,
      );

  const sourceList: string[] = [];
  if (active.pvSimActive) sourceList.push("Solar PV");
  if (active.bessSimActive) sourceList.push("BESS");
  if (active.biomassSimActive) sourceList.push("Biomass");
  if (active.dieselSimActive) sourceList.push("Diesel");

  const proposedSystem = tr(
    lang,
    `The proposed system integrates ${sourceList.join(", ") || "distributed generation"} under a ${project.simulation.dispatch_strategy} dispatch strategy to prioritize clean on-site generation and peak shaving before drawing grid or backup power.`,
    `Sistem usulan mengintegrasikan ${sourceList.join(", ") || "pembangkit terdistribusi"} dengan strategi kendali ${project.simulation.dispatch_strategy} untuk memprioritaskan energi bersih lokal serta pemangkasan beban puncak sebelum mengambil daya dari grid atau cadangan.`,
    `提案システムでは、${sourceList.join("・") || "分散型電源"}を「${project.simulation.dispatch_strategy}」制御で統合運用し、自家消費およびピークシフトを最優先します。`,
  );

  const contribParts: string[] = [];
  if (pvMwh > 0) contribParts.push(`Solar PV ${formatNumber(pvMwh, lang, 1)} MWh`);
  if (bioMwh > 0) contribParts.push(`Biomass ${formatNumber(bioMwh, lang, 1)} MWh`);
  if (dslMwh > 0) contribParts.push(`Diesel ${formatNumber(dslMwh, lang, 1)} MWh`);
  if (gridMwh > 0) contribParts.push(`Grid Import ${formatNumber(gridMwh, lang, 1)} MWh`);

  const energyContribution = tr(
    lang,
    `Annual energy contribution breakdown (Year 1): ${contribParts.join(", ") || "-"}, achieving a ${formatPercent(result.summary.renewable_fraction, lang, 1)} renewable fraction.`,
    `Kontribusi energi tahunan (Tahun 1): ${contribParts.join(", ") || "-"}, sehingga porsi energi terbarukan mencapai ${formatPercent(result.summary.renewable_fraction, lang, 1)}.`,
    `1年目の電源別供給内訳: ${contribParts.join("、") || "-"}（再エネ比率 ${formatPercent(result.summary.renewable_fraction, lang, 1)}）。`,
  );

  return {
    existingSystem,
    proposedSystem,
    energyContribution,
  };
}

export function buildCommercialRoadmapSteps(lang: LangCode): string[] {
  return [
    tr(lang, "1. Initial Desktop Study & Alignment", "1. Initial Desktop Study & Kesepahaman Awal", "1. 初期デスクトップスタディ合意"),
    tr(lang, "2. MOU & Site Walkdown / Load Logging", "2. MOU, Survei Tapak & Pengukuran Beban", "2. MOU締結・現地調査・実負荷計測"),
    tr(lang, "3. Detailed Engineering & Grid Study", "3. Studi Kelayakan Rinci & Interkoneksi", "3. 詳細設計・系統連系協議"),
    tr(lang, "4. Commercial Structure & Tariff Finalization", "4. Finalisasi Skema Komersial & Tarif", "4. 商業条件・料金スキーム確定"),
    tr(lang, "5. Final Investment Decision & Execution", "5. Keputusan Investasi Final & Konstruksi", "5. 最終投資決定・建設着工"),
  ];
}

export function buildClientConclusion(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  meta: ReportProposalMeta,
  lang: LangCode,
): string[] {
  const renPct = formatPercent(result.summary.renewable_fraction, lang, 1);
  const servedPct =
    result.summary.total_load_kwh > 0
      ? formatPercent(result.summary.served_load_kwh / result.summary.total_load_kwh, lang, 1)
      : "100%";
  const co2Tons = result.emissions_summary
    ? formatNumber(result.emissions_summary.avoided_emissions_tons_co2e, lang, 0)
    : "-";

  return [
    tr(
      lang,
      `The proposed hybrid energy configuration for ${meta.preparedFor} demonstrates strong technical alignment with facility demand, achieving ${servedPct} supply reliability and a ${renPct} renewable energy share.`,
      `Konfigurasi sistem energi hybrid yang diusulkan untuk ${meta.preparedFor} menunjukkan kesesuaian teknis yang kuat dengan profil beban fasilitas, mencapai keandalan pasokan ${servedPct} dan porsi energi terbarukan ${renPct}.`,
      `${meta.preparedFor}向けのハイブリッド構成は施設負荷に高く適合し、供給信頼度${servedPct}・再エネ比率${renPct}を実現します。`,
    ),
    tr(
      lang,
      `Beyond direct electricity cost reduction, the project delivers measurable decarbonization benefits of approximately ${co2Tons} tCO2e/year, strengthening ESG positioning for facility operations and tenants.`,
      `Selain memberikan potensi efisiensi biaya listrik, proyek ini menghadirkan kontribusi dekarbonisasi terukur sekitar ${co2Tons} ton CO2e/tahun yang memperkuat pencapaian target ESG operasional fasilitas.`,
      `電気料金の削減に加え、年間約${co2Tons} t-CO2eの脱炭素効果により、施設全体のESG評価向上に貢献します。`,
    ),
    tr(
      lang,
      `As an Initial Desktop Study, the recommended next milestone is signing a non-binding MOU or data-sharing agreement to conduct on-site engineering verification and finalize the ${getSchemeLabel(meta.projectScheme, lang)} commercial offer.`,
      `Sebagai hasil Initial Desktop Study, langkah selanjutnya yang direkomendasikan adalah penjadwalan survei lapangan dan pengukuran beban aktual guna memvalidasi asumsi awal serta memfinalisasi penawaran komersial dengan skema ${getSchemeLabel(meta.projectScheme, lang)}.`,
      `本初期調査を踏まえ、現地確認および実負荷計測に向けた覚書・データ共有を進め、${getSchemeLabel(meta.projectScheme, lang)}による最終商業提案の策定へ移行することを推奨します。`,
    ),
  ];
}

export function buildInternalConclusion(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  meta: ReportProposalMeta,
  lang: LangCode,
): string[] {
  const fin = result.finance_summary;
  const curr = fin?.currency_code ?? project.project.currency_code;
  const viabilityText = fin ? fin.viability_status.toUpperCase() : "BELUM TERUKUR";
  const irrText = fin && fin.irr !== null ? formatPercent(fin.irr, lang, 2) : "-";
  const npvText = fin ? formatCompactCurrency(fin.npv, curr, lang) : "-";

  return [
    tr(
      lang,
      `Preliminary assessment classifies ${sanitizeReportText(project.project.project_name)} as ${viabilityText}, delivering Project IRR ${irrText} and NPV ${npvText} over ${project.simulation.project_lifetime_years} years under ${getSchemeLabel(meta.projectScheme, lang)}.`,
      `Berdasarkan evaluasi awal, proyek ${sanitizeReportText(project.project.project_name)} berstatus ${viabilityText} dengan Project IRR ${irrText} dan NPV ${npvText} selama ${project.simulation.project_lifetime_years} tahun pada skema ${getSchemeLabel(meta.projectScheme, lang)}.`,
      `初期評価において${sanitizeReportText(project.project.project_name)}は判定「${viabilityText}」となり、${project.simulation.project_lifetime_years}年間でプロジェクトIRR ${irrText}、NPV ${npvText}を達成しています。`,
    ),
    tr(
      lang,
      `Technical power balance closed cleanly (max hourly error ${result.summary.max_balance_error_kw.toExponential(2)} kW) with ${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh curtailment and ${result.warnings.length} simulation warning(s) noted for engineering follow-up.`,
      `Neraca daya teknis tertutup dengan selisih maks ${result.summary.max_balance_error_kw.toExponential(2)} kW, curtailment ${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh/tahun, serta ${result.warnings.length} catatan peringatan simulasi yang perlu ditindaklanjuti tim teknis.`,
      `電力収支誤差は最大 ${result.summary.max_balance_error_kw.toExponential(2)} kW、出力抑制は年間 ${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh、技術警告は ${result.warnings.length} 件です。`,
    ),
    tr(
      lang,
      `Prior to Investment Committee approval, internal teams must validate actual load profiles, lock EPC/fuel quotes, confirm utility interconnection rules, and stress-test tariff/CAPEX sensitivities (${meta.keyConditions}).`,
      `Sebelum pengajuan ke Komite Investasi, tim internal wajib memvalidasi profil beban aktual, mengunci penawaran vendor EPC/bahan bakar, memastikan aturan interkoneksi, serta meninjau ulang prasyarat berikut: ${meta.keyConditions}`,
      `投資委員会の最終承認前に、実負荷プロファイル検証、EPC・燃料見積確定、系統連系条件確認、および前提条件（${meta.keyConditions}）の精査が必要です。`,
    ),
  ];
}
