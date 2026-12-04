import type {
  CableFeederConfig,
  ElectricalNetworkConfig,
  HybridProjectConfig,
  PanelNodeConfig,
  TerminalNodeConfig,
  TerminalNodeKind,
  TransformerNodeConfig,
} from "@/lib/hybrid-types";

export type SldSelection =
  | { kind: "source"; id: string }
  | { kind: "panel"; id: string }
  | { kind: "transformer"; id: string }
  | { kind: "cable"; id: string };

export type SldAddComponentKind =
  | "lv_panel"
  | "mv_switchgear"
  | "aux_panel"
  | "step_up"
  | "isolation"
  | "auxiliary"
  | "pv"
  | "bess"
  | "biomass"
  | "diesel"
  | "load"
  | "grid";

export const SLD_GRID_SIZE = 20;
export const SLD_NODE_W = 220;
export const SLD_NODE_H = 88;

export const SLD_SWIMLANES = [
  { key: "mv", y: 20, h: 140, centerY: 96 },
  { key: "trafo", y: 280, h: 140, centerY: 356 },
  { key: "lv", y: 540, h: 140, centerY: 616 },
  { key: "gen", y: 800, h: 140, centerY: 876 },
] as const;

export interface SldUnifiedNode {
  id: string;
  name: string;
  category: "panel" | "transformer" | "source";
  subKind: string;
  voltage_v: number;
  x: number;
  y: number;
}

export interface NodeBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export function snapToSldGrid(value: number, gridSize = SLD_GRID_SIZE): number {
  return Math.round(value / gridSize) * gridSize;
}

function clampCoord(val: number, minVal: number): number {
  return Math.max(minVal, snapToSldGrid(val));
}

function makeUniqueId(prefix: string, existingIds: Set<string>): string {
  const cleanPrefix = prefix.slice(0, 40);
  let idx = 1;
  while (idx < 10000) {
    const candidate = `${cleanPrefix}-${idx}`;
    if (!existingIds.has(candidate)) return candidate;
    idx += 1;
  }
  return `${cleanPrefix}-${Date.now()}`.slice(0, 64);
}

function collectExistingIds(network: ElectricalNetworkConfig): Set<string> {
  const ids = new Set<string>();
  for (const p of network.panels) ids.add(p.id);
  for (const t of network.transformers) ids.add(t.id);
  for (const s of network.source_nodes ?? []) ids.add(s.id);
  for (const c of network.cables) ids.add(c.id);
  return ids;
}

function syncComponentNodeMap(
  sourceNodes: TerminalNodeConfig[],
  existingMap: ElectricalNetworkConfig["component_node_map"],
): ElectricalNetworkConfig["component_node_map"] {
  const nextMap: ElectricalNetworkConfig["component_node_map"] = {};
  const kinds: TerminalNodeKind[] = ["pv", "bess", "biomass", "diesel", "load", "grid"];
  for (const kind of kinds) {
    const first = sourceNodes.find((s) => s.kind === kind);
    if (first) {
      nextMap[kind] = first.id;
    } else if (existingMap[kind]) {
      const existingTarget = existingMap[kind];
      // Pertahankan hanya jika bukan referensi node sumber yang baru dihapus
      if (existingTarget && existingTarget !== kind) {
        nextMap[kind] = existingTarget;
      }
    }
  }
  return nextMap;
}

function defaultSwimlaneCenterY(
  category: "panel" | "transformer" | "source",
  subKind: string,
  voltageV: number,
): number {
  if (category === "transformer") return SLD_SWIMLANES[1].centerY;
  if (category === "panel") {
    return subKind === "mv_switchgear" || voltageV >= 1000
      ? SLD_SWIMLANES[0].centerY
      : SLD_SWIMLANES[2].centerY;
  }
  if (subKind === "load" || subKind === "grid") {
    return voltageV >= 1000 ? SLD_SWIMLANES[0].centerY : SLD_SWIMLANES[2].centerY;
  }
  return SLD_SWIMLANES[3].centerY;
}

export function ensureSourceNodes(
  network: ElectricalNetworkConfig,
  project?: HybridProjectConfig,
): ElectricalNetworkConfig {
  if (Array.isArray(network.source_nodes) && network.source_nodes.length > 0) {
    return network;
  }
  // Jika jaringan memang kosong total (mis. setelah Kosongkan Kanvas), biarkan kosong.
  if (
    network.panels.length === 0 &&
    network.transformers.length === 0 &&
    network.cables.length === 0
  ) {
    return { ...network, source_nodes: [] };
  }

  const panelOrTrafoIds = new Set<string>([
    ...network.panels.map((p) => p.id),
    ...network.transformers.map((t) => t.id),
  ]);
  const referencedIds = new Set<string>();
  for (const c of network.cables) {
    if (!panelOrTrafoIds.has(c.source_id)) referencedIds.add(c.source_id);
    if (!panelOrTrafoIds.has(c.target_id)) referencedIds.add(c.target_id);
  }
  for (const [k, id] of Object.entries(network.component_node_map ?? {})) {
    if (id && !panelOrTrafoIds.has(id)) {
      referencedIds.add(id);
    } else if (k === "load" && referencedIds.size === 0 && network.cables.length === 0) {
      // Abaikan
    }
  }

  if (referencedIds.size === 0) {
    return { ...network, source_nodes: [] };
  }

  const defaultsByKind: Record<TerminalNodeKind, { name: string; rated_kw: number; x: number; y: number }> = {
    pv: {
      name: "Solar PV Array",
      rated_kw: project?.components.pv.inverter_ac_kw ?? project?.components.pv.capacity_kwp ?? 420,
      x: 180,
      y: 620,
    },
    bess: {
      name: "BESS Inverter",
      rated_kw: project?.components.bess.max_discharge_kw ?? 300,
      x: 440,
      y: 620,
    },
    diesel: {
      name: "Diesel Generator",
      rated_kw: project?.components.diesel?.rated_capacity_kw ?? 250,
      x: 700,
      y: 620,
    },
    biomass: {
      name: "Biomass Generator",
      rated_kw: project?.components.biomass.rated_capacity_kw ?? 250,
      x: 960,
      y: 620,
    },
    load: {
      name: "Beban Utama",
      rated_kw: project?.load_profile.peak_load_kw ?? 350,
      x: 1220,
      y: 100,
    },
    grid: {
      name: "Grid PLN",
      rated_kw: 500,
      x: 1220,
      y: 100,
    },
  };

  const derived: TerminalNodeConfig[] = [];
  let extraIdx = 0;
  for (const nodeId of referencedIds) {
    const matchedKind =
      (Object.entries(network.component_node_map ?? {}).find(([, v]) => v === nodeId)?.[0] as
        | TerminalNodeKind
        | undefined) ??
      (["pv", "bess", "biomass", "diesel", "load", "grid"].includes(nodeId)
        ? (nodeId as TerminalNodeKind)
        : "pv");

    // Infer voltage from connected cable & panel
    const connCable = network.cables.find(
      (c) => c.source_id === nodeId || c.target_id === nodeId,
    );
    const otherId = connCable
      ? connCable.source_id === nodeId
        ? connCable.target_id
        : connCable.source_id
      : "";
    const otherPanel = network.panels.find((p) => p.id === otherId);
    const otherTrafo = network.transformers.find((t) => t.id === otherId);
    const inferredV =
      otherPanel?.voltage_v ??
      (otherTrafo
        ? connCable?.source_id === nodeId
          ? otherTrafo.primary_voltage_v
          : otherTrafo.secondary_voltage_v
        : connCable?.voltage_class === "12/20kV"
          ? 20000
          : 400);

    const def = defaultsByKind[matchedKind];
    derived.push({
      id: nodeId,
      name: def.name,
      kind: matchedKind,
      voltage_v: inferredV,
      rated_kw: def.rated_kw,
      x: def.x + extraIdx * 40,
      y: matchedKind === "load" || matchedKind === "grid" ? (inferredV >= 1000 ? 100 : 460) : def.y,
    });
    extraIdx += 1;
  }

  return {
    ...network,
    source_nodes: derived,
  };
}

export function getAllSldNodes(network: ElectricalNetworkConfig): SldUnifiedNode[] {
  const list: SldUnifiedNode[] = [];
  let mvIdx = 0;
  let trIdx = 0;
  let lvIdx = 0;
  let genIdx = 0;

  for (const p of network.panels) {
    const isMv = p.category === "mv_switchgear" || p.voltage_v >= 1000;
    const defaultY = isMv ? 100 : 460;
    const defaultX = 180 + (isMv ? mvIdx++ : lvIdx++) * 260;
    list.push({
      id: p.id,
      name: p.name,
      category: "panel",
      subKind: p.category,
      voltage_v: p.voltage_v,
      x: p.x ?? defaultX,
      y: p.y ?? defaultY,
    });
  }

  for (const t of network.transformers) {
    const defaultX = 180 + trIdx++ * 260;
    list.push({
      id: t.id,
      name: t.name,
      category: "transformer",
      subKind: t.role,
      voltage_v: t.secondary_voltage_v,
      x: t.x ?? defaultX,
      y: t.y ?? 280,
    });
  }

  for (const s of network.source_nodes ?? []) {
    const isTop = (s.kind === "load" || s.kind === "grid") && s.voltage_v >= 1000;
    const isMid = (s.kind === "load" || s.kind === "grid") && s.voltage_v < 1000;
    const defaultY = isTop ? 100 : isMid ? 460 : 620;
    const defaultX = isTop
      ? 180 + mvIdx++ * 260
      : isMid
        ? 180 + lvIdx++ * 260
        : 180 + genIdx++ * 260;
    list.push({
      id: s.id,
      name: s.name,
      category: "source",
      subKind: s.kind,
      voltage_v: s.voltage_v,
      x: s.x ?? defaultX,
      y: s.y ?? defaultY,
    });
  }

  return list;
}

export function getNodePositionMap(
  network: ElectricalNetworkConfig,
): Record<string, NodeBox> {
  const map: Record<string, NodeBox> = {};
  for (const node of getAllSldNodes(network)) {
    map[node.id] = {
      cx: node.x,
      cy: node.y,
      w: SLD_NODE_W,
      h: SLD_NODE_H,
    };
  }
  return map;
}

function findFreeSpotInLane(
  nodes: SldUnifiedNode[],
  targetY: number,
): { x: number; y: number } {
  const laneNodes = nodes.filter((n) => Math.abs(n.y - targetY) < 90);
  let x = 180;
  while (laneNodes.some((n) => Math.abs(n.x - x) < SLD_NODE_W + 30)) {
    x += 260;
  }
  return { x: clampCoord(x, 120), y: clampCoord(targetY, 60) };
}

export function addSldComponent(
  network: ElectricalNetworkConfig,
  kind: SldAddComponentKind,
  dropPos?: { x: number; y: number },
): { network: ElectricalNetworkConfig; selection: SldSelection } {
  const existingIds = collectExistingIds(network);
  const existingNodes = getAllSldNodes(network);

  if (kind === "lv_panel" || kind === "mv_switchgear" || kind === "aux_panel") {
    const isMv = kind === "mv_switchgear";
    const isAux = kind === "aux_panel";
    const voltageV = isMv ? 20000 : 400;
    const laneY = defaultSwimlaneCenterY("panel", kind, voltageV);
    const pos = dropPos
      ? { x: clampCoord(dropPos.x, 120), y: clampCoord(dropPos.y, 60) }
      : findFreeSpotInLane(existingNodes, laneY);
    const count = network.panels.filter((p) => p.category === kind).length + 1;
    const prefix = isMv ? "mv-panel" : isAux ? "aux-panel" : "lv-panel";
    const id = makeUniqueId(prefix, existingIds);
    const name = isMv
      ? `MV Switchgear ${count} (20kV)`
      : isAux
        ? `Aux Panel ${count} (400V)`
        : `LV AC Panel ${count} (400V)`;

    const newPanel: PanelNodeConfig = {
      id,
      name,
      category: kind,
      voltage_v: voltageV,
      busbar_rating_a: isMv ? 630 : isAux ? 400 : 1000,
      phases: isMv ? "3P3W" : "3P4W",
      x: pos.x,
      y: pos.y,
      short_circuit_ka: isMv ? 20 : 25,
      incomer_breaker: {
        breaker_type: isMv ? "VCB" : isAux ? "MCCB" : "ACB",
        frame_af: isMv ? 630 : isAux ? 400 : 1000,
        trip_at: isMv ? 400 : isAux ? 320 : 800,
        icu_ka: isMv ? 25 : 36,
      },
      ct_primary_a: isMv ? 200 : 800,
      ct_secondary_a: 5,
      vt_ratio: isMv ? "20kV/110V" : null,
      relay_codes: isMv ? ["50/51", "50N/51N"] : ["50/51"],
      has_lightning_arrester: isMv,
      capex: isMv ? 280_000_000 : isAux ? 55_000_000 : 95_000_000,
    };

    const nextPanels = [...network.panels, newPanel];
    const hasValidMain = nextPanels.some((p) => p.id === network.main_outgoing_node_id);

    return {
      network: {
        ...network,
        panels: nextPanels,
        main_outgoing_node_id: hasValidMain ? network.main_outgoing_node_id : id,
      },
      selection: { kind: "panel", id },
    };
  }

  if (kind === "step_up" || kind === "isolation" || kind === "auxiliary") {
    const laneY = 280;
    const pos = dropPos
      ? { x: clampCoord(dropPos.x, 120), y: clampCoord(dropPos.y, 60) }
      : findFreeSpotInLane(existingNodes, laneY);
    const count = network.transformers.filter((t) => t.role === kind).length + 1;
    const id = makeUniqueId(`trafo-${kind}`, existingIds);
    const priV = kind === "auxiliary" ? 630 : 400;
    const secV = kind === "step_up" ? 20000 : 400;
    const name =
      kind === "step_up"
        ? `Trafo Step-Up ${count} (400V/20kV)`
        : kind === "isolation"
          ? `Trafo Isolasi ${count} (400V/400V)`
          : `Trafo Auxiliary ${count} (630V/400V)`;

    const newTrafo: TransformerNodeConfig = {
      id,
      name,
      role: kind,
      rating_kva: kind === "step_up" ? 1000 : 500,
      primary_voltage_v: priV,
      secondary_voltage_v: secV,
      nominal_efficiency_pct: 98.5,
      x: pos.x,
      y: pos.y,
      impedance_z_pct: kind === "step_up" ? 6.0 : 5.0,
      vector_group: "Dyn11",
      cooling: kind === "step_up" ? "ONAN" : "Dry",
      mechanical_protections: kind === "step_up" ? ["OTI", "WTI", "PRD", "Buchholz"] : ["OTI", "WTI"],
      capex: kind === "step_up" ? 380_000_000 : 190_000_000,
      om_annual: kind === "step_up" ? 6_000_000 : 3_000_000,
    };

    return {
      network: {
        ...network,
        transformers: [...network.transformers, newTrafo],
      },
      selection: { kind: "transformer", id },
    };
  }

  // Terminal / Source Node (pv, bess, biomass, diesel, load, grid)
  const sourceNodes = network.source_nodes ?? [];
  const hasMv = network.panels.some((p) => p.category === "mv_switchgear" || p.voltage_v >= 1000);
  const defaultVoltage =
    (kind === "load" || kind === "grid") && hasMv ? 20000 : 400;
  const laneY = defaultSwimlaneCenterY("source", kind, defaultVoltage);
  const pos = dropPos
    ? { x: clampCoord(dropPos.x, 120), y: clampCoord(dropPos.y, 60) }
    : findFreeSpotInLane(existingNodes, laneY);

  const count = sourceNodes.filter((s) => s.kind === kind).length + 1;
  const id = makeUniqueId(kind, existingIds);

  const labelMap: Record<TerminalNodeKind, { name: string; ratedKw: number }> = {
    pv: { name: `Solar PV Unit ${count}`, ratedKw: 300 },
    bess: { name: `BESS Unit ${count}`, ratedKw: 200 },
    biomass: { name: `Biomass Unit ${count}`, ratedKw: 250 },
    diesel: { name: `Diesel Unit ${count}`, ratedKw: 250 },
    load: { name: count === 1 ? "Beban Utama" : `Beban ${count}`, ratedKw: 350 },
    grid: { name: count === 1 ? "Grid PLN" : `Titik Grid ${count}`, ratedKw: 500 },
  };

  const newSource: TerminalNodeConfig = {
    id,
    name: labelMap[kind].name,
    kind,
    voltage_v: defaultVoltage,
    rated_kw: labelMap[kind].ratedKw,
    x: pos.x,
    y: pos.y,
  };

  const nextSources = [...sourceNodes, newSource];
  return {
    network: {
      ...network,
      source_nodes: nextSources,
      component_node_map: syncComponentNodeMap(nextSources, network.component_node_map),
    },
    selection: { kind: "source", id },
  };
}

export function moveSldNode(
  network: ElectricalNetworkConfig,
  nodeId: string,
  x: number,
  y: number,
): ElectricalNetworkConfig {
  const nx = clampCoord(x, 120);
  const ny = clampCoord(y, 60);

  return {
    ...network,
    panels: network.panels.map((p) => (p.id === nodeId ? { ...p, x: nx, y: ny } : p)),
    transformers: network.transformers.map((t) =>
      t.id === nodeId ? { ...t, x: nx, y: ny } : t,
    ),
    source_nodes: (network.source_nodes ?? []).map((s) =>
      s.id === nodeId ? { ...s, x: nx, y: ny } : s,
    ),
  };
}

export function duplicateSldNode(
  network: ElectricalNetworkConfig,
  selection: SldSelection,
): { network: ElectricalNetworkConfig; selection: SldSelection } {
  const existingIds = collectExistingIds(network);

  if (selection.kind === "panel") {
    const src = network.panels.find((p) => p.id === selection.id);
    if (!src) return { network, selection };
    const id = makeUniqueId(src.id.replace(/-\d+$/, ""), existingIds);
    const copy: PanelNodeConfig = {
      ...JSON.parse(JSON.stringify(src)),
      id,
      name: `${src.name} (Salinan)`,
      x: clampCoord((src.x ?? 180) + 40, 120),
      y: clampCoord((src.y ?? 460) + 40, 60),
    };
    return {
      network: { ...network, panels: [...network.panels, copy] },
      selection: { kind: "panel", id },
    };
  }

  if (selection.kind === "transformer") {
    const src = network.transformers.find((t) => t.id === selection.id);
    if (!src) return { network, selection };
    const id = makeUniqueId(src.id.replace(/-\d+$/, ""), existingIds);
    const copy: TransformerNodeConfig = {
      ...JSON.parse(JSON.stringify(src)),
      id,
      name: `${src.name} (Salinan)`,
      x: clampCoord((src.x ?? 180) + 40, 120),
      y: clampCoord((src.y ?? 280) + 40, 60),
    };
    return {
      network: { ...network, transformers: [...network.transformers, copy] },
      selection: { kind: "transformer", id },
    };
  }

  if (selection.kind === "source") {
    const sourceNodes = network.source_nodes ?? [];
    const src = sourceNodes.find((s) => s.id === selection.id);
    if (!src) return { network, selection };
    const id = makeUniqueId(src.kind, existingIds);
    const copy: TerminalNodeConfig = {
      ...src,
      id,
      name: `${src.name} (Salinan)`,
      x: clampCoord((src.x ?? 180) + 40, 120),
      y: clampCoord((src.y ?? 620) + 40, 60),
    };
    const nextSources = [...sourceNodes, copy];
    return {
      network: {
        ...network,
        source_nodes: nextSources,
        component_node_map: syncComponentNodeMap(nextSources, network.component_node_map),
      },
      selection: { kind: "source", id },
    };
  }

  const srcCable = network.cables.find((c) => c.id === selection.id);
  if (!srcCable) return { network, selection };
  const id = makeUniqueId(srcCable.id.replace(/-\d+$/, ""), existingIds);
  const copy: CableFeederConfig = {
    ...JSON.parse(JSON.stringify(srcCable)),
    id,
    name: `${srcCable.name} (Salinan)`,
  };
  return {
    network: { ...network, cables: [...network.cables, copy] },
    selection: { kind: "cable", id },
  };
}

export function deleteSldElement(
  network: ElectricalNetworkConfig,
  selection: SldSelection,
): ElectricalNetworkConfig {
  if (selection.kind === "cable") {
    return {
      ...network,
      cables: network.cables.filter((c) => c.id !== selection.id),
    };
  }

  const targetId = selection.id;
  const nextPanels =
    selection.kind === "panel"
      ? network.panels.filter((p) => p.id !== targetId)
      : network.panels;
  const nextTransformers =
    selection.kind === "transformer"
      ? network.transformers.filter((t) => t.id !== targetId)
      : network.transformers;
  const nextSources =
    selection.kind === "source"
      ? (network.source_nodes ?? []).filter((s) => s.id !== targetId)
      : network.source_nodes ?? [];

  const nextCables = network.cables.filter(
    (c) => c.source_id !== targetId && c.target_id !== targetId,
  );

  let nextMain = network.main_outgoing_node_id;
  if (nextMain === targetId) {
    nextMain = nextPanels[0]?.id ?? "";
  }

  return {
    ...network,
    main_outgoing_node_id: nextMain,
    panels: nextPanels,
    transformers: nextTransformers,
    source_nodes: nextSources,
    component_node_map: syncComponentNodeMap(nextSources, network.component_node_map),
    cables: nextCables,
  };
}

function formatVoltageLabel(v: number): string {
  return v >= 1000 ? `${Number((v / 1000).toFixed(2))} kV` : `${Math.round(v)} V`;
}

function resolveConnectionVoltages(
  network: ElectricalNetworkConfig,
  srcNode: SldUnifiedNode,
  dstNode: SldUnifiedNode,
): { srcV: number; dstV: number } {
  let srcV = srcNode.voltage_v;
  let dstV = dstNode.voltage_v;
  if (srcNode.category === "transformer") {
    const tr = network.transformers.find((t) => t.id === srcNode.id);
    if (tr) srcV = tr.secondary_voltage_v;
  }
  if (dstNode.category === "transformer") {
    const tr = network.transformers.find((t) => t.id === dstNode.id);
    if (tr) dstV = tr.primary_voltage_v;
  }
  return { srcV, dstV };
}

export function findVoltageMismatchCables(network: ElectricalNetworkConfig): CableFeederConfig[] {
  const allNodes = getAllSldNodes(network);
  const byId = new Map(allNodes.map((n) => [n.id, n]));
  const mismatched: CableFeederConfig[] = [];
  for (const c of network.cables) {
    const src = byId.get(c.source_id);
    const dst = byId.get(c.target_id);
    if (!src || !dst) continue;
    const { srcV, dstV } = resolveConnectionVoltages(network, src, dst);
    if (src.category === "transformer" || dst.category === "transformer") {
      const tr = network.transformers.find((t) => t.id === (src.category === "transformer" ? src.id : dst.id));
      const otherV = src.category === "transformer" ? dstV : srcV;
      if (tr && Math.abs(otherV - tr.primary_voltage_v) > 1e-3 && Math.abs(otherV - tr.secondary_voltage_v) > 1e-3) {
        mismatched.push(c);
      }
      continue;
    }
    if (Math.abs(srcV - dstV) > 1e-3) {
      mismatched.push(c);
    }
  }
  return mismatched;
}

export function addSldCable(
  network: ElectricalNetworkConfig,
  sourceId: string,
  targetId: string,
): { network: ElectricalNetworkConfig; cable: CableFeederConfig | null; error?: string } {
  if (!sourceId || !targetId || sourceId === targetId) {
    return { network, cable: null, error: "Titik asal dan tujuan kabel tidak boleh sama." };
  }

  const duplicate = network.cables.some(
    (c) =>
      (c.source_id === sourceId && c.target_id === targetId) ||
      (c.source_id === targetId && c.target_id === sourceId),
  );
  if (duplicate) {
    return { network, cable: null, error: "Kabel antara dua komponen ini sudah ada." };
  }

  const allNodes = getAllSldNodes(network);
  const srcNode = allNodes.find((n) => n.id === sourceId);
  const dstNode = allNodes.find((n) => n.id === targetId);
  if (!srcNode || !dstNode) {
    return { network, cable: null, error: "Node asal atau tujuan tidak ditemukan." };
  }

  const { srcV, dstV } = resolveConnectionVoltages(network, srcNode, dstNode);
  if (Math.abs(srcV - dstV) > 1e-3) {
    return {
      network,
      cable: null,
      error: `Koneksi ditolak: tegangan tidak cocok (${srcNode.name} ${formatVoltageLabel(srcV)} harus dihubungkan ke Bus/Port ${formatVoltageLabel(srcV)}, bukan ${formatVoltageLabel(dstV)}).`,
    };
  }

  // Tentukan kelas tegangan default berdasar level tegangan node ujung
  const voltageV = srcV;
  const isMv = voltageV >= 1000;
  const existingIds = collectExistingIds(network);
  const id = makeUniqueId("cbl", existingIds);

  const isBidirectional =
    srcNode.subKind === "bess" ||
    dstNode.subKind === "bess" ||
    srcNode.subKind === "grid" ||
    dstNode.subKind === "grid" ||
    srcNode.subKind === "load" ||
    dstNode.subKind === "load" ||
    (srcNode.subKind === "mv_switchgear" && dstNode.subKind === "mv_switchgear");

  const cable: CableFeederConfig = {
    id,
    name: `Feeder ${srcNode.name} ke ${dstNode.name}`.slice(0, 120),
    source_id: sourceId,
    target_id: targetId,
    bidirectional: isBidirectional,
    conductor: "Cu",
    insulation: isMv ? "N2XSY" : "XLPE/PVC",
    voltage_class: isMv ? "12/20kV" : "0.6/1kV",
    cross_section_mm2: isMv ? 95 : 185,
    parallel_runs: isMv ? 1 : 2,
    length_m: 30,
    derating_factor: 0.85,
    operating_temp_c: 90,
    power_factor: 0.95,
    max_voltage_drop_pct: 3.0,
    capex_per_m: isMv ? 1_200_000 : 1_450_000,
    protection: {
      breaker_type: isMv ? "VCB" : "MCCB",
      frame_af: isMv ? 630 : 800,
      trip_at: isMv ? 400 : 630,
      icu_ka: isMv ? 25 : 36,
      ct_primary_a: isMv ? 200 : 800,
      relay_codes: ["50/51"],
    },
  };

  return {
    network: {
      ...network,
      cables: [...network.cables, cable],
    },
    cable,
  };
}

export function autoLayoutSldNetwork(
  network: ElectricalNetworkConfig,
): ElectricalNetworkConfig {
  const mvItems: Array<{ kind: "panel" | "source"; id: string; origX: number }> = [];
  const trafoItems: Array<{ kind: "transformer"; id: string; origX: number }> = [];
  const lvItems: Array<{ kind: "panel" | "source"; id: string; origX: number }> = [];
  const genItems: Array<{ kind: "source"; id: string; origX: number }> = [];

  for (const p of network.panels) {
    if (p.category === "mv_switchgear" || p.voltage_v >= 1000) {
      mvItems.push({ kind: "panel", id: p.id, origX: p.x ?? 0 });
    } else {
      lvItems.push({ kind: "panel", id: p.id, origX: p.x ?? 0 });
    }
  }

  for (const t of network.transformers) {
    trafoItems.push({ kind: "transformer", id: t.id, origX: t.x ?? 0 });
  }

  for (const s of network.source_nodes ?? []) {
    if (s.kind === "load" || s.kind === "grid") {
      if (s.voltage_v >= 1000) {
        mvItems.push({ kind: "source", id: s.id, origX: s.x ?? 0 });
      } else {
        lvItems.push({ kind: "source", id: s.id, origX: s.x ?? 0 });
      }
    } else {
      genItems.push({ kind: "source", id: s.id, origX: s.x ?? 0 });
    }
  }

  // Pertahankan urutan kiri-ke-kanan saat ini bila sudah punya koordinat
  const byOrigX = (a: { origX: number }, b: { origX: number }) => a.origX - b.origX;
  mvItems.sort(byOrigX);
  trafoItems.sort(byOrigX);
  lvItems.sort(byOrigX);
  genItems.sort(byOrigX);

  const coords = new Map<string, { x: number; y: number }>();
  const assignLane = (items: Array<{ id: string }>, laneY: number) => {
    items.forEach((item, idx) => {
      coords.set(item.id, {
        x: snapToSldGrid(180 + idx * 280),
        y: snapToSldGrid(laneY),
      });
    });
  };

  assignLane(mvItems, SLD_SWIMLANES[0].centerY);
  assignLane(trafoItems, SLD_SWIMLANES[1].centerY);
  assignLane(lvItems, SLD_SWIMLANES[2].centerY);
  assignLane(genItems, SLD_SWIMLANES[3].centerY);

  return {
    ...network,
    panels: network.panels.map((p) => {
      const c = coords.get(p.id);
      return c ? { ...p, x: c.x, y: c.y } : p;
    }),
    transformers: network.transformers.map((t) => {
      const c = coords.get(t.id);
      return c ? { ...t, x: c.x, y: c.y } : t;
    }),
    source_nodes: (network.source_nodes ?? []).map((s) => {
      const c = coords.get(s.id);
      return c ? { ...s, x: c.x, y: c.y } : s;
    }),
  };
}

export function computeOrthogonalEdgeRoute(
  src: NodeBox,
  dst: NodeBox,
  parallelIndex = 0,
  parallelTotal = 1,
  corridorOffset = 0,
): { points: Array<[number, number]>; pill: [number, number] } {
  const offset =
    parallelTotal > 1 ? (parallelIndex - (parallelTotal - 1) / 2) * 18 : 0;

  const dx = dst.cx - src.cx;
  const dy = dst.cy - src.cy;

  // Kasus hampir vertikal (kolom sama atau dekat)
  if (Math.abs(dx) < 20) {
    const goingDown = dy >= 0;
    const x = src.cx + offset;
    const sy = goingDown ? src.cy + src.h / 2 : src.cy - src.h / 2;
    const ey = goingDown ? dst.cy - dst.h / 2 : dst.cy + dst.h / 2;
    const tx = dst.cx + offset;
    if (Math.abs(x - tx) < 1) {
      return {
        points: [
          [x, sy],
          [tx, ey],
        ],
        pill: [x, (sy + ey) / 2 + corridorOffset * 0.4],
      };
    }
    const midY = (sy + ey) / 2 + corridorOffset;
    return {
      points: [
        [x, sy],
        [x, midY],
        [tx, midY],
        [tx, ey],
      ],
      pill: [(x + tx) / 2, midY],
    };
  }

  // Kasus satu baris / swimlane sama (perbedaan Y kecil)
  if (Math.abs(dy) < 40) {
    const goingRight = dx >= 0;
    // Jika berjauhan (> 320px), lewati koridor atas agar tidak menabrak kotak node tengah
    if (Math.abs(dx) > 320) {
      const bypassY = src.cy - src.h / 2 - 26 - Math.abs(offset) - Math.abs(corridorOffset);
      const sx = src.cx + offset * 0.5;
      const ex = dst.cx + offset * 0.5;
      return {
        points: [
          [sx, src.cy - src.h / 2],
          [sx, bypassY],
          [ex, bypassY],
          [ex, dst.cy - dst.h / 2],
        ],
        pill: [(sx + ex) / 2, bypassY],
      };
    }

    const sx = goingRight ? src.cx + src.w / 2 : src.cx - src.w / 2;
    const ex = goingRight ? dst.cx - dst.w / 2 : dst.cx + dst.w / 2;
    const sy = src.cy + offset + corridorOffset * 0.5;
    const ey = dst.cy + offset + corridorOffset * 0.5;
    if (Math.abs(sy - ey) < 1) {
      return {
        points: [
          [sx, sy],
          [ex, ey],
        ],
        pill: [(sx + ex) / 2, sy],
      };
    }
    const midX = (sx + ex) / 2;
    return {
      points: [
        [sx, sy],
        [midX, sy],
        [midX, ey],
        [ex, ey],
      ],
      pill: [midX, (sy + ey) / 2],
    };
  }

  // Kasus lintas pita vertikal dan horizontal (ortogonal Z-shape bersih)
  const goingDown = dy > 0;
  const sy = goingDown ? src.cy + src.h / 2 : src.cy - src.h / 2;
  const ey = goingDown ? dst.cy - dst.h / 2 : dst.cy + dst.h / 2;
  const midY = (sy + ey) / 2 + offset * 0.6 + corridorOffset;
  const sx = src.cx + offset * 0.5;
  const ex = dst.cx + offset * 0.5;

  return {
    points: [
      [sx, sy],
      [sx, midY],
      [ex, midY],
      [ex, ey],
    ],
    pill: [(sx + ex) / 2, midY],
  };
}

/**
 * Menghitung rute seluruh kabel dengan lane offset (18 px per jalur) pada lorong horizontal
 * yang sama agar label dan garis tidak pernah saling menimpa.
 */
export function computeRoutedEdgeMap(
  cables: CableFeederConfig[],
  nodePositions: Record<string, NodeBox>,
): Record<string, { points: Array<[number, number]>; pill: [number, number]; laneOffset: number }> {
  const parallelGroups = new Map<string, string[]>();
  for (const c of cables) {
    const key =
      c.source_id < c.target_id
        ? `${c.source_id}::${c.target_id}`
        : `${c.target_id}::${c.source_id}`;
    const list = parallelGroups.get(key) ?? [];
    list.push(c.id);
    parallelGroups.set(key, list);
  }
  const parallelMeta = new Map<string, { index: number; total: number }>();
  for (const list of parallelGroups.values()) {
    list.forEach((id, idx) => parallelMeta.set(id, { index: idx, total: list.length }));
  }

  // Kelompokkan kabel berdasarkan pita koridor Y agar mendapat lane offset 18px
  const corridorBuckets = new Map<number, string[]>();
  for (const c of cables) {
    const src = nodePositions[c.source_id];
    const dst = nodePositions[c.target_id];
    if (!src || !dst) continue;
    const dx = dst.cx - src.cx;
    const dy = dst.cy - src.cy;
    if (Math.abs(dx) < 20 && Math.abs(src.cx - dst.cx) < 1) continue;
    const approxMidY = Math.round(((src.cy + dst.cy) / 2) / 50) * 50;
    const bucket = corridorBuckets.get(approxMidY) ?? [];
    bucket.push(c.id);
    corridorBuckets.set(approxMidY, bucket);
  }

  const laneOffsetByCable = new Map<string, number>();
  for (const ids of corridorBuckets.values()) {
    if (ids.length <= 1) continue;
    ids.forEach((id, idx) => {
      laneOffsetByCable.set(id, (idx - (ids.length - 1) / 2) * 18);
    });
  }

  const result: Record<
    string,
    { points: Array<[number, number]>; pill: [number, number]; laneOffset: number }
  > = {};
  for (const c of cables) {
    const src = nodePositions[c.source_id];
    const dst = nodePositions[c.target_id];
    if (!src || !dst) continue;
    const pMeta = parallelMeta.get(c.id) ?? { index: 0, total: 1 };
    const laneOffset = laneOffsetByCable.get(c.id) ?? 0;
    const routed = computeOrthogonalEdgeRoute(
      src,
      dst,
      pMeta.index,
      pMeta.total,
      laneOffset,
    );
    result[c.id] = { ...routed, laneOffset };
  }
  return result;
}

export interface SldHistoryState {
  past: ElectricalNetworkConfig[];
  present: ElectricalNetworkConfig;
  future: ElectricalNetworkConfig[];
}

export const MAX_SLD_HISTORY = 30;

export function createSldHistory(initial: ElectricalNetworkConfig): SldHistoryState {
  return { past: [], present: initial, future: [] };
}

export function pushSldHistory(
  state: SldHistoryState,
  next: ElectricalNetworkConfig,
  maxSteps = MAX_SLD_HISTORY,
): SldHistoryState {
  if (JSON.stringify(state.present) === JSON.stringify(next)) {
    return state;
  }
  const nextPast = [...state.past, state.present];
  if (nextPast.length > maxSteps) {
    nextPast.splice(0, nextPast.length - maxSteps);
  }
  return {
    past: nextPast,
    present: next,
    future: [],
  };
}

export function undoSldHistory(state: SldHistoryState): SldHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoSldHistory(state: SldHistoryState): SldHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: next,
    future: state.future.slice(1),
  };
}
