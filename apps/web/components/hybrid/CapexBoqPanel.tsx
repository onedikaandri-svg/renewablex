"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FormattedMoneyField, NumberField } from "@/components/hybrid/NumberField";
import { getBoqTemplateUrl, parseBoqFile, parseBoqText, previewHybridCapex } from "@/lib/hybrid-api";
import {
  computeActiveCapexBreakdown,
  getActiveSystemComponents,
  getEffectiveCapexWarnings,
  hasActiveGeneratingComponent,
  hasNegativeCapexInput,
} from "@/lib/economics-helpers";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type {
  BoqAuditWarning,
  BoqCurrency,
  BoqLineItem,
  BoqPackage,
  CapexCategory,
  CapexInputMode,
  CapexPreviewResponse,
  ComponentCapexBreakdown,
  HybridProjectConfig,
} from "@/lib/hybrid-types";
import { tr, type LangCode } from "@/lib/preferences";

const DEFAULT_COMPONENT_BREAKDOWN: ComponentCapexBreakdown = {
  module_idr_per_kwp: 4_200_000,
  inverter_idr_per_kwp: 1_500_000,
  mounting_idr_per_kwp: 1_200_000,
  bos_install_idr_per_kwp: 2_100_000,
  other_fixed_idr: 0,
  battery_pack_idr_per_kwh: 2_500_000,
  pcs_idr_per_kw: 1_200_000,
  ems_bms_fixed_idr: 0,
  install_civil_fixed_idr: 0,
  boiler_gasifier_idr_per_kwe: 10_000_000,
  turbine_gen_idr_per_kwe: 6_000_000,
  fuel_handling_fixed_idr: 0,
  civil_mechanical_fixed_idr: 0,
  electrical_interconnection_fixed_idr: 0,
  genset_idr_per_kwe: 3_500_000,
  fuel_system_fixed_idr: 0,
  install_sync_fixed_idr: 0,
  electrical_bos_fixed_idr: 0,
  ems_scada_fixed_idr: 0,
  civil_work_fixed_idr: 0,
  indirect_epc_fixed_idr: 0,
};

const CAPEX_CATEGORY_OPTIONS: Array<{ value: CapexCategory; labelId: string; labelEn: string }> = [
  { value: "pv", labelId: "PV (Modul, Inverter, Mounting)", labelEn: "PV (Module, Inverter, Mounting)" },
  { value: "bess", labelId: "BESS (Baterai & PCS)", labelEn: "BESS (Battery & PCS)" },
  { value: "biomass", labelId: "Biomass (Boiler & Turbin)", labelEn: "Biomass (Boiler & Turbine)" },
  { value: "diesel", labelId: "Diesel / Genset", labelEn: "Diesel / Genset" },
  { value: "electrical_bos", labelId: "Electrical BOS (MV/Trafo/LV)", labelEn: "Electrical BOS (MV/Trafo/LV)" },
  { value: "ems_scada", labelId: "EMS / SCADA / Weather", labelEn: "EMS / SCADA / Weather" },
  { value: "civil_work", labelId: "Pekerjaan Sipil", labelEn: "Civil Work" },
  { value: "indirect_epc", labelId: "Indirect EPC (Manajemen & SLO)", labelEn: "Indirect EPC (Management & SLO)" },
  { value: "non_epc", labelId: "Non-EPC (Lahan & Perizinan)", labelEn: "Non-EPC (Land & Permits)" },
];

interface CapexBoqPanelProps {
  project: HybridProjectConfig;
  lang: LangCode;
  curr: string;
  patchFinance: (patch: Partial<HybridProjectConfig["finance"]>) => void;
  pctField: (id: string, label: string, fraction: number, onFraction: (v: number) => void) => React.ReactNode;
  onPreviewChange?: (preview: CapexPreviewResponse | null) => void;
}

export function CapexBoqPanel({
  project,
  lang,
  curr,
  patchFinance,
  pctField,
  onPreviewChange,
}: CapexBoqPanelProps) {
  const fin = project.finance;
  const mode: CapexInputMode = fin.capex_input_mode ?? "unit_rate";
  const breakdown: ComponentCapexBreakdown = fin.component_capex_breakdown ?? DEFAULT_COMPONENT_BREAKDOWN;
  const packages: BoqPackage[] = fin.boq_packages ?? [];
  const fxUsd = fin.fx_idr_per_usd ?? 17500;
  const fxJpy = fin.fx_jpy_to_idr ?? 107.58;

  const [preview, setPreview] = useState<CapexPreviewResponse | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [pasteTargetPkg, setPasteTargetPkg] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [boqNotice, setBoqNotice] = useState<string | null>(null);
  const [boqWarnings, setBoqWarnings] = useState<BoqAuditWarning[]>([]);
  const [inferredKeys, setInferredKeys] = useState<Record<string, boolean>>({});
  const [existingAssetMap, setExistingAssetMap] = useState<Record<string, boolean>>({});
  const [dismissedLowRate, setDismissedLowRate] = useState<Record<string, number>>({});

  const localUnitCapex = computeActiveCapexBreakdown(project);
  const activeComponents = getActiveSystemComponents(project);
  const hasGenActive = hasActiveGeneratingComponent(project);
  const hasNegCapex = hasNegativeCapexInput(project);
  const capexWarnings = getEffectiveCapexWarnings(project, preview?.warnings);
  const currLabel = curr === "IDR" ? "Rp" : curr;
  const pvKwp = project.components.pv.enabled && project.components.pv.capacity_kwp > 0 ? project.components.pv.capacity_kwp : 0;
  const bessKwh = project.components.bess.enabled && project.components.bess.nominal_capacity_kwh > 0 ? project.components.bess.nominal_capacity_kwh : 0;
  const bessKw = bessKwh > 0
    ? Math.max(project.components.bess.max_charge_kw ?? 0, project.components.bess.max_discharge_kw ?? 0)
    : 0;
  const bioKwe = project.components.biomass.enabled && project.components.biomass.rated_capacity_kw > 0 ? project.components.biomass.rated_capacity_kw : 0;
  const dieselKwe = project.components.diesel.enabled && project.components.diesel.rated_capacity_kw > 0 ? project.components.diesel.rated_capacity_kw : 0;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setPreviewBusy(true);
      setPreviewErr(null);
      try {
        const res = await previewHybridCapex(project, controller.signal);
        setPreview(res);
        onPreviewChange?.(res);
      } catch (err) {
        if (controller.signal.aborted) return;
        setPreviewErr(err instanceof Error ? err.message : "Gagal menghitung pratinjau CAPEX.");
      } finally {
        if (!controller.signal.aborted) setPreviewBusy(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [project, onPreviewChange]);

  function patchBreakdown(patch: Partial<ComponentCapexBreakdown>) {
    patchFinance({
      capex_input_mode: "component_breakdown",
      component_capex_breakdown: { ...breakdown, ...patch },
    });
  }

  function setPackages(next: BoqPackage[]) {
    patchFinance({ capex_input_mode: "boq_upload", boq_packages: next });
  }

  function addPackage() {
    const idx = packages.length + 1;
    setPackages([
      ...packages,
      {
        package_id: `pkg-${Date.now()}-${idx}`,
        package_name: `Paket ${idx} - Pekerjaan EPC`,
        vendor_name: "",
        profit_overhead_pct: 0,
        prices_include_vat: false,
        items: [],
      },
    ]);
  }

  function updatePackage(pkgId: string, patch: Partial<BoqPackage>) {
    setPackages(packages.map((p) => (p.package_id === pkgId ? { ...p, ...patch } : p)));
  }

  function removePackage(pkgId: string) {
    setPackages(packages.filter((p) => p.package_id !== pkgId));
  }

  function addLineItem(pkgId: string) {
    const target = packages.find((p) => p.package_id === pkgId);
    if (!target) return;
    const item: BoqLineItem = {
      category: "electrical_bos",
      item_name: "Item Rekap Baru",
      qty: 1,
      unit: "LOT",
      unit_price: 0,
      currency: "IDR",
    };
    updatePackage(pkgId, { items: [...target.items, item] });
  }

  function updateLineItem(pkgId: string, idx: number, patch: Partial<BoqLineItem>) {
    const target = packages.find((p) => p.package_id === pkgId);
    if (!target) return;
    const nextItems = target.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
    updatePackage(pkgId, { items: nextItems });
  }

  function removeLineItem(pkgId: string, idx: number) {
    const target = packages.find((p) => p.package_id === pkgId);
    if (!target) return;
    updatePackage(pkgId, { items: target.items.filter((_, i) => i !== idx) });
  }

  async function handleBoqFileUpload(pkgId: string, file: File | null) {
    if (!file) return;
    setBoqNotice(null);
    setBoqWarnings([]);
    try {
      const parsed = await parseBoqFile(file, fxUsd, fxJpy);
      const nextItems: BoqLineItem[] = parsed.items.map((it) => ({
        category: it.category,
        item_name: it.item_name,
        qty: it.qty,
        unit: it.unit,
        unit_price: it.unit_price,
        currency: it.currency,
      }));
      updatePackage(pkgId, { items: nextItems });
      setBoqWarnings(parsed.audit_warnings);
      setBoqNotice(
        tr(
          lang,
          `Loaded ${nextItems.length} BoQ items from ${file.name}.`,
          `Berhasil memuat ${nextItems.length} baris BoQ dari ${file.name}.`,
          `${file.name} から ${nextItems.length} 件のBoQ項目を読み込みました。`,
        ),
      );
    } catch (err) {
      setBoqNotice(err instanceof Error ? err.message : "Gagal memproses file BoQ.");
    }
  }

  async function handleBoqPasteSubmit(pkgId: string) {
    if (!pasteText.trim()) return;
    setBoqNotice(null);
    setBoqWarnings([]);
    try {
      const parsed = await parseBoqText(pasteText, fxUsd, fxJpy);
      const nextItems: BoqLineItem[] = parsed.items.map((it) => ({
        category: it.category,
        item_name: it.item_name,
        qty: it.qty,
        unit: it.unit,
        unit_price: it.unit_price,
        currency: it.currency,
      }));
      const flags: Record<string, boolean> = {};
      parsed.items.forEach((it, idx) => {
        if (it.category_inferred) flags[`${pkgId}:${idx}`] = true;
      });
      setInferredKeys((prev) => ({ ...prev, ...flags }));
      updatePackage(pkgId, { items: nextItems });
      setBoqWarnings(parsed.audit_warnings);
      setPasteTargetPkg(null);
      setPasteText("");
      setBoqNotice(
        tr(
          lang,
          `Parsed ${nextItems.length} pasted rows.`,
          `Berhasil mem-parsing ${nextItems.length} baris dari tempelan tabel.`,
          `貼り付け表から ${nextItems.length} 行を解析しました。`,
        ),
      );
    } catch (err) {
      setBoqNotice(err instanceof Error ? err.message : "Gagal mem-parsing teks tabel.");
    }
  }

  return (
    <div id="econ-panel-capex" role="tabpanel" aria-labelledby="econ-tab-capex">
      <section className="card" aria-labelledby="h-capex-mode" style={{ marginBottom: "1rem" }}>
        <div className="card-header">
          <h2 id="h-capex-mode">
            {tr(lang, "CAPEX Input Mode", "Mode Masukan CAPEX", "CAPEX入力モード")}
          </h2>
        </div>
        <div className="seg" role="group" aria-label={tr(lang, "Select CAPEX input mode", "Pilih mode masukan CAPEX", "CAPEX入力モード選択")}>
          <button
            type="button"
            className={`btn ${mode === "unit_rate" ? "primary" : "ghost"}`}
            aria-pressed={mode === "unit_rate"}
            onClick={() => patchFinance({ capex_input_mode: "unit_rate" })}
          >
            {tr(lang, "Quick Unit Rate", "Unit Rate Cepat", "単価簡易入力")}
          </button>
          <button
            type="button"
            className={`btn ${mode === "component_breakdown" ? "primary" : "ghost"}`}
            aria-pressed={mode === "component_breakdown"}
            onClick={() =>
              patchFinance({
                capex_input_mode: "component_breakdown",
                component_capex_breakdown: fin.component_capex_breakdown ?? DEFAULT_COMPONENT_BREAKDOWN,
              })
            }
          >
            {tr(lang, "Component Breakdown", "Rincian Komponen", "機器別内訳")}
          </button>
          <button
            type="button"
            className={`btn ${mode === "boq_upload" ? "primary" : "ghost"}`}
            aria-pressed={mode === "boq_upload"}
            onClick={() => {
              if (!fin.boq_packages || fin.boq_packages.length === 0) {
                patchFinance({
                  capex_input_mode: "boq_upload",
                  boq_packages: [
                    {
                      package_id: "pkg-1",
                      package_name: "Paket 1 - Elektrikal & Pembangkit",
                      vendor_name: "",
                      profit_overhead_pct: 0,
                      prices_include_vat: false,
                      items: [],
                    },
                  ],
                });
              } else {
                patchFinance({ capex_input_mode: "boq_upload" });
              }
            }}
          >
            {tr(lang, "Multi-Package BoQ", "Unggah BoQ Multi-Paket", "BoQアップロード")}
          </button>
        </div>
        <p className="note" style={{ marginTop: "0.5rem" }}>
          {mode === "unit_rate" &&
            tr(
              lang,
              "Quick screening using total unit rate per component capacity.",
              "Mode screening cepat dengan satu harga satuan per kapasitas komponen.",
              "コンポーネント容量あたりの単価で簡易入力します。",
            )}
          {mode === "component_breakdown" &&
            tr(
              lang,
              "Bottom-up breakdown per sub-item (modules, inverters, PCS, civil, and indirect EPC).",
              "Rincian bottom-up per sub-item (modul, inverter, PCS, pekerjaan sipil, dan indirect EPC).",
              "機器・工事項目別の積み上げ内訳を入力します。",
            )}
          {mode === "boq_upload" &&
            tr(
              lang,
              "Upload .xlsx/.csv BoQ files or paste spreadsheet tables per contractor package (supports IDR, USD, JPY).",
              "Unggah file BoQ .xlsx/.csv atau tempel tabel per paket vendor (mendukung IDR, USD, JPY).",
              "パッケージ別のBoQファイル (.xlsx/.csv) または表貼り付けに対応しています。",
            )}
        </p>
      </section>

      {(!hasGenActive || hasNegCapex) && (
        <div className="state bad" role="alert" style={{ marginBottom: "1rem" }}>
          <p>
            {!hasGenActive
              ? tr(
                  lang,
                  "No active generating component with capacity > 0. Enable PV, Biomass, or Diesel on the System Design page.",
                  "Belum ada komponen pembangkit aktif berkapasitas > 0. Aktifkan PV, Biomass, atau Diesel di halaman Desain Sistem.",
                  "有効な発電コンポーネントがありません。システム設計ページで有効にしてください。",
                )
              : tr(
                  lang,
                  "CAPEX values cannot be negative.",
                  "Nilai CAPEX tidak boleh bernilai negatif.",
                  "CAPEXに負の値は入力できません。",
                )}
          </p>
        </div>
      )}

      {mode !== "boq_upload" && (
        <p className="note tabular-nums" style={{ marginBottom: "0.75rem" }}>
          <strong>{tr(lang, "Active components from System Design:", "Komponen aktif dari Desain Sistem:", "システム設計の有効コンポーネント:")}</strong>{" "}
          {activeComponents.length > 0
            ? activeComponents
                .map((c) => {
                  const mwText =
                    c.capacity >= 1000 && c.mwUnit
                      ? ` / ${formatNumber(c.capacity / 1000, lang, 1)} ${c.mwUnit}`
                      : "";
                  return `${c.label} (${formatNumber(c.capacity, lang, 0)} ${c.unit}${mwText})`;
                })
                .join(", ")
            : tr(lang, "None", "Belum ada", "なし")}
        </p>
      )}

      {mode === "unit_rate" && (
        <>
          <div className="grid-2">
            {[
              pvKwp > 0
                ? {
                    key: "pv" as const,
                    id: "econ-pv-capex",
                    headingId: "h-econ-capex-pv",
                    title: "CAPEX PV",
                    cap: pvKwp,
                    unit: "kWp",
                    mwUnit: "MWp",
                    rate: fin.pv_capex_per_kwp,
                    total: localUnitCapex.pv,
                    onRate: (v: number) => patchFinance({ pv_capex_per_kwp: v }),
                  }
                : null,
              bessKwh > 0
                ? {
                    key: "bess" as const,
                    id: "econ-bess-capex",
                    headingId: "h-econ-capex-bess",
                    title: "CAPEX BESS",
                    cap: bessKwh,
                    unit: "kWh",
                    mwUnit: "MWh",
                    rate: fin.bess_capex_per_kwh,
                    total: localUnitCapex.bess,
                    onRate: (v: number) => patchFinance({ bess_capex_per_kwh: v }),
                  }
                : null,
              bioKwe > 0
                ? {
                    key: "biomass" as const,
                    id: "econ-bio-capex",
                    headingId: "h-econ-capex-biomass",
                    title: "CAPEX Biomass",
                    cap: bioKwe,
                    unit: "kWe",
                    mwUnit: "MWe",
                    rate: fin.biomass_capex_per_kw,
                    total: localUnitCapex.biomass,
                    onRate: (v: number) => patchFinance({ biomass_capex_per_kw: v }),
                  }
                : null,
              dieselKwe > 0
                ? {
                    key: "diesel" as const,
                    id: "econ-diesel-capex",
                    headingId: "h-econ-capex-diesel",
                    title: "CAPEX Diesel",
                    cap: dieselKwe,
                    unit: "kWe",
                    mwUnit: "MWe",
                    rate: fin.diesel_capex_per_kw ?? 4_500_000,
                    total: localUnitCapex.diesel,
                    onRate: (v: number) => patchFinance({ diesel_capex_per_kw: v }),
                  }
                : null,
            ]
              .filter((item): item is NonNullable<typeof item> => item !== null)
              .map((item) => {
                const warn = capexWarnings.find((w) => w.component === item.key);
                const isDismissed =
                  warn?.code === "low_unit_rate_warning" && dismissedLowRate[item.key] === item.rate;
                const fxEquiv =
                  curr === "IDR" && fxUsd > 0
                    ? ` (≈ USD ${formatNumber(item.rate / fxUsd, lang, 0)} / ${item.unit})`
                    : curr === "USD" && fxUsd > 0
                      ? ` (≈ Rp ${formatNumber(item.rate * fxUsd, lang, 0)} / ${item.unit})`
                      : "";
                const mwPart =
                  item.cap >= 1000
                    ? ` (${formatNumber(item.cap / 1000, lang, 1)} ${item.mwUnit})`
                    : "";
                const epcShare = localUnitCapex.epc > 0 ? item.total / localUnitCapex.epc : 0;

                return (
                  <section key={item.key} className="card" aria-labelledby={item.headingId}>
                    <div className="card-header">
                      <h2 id={item.headingId}>{item.title}</h2>
                    </div>
                    <FormattedMoneyField
                      id={item.id}
                      label={`${item.title} (${currLabel} / ${item.unit})`}
                      value={item.rate}
                      onValue={item.onRate}
                      currency={curr}
                      lang={lang}
                      prefix={currLabel}
                      suffix={`/ ${item.unit}`}
                    />
                    <p className="note tabular-nums" style={{ marginTop: "0.35rem" }}>
                      {formatCompactCurrency(item.rate, curr, lang)} / {item.unit}
                      {fxEquiv}
                    </p>
                    <p className="note tabular-nums">
                      {formatNumber(item.cap, lang, 0)} {item.unit}
                      {mwPart} x {formatCurrency(item.rate, curr, lang, 0)}/{item.unit} ={" "}
                      <strong>{formatCompactCurrency(item.total, curr, lang)}</strong> (
                      {formatPercent(epcShare, lang, 1)} dari EPC)
                    </p>

                    {warn?.code === "zero_capex_active_component" && (
                      <div className="warn" role="note" style={{ marginTop: "0.75rem", marginBottom: 0 }}>
                        <p style={{ margin: 0 }}>
                          {tr(
                            lang,
                            "CAPEX is Rp 0. Simulation remains allowed for existing assets or grants.",
                            "CAPEX bernilai Rp 0. Simulasi tetap dapat dijalankan untuk skenario aset eksisting atau hibah.",
                            "CAPEXが0です。既存設備や補助金シナリオとしてシミュレーションを実行できます。",
                          )}
                        </p>
                        <label className="checkbox-row" style={{ marginTop: "0.4rem", fontSize: "0.875rem" }}>
                          <input
                            type="checkbox"
                            checked={Boolean(existingAssetMap[item.key])}
                            onChange={(e) =>
                              setExistingAssetMap((prev) => ({ ...prev, [item.key]: e.target.checked }))
                            }
                          />
                          <span>
                            {tr(
                              lang,
                              "Existing asset / grant (CAPEX 0)",
                              "Aset eksisting / hibah (CAPEX Rp 0)",
                              "既存設備・補助金（CAPEX 0）",
                            )}
                          </span>
                        </label>
                      </div>
                    )}

                    {warn?.code === "low_unit_rate_warning" && !isDismissed && (
                      <div className="warn" role="note" style={{ marginTop: "0.75rem", marginBottom: 0 }}>
                        <p style={{ margin: 0 }}>
                          {tr(
                            lang,
                            `Unit rate is below the typical minimum (${formatCompactCurrency(warn.suggested_min_idr ?? 0, "IDR", lang)} / ${item.unit}). Check if the scale is missing zeros.`,
                            `Unit rate di bawah kisaran wajar (${formatCompactCurrency(warn.suggested_min_idr ?? 0, "IDR", lang)} / ${item.unit}). Periksa apakah angka kurang nol.`,
                            `単価が一般的な下限 (${formatCompactCurrency(warn.suggested_min_idr ?? 0, "IDR", lang)} / ${item.unit}) を下回っています。桁数を確認してください。`,
                          )}
                        </p>
                        <div className="actions-inline" style={{ marginTop: "0.5rem" }}>
                          {warn.suggested_multiplier === 100 && (
                            <button
                              type="button"
                              className="btn btn-sm primary"
                              onClick={() => item.onRate(item.rate * 100)}
                            >
                              {tr(lang, "Multiply 100x", "Kalikan 100x", "100倍にする")}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm ghost"
                            onClick={() =>
                              setDismissedLowRate((prev) => ({ ...prev, [item.key]: item.rate }))
                            }
                          >
                            {tr(lang, "Keep Value", "Tetap Pakai", "このまま使う")}
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
          </div>
          {activeComponents.length === 0 && (
            <div className="state" role="status" style={{ marginTop: "1rem" }}>
              <p>{tr(lang, "No active generation component with capacity > 0. Enable PV, BESS, Biomass, or Diesel on the system design page.", "Belum ada komponen pembangkit aktif berkapasitas > 0. Aktifkan PV, BESS, Biomass, atau Diesel di halaman Desain Sistem.", "有効な発電コンポーネントがありません。システム設計ページで設定してください。")}</p>
              <div style={{ marginTop: "0.5rem" }}>
                <Link href={`/hybrid/${project.id}/system`} className="btn btn-sm primary">
                  {tr(lang, "Back to System Design", "Kembali ke Desain Sistem", "システム設計へ戻る")}
                </Link>
              </div>
            </div>
          )}
        </>
      )}

      {mode === "component_breakdown" && (
        <div className="grid-2">
          {pvKwp > 0 && (
            <section className="card" aria-labelledby="h-bd-pv">
              <div className="card-header"><h2 id="h-bd-pv">Rincian PV ({formatNumber(pvKwp, lang, 1)} kWp)</h2></div>
              <FormattedMoneyField id="bd-pv-mod" label="Modul PV (IDR/kWp)" value={breakdown.module_idr_per_kwp} onValue={(v) => patchBreakdown({ module_idr_per_kwp: v })} lang={lang} />
              <FormattedMoneyField id="bd-pv-inv" label="Inverter (IDR/kWp)" value={breakdown.inverter_idr_per_kwp} onValue={(v) => patchBreakdown({ inverter_idr_per_kwp: v })} lang={lang} />
              <FormattedMoneyField id="bd-pv-mnt" label="Mounting & Struktur (IDR/kWp)" value={breakdown.mounting_idr_per_kwp} onValue={(v) => patchBreakdown({ mounting_idr_per_kwp: v })} lang={lang} />
              <FormattedMoneyField id="bd-pv-bos" label="BOS & Instalasi PV (IDR/kWp)" value={breakdown.bos_install_idr_per_kwp} onValue={(v) => patchBreakdown({ bos_install_idr_per_kwp: v })} lang={lang} />
              <FormattedMoneyField id="bd-pv-fix" label="Biaya Tetap PV Lainnya (IDR)" value={breakdown.other_fixed_idr} onValue={(v) => patchBreakdown({ other_fixed_idr: v })} lang={lang} showCompactHint />
            </section>
          )}
          {bessKwh > 0 && (
            <section className="card" aria-labelledby="h-bd-bess">
              <div className="card-header"><h2 id="h-bd-bess">Rincian BESS ({formatNumber(bessKwh, lang, 1)} kWh / {formatNumber(bessKw, lang, 1)} kW)</h2></div>
              <FormattedMoneyField id="bd-bess-pack" label="Battery Pack (IDR/kWh)" value={breakdown.battery_pack_idr_per_kwh} onValue={(v) => patchBreakdown({ battery_pack_idr_per_kwh: v })} lang={lang} />
              <FormattedMoneyField id="bd-bess-pcs" label="PCS / Inverter BESS (IDR/kW)" value={breakdown.pcs_idr_per_kw} onValue={(v) => patchBreakdown({ pcs_idr_per_kw: v })} lang={lang} />
              <FormattedMoneyField id="bd-bess-ems" label="EMS & BMS Tetap (IDR)" value={breakdown.ems_bms_fixed_idr} onValue={(v) => patchBreakdown({ ems_bms_fixed_idr: v })} lang={lang} showCompactHint />
              <FormattedMoneyField id="bd-bess-civ" label="Instalasi & Sipil BESS (IDR)" value={breakdown.install_civil_fixed_idr} onValue={(v) => patchBreakdown({ install_civil_fixed_idr: v })} lang={lang} showCompactHint />
            </section>
          )}
          {bioKwe > 0 && (
            <section className="card" aria-labelledby="h-bd-bio">
              <div className="card-header"><h2 id="h-bd-bio">Rincian Biomass ({formatNumber(bioKwe, lang, 1)} kWe)</h2></div>
              <FormattedMoneyField id="bd-bio-blr" label="Boiler / Gasifier (IDR/kWe)" value={breakdown.boiler_gasifier_idr_per_kwe} onValue={(v) => patchBreakdown({ boiler_gasifier_idr_per_kwe: v })} lang={lang} />
              <FormattedMoneyField id="bd-bio-trb" label="Turbin & Generator (IDR/kWe)" value={breakdown.turbine_gen_idr_per_kwe} onValue={(v) => patchBreakdown({ turbine_gen_idr_per_kwe: v })} lang={lang} />
              <FormattedMoneyField id="bd-bio-fuel" label="Fuel Handling Tetap (IDR)" value={breakdown.fuel_handling_fixed_idr} onValue={(v) => patchBreakdown({ fuel_handling_fixed_idr: v })} lang={lang} showCompactHint />
              <FormattedMoneyField id="bd-bio-civ" label="Sipil & Mekanikal Tetap (IDR)" value={breakdown.civil_mechanical_fixed_idr} onValue={(v) => patchBreakdown({ civil_mechanical_fixed_idr: v })} lang={lang} showCompactHint />
              <FormattedMoneyField id="bd-bio-el" label="Interkoneksi Elektrikal Tetap (IDR)" value={breakdown.electrical_interconnection_fixed_idr} onValue={(v) => patchBreakdown({ electrical_interconnection_fixed_idr: v })} lang={lang} showCompactHint />
            </section>
          )}
          {dieselKwe > 0 && (
            <section className="card" aria-labelledby="h-bd-diesel">
              <div className="card-header"><h2 id="h-bd-diesel">Rincian Diesel ({formatNumber(dieselKwe, lang, 1)} kWe)</h2></div>
              <FormattedMoneyField id="bd-dsl-gen" label="Unit Genset (IDR/kWe)" value={breakdown.genset_idr_per_kwe} onValue={(v) => patchBreakdown({ genset_idr_per_kwe: v })} lang={lang} />
              <FormattedMoneyField id="bd-dsl-fuel" label="Sistem Bahan Bakar Tetap (IDR)" value={breakdown.fuel_system_fixed_idr} onValue={(v) => patchBreakdown({ fuel_system_fixed_idr: v })} lang={lang} showCompactHint />
              <FormattedMoneyField id="bd-dsl-sync" label="Instalasi & Sinkronisasi Tetap (IDR)" value={breakdown.install_sync_fixed_idr} onValue={(v) => patchBreakdown({ install_sync_fixed_idr: v })} lang={lang} showCompactHint />
            </section>
          )}
          <section className="card" aria-labelledby="h-bd-cross">
            <div className="card-header"><h2 id="h-bd-cross">Pos EPC Lintas-Komponen</h2></div>
            <FormattedMoneyField id="bd-cross-el" label="Electrical BOS (MV, Trafo, LV) (IDR)" value={breakdown.electrical_bos_fixed_idr} onValue={(v) => patchBreakdown({ electrical_bos_fixed_idr: v })} lang={lang} showCompactHint />
            <FormattedMoneyField id="bd-cross-ems" label="EMS / SCADA & Weather Station (IDR)" value={breakdown.ems_scada_fixed_idr} onValue={(v) => patchBreakdown({ ems_scada_fixed_idr: v })} lang={lang} showCompactHint />
            <FormattedMoneyField id="bd-cross-civ" label="Pekerjaan Sipil Umum (IDR)" value={breakdown.civil_work_fixed_idr} onValue={(v) => patchBreakdown({ civil_work_fixed_idr: v })} lang={lang} showCompactHint />
            <FormattedMoneyField id="bd-cross-ind" label="Indirect EPC (Manajemen, Logistik, SLO) (IDR)" value={breakdown.indirect_epc_fixed_idr} onValue={(v) => patchBreakdown({ indirect_epc_fixed_idr: v })} lang={lang} showCompactHint />
          </section>
        </div>
      )}

      {mode === "boq_upload" && (
        <section className="card" aria-labelledby="h-boq-mgr">
          <div className="card-header" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
            <h2 id="h-boq-mgr">{tr(lang, "Multi-Package BoQ Manager", "Pengelola BoQ Multi-Paket", "マルチパッケージBoQ管理")}</h2>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <a className="btn ghost" href={getBoqTemplateUrl("xlsx", fxUsd, fxJpy)} download="renewablex-boq-template.xlsx">
                {tr(lang, "Download .xlsx Template", "Unduh Template .xlsx", ".xlsxテンプレート")}
              </a>
              <a className="btn ghost" href={getBoqTemplateUrl("csv", fxUsd, fxJpy)} download="renewablex-boq-template.csv">
                {tr(lang, "Download .csv Template", "Unduh Template .csv", ".csvテンプレート")}
              </a>
              <button type="button" className="btn" onClick={addPackage}>
                {tr(lang, "+ Add Package", "+ Tambah Paket", "+ パッケージ追加")}
              </button>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: "0.75rem" }}>
            <FormattedMoneyField
              id="boq-fx-usd"
              label="Kurs Acuan USD ke IDR"
              value={fxUsd}
              onValue={(v) => patchFinance({ fx_idr_per_usd: v })}
              lang={lang}
            />
            <NumberField
              id="boq-fx-jpy"
              label="Kurs Acuan JPY ke IDR"
              value={fxJpy}
              onValue={(v) => patchFinance({ fx_jpy_to_idr: v })}
              min={1}
              step={0.01}
            />
          </div>

          {boqNotice && (
            <div className="state" role="status" style={{ marginBottom: "0.75rem" }}>
              <p>{boqNotice}</p>
            </div>
          )}

          {(() => {
            const inactiveCats = new Set<string>();
            if (pvKwp <= 0) inactiveCats.add("pv");
            if (bessKwh <= 0) inactiveCats.add("bess");
            if (bioKwe <= 0) inactiveCats.add("biomass");
            if (dieselKwe <= 0) inactiveCats.add("diesel");
            const matched = Array.from(
              new Set(
                packages
                  .flatMap((pkg) => pkg.items)
                  .filter((it) => inactiveCats.has(it.category) && (it.qty * it.unit_price) > 0)
                  .map((it) => it.category.toUpperCase()),
              ),
            );
            if (matched.length === 0) return null;
            return (
              <div className="state" role="note" style={{ marginBottom: "0.75rem" }}>
                <p className="note" style={{ margin: 0 }}>
                  {tr(
                    lang,
                    `Info: BoQ includes items for ${matched.join(", ")}, which are currently inactive in System Design.`,
                    `Info: BoQ memiliki item pada kategori ${matched.join(", ")} yang saat ini non-aktif di Desain Sistem.`,
                    `注記: BoQにシステム設計で無効なカテゴリ (${matched.join(", ")}) の項目が含まれています。`,
                  )}
                </p>
              </div>
            );
          })()}
          {boqWarnings.length > 0 && (
            <div className="banner-warn" role="status" style={{ marginBottom: "0.75rem" }}>
              <strong>Peringatan Audit BoQ:</strong>
              <ul style={{ margin: "0.25rem 0 0 1.2rem" }}>
                {boqWarnings.map((w) => (
                  <li key={`${w.row}-${w.item_name}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          )}

          {packages.map((pkg) => (
            <div
              key={pkg.package_id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: "6px",
                padding: "0.75rem",
                marginBottom: "0.75rem",
              }}
            >
              <div className="grid-2" style={{ alignItems: "end" }}>
                <div className="fld">
                  <label htmlFor={`pkg-name-${pkg.package_id}`}>Nama Paket</label>
                  <input
                    id={`pkg-name-${pkg.package_id}`}
                    type="text"
                    value={pkg.package_name}
                    onChange={(e) => updatePackage(pkg.package_id, { package_name: e.target.value })}
                  />
                </div>
                <div className="fld">
                  <label htmlFor={`pkg-vendor-${pkg.package_id}`}>Nama Vendor (Opsional)</label>
                  <input
                    id={`pkg-vendor-${pkg.package_id}`}
                    type="text"
                    value={pkg.vendor_name ?? ""}
                    placeholder="Contoh: Vendor A"
                    onChange={(e) => updatePackage(pkg.package_id, { vendor_name: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid-2" style={{ alignItems: "center", marginBottom: "0.5rem" }}>
                <NumberField
                  id={`pkg-oh-${pkg.package_id}`}
                  label="Profit / Overhead Paket (%)"
                  value={pkg.profit_overhead_pct}
                  onValue={(v) => updatePackage(pkg.package_id, { profit_overhead_pct: v })}
                  min={0}
                  step={0.5}
                />
                <div className="fld">
                  <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={pkg.prices_include_vat}
                      onChange={(e) => updatePackage(pkg.package_id, { prices_include_vat: e.target.checked })}
                    />
                    <span>Harga sudah termasuk PPN (ekstrak DPP otomatis)</span>
                  </label>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
                <label className="btn ghost" style={{ cursor: "pointer" }}>
                  Unggah .xlsx / .csv
                  <input
                    type="file"
                    accept=".xlsx,.csv"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      void handleBoqFileUpload(pkg.package_id, file);
                      e.target.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setPasteTargetPkg(pasteTargetPkg === pkg.package_id ? null : pkg.package_id)}
                >
                  Tempel Tabel Spreadsheet
                </button>
                <button type="button" className="btn ghost" onClick={() => addLineItem(pkg.package_id)}>
                  + Tambah Baris
                </button>
                <button type="button" className="btn ghost" onClick={() => removePackage(pkg.package_id)}>
                  Hapus Paket
                </button>
              </div>

              {pasteTargetPkg === pkg.package_id && (
                <div style={{ marginBottom: "0.75rem" }}>
                  <label htmlFor={`paste-${pkg.package_id}`} style={{ display: "block", marginBottom: "0.25rem" }}>
                    Tempel baris tabel (TSV/CSV dari spreadsheet):
                  </label>
                  <textarea
                    id={`paste-${pkg.package_id}`}
                    rows={4}
                    style={{ width: "100%", fontFamily: "monospace", padding: "0.5rem" }}
                    placeholder={"Item\tQty\tSatuan\tHarga Satuan\tMata Uang\nModul Surya\t1\tLOT\t1000000000\tIDR"}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                  />
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
                    <button type="button" className="btn" onClick={() => void handleBoqPasteSubmit(pkg.package_id)}>
                      Proses Tabel Tempelan
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setPasteTargetPkg(null)}>
                      Batal
                    </button>
                  </div>
                </div>
              )}

              {pkg.items.length > 0 && (
                <div style={{ overflowX: "auto" }}>
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th>Paket / Item</th>
                        <th style={{ textAlign: "right" }}>Qty</th>
                        <th>Satuan</th>
                        <th style={{ textAlign: "right" }}>Harga Satuan</th>
                        <th>Mata Uang</th>
                        <th style={{ textAlign: "right" }}>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pkg.items.map((it, idx) => (
                        <tr key={`${pkg.package_id}-${idx}`}>
                          <td>
                            <select
                              aria-label={`Kategori baris ${idx + 1}`}
                              value={it.category}
                              onChange={(e) =>
                                updateLineItem(pkg.package_id, idx, { category: e.target.value as CapexCategory })
                              }
                            >
                              {CAPEX_CATEGORY_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {lang === "en" ? opt.labelEn : opt.labelId}
                                </option>
                              ))}
                            </select>
                            {inferredKeys[`${pkg.package_id}:${idx}`] && (
                              <span className="note" style={{ display: "block" }}>(tertebak)</span>
                            )}
                          </td>
                          <td>
                            <input
                              type="text"
                              aria-label={`Nama item baris ${idx + 1}`}
                              value={it.item_name}
                              onChange={(e) => updateLineItem(pkg.package_id, idx, { item_name: e.target.value })}
                            />
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              className="tabular-nums"
                              style={{ width: "5.5rem", textAlign: "right" }}
                              value={it.qty}
                              onChange={(e) =>
                                updateLineItem(pkg.package_id, idx, { qty: Math.max(0, Number(e.target.value) || 0) })
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              style={{ width: "4.5rem" }}
                              value={it.unit}
                              onChange={(e) => updateLineItem(pkg.package_id, idx, { unit: e.target.value })}
                            />
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              className="tabular-nums"
                              style={{ width: "9rem", textAlign: "right" }}
                              value={it.unit_price}
                              onChange={(e) =>
                                updateLineItem(pkg.package_id, idx, {
                                  unit_price: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </td>
                          <td>
                            <select
                              aria-label={`Mata uang baris ${idx + 1}`}
                              value={it.currency}
                              onChange={(e) =>
                                updateLineItem(pkg.package_id, idx, { currency: e.target.value as BoqCurrency })
                              }
                            >
                              <option value="IDR">IDR</option>
                              <option value="USD">USD</option>
                              <option value="JPY">JPY</option>
                            </select>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button type="button" className="btn ghost" onClick={() => removeLineItem(pkg.package_id, idx)}>
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {mode !== "boq_upload" && (
        <section className="card" aria-labelledby="h-econ-capex-extra" style={{ marginTop: "1rem" }}>
          <div className="card-header">
            <h2 id="h-econ-capex-extra">
              {tr(lang, "Development, Land, VAT & Working Capital", "Pengembangan, Lahan, PPN & Modal Kerja", "開発・土地・VAT・運転資金")}
            </h2>
          </div>
          <div className="grid-2">
            <FormattedMoneyField
              id="econ-land"
              label={`${tr(lang, "Land & Site", "Lahan & Tapak", "土地・敷地")} (${curr})`}
              value={fin.land_and_site_capex}
              onValue={(v) => patchFinance({ land_and_site_capex: v })}
              currency={curr}
              lang={lang}
              showCompactHint
            />
            <FormattedMoneyField
              id="econ-dev"
              label={`${tr(lang, "Development & Consultancy", "Pengembangan & Konsultasi", "開発・コンサル費用")} (${curr})`}
              value={fin.development_and_consultancy_capex}
              onValue={(v) => patchFinance({ development_and_consultancy_capex: v })}
              currency={curr}
              lang={lang}
              showCompactHint
            />
          </div>
          <div className="grid-2">
            <FormattedMoneyField
              id="econ-bos"
              label={`${tr(lang, "BOS & Other Costs", "Biaya BOS & Lainnya", "BOS・その他費用")} (${curr})`}
              value={fin.bos_and_other_capex}
              onValue={(v) => patchFinance({ bos_and_other_capex: v })}
              currency={curr}
              lang={lang}
              showCompactHint
            />
            {pctField("econ-contingency", tr(lang, "Contingency (% of EPC)", "Contingency (% dari EPC)", "予備費（EPCの%）"), fin.contingency_fraction_of_epc, (v) => patchFinance({ contingency_fraction_of_epc: v }))}
          </div>
          <div className="grid-2">
            {pctField("econ-vat", tr(lang, "CAPEX VAT Rate (%)", "Tarif PPN CAPEX (%)", "CAPEX VAT率（%）"), fin.vat_rate, (v) => patchFinance({ vat_rate: v }))}
            {pctField("econ-vat-credit", tr(lang, "Creditable CAPEX VAT (%)", "PPN CAPEX Dapat Dikreditkan (%)", "仕入税額控除可能なCAPEX VAT（%）"), fin.capex_vat_creditable_fraction, (v) => patchFinance({ capex_vat_creditable_fraction: v }))}
          </div>
          <div className="grid-2">
            <NumberField
              id="econ-wc"
              label={tr(lang, "Working Capital (months of Year 1 OPEX)", "Modal Kerja (bulan OPEX Tahun 1)", "運転資金（初年度OPEXの月数）")}
              value={fin.working_capital_months_of_yr1_opex}
              onValue={(v) => patchFinance({ working_capital_months_of_yr1_opex: v })}
              min={0}
              step={0.5}
            />
          </div>
        </section>
      )}

      {mode === "boq_upload" && (
        <section className="card" aria-labelledby="h-econ-capex-tax-boq" style={{ marginTop: "1rem" }}>
          <div className="card-header"><h2 id="h-econ-capex-tax-boq">Contingency, PPN & Modal Kerja (BoQ)</h2></div>
          <div className="grid-2">
            {pctField("econ-contingency-boq", "Contingency (% dari EPC)", fin.contingency_fraction_of_epc, (v) => patchFinance({ contingency_fraction_of_epc: v }))}
            {pctField("econ-vat-boq", "Tarif PPN CAPEX (%)", fin.vat_rate, (v) => patchFinance({ vat_rate: v }))}
          </div>
          <div className="grid-2">
            {pctField("econ-vat-credit-boq", "PPN CAPEX Dapat Dikreditkan (%)", fin.capex_vat_creditable_fraction, (v) => patchFinance({ capex_vat_creditable_fraction: v }))}
            <NumberField
              id="econ-wc-boq"
              label="Modal Kerja (bulan OPEX Tahun 1)"
              value={fin.working_capital_months_of_yr1_opex}
              onValue={(v) => patchFinance({ working_capital_months_of_yr1_opex: v })}
              min={0}
              step={0.5}
            />
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="h-capex-preview" style={{ marginTop: "1rem" }}>
        <div className="card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 id="h-capex-preview">
            {tr(lang, "CAPEX Summary (Backend Calculation)", "Ringkasan CAPEX Terhitung (Backend)", "CAPEX集計（バックエンド計算）")}
          </h2>
          {previewBusy && <span className="note">Menghitung...</span>}
        </div>
        {previewErr && (
          <p className="note" style={{ color: "var(--errtext)" }}>{previewErr}</p>
        )}
        {preview && (
          <div className="grid-2 tabular-nums">
            <div>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Kategori EPC</th>
                    <th style={{ textAlign: "right" }}>Total (IDR)</th>
                  </tr>
                </thead>
                <tbody>
                  {CAPEX_CATEGORY_OPTIONS.map((cat) => (
                    <tr key={cat.value}>
                      <td>{lang === "en" ? cat.labelEn : cat.labelId}</td>
                      <td style={{ textAlign: "right" }}>
                        {formatCompactCurrency(preview.category_totals_idr[cat.value] ?? 0, "IDR", lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <table className="tbl">
                <tbody>
                  <tr>
                    <td>Subtotal EPC</td>
                    <td style={{ textAlign: "right" }}>{formatCompactCurrency(preview.epc_subtotal_idr, "IDR", lang)}</td>
                  </tr>
                  <tr>
                    <td>Subtotal Non-EPC (Lahan & Perizinan)</td>
                    <td style={{ textAlign: "right" }}>{formatCompactCurrency(preview.non_epc_subtotal_idr, "IDR", lang)}</td>
                  </tr>
                  <tr>
                    <td>Profit / Overhead Paket BoQ</td>
                    <td style={{ textAlign: "right" }}>{formatCompactCurrency(preview.profit_overhead_total_idr, "IDR", lang)}</td>
                  </tr>
                  <tr>
                    <td>Contingency</td>
                    <td style={{ textAlign: "right" }}>{formatCompactCurrency(preview.contingency_idr, "IDR", lang)}</td>
                  </tr>
                  <tr>
                    <td>PPN CAPEX (Total / Non-Creditable)</td>
                    <td style={{ textAlign: "right" }}>
                      {formatCompactCurrency(preview.vat_idr, "IDR", lang)} /{" "}
                      {formatCompactCurrency(preview.non_recoverable_vat_idr, "IDR", lang)}
                    </td>
                  </tr>
                  <tr>
                    <th>Total CAPEX (Pre-IDC)</th>
                    <th style={{ textAlign: "right" }}>{formatCompactCurrency(preview.total_capex_pre_idc_idr, "IDR", lang)}</th>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
