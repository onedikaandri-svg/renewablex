"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import ParameterProvenanceIcon from "@/components/hybrid/ParameterProvenanceIcon";
import ProjectReviewBar from "@/components/hybrid/ProjectReviewBar";
import UnsavedChangesDialog from "@/components/hybrid/UnsavedChangesDialog";
import WarmParameterDrawer from "@/components/hybrid/WarmParameterDrawer";
import WarmStatusIcon from "@/components/hybrid/WarmStatusIcon";
import { IconChevronDown, IconSliders } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { ApiError } from "@/lib/api";
import { formatNumber, formatPercent, slowEngineNoteFor } from "@/lib/format";
import { previewHybridLoad } from "@/lib/hybrid-api";
import { registerHybridNavGuard } from "@/lib/hybrid-steps";
import type { HybridProjectConfig } from "@/lib/hybrid-types";
import {
  computeAutoBaseLoadKw,
  DEFAULT_MONTHLY_12,
  detectLoadShapePreset,
  detectTropicalSeasonalPreset,
  ENGINE_DEFAULT_DAILY_24,
  INDONESIA_LOAD_PRESETS,
  INDONESIA_LOAD_PRESET_LIST,
  TROPICAL_SEASONAL_PRESETS,
  type IndonesiaLoadPresetId,
  type LoadScalingMode,
  type LoadShapePresetId,
  type TropicalSeasonalPresetId,
} from "@/lib/load-presets";
import { tr, usePreferences } from "@/lib/preferences";
import { getProjectCollabMeta, isProjectLockedStatus } from "@/lib/supabase-collaboration";
import { getProjectRole } from "@/lib/supabase-hybrid-sync";
import { stripRealDataTag } from "@/lib/system-design-helpers";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTH_HOURS = [744, 672, 744, 720, 744, 720, 744, 744, 720, 744, 720, 744];

export default function HybridLoadPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const router = useRouter();
  const {
    project,
    result,
    ready,
    lastSavedAt,
    isTabDirty,
    updateProject,
    saveDraft,
    discardTab,
  } = useHybridProject(projectId);
  const { pushToast } = useToast();
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);

  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const previewAbortRef = useRef<AbortController | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [chartUnit, setChartUnit] = useState<"kW" | "MWh">("kW");
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  // Accordion states inside Parameter Drawer (Lapis 2 open by default, Lapis 3 collapsed)
  const [accSourceOpen, setAccSourceOpen] = useState(true);
  const [accScaleOpen, setAccScaleOpen] = useState(false);
  const [accWbpOpen, setAccWbpOpen] = useState(false);
  const [accMatrixOpen, setAccMatrixOpen] = useState(false);

  const [draftLp, setDraftLp] = useState<HybridProjectConfig["load_profile"] | null>(null);

  const paramTriggerRef = useRef<HTMLButtonElement>(null);
  const infoWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [loading]);

  const isDirty = isTabDirty("load");
  const isViewer = project ? getProjectRole(project.id) === "viewer" : false;
  const collabMeta = project ? getProjectCollabMeta(project.id) : null;
  const isLocked = collabMeta ? isProjectLockedStatus(collabMeta.status) : false;
  const isReadOnly = isViewer || isLocked;

  useEffect(() => {
    return registerHybridNavGuard((href: string) => {
      if (!isDirty || isReadOnly) return false;
      setPendingHref(href);
      return true;
    });
  }, [isDirty, isReadOnly]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (isDirty && !isReadOnly) {
          saveDraft();
        }
      }
      if (e.key === "Escape" && infoOpen) {
        setInfoOpen(false);
      }
    }
    function onMouseDown(e: MouseEvent) {
      if (infoOpen && infoWrapRef.current && !infoWrapRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [isDirty, isReadOnly, saveDraft, infoOpen]);

  useEffect(() => {
    if (project && drawerOpen) {
      setDraftLp({ ...project.load_profile });
    }
  }, [drawerOpen, project]);

  const loadPreview = project?.loadPreview ?? null;
  const weekendFactor = project?.load_profile.weekend_factor ?? 1.0;

  const dailyOption = useMemo<EChartsOption>(() => {
    if (!loadPreview) return {};
    const divisor = chartUnit === "MWh" ? 1000 : 1;
    const unitLabel = chartUnit === "MWh" ? "MWh/jam" : "kW";
    const scaleVal = (v: number) => Math.round((v / divisor) * 1000) / 1000;

    const hasWeekendSplit =
      Math.abs(weekendFactor - 1.0) > 1e-4 &&
      loadPreview.daily_average_24h.some((d) => typeof d.weekend_avg_kw === "number");
    const wbpBg = theme === "dark" ? "rgba(74, 58, 31, 0.55)" : "rgba(253, 231, 196, 0.55)";
    const wbpLabelColor = theme === "dark" ? "#FDE68A" : "#92400E";

    const series: Array<Record<string, unknown>> = [
      {
        name: `Maksimum (${unitLabel})`,
        type: "line",
        symbol: "none",
        lineStyle: { width: 1.75 },
        color: colors.load,
        data: loadPreview.daily_average_24h.map((d) => scaleVal(d.max_kw)),
      },
      {
        name: `Rata-rata (${unitLabel})`,
        type: "line",
        areaStyle: { opacity: 0.12 },
        color: colors.pv,
        lineStyle: { width: 2.25 },
        data: loadPreview.daily_average_24h.map((d) => scaleVal(d.avg_kw)),
        markArea: {
          silent: true,
          itemStyle: { color: wbpBg },
          label: {
            show: true,
            position: "insideTop",
            color: wbpLabelColor,
            fontSize: 12,
            formatter: "WBP 18:00-22:00",
          },
          data: [[{ xAxis: "18:00" }, { xAxis: "22:00" }]],
        },
      },
      {
        name: `Minimum (${unitLabel})`,
        type: "line",
        symbol: "none",
        lineStyle: { type: "dotted", width: 1.75 },
        color: colors.bess,
        data: loadPreview.daily_average_24h.map((d) => scaleVal(d.min_kw)),
      },
    ];

    if (hasWeekendSplit) {
      series.push(
        {
          name: "Hari Kerja (Senin-Jumat)",
          type: "line",
          symbol: "none",
          lineStyle: { width: 1.75 },
          color: colors.grid,
          data: loadPreview.daily_average_24h.map((d) => scaleVal(d.weekday_avg_kw ?? d.avg_kw)),
        },
        {
          name: "Akhir Pekan (Sabtu-Minggu)",
          type: "line",
          symbol: "none",
          lineStyle: { type: "dashed", width: 1.75 },
          color: colors.biomass,
          data: loadPreview.daily_average_24h.map((d) => scaleVal(d.weekend_avg_kw ?? d.avg_kw)),
        },
      );
    }

    return {
      tooltip: { trigger: "axis" },
      legend: {
        top: 0,
        itemGap: 14,
        padding: [0, 0, 10, 0],
        textStyle: { color: colors.text, fontSize: 12 },
      },
      grid: { left: 56, right: 20, top: 52, bottom: 28 },
      xAxis: {
        type: "category",
        data: loadPreview.daily_average_24h.map((d) => `${String(d.hour).padStart(2, "0")}:00`),
        axisLabel: { color: colors.muted, fontSize: 12 },
      },
      yAxis: {
        type: "value",
        min: 0,
        axisLabel: { color: colors.muted, fontSize: 12 },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: series as EChartsOption["series"],
    };
  }, [loadPreview, colors, theme, weekendFactor, chartUnit]);

  const heatmapOption = useMemo<EChartsOption>(() => {
    if (!loadPreview) return {};
    const points: Array<[number, number, number]> = [];
    let min = Infinity;
    let max = -Infinity;
    const arr = loadPreview.hourly_load_kw;
    for (let i = 0; i < Math.min(arr.length, 8760); i++) {
      const v = Math.round(arr[i] * 10) / 10;
      points.push([Math.floor(i / 24), i % 24, v]);
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return {
      tooltip: {
        position: "top",
        formatter: (p: unknown) => {
          const item = p as { value: [number, number, number] };
          return `Hari ${item.value[0] + 1}, ${String(item.value[1]).padStart(2, "0")}:00<br/><b>${formatNumber(item.value[2], lang, 1)} kW</b>`;
        },
      },
      grid: { left: 52, right: 18, top: 18, bottom: 64 },
      xAxis: { type: "category", data: Array.from({ length: 365 }, (_, i) => `${i + 1}`), axisLabel: { color: colors.muted, interval: 29, fontSize: 12 } },
      yAxis: { type: "category", data: Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`), axisLabel: { color: colors.muted, interval: 3, fontSize: 12 } },
      visualMap: {
        min: Number.isFinite(min) ? min : 0,
        max: Number.isFinite(max) && max > min ? max : 1,
        calculable: true,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        textStyle: { color: colors.muted, fontSize: 12 },
        inRange: { color: theme === "dark" ? ["#2E2A26", "#57534E", "#A78BFA", "#F5F3EF"] : ["#EFECE6", "#C7D2FE", "#8E5CFF", "#533AFD"] },
      },
      series: [{ type: "heatmap", data: points, animation: false, progressive: 2000 }],
    };
  }, [loadPreview, colors, lang, theme]);

  const monthlySummary = useMemo(() => {
    if (!loadPreview?.hourly_load_kw?.length) return [];
    const arr = loadPreview.hourly_load_kw;
    let cursor = 0;
    return MONTH_NAMES.map((name, idx) => {
      const len = MONTH_HOURS[idx];
      const slice = arr.slice(cursor, cursor + len);
      cursor += len;
      let sum = 0;
      let peak = 0;
      for (const v of slice) {
        sum += v;
        if (v > peak) peak = v;
      }
      const avg = slice.length > 0 ? sum / slice.length : 0;
      return { name, energyMwh: sum / 1000, peakKw: peak, avgKw: avg };
    });
  }, [loadPreview]);

  if (!ready) return <div className="state"><p>Memuat proyek&hellip;</p></div>;
  if (!project) return <MissingProjectState />;

  const currentProject: HybridProjectConfig = project;
  const lp = draftLp ?? currentProject.load_profile;
  const scalingMode: LoadScalingMode = lp.scaling_mode === "monthly_kwh" ? "monthly_kwh" : "peak_kw";
  const activePresetId = detectLoadShapePreset(lp.daily_profile, lp.preset_id, lp.weekend_factor);
  const activeSeasonalId = detectTropicalSeasonalPreset(lp.monthly_factors);
  const activeIndonesiaPreset =
    activePresetId in INDONESIA_LOAD_PRESETS
      ? INDONESIA_LOAD_PRESETS[activePresetId as IndonesiaLoadPresetId]
      : null;

  const editableDaily =
    Array.isArray(lp.daily_profile) && lp.daily_profile.length === 24
      ? lp.daily_profile
      : ENGINE_DEFAULT_DAILY_24;
  const editableMonthly =
    Array.isArray(lp.monthly_factors) && lp.monthly_factors.length === 12
      ? lp.monthly_factors
      : DEFAULT_MONTHLY_12;

  async function runPreview(targetCfg: HybridProjectConfig, notifyOnSuccess: boolean) {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await previewHybridLoad(targetCfg, controller.signal);
      updateProject((p) => ({
        ...p,
        load_profile:
          targetCfg.load_profile.scaling_mode === "monthly_kwh"
            ? {
                ...p.load_profile,
                base_load_kw: Math.round(res.summary.min_load_kw),
                peak_load_kw: Math.round(res.summary.peak_load_kw),
              }
            : p.load_profile,
        loadPreview: res,
      }));
      if (notifyOnSuccess) {
        pushToast(
          tr(
            lang,
            "Load profile validated by the calculation engine.",
            "Profil beban sudah lolos validasi mesin hitung.",
            "電力負荷プロファイルが計算エンジンで検証されました。",
          ),
          "success",
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (err instanceof ApiError) {
        setErrorMsg([...err.problems.general, ...Object.values(err.problems.fields)].join(" "));
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : tr(lang, "Failed to validate load profile.", "Gagal memvalidasi profil beban.", "負荷プロファイルの検証に失敗しました。"),
        );
      }
    } finally {
      if (previewAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  function handleSelectShapePreset(preset: LoadShapePresetId) {
    setDraftLp((prev) => {
      const base = prev ?? currentProject.load_profile;
      if (preset === "engine_default") {
        return { ...base, preset_id: "engine_default", daily_profile: null, weekend_factor: 1.0 };
      }
      if (preset in INDONESIA_LOAD_PRESETS) {
        const p = INDONESIA_LOAD_PRESETS[preset as IndonesiaLoadPresetId];
        return {
          ...base,
          preset_id: p.id,
          daily_profile: [...p.daily_profile],
          weekend_factor: p.weekend_factor,
          base_load_kw: computeAutoBaseLoadKw(base.peak_load_kw, p),
        };
      }
      return {
        ...base,
        preset_id: "custom",
        daily_profile:
          Array.isArray(base.daily_profile) && base.daily_profile.length === 24
            ? [...base.daily_profile]
            : [...ENGINE_DEFAULT_DAILY_24],
        monthly_factors:
          Array.isArray(base.monthly_factors) && base.monthly_factors.length === 12
            ? [...base.monthly_factors]
            : [...DEFAULT_MONTHLY_12],
      };
    });
  }

  function handleSelectSeasonalPreset(seasonalId: TropicalSeasonalPresetId) {
    setDraftLp((prev) => {
      const base = prev ?? currentProject.load_profile;
      const nextMonthly =
        seasonalId === "custom"
          ? Array.isArray(base.monthly_factors) && base.monthly_factors.length === 12
            ? [...base.monthly_factors]
            : [...DEFAULT_MONTHLY_12]
          : [...TROPICAL_SEASONAL_PRESETS[seasonalId].monthly_factors];
      return { ...base, monthly_factors: nextMonthly };
    });
  }

  async function handleCsvUpload(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setDraftLp((prev) => {
      const base = prev ?? currentProject.load_profile;
      return { ...base, mode: "csv", csv_text: text, csv_filename: file.name };
    });
    pushToast(
      tr(
        lang,
        `File "${file.name}" staged. Click Apply Changes to validate.`,
        `Berkas "${file.name}" siap. Klik Terapkan Perubahan untuk validasi.`,
        `ファイル「${file.name}」を読み込みました。「変更を適用」を押してください。`,
      ),
      "info",
    );
  }

  async function handleApplyDrawer() {
    if (!draftLp || isReadOnly) return;
    const nextProject: HybridProjectConfig = {
      ...currentProject,
      load_profile: draftLp,
    };
    updateProject(() => nextProject);
    await runPreview(nextProject, true);
  }

  const validLabel = loadPreview
    ? tr(lang, "Load profile valid", "Profil beban layak", "負荷プロファイル有効")
    : tr(lang, "Not validated yet", "Belum divalidasi", "未検証");
  const saveStatusLabel = isDirty
    ? tr(lang, "Unsaved changes", "Perubahan belum disimpan", "未保存の変更")
    : tr(lang, "Saved", "Tersimpan", "保存済み");

  return (
    <>
      <WarmParameterDrawer
        open={drawerOpen}
        triggerRef={paramTriggerRef}
        applyDisabled={loading || isReadOnly}
        onClose={() => setDrawerOpen(false)}
        onApply={() => void handleApplyDrawer()}
      >
        {/* Lapis 2: Sumber & Preset (terbuka secara default) */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accSourceOpen}
            onClick={() => setAccSourceOpen((prev) => !prev)}
          >
            <span>{tr(lang, "Source & Preset", "Sumber & Preset", "データソース・プリセット")}</span>
            <IconChevronDown size={14} />
          </button>

          {accSourceOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <span>{tr(lang, "Load Profile Method", "Metode Profil Beban", "負荷プロファイル方式")}</span>
                  <ParameterProvenanceIcon source="user" note={tr(lang, "Selected by user", "Dipilih oleh pengguna", "ユーザー選択")} />
                </div>
                <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Load profile mode", "Mode profil beban", "負荷プロファイルモード")} style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                  <button
                    type="button"
                    className="wm-seg-btn"
                    aria-pressed={lp.mode === "synthetic"}
                    onClick={() => setDraftLp({ ...lp, mode: "synthetic" })}
                  >
                    {tr(lang, "Synthetic", "Profil Otomatis", "合成")}
                  </button>
                  <button
                    type="button"
                    className="wm-seg-btn"
                    aria-pressed={lp.mode === "csv"}
                    onClick={() => setDraftLp({ ...lp, mode: "csv" })}
                  >
                    {tr(lang, "Upload CSV", "Unggah CSV", "CSV")}
                  </button>
                </div>
              </div>

              {lp.mode === "synthetic" ? (
                <>
                  <div className="wm-field">
                    <div className="wm-field-label-row">
                      <label htmlFor="wm-load-preset">Preset Pola Harian (Standar Kelistrikan Indonesia)</label>
                      <ParameterProvenanceIcon
                        source={activePresetId === "custom" ? "user" : "default"}
                        note={activePresetId === "custom" ? "Kurva harian diubah manual" : "Preset standar PLN / docs/assumptions.md"}
                      />
                    </div>
                    <select
                      id="wm-load-preset"
                      className="wm-select"
                      value={activePresetId}
                      onChange={(e) => handleSelectShapePreset(e.target.value as LoadShapePresetId)}
                    >
                      {INDONESIA_LOAD_PRESET_LIST.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                      <option value="engine_default">Bawaan Mesin (Umum)</option>
                      <option value="custom">Kustom (Edit 24 Jam &amp; 12 Bulan)</option>
                    </select>
                    {activeIndonesiaPreset && (
                      <p className="note" style={{ fontSize: "0.75rem" }}>{activeIndonesiaPreset.shortNote}</p>
                    )}
                  </div>

                  <div className="wm-field">
                    <div className="wm-field-label-row">
                      <span>Metode Skala Beban</span>
                      <ParameterProvenanceIcon source="user" />
                    </div>
                    <div className="wm-seg-pill" role="group" aria-label="Metode input skala beban" style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                      <button
                        type="button"
                        className="wm-seg-btn"
                        aria-pressed={scalingMode === "peak_kw"}
                        onClick={() => setDraftLp({ ...lp, scaling_mode: "peak_kw" })}
                      >
                        Daya Puncak (kW)
                      </button>
                      <button
                        type="button"
                        className="wm-seg-btn"
                        aria-pressed={scalingMode === "monthly_kwh"}
                        onClick={() => setDraftLp({ ...lp, scaling_mode: "monthly_kwh", target_monthly_kwh: lp.target_monthly_kwh ?? 150000 })}
                      >
                        Tagihan (kWh/bln)
                      </button>
                    </div>
                  </div>

                  {scalingMode === "peak_kw" ? (
                    <div className="wm-field">
                      <div className="wm-field-label-row">
                        <label htmlFor="wm-load-peak">Beban Puncak (kW)</label>
                        <ParameterProvenanceIcon source="user" note="Nilai puncak target sistem" />
                      </div>
                      <input
                        id="wm-load-peak"
                        type="number"
                        className="wm-input"
                        min={1}
                        step={10}
                        value={lp.peak_load_kw}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 0) setDraftLp({ ...lp, peak_load_kw: v });
                        }}
                      />
                    </div>
                  ) : (
                    <div className="wm-field">
                      <div className="wm-field-label-row">
                        <label htmlFor="wm-load-monthly-kwh">Konsumsi Bulanan (kWh/bln)</label>
                        <ParameterProvenanceIcon source="user" note="Dari tagihan PLN bulanan" />
                      </div>
                      <input
                        id="wm-load-monthly-kwh"
                        type="number"
                        className="wm-input"
                        min={100}
                        step={10000}
                        value={lp.target_monthly_kwh ?? 150000}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) setDraftLp({ ...lp, target_monthly_kwh: v });
                        }}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-load-csv">Berkas CSV (8.760 Baris)</label>
                    <ParameterProvenanceIcon source="user" note="Data terukur unggahan pengguna" />
                  </div>
                  <input
                    id="wm-load-csv"
                    type="file"
                    accept=".csv,text/csv"
                    className="wm-input"
                    onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
                  />
                  {lp.csv_filename && (
                    <p className="note" style={{ fontSize: "0.75rem" }}>
                      Berkas: <strong>{lp.csv_filename}</strong>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Lapis 3: Skala & Faktor Beban (tertutup default dengan ringkasan kanan) */}
        {lp.mode === "synthetic" && (
          <div className="wm-drawer-section">
            <button
              type="button"
              className="wm-drawer-acc-btn"
              aria-expanded={accScaleOpen}
              onClick={() => setAccScaleOpen((prev) => !prev)}
            >
              <span>Skala &amp; Faktor Beban</span>
              <span className="wm-accordion-summary">{formatNumber(lp.peak_load_kw, lang, 0)} kW</span>
            </button>
            {accScaleOpen && (
              <div className="wm-drawer-acc-content">
                {scalingMode === "peak_kw" && (
                  <div className="wm-field">
                    <div className="wm-field-label-row">
                      <label htmlFor="wm-load-base">Beban Dasar (kW)</label>
                      <ParameterProvenanceIcon source="default" note="Dihitung otomatis dari rasio preset atau ubah manual" />
                    </div>
                    <input
                      id="wm-load-base"
                      type="number"
                      className="wm-input"
                      min={0}
                      step={5}
                      value={lp.base_load_kw}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0) setDraftLp({ ...lp, base_load_kw: v });
                      }}
                    />
                  </div>
                )}

                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-load-seasonal">Pola Musiman Tropis</label>
                    <ParameterProvenanceIcon source="default" note="Faktor pengali 12 bulan tropis" />
                  </div>
                  <select
                    id="wm-load-seasonal"
                    className="wm-select"
                    value={activeSeasonalId}
                    onChange={(e) => handleSelectSeasonalPreset(e.target.value as TropicalSeasonalPresetId)}
                  >
                    {Object.values(TROPICAL_SEASONAL_PRESETS).map((sPreset) => (
                      <option key={sPreset.id} value={sPreset.id}>
                        {sPreset.label}
                      </option>
                    ))}
                    <option value="custom">Kustom 12 Bulan</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Lapis 3: Pengaturan WBP / LWBP & Acak */}
        {lp.mode === "synthetic" && (
          <div className="wm-drawer-section">
            <button
              type="button"
              className="wm-drawer-acc-btn"
              aria-expanded={accWbpOpen}
              onClick={() => setAccWbpOpen((prev) => !prev)}
            >
              <span>Pengaturan WBP / LWBP</span>
              <span className="wm-accordion-summary">
                {Math.abs((lp.weekend_factor ?? 1) - 1) < 0.001 ? "Otomatis" : `Akhir pekan ${formatNumber(lp.weekend_factor ?? 1, lang, 2)}`}
              </span>
            </button>
            {accWbpOpen && (
              <div className="wm-drawer-acc-content">
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-load-noise">Derau Acak (0..0,99)</label>
                    <ParameterProvenanceIcon source="default" />
                  </div>
                  <input
                    id="wm-load-noise"
                    type="number"
                    className="wm-input"
                    step="0.01"
                    min={0}
                    max={0.99}
                    value={lp.noise_fraction}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) setDraftLp({ ...lp, noise_fraction: v });
                    }}
                  />
                </div>
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-load-seed">Seed Deterministik</label>
                    <ParameterProvenanceIcon source="default" />
                  </div>
                  <input
                    id="wm-load-seed"
                    type="number"
                    className="wm-input"
                    step={1}
                    value={lp.seed}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) setDraftLp({ ...lp, seed: Math.trunc(v) });
                    }}
                  />
                </div>
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-load-weekend">Faktor Akhir Pekan (Sabtu-Minggu)</label>
                    <ParameterProvenanceIcon source="default" />
                  </div>
                  <input
                    id="wm-load-weekend"
                    type="number"
                    className="wm-input"
                    step="0.05"
                    min={0}
                    max={1.5}
                    value={lp.weekend_factor ?? 1.0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) setDraftLp({ ...lp, weekend_factor: v });
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Lapis 3: Editor 24 Jam & 12 Bulan */}
        {lp.mode === "synthetic" && (
          <div className="wm-drawer-section">
            <button
              type="button"
              className="wm-drawer-acc-btn"
              aria-expanded={accMatrixOpen}
              onClick={() => setAccMatrixOpen((prev) => !prev)}
            >
              <span>Editor 24 Jam &amp; 12 Bulan</span>
              <span className="wm-accordion-summary">24 jam / 12 bln</span>
            </button>
            {accMatrixOpen && (
              <div className="wm-drawer-acc-content">
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <span>Bobot Harian (00:00-23:00)</span>
                    <ParameterProvenanceIcon source={activePresetId === "custom" ? "user" : "default"} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.35rem" }}>
                    {editableDaily.map((w, idx) => (
                      <label key={`wm-hr-${idx}`} style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        <span className="tabular-nums">{String(idx).padStart(2, "0")}:00</span>
                        <input
                          type="number"
                          className="wm-input"
                          style={{ padding: "0.25rem 0.4rem", fontSize: "0.75rem" }}
                          step="0.05"
                          min={0}
                          max={2}
                          value={w}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            const nextDaily = [...editableDaily];
                            nextDaily[idx] = Math.max(0, v);
                            setDraftLp({ ...lp, preset_id: "custom", daily_profile: nextDaily });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <span>Faktor Bulanan (Jan-Des)</span>
                    <ParameterProvenanceIcon source={activeSeasonalId === "custom" ? "user" : "default"} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.35rem" }}>
                    {editableMonthly.map((mFactor, idx) => (
                      <label key={`wm-mo-${idx}`} style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        <span>{MONTH_NAMES[idx]}</span>
                        <input
                          type="number"
                          className="wm-input"
                          style={{ padding: "0.25rem 0.4rem", fontSize: "0.75rem" }}
                          step="0.05"
                          min={0}
                          max={3}
                          value={mFactor}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            const nextMonthly = [...editableMonthly];
                            nextMonthly[idx] = Math.max(0, v);
                            setDraftLp({ ...lp, monthly_factors: nextMonthly });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </WarmParameterDrawer>

      <div className={`wm-workspace${drawerOpen ? " is-shifted" : ""}`}>
        {/* Compact Single-Row Page Header */}
        <header className="wm-page-head no-print">
          <div className="wm-page-head-left">
            <h1 className="wm-page-title">{tr(lang, "Load Profile", "Profil Beban", "負荷プロファイル")}</h1>
            <button
              ref={paramTriggerRef}
              type="button"
              className="wm-param-toggle"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
            >
              <IconSliders size={14} />
              <span>{tr(lang, "Parameters", "Parameter", "パラメータ")}</span>
            </button>
            <span className="wm-hint-muted">
              {tr(lang, "Click to edit inputs", "Klik untuk atur input", "クリックして入力設定")}
            </span>
            <div className="wm-info-wrap" ref={infoWrapRef}>
              <button
                type="button"
                className="wm-icon-circle-btn"
                aria-label={tr(lang, "Project info and collaboration", "Info proyek dan kolaborasi", "案件情報と共有")}
                aria-expanded={infoOpen}
                onClick={() => setInfoOpen((prev) => !prev)}
              >
                i
              </button>
              {infoOpen && (
                <div className="wm-info-popover" role="dialog" aria-label={tr(lang, "Project metadata", "Metadata proyek", "案件メタデータ")}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "center" }}>
                    <strong style={{ fontSize: "0.875rem" }}>{stripRealDataTag(currentProject.project.project_name)}</strong>
                    <span className="chip">{currentProject.project.currency_code}</span>
                  </div>
                  <p className="note" style={{ fontSize: "0.75rem" }}>
                    {lastSavedAt
                      ? tr(lang, `Last saved: ${new Date(lastSavedAt).toLocaleString()}`, `Terakhir disimpan: ${new Date(lastSavedAt).toLocaleString("id-ID")}`, `最終保存: ${new Date(lastSavedAt).toLocaleString()}`)
                      : tr(lang, "Draft project", "Draf proyek", "下書き案件")}
                  </p>
                  <ProjectReviewBar project={currentProject} activeStep="load" />
                </div>
              )}
            </div>
          </div>

          <div className="wm-page-head-right">
            <WarmStatusIcon variant={loadPreview ? "valid" : "neutral"} label={validLabel} />
            <WarmStatusIcon variant={isDirty ? "unsaved" : "valid"} label={saveStatusLabel} />
            <button
              type="button"
              className="wm-btn-primary"
              disabled={!isDirty || isReadOnly}
              aria-disabled={!isDirty || isReadOnly}
              onClick={saveDraft}
            >
              {tr(lang, "Save", "Simpan", "保存")}
            </button>
          </div>
        </header>

        {/* Lapis 1: Results-First Main Workspace */}
        {loading && (
          <div className="state" role="status" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
            <p>{tr(lang, "Validating 8,760-step load series in calculation engine...", "Memvalidasi deret beban 8.760 jam di mesin hitung...", "計算エンジンで8,760ステップの負荷系列を検証中...")}</p>
            {slow && <p className="note" style={{ marginTop: "0.5rem" }}>{slowEngineNoteFor(lang)}</p>}
          </div>
        )}

        {!loading && errorMsg && (
          <div className="state bad" role="alert" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
            <h3>{tr(lang, "Load data is not valid yet", "Data beban belum valid", "負荷データにエラーがあります")}</h3>
            <p>{errorMsg}</p>
          </div>
        )}

        {!loading && !errorMsg && !loadPreview && (
          <div className="state" style={{ borderRadius: "16px" }}>
            <h3>{tr(lang, "No load preview yet", "Belum ada pratinjau beban", "負荷プレビューがまだありません")}</h3>
            <p>
              {tr(
                lang,
                'Open "Parameters" and press "Apply Changes" to generate the 24-hour curve and annual summary.',
                'Buka tombol "Parameter" lalu klik "Terapkan Perubahan" untuk melihat kurva harian rata-rata dan ringkasan tahunan.',
                '「パラメータ」を開いて「変更を適用」を押すと、24時間平均曲線と年間サマリーが表示されます。',
              )}
            </p>
          </div>
        )}

        {!loading && loadPreview && (
          <>
            {/* Unified KPI Card */}
            <section className="wm-kpi-card" aria-label={tr(lang, "Load summary metrics", "Metrik ringkasan beban", "負荷サマリー指標")}>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Total Energi Beban</span>
                <strong className="wm-kpi-value">{formatNumber(loadPreview.summary.total_load_kwh / 1000, lang, 0)} MWh/thn</strong>
                <span className="wm-kpi-sub">{formatNumber(loadPreview.summary.steps_count, lang, 0)} jam</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Beban Puncak</span>
                <strong className="wm-kpi-value">{formatNumber(loadPreview.summary.peak_load_kw, lang, 1)} kW</strong>
                <span className="wm-kpi-sub">Min: {formatNumber(loadPreview.summary.min_load_kw, lang, 1)} kW</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Rata-rata &amp; Load Factor</span>
                <strong className="wm-kpi-value">{formatNumber(loadPreview.summary.average_load_kw, lang, 0)} kW</strong>
                <span className="wm-kpi-sub">Load factor: {formatPercent(loadPreview.summary.load_factor, lang, 1)}</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Rasio WBP vs LWBP</span>
                {typeof loadPreview.summary.wbp_share_pct === "number" ? (
                  <>
                    <strong className="wm-kpi-value">
                      {formatNumber(loadPreview.summary.wbp_share_pct, lang, 1)}% / {formatNumber(loadPreview.summary.lwbp_share_pct ?? 100 - loadPreview.summary.wbp_share_pct, lang, 1)}%
                    </strong>
                    <span className="wm-kpi-sub">
                      WBP: {formatNumber((loadPreview.summary.wbp_energy_kwh ?? 0) / 1000, lang, 0)} MWh | LWBP: {formatNumber((loadPreview.summary.lwbp_energy_kwh ?? 0) / 1000, lang, 0)} MWh
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="wm-kpi-value">Belum dihitung</strong>
                    <span className="wm-kpi-sub">Zona WBP 18:00-22:00</span>
                  </>
                )}
              </div>
            </section>

            {/* Primary Visualization Card */}
            <section className="wm-chart-card" aria-labelledby="wm-chart-daily-title">
              <div className="wm-chart-head">
                <h2 id="wm-chart-daily-title" className="wm-chart-title">
                  Profil Beban Harian Rata-rata (24 Jam)
                </h2>
                <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Display unit", "Satuan tampilan", "表示単位")}>
                  <button type="button" className="wm-seg-btn" aria-pressed={chartUnit === "kW"} onClick={() => setChartUnit("kW")}>
                    kW
                  </button>
                  <button type="button" className="wm-seg-btn" aria-pressed={chartUnit === "MWh"} onClick={() => setChartUnit("MWh")}>
                    MWh
                  </button>
                </div>
              </div>
              <EChart option={dailyOption} height={300} ariaLabel="Grafik profil beban harian rata-rata 24 jam." />
            </section>

            {/* Secondary Details (Collapsed Accordion by Default) */}
            <section className="wm-accordion">
              <button
                type="button"
                className="wm-accordion-trigger"
                aria-expanded={detailsOpen}
                aria-controls="wm-load-details-panel"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span className="wm-accordion-left">
                  <IconChevronDown size={15} />
                  <span>Distribusi Detail Bulanan &amp; Variasi</span>
                </span>
                <span className="wm-accordion-summary">Tampilkan 12 bulan</span>
              </button>

              {detailsOpen && (
                <div id="wm-load-details-panel" className="wm-accordion-body">
                  <div style={{ overflowX: "auto", marginTop: "1rem", marginBottom: "1.25rem" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--muted)", textAlign: "left" }}>
                          <th style={{ padding: "0.45rem 0.5rem" }}>Bulan</th>
                          <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>Energi (MWh)</th>
                          <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>Puncak (kW)</th>
                          <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>Rata-rata (kW)</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {monthlySummary.map((m) => (
                          <tr key={m.name} style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={{ padding: "0.45rem 0.5rem", fontWeight: 500 }}>{m.name}</td>
                            <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.energyMwh, lang, 1)}</td>
                            <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.peakKw, lang, 1)}</td>
                            <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.avgKw, lang, 1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h3 style={{ fontSize: "0.9375rem", marginBottom: "0.5rem" }}>
                    Peta Panas Beban Tahunan (365 Hari x 24 Jam)
                  </h3>
                  <EChart option={heatmapOption} height={300} ariaLabel="Peta panas beban listrik sepanjang 8.760 jam." />
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <UnsavedChangesDialog
        open={pendingHref !== null}
        onSaveAndContinue={() => {
          const target = pendingHref;
          saveDraft();
          setPendingHref(null);
          if (target) router.push(target);
        }}
        onDiscardAndContinue={() => {
          const target = pendingHref;
          discardTab("load");
          setPendingHref(null);
          if (target) router.push(target);
        }}
        onStay={() => setPendingHref(null)}
      />
    </>
  );
}
