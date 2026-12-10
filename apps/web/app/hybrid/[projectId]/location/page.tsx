"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { use, useEffect, useMemo, useRef, useState } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import ParameterProvenanceIcon from "@/components/hybrid/ParameterProvenanceIcon";
import ProjectReviewBar from "@/components/hybrid/ProjectReviewBar";
import UnsavedChangesDialog from "@/components/hybrid/UnsavedChangesDialog";
import WarmParameterDrawer from "@/components/hybrid/WarmParameterDrawer";
import WarmStatusIcon from "@/components/hybrid/WarmStatusIcon";
import { IconChevronDown, IconClose, IconCopy, IconMapPin, IconSearch, IconSliders } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { getActiveComponents } from "@/lib/active-components";
import { ApiError } from "@/lib/api";
import { formatNumber, slowEngineNoteFor } from "@/lib/format";
import { fetchHybridPresets, previewHybridWeather } from "@/lib/hybrid-api";
import { registerHybridNavGuard } from "@/lib/hybrid-steps";
import type { HybridPresetsResponse, HybridProjectConfig } from "@/lib/hybrid-types";
import {
  formatCoordinatePair,
  parseCoordinateInput,
  searchLocationsNominatim,
  suggestIndonesiaTimezone,
  type GeocodeSuggestion,
} from "@/lib/location-utils";
import { tr, usePreferences } from "@/lib/preferences";
import { getProjectCollabMeta, isProjectLockedStatus } from "@/lib/supabase-collaboration";
import { getProjectRole } from "@/lib/supabase-hybrid-sync";
import { stripRealDataTag } from "@/lib/system-design-helpers";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";
import { parseWeatherFileContent } from "@/lib/weather-file-utils";

const LocationMapPicker = dynamic(() => import("@/components/hybrid/LocationMapPicker"), {
  ssr: false,
  loading: () => (
    <div className="state" role="status" style={{ minHeight: "17.5rem", display: "grid", placeItems: "center" }}>
      <p>Memuat peta interaktif OpenStreetMap&hellip;</p>
    </div>
  ),
});

const FALLBACK_LOCATIONS = [
  { id: "jakarta", name: "Jakarta (Jawa Barat)", latitude: -6.20, longitude: 106.80, elevation_m: 12, timezone: "Asia/Jakarta" },
  { id: "cikarang", name: "Cikarang Kawasan Industri", latitude: -6.28, longitude: 107.15, elevation_m: 25, timezone: "Asia/Jakarta" },
  { id: "surabaya", name: "Surabaya (Jawa Timur)", latitude: -7.25, longitude: 112.75, elevation_m: 5, timezone: "Asia/Jakarta" },
  { id: "medan", name: "Medan (Sumatera Utara)", latitude: 3.59, longitude: 98.67, elevation_m: 25, timezone: "Asia/Jakarta" },
  { id: "makassar", name: "Makassar (Sulawesi Selatan)", latitude: -5.14, longitude: 119.43, elevation_m: 8, timezone: "Asia/Makassar" },
  { id: "kupang", name: "Kupang (NTT)", latitude: -10.17, longitude: 123.61, elevation_m: 45, timezone: "Asia/Makassar" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default function HybridLocationPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const router = useRouter();
  const {
    project,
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

  const [presets, setPresets] = useState<HybridPresetsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [visualMode, setVisualMode] = useState<"split" | "map" | "chart">("split");
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const [accLocOpen, setAccLocOpen] = useState(true);
  const [accPresetOpen, setAccPresetOpen] = useState(false);
  const [accManualOpen, setAccManualOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeocodeSuggestion[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  const [pasteInput, setPasteInput] = useState("");
  const [pasteError, setPasteError] = useState("");
  const [uploadError, setUploadError] = useState("");

  const [draftMeta, setDraftMeta] = useState<{
    project_name: string;
    latitude: number;
    longitude: number;
    elevation_m: number | null;
    timezone: string;
    weather_source: HybridProjectConfig["simulation"]["weather_source"];
    weather_data: HybridProjectConfig["simulation"]["weather_data"];
    weather_filename: HybridProjectConfig["simulation"]["weather_filename"];
  } | null>(null);

  const paramTriggerRef = useRef<HTMLButtonElement>(null);
  const infoWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchHybridPresets().then(setPresets).catch(() => {});
  }, []);

  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [loading]);

  const locationDirty = isTabDirty("location");
  const isViewer = project ? getProjectRole(project.id) === "viewer" : false;
  const collabMeta = project ? getProjectCollabMeta(project.id) : null;
  const isLocked = collabMeta ? isProjectLockedStatus(collabMeta.status) : false;
  const isReadOnly = isViewer || isLocked;

  useEffect(() => {
    return registerHybridNavGuard((href: string) => {
      if (!locationDirty || isReadOnly) return false;
      setPendingHref(href);
      return true;
    });
  }, [locationDirty, isReadOnly]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (locationDirty && !isReadOnly) saveDraft();
      }
      if (e.key === "Escape" && infoOpen) setInfoOpen(false);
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
  }, [locationDirty, isReadOnly, saveDraft, infoOpen]);

  useEffect(() => {
    if (project && drawerOpen) {
      setDraftMeta({
        project_name: project.project.project_name,
        latitude: project.project.latitude,
        longitude: project.project.longitude,
        elevation_m: project.project.elevation_m,
        timezone: project.project.timezone,
        weather_source: project.simulation.weather_source,
        weather_data: project.simulation.weather_data,
        weather_filename: project.simulation.weather_filename,
      });
    }
  }, [drawerOpen, project]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError("");
      setHasSearched(false);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError("");

    const timer = window.setTimeout(async () => {
      try {
        const list = await searchLocationsNominatim(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setSearchResults(list);
          setHasSearched(true);
          setSearchLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setSearchResults([]);
        setHasSearched(true);
        setSearchLoading(false);
        setSearchError(
          err instanceof Error
            ? err.message
            : "Tidak dapat menghubungi layanan geocoding OpenStreetMap Nominatim. Gunakan preset kota atau koordinat manual.",
        );
      }
    }, 550);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const weatherPreview = project?.weatherPreview ?? null;

  const weatherOption = useMemo<EChartsOption>(() => {
    if (!weatherPreview) return {};
    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { color: colors.text, fontSize: 12 } },
      grid: { left: 48, right: 48, top: 44, bottom: 28 },
      xAxis: { type: "category", data: MONTHS, axisLabel: { color: colors.muted, fontSize: 12 } },
      yAxis: [
        { type: "value", name: "kWh/m2", nameTextStyle: { color: colors.muted }, axisLabel: { color: colors.muted, fontSize: 12 }, splitLine: { lineStyle: { color: colors.border } } },
        { type: "value", name: "C", nameTextStyle: { color: colors.muted }, axisLabel: { color: colors.muted, fontSize: 12 }, splitLine: { show: false } },
      ],
      series: [
        { name: "GHI (kWh/m2)", type: "bar", color: colors.pv, data: weatherPreview.monthly.map((m) => m.ghi_kwh_m2) },
        { name: "DNI (kWh/m2)", type: "bar", color: colors.bess, data: weatherPreview.monthly.map((m) => m.dni_kwh_m2) },
        { name: "Suhu Rata-rata (C)", type: "line", yAxisIndex: 1, color: colors.biomass, data: weatherPreview.monthly.map((m) => m.avg_temp_c) },
      ],
    };
  }, [weatherPreview, colors]);

  if (!ready) {
    return <div className="state"><p>Memuat proyek&hellip;</p></div>;
  }
  if (!project) {
    return <MissingProjectState />;
  }

  const currentProject = project;
  const locations = presets?.location_presets ?? FALLBACK_LOCATIONS;
  const active = getActiveComponents(currentProject);
  const formattedActiveCoords = formatCoordinatePair(currentProject.project.latitude, currentProject.project.longitude, 4);

  const dm = draftMeta ?? {
    project_name: currentProject.project.project_name,
    latitude: currentProject.project.latitude,
    longitude: currentProject.project.longitude,
    elevation_m: currentProject.project.elevation_m,
    timezone: currentProject.project.timezone,
    weather_source: currentProject.simulation.weather_source,
    weather_data: currentProject.simulation.weather_data,
    weather_filename: currentProject.simulation.weather_filename,
  };

  function applyCoordinatesToProject(nextLat: number, nextLon: number, sourceLabel?: string) {
    const suggestedTz = suggestIndonesiaTimezone(nextLat, nextLon);
    updateProject((p) => ({
      ...p,
      project: {
        ...p.project,
        latitude: nextLat,
        longitude: nextLon,
        timezone: suggestedTz ?? p.project.timezone,
      },
      weatherPreview: null,
    }));
    if (sourceLabel) {
      const tzNote = suggestedTz ? ` (${suggestedTz})` : "";
      pushToast(`Lokasi diperbarui ke ${sourceLabel}: ${formatCoordinatePair(nextLat, nextLon, 4)}${tzNote}.`, "success");
    }
  }

  function applyCoordinatesToDraft(nextLat: number, nextLon: number, sourceLabel?: string) {
    const suggestedTz = suggestIndonesiaTimezone(nextLat, nextLon);
    setDraftMeta({
      ...dm,
      latitude: nextLat,
      longitude: nextLon,
      timezone: suggestedTz ?? dm.timezone,
    });
    if (sourceLabel) {
      pushToast(`Koordinat disiapkan dari ${sourceLabel}: ${formatCoordinatePair(nextLat, nextLon, 4)}.`, "info");
    }
  }

  async function handleCopyCoordinates() {
    try {
      await navigator.clipboard.writeText(formattedActiveCoords);
      pushToast(`Koordinat ${formattedActiveCoords} disalin ke papan klip.`, "success");
    } catch {
      pushToast(`Salin manual koordinat: ${formattedActiveCoords}`, "info");
    }
  }

  function handleApplyPasteInput(rawText: string) {
    const parsed = parseCoordinateInput(rawText);
    if (!parsed.ok) {
      setPasteError(parsed.error);
      return;
    }
    setPasteError("");
    setPasteInput(`${parsed.data.latitude}, ${parsed.data.longitude}`);
    applyCoordinatesToDraft(parsed.data.latitude, parsed.data.longitude, "koordinat tempel");
  }

  async function handleWeatherFileUpload(file: File | undefined) {
    if (!file) return;
    setUploadError("");
    setErrorMsg("");
    try {
      const text = await file.text();
      const parsed = parseWeatherFileContent(text, file.name);
      const nextLat = parsed.locationMeta?.latitude ?? dm.latitude;
      const nextLon = parsed.locationMeta?.longitude ?? dm.longitude;
      const nextElev = parsed.locationMeta?.elevation_m ?? dm.elevation_m;
      const suggestedTz = suggestIndonesiaTimezone(nextLat, nextLon);

      setDraftMeta({
        ...dm,
        latitude: nextLat,
        longitude: nextLon,
        elevation_m: nextElev,
        timezone: suggestedTz ?? dm.timezone,
        weather_source: "custom_json",
        weather_data: parsed.weatherData,
        weather_filename: file.name,
      });
      pushToast(`Berkas cuaca "${file.name}" (8.760 jam) siap. Klik Terapkan Perubahan untuk validasi.`, "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal membaca berkas cuaca kustom.";
      setUploadError(msg);
      pushToast(msg, "error");
    }
  }

  async function fetchWeatherFor(targetCfg: HybridProjectConfig) {
    const isCustom = targetCfg.simulation.weather_source === "custom_json";
    if (isCustom && !targetCfg.simulation.weather_data) {
      const msg = "Silakan unggah berkas cuaca kustom (CSV, JSON, atau EPW 8.760 jam) terlebih dahulu.";
      setErrorMsg(msg);
      pushToast(msg, "error");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const preview = await previewHybridWeather(targetCfg);
      updateProject((p) => ({
        ...p,
        project: {
          ...p.project,
          elevation_m: preview.weather_source.elevation_m ?? p.project.elevation_m,
        },
        weatherPreview: preview,
      }));
      pushToast(
        isCustom
          ? tr(lang, "8,760-hour custom weather data validated by the engine.", "Data cuaca kustom 8.760 jam lolos validasi mesin.", "8,760時間のカスタム気象データがエンジンで検証されました。")
          : tr(lang, "PVGIS v5.3 TMY weather data fetched.", "Data cuaca PVGIS v5.3 TMY berhasil ditarik.", "PVGIS v5.3 TMY 気象データを取得しました。"),
        "success",
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg([...err.problems.general, ...Object.values(err.problems.fields)].join(" "));
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : tr(lang, "Failed to fetch weather data.", "Gagal mengambil data cuaca.", "気象データの取得に失敗しました。"),
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleApplyDrawer() {
    if (isReadOnly) return;
    const nextProject: HybridProjectConfig = {
      ...currentProject,
      project: {
        ...currentProject.project,
        project_name: dm.project_name,
        latitude: dm.latitude,
        longitude: dm.longitude,
        elevation_m: dm.elevation_m,
        timezone: dm.timezone,
      },
      simulation: {
        ...currentProject.simulation,
        weather_source: dm.weather_source,
        weather_data: dm.weather_data,
        weather_filename: dm.weather_filename,
      },
      weatherPreview: null,
    };
    updateProject(() => nextProject);
    await fetchWeatherFor(nextProject);
  }

  const validLabel = weatherPreview
    ? tr(lang, "Weather data ready", "Data cuaca tersedia", "気象データ準備完了")
    : tr(lang, "Weather not fetched yet", "Data cuaca belum ditarik", "気象データ未取得");
  const saveStatusLabel = locationDirty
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
        {/* Lapis 2: Lokasi & Sumber Cuaca (terbuka default) */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accLocOpen}
            onClick={() => setAccLocOpen((prev) => !prev)}
          >
            <span>{tr(lang, "Location & Weather Source", "Lokasi & Sumber Cuaca", "地点・気象データソース")}</span>
            <IconChevronDown size={14} />
          </button>

          {accLocOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-loc-name">{tr(lang, "Project Name", "Nama Proyek", "プロジェクト名")}</label>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <input
                  id="wm-loc-name"
                  type="text"
                  className="wm-input"
                  value={dm.project_name}
                  onChange={(e) => setDraftMeta({ ...dm, project_name: e.target.value })}
                />
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-loc-search">{tr(lang, "Search City / Industrial Estate", "Cari Kota / Kawasan", "都市・工業団地検索")}</label>
                  <ParameterProvenanceIcon source="external" note="OpenStreetMap Nominatim" />
                </div>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  <input
                    id="wm-loc-search"
                    type="search"
                    className="wm-input"
                    placeholder="Cikarang, Gresik, Morowali..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    autoComplete="off"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="wm-icon-circle-btn"
                      aria-label={tr(lang, "Clear search", "Bersihkan pencarian", "検索クリア")}
                      onClick={() => {
                        setSearchQuery("");
                        setSearchResults([]);
                        setSearchError("");
                        setHasSearched(false);
                      }}
                    >
                      <IconClose size={14} />
                    </button>
                  )}
                </div>
                {searchLoading && (
                  <p className="note" style={{ fontSize: "0.75rem" }}>
                    <IconSearch size={12} /> Mencari &ldquo;{searchQuery.trim()}&rdquo;&hellip;
                  </p>
                )}
                {!searchLoading && searchError && <p className="err" role="alert">{searchError}</p>}
                {!searchLoading && !searchError && hasSearched && searchResults.length === 0 && (
                  <p className="note" style={{ fontSize: "0.75rem" }}>Lokasi belum ditemukan. Coba kata kunci lain atau klik peta.</p>
                )}
                {!searchLoading && searchResults.length > 0 && (
                  <ul className="search-results-list" role="listbox" aria-label="Hasil pencarian lokasi" style={{ maxHeight: "12rem" }}>
                    {searchResults.map((item) => (
                      <li key={item.id} className="search-result-item" role="option" aria-selected="false">
                        <button
                          type="button"
                          className="search-result-btn"
                          onClick={() => {
                            applyCoordinatesToDraft(item.latitude, item.longitude, item.shortName);
                            setSearchQuery(item.shortName);
                            setSearchResults([]);
                            setHasSearched(false);
                          }}
                        >
                          <span className="search-result-top">
                            <span className="search-result-title">{item.shortName}</span>
                            <span className="search-result-coords">{formatCoordinatePair(item.latitude, item.longitude, 3)}</span>
                          </span>
                          <span className="search-result-sub">{item.displayName}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <span>{tr(lang, "Weather Source", "Sumber Cuaca", "気象ソース")}</span>
                  <ParameterProvenanceIcon
                    source={dm.weather_source === "pvgis_tmy" ? "external" : "user"}
                    note={dm.weather_source === "pvgis_tmy" ? "PVGIS v5.3 TMY" : "Berkas kustom 8.760 jam"}
                  />
                </div>
                <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Weather source", "Sumber cuaca", "気象ソース")} style={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                  <button
                    type="button"
                    className="wm-seg-btn"
                    aria-pressed={dm.weather_source === "pvgis_tmy"}
                    onClick={() => setDraftMeta({ ...dm, weather_source: "pvgis_tmy" })}
                  >
                    PVGIS TMY
                  </button>
                  <button
                    type="button"
                    className="wm-seg-btn"
                    aria-pressed={dm.weather_source === "custom_json"}
                    onClick={() => setDraftMeta({ ...dm, weather_source: "custom_json" })}
                  >
                    {tr(lang, "Custom File", "Berkas Kustom", "カスタム")}
                  </button>
                </div>
              </div>

              {dm.weather_source === "custom_json" && (
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-loc-weather-file">CSV / JSON / EPW (8.760 Jam)</label>
                    <ParameterProvenanceIcon source="user" />
                  </div>
                  <input
                    id="wm-loc-weather-file"
                    type="file"
                    accept=".csv,.json,.epw,text/csv,application/json,text/plain"
                    className="wm-input"
                    onChange={(e) => void handleWeatherFileUpload(e.target.files?.[0])}
                  />
                  {dm.weather_filename && (
                    <p className="note" style={{ fontSize: "0.75rem" }}>
                      Berkas: <strong>{dm.weather_filename}</strong>
                    </p>
                  )}
                  {uploadError && <p className="err" role="alert">{uploadError}</p>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Lapis 3: Preset Kota & Tempel Koordinat */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accPresetOpen}
            onClick={() => setAccPresetOpen((prev) => !prev)}
          >
            <span>Preset Kota &amp; Tempel</span>
            <span className="wm-accordion-summary">{formatCoordinatePair(dm.latitude, dm.longitude, 2)}</span>
          </button>
          {accPresetOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-loc-preset">Preset Kota Indonesia</label>
                  <ParameterProvenanceIcon source="default" note="Koordinat referensi kota Indonesia" />
                </div>
                <select
                  id="wm-loc-preset"
                  className="wm-select"
                  defaultValue=""
                  onChange={(e) => {
                    const hit = locations.find((l) => l.id === e.target.value);
                    if (!hit) return;
                    setDraftMeta({
                      ...dm,
                      latitude: hit.latitude,
                      longitude: hit.longitude,
                      elevation_m: hit.elevation_m,
                      timezone: hit.timezone,
                    });
                  }}
                >
                  <option value="">Pilih kota preset...</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {stripRealDataTag(l.name)} ({l.latitude}, {l.longitude})
                    </option>
                  ))}
                </select>
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-loc-paste">Tempel Koordinat / Google Maps</label>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <div style={{ display: "flex", gap: "0.35rem" }}>
                  <input
                    id="wm-loc-paste"
                    type="text"
                    className="wm-input"
                    placeholder="-6.2834, 107.1521"
                    value={pasteInput}
                    onChange={(e) => {
                      setPasteInput(e.target.value);
                      if (pasteError) setPasteError("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleApplyPasteInput(pasteInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="wm-param-toggle"
                    onClick={() => handleApplyPasteInput(pasteInput)}
                  >
                    OK
                  </button>
                </div>
                {pasteError && <p className="err" role="alert">{pasteError}</p>}
              </div>
            </div>
          )}
        </div>

        {/* Lapis 3: Koordinat Manual & Zona Waktu */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accManualOpen}
            onClick={() => setAccManualOpen((prev) => !prev)}
          >
            <span>Koordinat Manual &amp; Zona</span>
            <span className="wm-accordion-summary">{dm.timezone}</span>
          </button>
          {accManualOpen && (
            <div className="wm-drawer-acc-content">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-loc-lat">Lintang</label>
                    <ParameterProvenanceIcon source="user" />
                  </div>
                  <input
                    id="wm-loc-lat"
                    type="number"
                    className="wm-input"
                    step="0.0001"
                    min={-90}
                    max={90}
                    value={dm.latitude}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= -90 && v <= 90) {
                        const tz = suggestIndonesiaTimezone(v, dm.longitude);
                        setDraftMeta({ ...dm, latitude: v, timezone: tz ?? dm.timezone });
                      }
                    }}
                  />
                </div>
                <div className="wm-field">
                  <div className="wm-field-label-row">
                    <label htmlFor="wm-loc-lon">Bujur</label>
                    <ParameterProvenanceIcon source="user" />
                  </div>
                  <input
                    id="wm-loc-lon"
                    type="number"
                    className="wm-input"
                    step="0.0001"
                    min={-180}
                    max={180}
                    value={dm.longitude}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= -180 && v <= 180) {
                        const tz = suggestIndonesiaTimezone(dm.latitude, v);
                        setDraftMeta({ ...dm, longitude: v, timezone: tz ?? dm.timezone });
                      }
                    }}
                  />
                </div>
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-loc-tz">Zona Waktu Lokal</label>
                  <ParameterProvenanceIcon source="default" />
                </div>
                <select
                  id="wm-loc-tz"
                  className="wm-select"
                  value={dm.timezone}
                  onChange={(e) => setDraftMeta({ ...dm, timezone: e.target.value })}
                >
                  <option value="Asia/Jakarta">WIB (Asia/Jakarta, UTC+7)</option>
                  <option value="Asia/Makassar">WITA (Asia/Makassar, UTC+8)</option>
                  <option value="Asia/Jayapura">WIT (Asia/Jayapura, UTC+9)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </WarmParameterDrawer>

      <div className={`wm-workspace${drawerOpen ? " is-shifted" : ""}`}>
        {/* Compact Single-Row Page Header */}
        <header className="wm-page-head no-print">
          <div className="wm-page-head-left">
            <h1 className="wm-page-title">{tr(lang, "Location & Weather", "Lokasi & Cuaca", "地点・気象")}</h1>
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
              {tr(lang, "Click to set site & weather", "Klik untuk atur lokasi", "クリックして地点設定")}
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
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <span className="note tabular-nums" style={{ fontSize: "0.75rem" }}>{formattedActiveCoords}</span>
                    <button type="button" className="btn ghost btn-sm" onClick={() => void handleCopyCoordinates()}>
                      <IconCopy size={13} /> {tr(lang, "Copy", "Salin", "コピー")}
                    </button>
                  </div>
                  {lastSavedAt && (
                    <p className="note" style={{ fontSize: "0.75rem" }}>
                      Terakhir disimpan: {new Date(lastSavedAt).toLocaleString("id-ID")}
                    </p>
                  )}
                  <ProjectReviewBar project={currentProject} activeStep="location" />
                </div>
              )}
            </div>
          </div>

          <div className="wm-page-head-right">
            <WarmStatusIcon variant={weatherPreview ? "valid" : "neutral"} label={validLabel} />
            <WarmStatusIcon variant={locationDirty ? "unsaved" : "valid"} label={saveStatusLabel} />
            <button
              type="button"
              className="wm-btn-primary"
              disabled={!locationDirty || isReadOnly}
              aria-disabled={!locationDirty || isReadOnly}
              onClick={saveDraft}
            >
              {tr(lang, "Save", "Simpan", "保存")}
            </button>
          </div>
        </header>

        {!active.pv && (
          <div className="warn" role="note" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
            <p style={{ margin: 0 }}>
              {tr(
                lang,
                "Solar PV is currently disabled. Solar irradiation data on this page is optional.",
                "Solar PV saat ini non-aktif. Data iradiasi surya di halaman ini bersifat opsional.",
                "現在Solar PVは無効です。日射気象データは任意です。",
              )}
            </p>
          </div>
        )}

        {/* Unified KPI Card */}
        <section className="wm-kpi-card" aria-label={tr(lang, "Location and weather summary", "Ringkasan lokasi dan cuaca", "地点・気象サマリー")}>
          {weatherPreview ? (
            <>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">GHI Tahunan</span>
                <strong className="wm-kpi-value">{formatNumber(weatherPreview.annual_summary.total_ghi_kwh_m2, lang, 0)} kWh/m2</strong>
                <span className="wm-kpi-sub">{weatherPreview.weather_source.dataset ?? "PVGIS-ERA5"}</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">DNI Tahunan</span>
                <strong className="wm-kpi-value">{formatNumber(weatherPreview.annual_summary.total_dni_kwh_m2, lang, 0)} kWh/m2</strong>
                <span className="wm-kpi-sub">DHI: {formatNumber(weatherPreview.annual_summary.total_dhi_kwh_m2, lang, 0)} kWh/m2</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Suhu Udara Rata-rata</span>
                <strong className="wm-kpi-value">{formatNumber(weatherPreview.annual_summary.avg_temp_c, lang, 1)} C</strong>
                <span className="wm-kpi-sub">Min {weatherPreview.annual_summary.min_temp_c} C / Maks {weatherPreview.annual_summary.max_temp_c} C</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Elevasi &amp; Angin</span>
                <strong className="wm-kpi-value">{weatherPreview.weather_source.elevation_m ?? "-"} m</strong>
                <span className="wm-kpi-sub">Angin rata-rata {weatherPreview.annual_summary.avg_wind_m_s} m/s</span>
              </div>
            </>
          ) : (
            <>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Koordinat Aktif</span>
                <strong className="wm-kpi-value" style={{ fontSize: "1.125rem" }}>{formattedActiveCoords}</strong>
                <span className="wm-kpi-sub">{currentProject.project.timezone}</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Sumber Cuaca</span>
                <strong className="wm-kpi-value" style={{ fontSize: "1.125rem" }}>
                  {currentProject.simulation.weather_source === "pvgis_tmy" ? "PVGIS v5.3 TMY" : "Berkas Kustom"}
                </strong>
                <span className="wm-kpi-sub">Deret 8.760 jam</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Elevasi</span>
                <strong className="wm-kpi-value">{currentProject.project.elevation_m ?? "-"} m</strong>
                <span className="wm-kpi-sub">Diatas permukaan laut</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">Status Cuaca</span>
                <strong className="wm-kpi-value" style={{ fontSize: "1.125rem" }}>Belum ditarik</strong>
                <span className="wm-kpi-sub">Klik Parameter atau Tarik Data</span>
              </div>
            </>
          )}
        </section>

        {loading && (
          <div className="state" role="status" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
            <p>{tr(lang, "Contacting calculation engine and PVGIS v5.3 TMY...", "Menghubungi mesin hitung dan PVGIS v5.3 TMY...", "計算エンジンおよび PVGIS v5.3 TMY に接続中...")}</p>
            {slow && <p className="note" style={{ marginTop: "0.5rem" }}>{slowEngineNoteFor(lang)}</p>}
          </div>
        )}

        {!loading && errorMsg && (
          <div className="state bad" role="alert" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
            <h3>{tr(lang, "Failed to fetch weather data", "Gagal mengambil data cuaca", "気象データの取得に失敗しました")}</h3>
            <p>{errorMsg}</p>
          </div>
        )}

        {/* Primary Visualization Card (Peta + Grafik Bulanan) */}
        <section className="wm-chart-card" aria-labelledby="wm-loc-viz-title">
          <div className="wm-chart-head">
            <h2 id="wm-loc-viz-title" className="wm-chart-title">
              {tr(lang, "Site Map & Monthly Irradiance", "Peta Lokasi & Radiasi Bulanan", "地点マップ・月別日射量")}
            </h2>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Visual view", "Mode tampilan", "表示切替")}>
                <button type="button" className="wm-seg-btn" aria-pressed={visualMode === "split"} onClick={() => setVisualMode("split")}>
                  {tr(lang, "Split", "Peta & Grafik", "両方")}
                </button>
                <button type="button" className="wm-seg-btn" aria-pressed={visualMode === "map"} onClick={() => setVisualMode("map")}>
                  {tr(lang, "Map", "Peta", "地図")}
                </button>
                <button type="button" className="wm-seg-btn" aria-pressed={visualMode === "chart"} onClick={() => setVisualMode("chart")}>
                  {tr(lang, "Chart", "Grafik", "グラフ")}
                </button>
              </div>
              {!weatherPreview && (
                <button
                  type="button"
                  className="wm-btn-primary"
                  disabled={loading}
                  onClick={() => void fetchWeatherFor(currentProject)}
                >
                  {tr(lang, "Fetch Weather", "Tarik Data Cuaca", "気象データ取得")}
                </button>
              )}
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gap: "1rem",
              gridTemplateColumns: visualMode === "split" ? "repeat(auto-fit, minmax(300px, 1fr))" : "1fr",
              alignItems: "start",
            }}
          >
            {visualMode !== "chart" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <LocationMapPicker
                  latitude={currentProject.project.latitude}
                  longitude={currentProject.project.longitude}
                  onChange={(nextLat, nextLon) => applyCoordinatesToProject(nextLat, nextLon)}
                />
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                  <span className="note tabular-nums" style={{ fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                    <IconMapPin size={13} /> {formattedActiveCoords}
                  </span>
                  <button type="button" className="btn ghost btn-sm" onClick={() => void handleCopyCoordinates()}>
                    <IconCopy size={13} /> {tr(lang, "Copy Coordinates", "Salin Koordinat", "座標コピー")}
                  </button>
                </div>
              </div>
            )}

            {visualMode !== "map" && (
              <div>
                {weatherPreview ? (
                  <EChart
                    option={weatherOption}
                    height={310}
                    ariaLabel="Grafik irradiansi GHI, DNI, dan suhu udara rata-rata bulanan dari PVGIS TMY."
                  />
                ) : (
                  <div className="state" style={{ minHeight: "310px", display: "grid", placeItems: "center", textAlign: "center", borderRadius: "12px" }}>
                    <div>
                      <p style={{ marginBottom: "0.75rem" }}>
                        {tr(
                          lang,
                          "Fetch PVGIS TMY or upload a custom weather file to view monthly solar irradiance and temperature.",
                          "Tarik data cuaca PVGIS TMY atau unggah berkas kustom untuk melihat grafik radiasi dan suhu bulanan.",
                          "PVGIS TMY を取得するかカスタム気象ファイルをアップロードして月別グラフを表示します。",
                        )}
                      </p>
                      <button
                        type="button"
                        className="wm-btn-primary"
                        disabled={loading}
                        onClick={() => void fetchWeatherFor(currentProject)}
                      >
                        {tr(lang, "Fetch PVGIS Weather Data", "Tarik Data Cuaca PVGIS", "PVGIS気象データを取得")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Secondary Details (Collapsed Accordion by Default) */}
        <section className="wm-accordion">
          <button
            type="button"
            className="wm-accordion-trigger"
            aria-expanded={detailsOpen}
            aria-controls="wm-loc-details-panel"
            onClick={() => setDetailsOpen((prev) => !prev)}
          >
            <span className="wm-accordion-left">
              <IconChevronDown size={15} />
              <span>{tr(lang, "Monthly Irradiance & Temperature Table", "Tabel Detail Radiasi & Suhu Bulanan", "月別日射量・気温データ表")}</span>
            </span>
            <span className="wm-accordion-summary">
              {weatherPreview ? `12 bln · ${weatherPreview.weather_source.period ?? "TMY"}` : currentProject.project.timezone}
            </span>
          </button>

          {detailsOpen && (
            <div id="wm-loc-details-panel" className="wm-accordion-body">
              {weatherPreview ? (
                <div style={{ overflowX: "auto", marginTop: "1rem" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--muted)", textAlign: "left" }}>
                        <th style={{ padding: "0.45rem 0.5rem" }}>Bulan</th>
                        <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>GHI (kWh/m2)</th>
                        <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>DNI (kWh/m2)</th>
                        <th style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>Suhu Rata-rata (C)</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {weatherPreview.monthly.map((m, idx) => (
                        <tr key={idx} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "0.45rem 0.5rem", fontWeight: 500 }}>{MONTHS[idx]}</td>
                          <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.ghi_kwh_m2, lang, 1)}</td>
                          <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.dni_kwh_m2, lang, 1)}</td>
                          <td style={{ padding: "0.45rem 0.5rem", textAlign: "right" }}>{formatNumber(m.avg_temp_c, lang, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="note" style={{ marginTop: "1rem" }}>
                  Belum ada data bulanan. Klik &ldquo;Tarik Data Cuaca&rdquo; terlebih dahulu.
                </p>
              )}
            </div>
          )}
        </section>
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
          discardTab("location");
          setPendingHref(null);
          if (target) router.push(target);
        }}
        onStay={() => setPendingHref(null)}
      />
    </>
  );
}
