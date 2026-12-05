"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import HybridShell from "@/components/hybrid/HybridShell";
import RangeNumberField from "@/components/hybrid/RangeNumberField";
import MinimalSaveControl from "@/components/hybrid/MinimalSaveControl";
import { useToast } from "@/components/Toast";
import { ApiError } from "@/lib/api";
import { slowEngineNoteFor, formatNumber, formatPercent } from "@/lib/format";
import { previewHybridLoad } from "@/lib/hybrid-api";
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
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default function HybridLoadPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const {
    project,
    savedProject,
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

  useEffect(() => {
    if (!loading) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [loading]);

  const loadPreview = project?.loadPreview ?? null;
  const weekendFactor = project?.load_profile.weekend_factor ?? 1.0;

  const dailyOption = useMemo<EChartsOption>(() => {
    if (!loadPreview) return {};
    const hasWeekendSplit =
      Math.abs(weekendFactor - 1.0) > 1e-4 &&
      loadPreview.daily_average_24h.some((d) => typeof d.weekend_avg_kw === "number");
    const wbpBg = theme === "dark" ? "rgba(251, 191, 36, 0.12)" : "rgba(180, 83, 9, 0.08)";
    const wbpLabelColor = theme === "dark" ? "#FBBF24" : "#92400E";

    const series: Array<Record<string, unknown>> = [
      {
        name: "Maksimum (kW)",
        type: "line",
        symbol: "none",
        lineStyle: { type: "dashed", width: 1.5 },
        color: colors.muted,
        data: loadPreview.daily_average_24h.map((d) => d.max_kw),
      },
      {
        name: "Rata-rata (kW)",
        type: "line",
        areaStyle: { opacity: 0.18 },
        color: colors.pv,
        lineStyle: { width: 2.5 },
        data: loadPreview.daily_average_24h.map((d) => d.avg_kw),
        markArea: {
          silent: true,
          itemStyle: { color: wbpBg },
          label: {
            show: true,
            position: "insideTop",
            color: wbpLabelColor,
            fontSize: 11,
            formatter: "WBP 18:00-22:00",
          },
          data: [[{ xAxis: "18:00" }, { xAxis: "22:00" }]],
        },
      },
      {
        name: "Minimum (kW)",
        type: "line",
        symbol: "none",
        lineStyle: { type: "dotted", width: 1.5 },
        color: colors.bess,
        data: loadPreview.daily_average_24h.map((d) => d.min_kw),
      },
    ];

    if (hasWeekendSplit) {
      series.push(
        {
          name: "Hari Kerja (Senin-Jumat)",
          type: "line",
          symbol: "none",
          lineStyle: { width: 2 },
          color: colors.grid,
          data: loadPreview.daily_average_24h.map((d) => d.weekday_avg_kw ?? d.avg_kw),
        },
        {
          name: "Akhir Pekan (Sabtu-Minggu)",
          type: "line",
          symbol: "none",
          lineStyle: { type: "dashed", width: 2 },
          color: colors.biomass,
          data: loadPreview.daily_average_24h.map((d) => d.weekend_avg_kw ?? d.avg_kw),
        },
      );
    }

    return {
      tooltip: { trigger: "axis" },
      legend: {
        top: 0,
        itemGap: 12,
        padding: [0, 0, 10, 0],
        textStyle: { color: colors.text },
      },
      grid: { left: 54, right: 20, top: 68, bottom: 28 },
      xAxis: {
        type: "category",
        data: loadPreview.daily_average_24h.map((d) => `${String(d.hour).padStart(2, "0")}:00`),
        axisLabel: { color: colors.muted },
      },
      yAxis: {
        type: "value",
        min: 0,
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: series as EChartsOption["series"],
    };
  }, [loadPreview, colors, theme, weekendFactor]);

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
      grid: { left: 48, right: 18, top: 18, bottom: 68 },
      xAxis: { type: "category", data: Array.from({ length: 365 }, (_, i) => `${i + 1}`), axisLabel: { color: colors.muted, interval: 29 } },
      yAxis: { type: "category", data: Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`), axisLabel: { color: colors.muted, interval: 3 } },
      visualMap: {
        min: Number.isFinite(min) ? min : 0,
        max: Number.isFinite(max) && max > min ? max : 1,
        calculable: true,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        textStyle: { color: colors.muted },
        inRange: { color: ["#F1F5F9", "#B9B9F9", "#8E5CFF", "#533AFD"] },
      },
      series: [{ type: "heatmap", data: points, animation: false, progressive: 2000 }],
    };
  }, [loadPreview, colors, lang]);

  if (!ready) return <div className="state"><p>Memuat proyek&hellip;</p></div>;
  if (!project) return <MissingProjectState />;
  const currentProject: HybridProjectConfig = project;

  const lp = currentProject.load_profile;
  const scalingMode: LoadScalingMode = lp.scaling_mode === "monthly_kwh" ? "monthly_kwh" : "peak_kw";
  const activePresetId = detectLoadShapePreset(lp.daily_profile, lp.preset_id, lp.weekend_factor);
  const activeSeasonalId = detectTropicalSeasonalPreset(lp.monthly_factors);
  const activeIndonesiaPreset =
    activePresetId in INDONESIA_LOAD_PRESETS
      ? INDONESIA_LOAD_PRESETS[activePresetId as IndonesiaLoadPresetId]
      : null;
  const baseRatioPct = activeIndonesiaPreset
    ? Math.round(activeIndonesiaPreset.default_base_ratio * 100)
    : lp.peak_load_kw > 0
      ? Math.round((lp.base_load_kw / lp.peak_load_kw) * 100)
      : 0;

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
            "Mantap! Profil beban sudah lolos validasi mesin.",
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
    let nextLoadProfile = { ...lp };
    if (preset === "engine_default") {
      nextLoadProfile = {
        ...nextLoadProfile,
        preset_id: "engine_default",
        daily_profile: null,
        weekend_factor: 1.0,
      };
    } else if (preset in INDONESIA_LOAD_PRESETS) {
      const p = INDONESIA_LOAD_PRESETS[preset as IndonesiaLoadPresetId];
      nextLoadProfile = {
        ...nextLoadProfile,
        preset_id: p.id,
        daily_profile: [...p.daily_profile],
        weekend_factor: p.weekend_factor,
        base_load_kw: computeAutoBaseLoadKw(lp.peak_load_kw, p),
      };
    } else {
      nextLoadProfile = {
        ...nextLoadProfile,
        preset_id: "custom",
        daily_profile:
          Array.isArray(lp.daily_profile) && lp.daily_profile.length === 24
            ? [...lp.daily_profile]
            : [...ENGINE_DEFAULT_DAILY_24],
        monthly_factors:
          Array.isArray(lp.monthly_factors) && lp.monthly_factors.length === 12
            ? [...lp.monthly_factors]
            : [...DEFAULT_MONTHLY_12],
      };
    }
    const nextProject: HybridProjectConfig = {
      ...currentProject,
      load_profile: nextLoadProfile,
    };
    updateProject(() => nextProject);
    void runPreview(nextProject, false);
  }

  function handleSelectSeasonalPreset(seasonalId: TropicalSeasonalPresetId) {
    const nextMonthly =
      seasonalId === "custom"
        ? Array.isArray(lp.monthly_factors) && lp.monthly_factors.length === 12
          ? [...lp.monthly_factors]
          : [...DEFAULT_MONTHLY_12]
        : [...TROPICAL_SEASONAL_PRESETS[seasonalId].monthly_factors];
    const nextProject: HybridProjectConfig = {
      ...currentProject,
      load_profile: {
        ...lp,
        monthly_factors: nextMonthly,
      },
    };
    updateProject(() => nextProject);
    void runPreview(nextProject, false);
  }

  function handleScalingModeChange(nextMode: LoadScalingMode) {
    const nextProject: HybridProjectConfig = {
      ...currentProject,
      load_profile: {
        ...lp,
        scaling_mode: nextMode,
        target_monthly_kwh: lp.target_monthly_kwh ?? 150000,
      },
    };
    updateProject(() => nextProject);
    void runPreview(nextProject, false);
  }

  function handleUpdateHourlyWeight(hourIdx: number, val: number) {
    const clamped = Math.max(0, val);
    updateProject((p) => {
      const nextDaily =
        Array.isArray(p.load_profile.daily_profile) && p.load_profile.daily_profile.length === 24
          ? [...p.load_profile.daily_profile]
          : [...ENGINE_DEFAULT_DAILY_24];
      nextDaily[hourIdx] = clamped;
      const nextMonthly =
        Array.isArray(p.load_profile.monthly_factors) && p.load_profile.monthly_factors.length === 12
          ? [...p.load_profile.monthly_factors]
          : [...DEFAULT_MONTHLY_12];
      return {
        ...p,
        load_profile: {
          ...p.load_profile,
          preset_id: "custom",
          daily_profile: nextDaily,
          monthly_factors: nextMonthly,
        },
        loadPreview: null,
      };
    });
  }

  function handleUpdateMonthlyFactor(monthIdx: number, val: number) {
    const clamped = Math.max(0, val);
    updateProject((p) => {
      const nextDaily =
        Array.isArray(p.load_profile.daily_profile) && p.load_profile.daily_profile.length === 24
          ? [...p.load_profile.daily_profile]
          : [...ENGINE_DEFAULT_DAILY_24];
      const nextMonthly =
        Array.isArray(p.load_profile.monthly_factors) && p.load_profile.monthly_factors.length === 12
          ? [...p.load_profile.monthly_factors]
          : [...DEFAULT_MONTHLY_12];
      nextMonthly[monthIdx] = clamped;
      return {
        ...p,
        load_profile: {
          ...p.load_profile,
          daily_profile: nextDaily,
          monthly_factors: nextMonthly,
        },
        loadPreview: null,
      };
    });
  }

  async function handlePreview() {
    if (!project) return;
    await runPreview(project, true);
  }

  async function handleCsvUpload(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    updateProject((p) => ({
      ...p,
      load_profile: { ...p.load_profile, mode: "csv", csv_text: text, csv_filename: file.name },
      loadPreview: null,
    }));
    pushToast(
      tr(
        lang,
        `File "${file.name}" loaded. Click Preview & Validate Load.`,
        `Sip, file "${file.name}" sudah masuk. Klik Cek & Validasi Beban ya!`,
        `ファイル「${file.name}」を読み込みました。「負荷プレビュー・検証」を押してください。`,
      ),
      "info",
    );
  }

  return (
    <HybridShell
      project={project}
      activeStep="load"
      title={tr(
        lang,
        "Electrical Load Profile (8,760 Hours)",
        "Profil Beban Listrik (8.760 Jam)",
        "電力負荷プロファイル（8,760時間）",
      )}
      subtitle={tr(
        lang,
        "Build a synthetic hourly load profile from parameters or upload your own 8,760-hour annual CSV file.",
        "Bikin profil beban otomatis dari parameter harian/bulanan, atau unggah file CSV 8.760 jam milikmu sendiri.",
        "パラメータから時間別負荷プロファイルを合成するか、8,760時間の年間CSVファイルをアップロードします。",
      )}
      result={result}
      savedProject={savedProject}
      isDirty={isTabDirty("load")}
      saveControl={
        <MinimalSaveControl
          isDirty={isTabDirty("load")}
          lastSavedAt={lastSavedAt}
          onSave={saveDraft}
          onDiscard={() => discardTab("load")}
          tabLabel={tr(lang, "Load Profile", "Profil Beban", "負荷プロファイル")}
        />
      }
      onSaveAndContinue={saveDraft}
      onDiscardAndContinue={() => discardTab("load")}
    >
      <div className="grid-hybrid">
        <section className="card" aria-labelledby="h-load-in">
          <div className="card-header">
            <h2 id="h-load-in">{tr(lang, "Load Profile Source", "Sumber Profil Beban", "負荷データソース")}</h2>
          </div>

          <div className="seg-group seg-full" role="group" aria-label={tr(lang, "Load profile mode", "Mode profil beban", "負荷プロファイルモード")}>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={lp.mode === "synthetic"}
              onClick={() => updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, mode: "synthetic" } }))}
            >
              {tr(lang, "Synthetic Builder", "Profil Otomatis (Sintetis)", "合成プロファイル生成")}
            </button>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={lp.mode === "csv"}
              onClick={() => updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, mode: "csv" } }))}
            >
              {tr(lang, "Upload 8,760h CSV", "Unggah CSV 8.760 Jam", "8,760時間CSVアップロード")}
            </button>
          </div>

          {lp.mode === "synthetic" ? (
            <>
              <div className="fld">
                <label htmlFor="load-shape-preset">Preset Pola Harian (Standar Kelistrikan Indonesia)</label>
                <select
                  id="load-shape-preset"
                  value={activePresetId}
                  title={
                    activeIndonesiaPreset?.label ??
                    (activePresetId === "engine_default"
                      ? "Bawaan Mesin (Umum)"
                      : activePresetId === "custom"
                        ? "Kustom (Edit 24 Jam dan 12 Bulan)"
                        : activePresetId)
                  }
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
                  <p className="note" style={{ marginTop: "0.35rem" }}>
                    {activeIndonesiaPreset.shortNote}
                  </p>
                )}
              </div>

              <div className="fld" style={{ marginTop: "0.875rem" }}>
                <span className="lbl" style={{ display: "block", marginBottom: "0.375rem", fontSize: "0.875rem", fontWeight: 500 }}>
                  Metode Input Skala Beban
                </span>
                <div className="seg-group seg-full" role="group" aria-label="Metode input skala beban">
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={scalingMode === "peak_kw"}
                    onClick={() => handleScalingModeChange("peak_kw")}
                  >
                    Berdasarkan Daya Puncak (kW)
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    aria-pressed={scalingMode === "monthly_kwh"}
                    onClick={() => handleScalingModeChange("monthly_kwh")}
                  >
                    Berdasarkan Tagihan Bulanan (kWh/bulan)
                  </button>
                </div>
              </div>

              {scalingMode === "peak_kw" ? (
                <>
                  <RangeNumberField
                    id="load-peak"
                    label="Beban Puncak (Peak Load)"
                    unit="kW"
                    min={1}
                    step={10}
                    value={lp.peak_load_kw}
                    onChange={(v) => updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, peak_load_kw: v } }))}
                  />
                  <RangeNumberField
                    id="load-base"
                    label="Beban Dasar (Base Load)"
                    unit="kW"
                    min={0}
                    step={5}
                    value={lp.base_load_kw}
                    onChange={(v) => updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, base_load_kw: v } }))}
                  />
                  <p className="note" style={{ marginTop: "-0.25rem", marginBottom: "0.5rem" }}>
                    Otomatis {baseRatioPct}% dari puncak sesuai preset (dapat diubah manual)
                  </p>
                </>
              ) : (
                <div className="fld">
                  <label htmlFor="load-monthly-kwh">Konsumsi Bulanan dari Tagihan PLN (kWh/bulan)</label>
                  <input
                    id="load-monthly-kwh"
                    type="number"
                    min={100}
                    step={10000}
                    className="tabular-nums"
                    value={lp.target_monthly_kwh ?? 150000}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v > 0) {
                        updateProject((p) => ({
                          ...p,
                          load_profile: { ...p.load_profile, target_monthly_kwh: v },
                        }));
                      }
                    }}
                  />
                  <p className="note" style={{ marginTop: "0.35rem" }}>
                    Mesin otomatis menskalakan kurva 8.760 jam sehingga rata-rata konsumsi bulanan tepat sesuai tagihan dan menghitung daya puncak serta beban dasar hasilnya.
                  </p>
                </div>
              )}

              <div className="fld">
                <label htmlFor="load-seasonal-preset">Pola Musiman Tropis</label>
                <select
                  id="load-seasonal-preset"
                  value={activeSeasonalId}
                  title={
                    activeSeasonalId === "custom"
                      ? "Kustom 12 Bulan"
                      : TROPICAL_SEASONAL_PRESETS[activeSeasonalId].label
                  }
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

              <details className="more">
                <summary>Variasi Acak &amp; Pengaturan Lanjutan</summary>
                <p className="note" style={{ marginTop: "0.375rem" }}>
                  Atur variasi acak harian agar kurva tidak kaku, seed pengacak agar hasil tetap dapat diulang, dan faktor penurunan beban di akhir pekan (Sabtu-Minggu).
                </p>
                <div className="grid-2" style={{ marginTop: "0.5rem" }}>
                  <div className="fld">
                    <label htmlFor="load-noise">Derau Acak (Fraksi 0..0,99)</label>
                    <input
                      id="load-noise"
                      type="number"
                      step="0.01"
                      min={0}
                      max={0.99}
                      value={lp.noise_fraction}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, noise_fraction: v } }));
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="load-seed">Seed Deterministik</label>
                    <input
                      id="load-seed"
                      type="number"
                      step={1}
                      value={lp.seed}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, seed: Math.trunc(v) } }));
                      }}
                    />
                  </div>
                </div>
                <div className="fld">
                  <label htmlFor="load-weekend-factor">Faktor Akhir Pekan Sabtu-Minggu (0,00..1,50)</label>
                  <input
                    id="load-weekend-factor"
                    type="number"
                    step="0.05"
                    min={0}
                    max={1.5}
                    value={lp.weekend_factor ?? 1.0}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 0) {
                        updateProject((p) => ({ ...p, load_profile: { ...p.load_profile, weekend_factor: v } }));
                      }
                    }}
                  />
                </div>
              </details>

              <details className="more">
                <summary>Editor Pola Harian (24 Jam) &amp; Faktor Musiman (12 Bulan)</summary>
                <p className="note" style={{ marginTop: "0.375rem" }}>
                  Bobot jam (0,00 sampai 1,00+) menentukan interpolasi antara beban dasar dan beban puncak. Faktor bulanan mengalikan profil beban pada masing-masing bulan.
                </p>

                <fieldset style={{ marginTop: "0.75rem" }}>
                  <legend>Bobot Harian 24 Jam (00:00 sampai 23:00)</legend>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(5.25rem, 1fr))",
                      gap: "0.5rem",
                      marginTop: "0.5rem",
                    }}
                  >
                    {editableDaily.map((w, idx) => {
                      const hourLabel = `${String(idx).padStart(2, "0")}:00`;
                      return (
                        <div key={`hr-${idx}`} className="fld" style={{ marginTop: 0 }}>
                          <label htmlFor={`load-hr-${idx}`} className="tabular-nums" style={{ fontSize: "0.75rem" }}>
                            {hourLabel}
                          </label>
                          <input
                            id={`load-hr-${idx}`}
                            type="number"
                            step="0.05"
                            min={0}
                            max={2}
                            value={w}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) handleUpdateHourlyWeight(idx, v);
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset style={{ marginTop: "0.875rem" }}>
                  <legend>Faktor Musiman 12 Bulan (Jan sampai Des)</legend>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(5.25rem, 1fr))",
                      gap: "0.5rem",
                      marginTop: "0.5rem",
                    }}
                  >
                    {editableMonthly.map((mFactor, idx) => (
                      <div key={`mo-${idx}`} className="fld" style={{ marginTop: 0 }}>
                        <label htmlFor={`load-mo-${idx}`} style={{ fontSize: "0.75rem" }}>
                          {MONTH_NAMES[idx]}
                        </label>
                        <input
                          id={`load-mo-${idx}`}
                          type="number"
                          step="0.05"
                          min={0}
                          max={3}
                          value={mFactor}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) handleUpdateMonthlyFactor(idx, v);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </fieldset>
              </details>
            </>
          ) : (
            <div className="fld">
              <label htmlFor="load-csv-file">Pilih Berkas CSV (8.760 Baris)</label>
              <input
                id="load-csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvUpload(e.target.files?.[0])}
              />
              <p className="note" style={{ marginTop: "0.5rem" }}>
                Format didukung: 1 kolom nilai kW atau 2 kolom (<code>waktu,load_kw</code>). Tidak boleh ada nilai kosong atau negatif.
              </p>
              {lp.csv_filename && <p className="note">Berkas termuat: <strong>{lp.csv_filename}</strong></p>}
            </div>
          )}

          <div className="row">
            <button type="button" className="btn primary" disabled={loading} onClick={() => void handlePreview()}>
              {loading
                ? tr(lang, "Validating Load...", "Lagi Memvalidasi Beban...", "負荷データを検証中...")
                : tr(lang, "Preview & Validate Load", "Cek & Validasi Beban", "負荷プレビュー・検証")}
            </button>
          </div>
        </section>

        <section aria-labelledby="h-load-out">
          <h2 id="h-load-out" style={{ marginTop: 0 }}>
            {tr(lang, "Load Profile Preview", "Pratinjau Profil Beban", "負荷プロファイルプレビュー")}
          </h2>

          {loading && (
            <div className="state" role="status">
              <p>{tr(lang, "Validating 8,760-step load series in calculation engine...", "Lagi memvalidasi deret beban 8.760 jam di mesin hitung...", "計算エンジンで8,760ステップの負荷系列を検証中...")}</p>
              {slow && <p className="note" style={{ marginTop: "0.75rem" }}>{slowEngineNoteFor(lang)}</p>}
            </div>
          )}

          {!loading && errorMsg && (
            <div className="state bad" role="alert">
              <h3>{tr(lang, "Load data is not valid yet", "Data beban belum valid nih", "負荷データにエラーがあります")}</h3>
              <p>{errorMsg}</p>
            </div>
          )}

          {!loading && !errorMsg && !loadPreview && (
            <div className="state">
              <h3>{tr(lang, "No load preview yet", "Belum ada pratinjau beban", "負荷プレビューがまだありません")}</h3>
              <p>
                {tr(
                  lang,
                  'Press "Preview & Validate Load" to view the 24-hour average daily curve and 8,760-hour heatmap.',
                  'Klik "Cek & Validasi Beban" buat lihat kurva harian rata-rata dan heatmap 8.760 jam.',
                  '「負荷プレビュー・検証」を押すと、24時間平均負荷曲線と8,760時間ヒートマップが表示されます。',
                )}
              </p>
            </div>
          )}

          {!loading && loadPreview && (
            <>
              <div className="kpis">
                <div className="kpi">
                  <span className="kpi-title">Total Energi Beban</span>
                  <b className="accent tabular-nums">{formatNumber(loadPreview.summary.total_load_kwh / 1000, lang, 1)} MWh/thn</b>
                  <span className="tabular-nums">{formatNumber(loadPreview.summary.steps_count, lang, 0)} jam</span>
                </div>
                <div className="kpi">
                  <span className="kpi-title">Beban Puncak</span>
                  <b className="tabular-nums">{formatNumber(loadPreview.summary.peak_load_kw, lang, 1)} kW</b>
                  <span className="tabular-nums">Min: {formatNumber(loadPreview.summary.min_load_kw, lang, 1)} kW</span>
                </div>
                <div className="kpi">
                  <span className="kpi-title">Rata-rata &amp; Load Factor</span>
                  <b className="tabular-nums">{formatNumber(loadPreview.summary.average_load_kw, lang, 1)} kW</b>
                  <span className="tabular-nums">Load factor: {formatPercent(loadPreview.summary.load_factor, lang, 1)}</span>
                </div>
                {typeof loadPreview.summary.wbp_share_pct === "number" && (
                  <div className="kpi">
                    <span className="kpi-title">Rasio WBP vs LWBP</span>
                    <b className="tabular-nums">
                      {formatNumber(loadPreview.summary.wbp_share_pct, lang, 1)}% / {formatNumber(loadPreview.summary.lwbp_share_pct ?? 100 - loadPreview.summary.wbp_share_pct, lang, 1)}%
                    </b>
                    <span className="tabular-nums">
                      WBP: {formatNumber((loadPreview.summary.wbp_energy_kwh ?? 0) / 1000, lang, 1)} MWh | LWBP: {formatNumber((loadPreview.summary.lwbp_energy_kwh ?? 0) / 1000, lang, 1)} MWh
                    </span>
                  </div>
                )}
              </div>

              <div className="sec chart-card">
                <div className="chart-head">
                  <h3>Profil Beban Harian Rata-rata (24 Jam)</h3>
                  <span className="chip">kW</span>
                </div>
                <EChart option={dailyOption} height={260} ariaLabel="Grafik profil beban harian rata-rata 24 jam." />
              </div>

              <div className="sec chart-card">
                <div className="chart-head">
                  <h3>Peta Panas Beban Tahunan (365 Hari x 24 Jam)</h3>
                  <span className="chip">kW</span>
                </div>
                <EChart option={heatmapOption} height={320} ariaLabel="Peta panas beban listrik sepanjang 8.760 jam." />
              </div>
            </>
          )}
        </section>
      </div>
    </HybridShell>
  );
}
