import type { HybridProjectConfig } from "@/lib/hybrid-types";

export type ActiveEnergySourceId = "pv" | "biomass" | "diesel" | "grid";

export interface ActiveComponentsState {
  pv: boolean;
  bess: boolean;
  biomass: boolean;
  diesel: boolean;
  grid: boolean;
  gridImport: boolean;
  gridExport: boolean;
  pvSimActive: boolean;
  bessSimActive: boolean;
  biomassSimActive: boolean;
  dieselSimActive: boolean;
  activeSources: ActiveEnergySourceId[];
  hasActiveSource: boolean;
}

/**
 * Single Source of Truth untuk status komponen aktif di seluruh alur Langkah 2-10.
 * - `pv`/`bess`/`biomass`/`diesel`/`grid`: status aktif di UI (mempertahankan draf saat dimatikan).
 * - `*SimActive`: status siap simulasi (aktif dan kapasitas > 0).
 */
export function getActiveComponents(project: HybridProjectConfig): ActiveComponentsState {
  const { pv, bess, biomass, diesel } = project.components;
  const dp = project.simulation.dispatch_params;

  const pvEnabled = Boolean(pv?.enabled);
  const bessEnabled = Boolean(bess?.enabled);
  const biomassEnabled = Boolean(biomass?.enabled);
  const dieselEnabled = Boolean(diesel?.enabled);
  const gridImport = Boolean(dp?.allow_grid_import);
  const gridExport = Boolean(dp?.allow_grid_export);
  const gridEnabled = gridImport || gridExport;

  const pvSimActive = pvEnabled && Number(pv?.capacity_kwp ?? 0) > 0;
  const bessSimActive = bessEnabled && Number(bess?.nominal_capacity_kwh ?? 0) > 0;
  const biomassSimActive = biomassEnabled && Number(biomass?.rated_capacity_kw ?? 0) > 0;
  const dieselSimActive = dieselEnabled && Number(diesel?.rated_capacity_kw ?? 0) > 0;

  const activeSources: ActiveEnergySourceId[] = [];
  if (pvSimActive) activeSources.push("pv");
  if (biomassSimActive) activeSources.push("biomass");
  if (dieselSimActive) activeSources.push("diesel");
  if (gridImport) activeSources.push("grid");

  return {
    pv: pvEnabled,
    bess: bessEnabled,
    biomass: biomassEnabled,
    diesel: dieselEnabled,
    grid: gridEnabled,
    gridImport,
    gridExport,
    pvSimActive,
    bessSimActive,
    biomassSimActive,
    dieselSimActive,
    activeSources,
    hasActiveSource: activeSources.length > 0,
  };
}
