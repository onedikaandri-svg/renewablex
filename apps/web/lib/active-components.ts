import type {
  ElectricalNetworkConfig,
  HybridProjectConfig,
  TerminalNodeKind,
} from "@/lib/hybrid-types";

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

function isSldNodeConnected(net: ElectricalNetworkConfig, nodeId: string): boolean {
  const mainId = net.main_outgoing_node_id;
  if (!mainId) return true;
  if (nodeId === mainId) return true;
  const visited = new Set<string>([nodeId]);
  const queue = [nodeId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === mainId) return true;
    for (const c of net.cables) {
      if (c.source_id === curr && !visited.has(c.target_id)) {
        visited.add(c.target_id);
        queue.push(c.target_id);
      } else if (c.target_id === curr && !visited.has(c.source_id)) {
        visited.add(c.source_id);
        queue.push(c.source_id);
      }
    }
  }
  return false;
}

/**
 * Single Source of Truth untuk status komponen aktif di seluruh alur Langkah 2-10.
 * Mematuhi Otoritas Mode Tunggal: saat `topology_mode === "sld_detail"`, status komponen
 * diturunkan dari graf SLD Detail; saat `"simple"`, diturunkan dari form komponen ringkas.
 */
export function getActiveComponents(project: HybridProjectConfig): ActiveComponentsState {
  const { pv, bess, biomass, diesel } = project.components;
  const dp = project.simulation.dispatch_params;
  const isSld = project.simulation.topology_mode === "sld_detail" && project.simulation.electrical_network != null;

  let pvEnabled = Boolean(pv?.enabled);
  let bessEnabled = Boolean(bess?.enabled);
  let biomassEnabled = Boolean(biomass?.enabled);
  let dieselEnabled = Boolean(diesel?.enabled);
  let gridImport = Boolean(dp?.allow_grid_import);
  let gridExport = Boolean(dp?.allow_grid_export);

  let pvCap = Number(pv?.capacity_kwp ?? 0);
  let bessKwh = Number(bess?.nominal_capacity_kwh ?? 0);
  let bioCap = Number(biomass?.rated_capacity_kw ?? 0);
  let dslCap = Number(diesel?.rated_capacity_kw ?? 0);

  if (isSld && project.simulation.electrical_network) {
    const net = project.simulation.electrical_network;
    const connectedByKind = new Map<TerminalNodeKind, number>();
    const hasConnectedKind = new Set<TerminalNodeKind>();
    for (const sn of net.source_nodes ?? []) {
      if (!isSldNodeConnected(net, sn.id)) continue;
      hasConnectedKind.add(sn.kind);
      const prev = connectedByKind.get(sn.kind) ?? 0;
      connectedByKind.set(sn.kind, prev + Number(sn.rated_kw ?? 0));
    }

    pvEnabled = hasConnectedKind.has("pv");
    bessEnabled = hasConnectedKind.has("bess");
    biomassEnabled = hasConnectedKind.has("biomass");
    dieselEnabled = hasConnectedKind.has("diesel");

    const gridInSld = hasConnectedKind.has("grid");
    if (!gridInSld) {
      gridImport = false;
      gridExport = false;
    }

    if (!pvEnabled) pvCap = 0;
    if (!bessEnabled) bessKwh = 0;
    if (biomassEnabled) {
      const sldBio = connectedByKind.get("biomass") ?? 0;
      if (sldBio > 0) bioCap = sldBio;
    } else {
      bioCap = 0;
    }
    if (dieselEnabled) {
      const sldDsl = connectedByKind.get("diesel") ?? 0;
      if (sldDsl > 0) dslCap = sldDsl;
    } else {
      dslCap = 0;
    }
  }

  const gridEnabled = gridImport || gridExport;
  const pvSimActive = pvEnabled && pvCap > 0;
  const bessSimActive = bessEnabled && bessKwh > 0;
  const biomassSimActive = biomassEnabled && bioCap > 0;
  const dieselSimActive = dieselEnabled && dslCap > 0;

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

export function getEffectiveSystemState(project: HybridProjectConfig) {
  const active = getActiveComponents(project);
  return {
    active,
    effectiveMode: {
      topology_mode: project.simulation.topology_mode ?? "simple",
      capex_input_mode: project.finance.capex_input_mode ?? "unit_rate",
      finance_mode: project.finance.finance_mode ?? "simple",
      load_mode: project.load_profile.mode,
      horizon_mode:
        project.simulation.project_lifetime_years > 1 || Boolean(project.finance.enable_multi_year_degradation)
          ? ("multi_year" as const)
          : ("single_year" as const),
    },
  };
}

/**
 * Menyinkronkan proyeksi komponen Mode Ringkas agar 100% cocok dengan kondisi terakhir Mode SLD Detail
 * saat pengguna berpindah kembali ke Mode Ringkas (nilai draf kapasitas lama tetap tersimpan di objek).
 */
export function syncSldToSimpleProject(project: HybridProjectConfig): HybridProjectConfig {
  const net = project.simulation.electrical_network;
  if (!net) return project;

  const connectedByKind = new Map<TerminalNodeKind, number>();
  const hasConnectedKind = new Set<TerminalNodeKind>();
  for (const sn of net.source_nodes ?? []) {
    if (!isSldNodeConnected(net, sn.id)) continue;
    hasConnectedKind.add(sn.kind);
    connectedByKind.set(sn.kind, (connectedByKind.get(sn.kind) ?? 0) + Number(sn.rated_kw ?? 0));
  }

  const pvOn = hasConnectedKind.has("pv");
  const bessOn = hasConnectedKind.has("bess");
  const bioOn = hasConnectedKind.has("biomass");
  const dslOn = hasConnectedKind.has("diesel");
  const gridOn = hasConnectedKind.has("grid");

  const bioSldKw = connectedByKind.get("biomass") ?? 0;
  const dslSldKw = connectedByKind.get("diesel") ?? 0;

  const nextTopology = project.topology
    ? {
        ...project.topology,
        edges: project.topology.edges.filter((e) => {
          const isPv = e.source === "node-pv" || e.target === "node-pv";
          const isBess = e.source === "node-bess" || e.target === "node-bess";
          const isBio = e.source === "node-biomass" || e.target === "node-biomass";
          const isDsl = e.source === "node-diesel" || e.target === "node-diesel";
          const isGrid = e.source === "node-grid" || e.target === "node-grid";
          if (isPv && !pvOn) return false;
          if (isBess && !bessOn) return false;
          if (isBio && !bioOn) return false;
          if (isDsl && !dslOn) return false;
          if (isGrid && !gridOn) return false;
          return true;
        }),
      }
    : project.topology;

  return {
    ...project,
    topology: nextTopology,
    components: {
      ...project.components,
      pv: { ...project.components.pv, enabled: pvOn },
      bess: { ...project.components.bess, enabled: bessOn },
      biomass: {
        ...project.components.biomass,
        enabled: bioOn,
        rated_capacity_kw: bioOn && bioSldKw > 0 ? bioSldKw : project.components.biomass.rated_capacity_kw,
      },
      diesel: {
        ...project.components.diesel,
        enabled: dslOn,
        rated_capacity_kw: dslOn && dslSldKw > 0 ? dslSldKw : project.components.diesel.rated_capacity_kw,
      },
    },
    simulation: {
      ...project.simulation,
      dispatch_params: {
        ...project.simulation.dispatch_params,
        allow_grid_import: gridOn ? project.simulation.dispatch_params.allow_grid_import : false,
        allow_grid_export: gridOn ? project.simulation.dispatch_params.allow_grid_export : false,
      },
    },
  };
}
