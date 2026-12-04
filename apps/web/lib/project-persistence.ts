import { saveProject } from "@/lib/hybrid-storage";
import type { HybridProjectConfig } from "@/lib/hybrid-types";

export type HybridConfigTabKey = "project" | "location" | "load" | "system" | "ems" | "economics";

export interface SavedSnapshotResult {
  project: HybridProjectConfig;
  lastSavedAt: string;
}

/**
 * Adapter persistensi terpusat di atas localStorage.
 * Didesain modular agar mudah diarahkan ke Supabase pada tahap berikutnya.
 */
export function saveProjectSnapshot(
  projectId: string,
  config: HybridProjectConfig,
): SavedSnapshotResult {
  const saved = saveProject({ ...config, id: projectId });
  return {
    project: saved,
    lastSavedAt: saved.updatedAt,
  };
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
