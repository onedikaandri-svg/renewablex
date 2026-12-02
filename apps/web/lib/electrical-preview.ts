import type {
  CableFeederConfig,
  ElectricalNetworkConfig,
  HybridProjectConfig,
  TransformerNodeConfig,
} from "@/lib/hybrid-types";
import type { LangCode } from "@/lib/preferences";

export const STANDARD_CROSS_SECTIONS_MM2: number[] = [
  16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400,
];

export interface CableSpecPreview {
  r_ohm_per_km: number;
  x_ohm_per_km: number;
  base_ampacity_a: number;
}

const SQRT3 = Math.sqrt(3);
const DEFAULT_POWER_FACTOR = 0.95;

// Referensi tabel IEC kabel XLPE 90C untuk estimasi pratinjau cepat di UI.
export const IEC_CABLE_CATALOG: Record<string, CableSpecPreview> = {
  "Cu|0.6/1kV|16": { r_ohm_per_km: 1.47, x_ohm_per_km: 0.095, base_ampacity_a: 96 },
  "Cu|0.6/1kV|25": { r_ohm_per_km: 0.927, x_ohm_per_km: 0.09, base_ampacity_a: 127 },
  "Cu|0.6/1kV|35": { r_ohm_per_km: 0.668, x_ohm_per_km: 0.086, base_ampacity_a: 158 },
  "Cu|0.6/1kV|50": { r_ohm_per_km: 0.494, x_ohm_per_km: 0.083, base_ampacity_a: 192 },
  "Cu|0.6/1kV|70": { r_ohm_per_km: 0.342, x_ohm_per_km: 0.081, base_ampacity_a: 246 },
  "Cu|0.6/1kV|95": { r_ohm_per_km: 0.247, x_ohm_per_km: 0.079, base_ampacity_a: 298 },
  "Cu|0.6/1kV|120": { r_ohm_per_km: 0.196, x_ohm_per_km: 0.078, base_ampacity_a: 346 },
  "Cu|0.6/1kV|150": { r_ohm_per_km: 0.159, x_ohm_per_km: 0.077, base_ampacity_a: 399 },
  "Cu|0.6/1kV|185": { r_ohm_per_km: 0.128, x_ohm_per_km: 0.076, base_ampacity_a: 456 },
  "Cu|0.6/1kV|240": { r_ohm_per_km: 0.098, x_ohm_per_km: 0.075, base_ampacity_a: 538 },
  "Cu|0.6/1kV|300": { r_ohm_per_km: 0.08, x_ohm_per_km: 0.074, base_ampacity_a: 621 },
  "Cu|0.6/1kV|400": { r_ohm_per_km: 0.064, x_ohm_per_km: 0.073, base_ampacity_a: 725 },
  "Al|0.6/1kV|16": { r_ohm_per_km: 2.41, x_ohm_per_km: 0.095, base_ampacity_a: 74 },
  "Al|0.6/1kV|25": { r_ohm_per_km: 1.53, x_ohm_per_km: 0.09, base_ampacity_a: 98 },
  "Al|0.6/1kV|35": { r_ohm_per_km: 1.11, x_ohm_per_km: 0.086, base_ampacity_a: 122 },
  "Al|0.6/1kV|50": { r_ohm_per_km: 0.822, x_ohm_per_km: 0.083, base_ampacity_a: 149 },
  "Al|0.6/1kV|70": { r_ohm_per_km: 0.568, x_ohm_per_km: 0.081, base_ampacity_a: 191 },
  "Al|0.6/1kV|95": { r_ohm_per_km: 0.411, x_ohm_per_km: 0.079, base_ampacity_a: 232 },
  "Al|0.6/1kV|120": { r_ohm_per_km: 0.325, x_ohm_per_km: 0.078, base_ampacity_a: 269 },
  "Al|0.6/1kV|150": { r_ohm_per_km: 0.265, x_ohm_per_km: 0.077, base_ampacity_a: 310 },
  "Al|0.6/1kV|185": { r_ohm_per_km: 0.211, x_ohm_per_km: 0.076, base_ampacity_a: 355 },
  "Al|0.6/1kV|240": { r_ohm_per_km: 0.162, x_ohm_per_km: 0.075, base_ampacity_a: 419 },
  "Al|0.6/1kV|300": { r_ohm_per_km: 0.13, x_ohm_per_km: 0.074, base_ampacity_a: 483 },
  "Al|0.6/1kV|400": { r_ohm_per_km: 0.102, x_ohm_per_km: 0.073, base_ampacity_a: 565 },
  "Cu|12/20kV|16": { r_ohm_per_km: 1.47, x_ohm_per_km: 0.145, base_ampacity_a: 92 },
  "Cu|12/20kV|25": { r_ohm_per_km: 0.927, x_ohm_per_km: 0.135, base_ampacity_a: 122 },
  "Cu|12/20kV|35": { r_ohm_per_km: 0.668, x_ohm_per_km: 0.128, base_ampacity_a: 150 },
  "Cu|12/20kV|50": { r_ohm_per_km: 0.494, x_ohm_per_km: 0.121, base_ampacity_a: 182 },
  "Cu|12/20kV|70": { r_ohm_per_km: 0.342, x_ohm_per_km: 0.115, base_ampacity_a: 230 },
  "Cu|12/20kV|95": { r_ohm_per_km: 0.247, x_ohm_per_km: 0.11, base_ampacity_a: 280 },
  "Cu|12/20kV|120": { r_ohm_per_km: 0.196, x_ohm_per_km: 0.107, base_ampacity_a: 325 },
  "Cu|12/20kV|150": { r_ohm_per_km: 0.159, x_ohm_per_km: 0.104, base_ampacity_a: 372 },
  "Cu|12/20kV|185": { r_ohm_per_km: 0.128, x_ohm_per_km: 0.101, base_ampacity_a: 425 },
  "Cu|12/20kV|240": { r_ohm_per_km: 0.098, x_ohm_per_km: 0.098, base_ampacity_a: 500 },
  "Cu|12/20kV|300": { r_ohm_per_km: 0.08, x_ohm_per_km: 0.096, base_ampacity_a: 575 },
  "Cu|12/20kV|400": { r_ohm_per_km: 0.064, x_ohm_per_km: 0.094, base_ampacity_a: 668 },
  "Al|12/20kV|16": { r_ohm_per_km: 2.41, x_ohm_per_km: 0.145, base_ampacity_a: 71 },
  "Al|12/20kV|25": { r_ohm_per_km: 1.53, x_ohm_per_km: 0.135, base_ampacity_a: 95 },
  "Al|12/20kV|35": { r_ohm_per_km: 1.11, x_ohm_per_km: 0.128, base_ampacity_a: 117 },
  "Al|12/20kV|50": { r_ohm_per_km: 0.822, x_ohm_per_km: 0.121, base_ampacity_a: 141 },
  "Al|12/20kV|70": { r_ohm_per_km: 0.568, x_ohm_per_km: 0.115, base_ampacity_a: 179 },
  "Al|12/20kV|95": { r_ohm_per_km: 0.411, x_ohm_per_km: 0.11, base_ampacity_a: 217 },
  "Al|12/20kV|120": { r_ohm_per_km: 0.325, x_ohm_per_km: 0.107, base_ampacity_a: 252 },
  "Al|12/20kV|150": { r_ohm_per_km: 0.265, x_ohm_per_km: 0.104, base_ampacity_a: 289 },
  "Al|12/20kV|185": { r_ohm_per_km: 0.211, x_ohm_per_km: 0.101, base_ampacity_a: 330 },
  "Al|12/20kV|240": { r_ohm_per_km: 0.162, x_ohm_per_km: 0.098, base_ampacity_a: 389 },
  "Al|12/20kV|300": { r_ohm_per_km: 0.13, x_ohm_per_km: 0.096, base_ampacity_a: 447 },
  "Al|12/20kV|400": { r_ohm_per_km: 0.102, x_ohm_per_km: 0.094, base_ampacity_a: 520 },
};

export function resolveCableSpecPreview(cable: CableFeederConfig): CableSpecPreview | null {
  const key = `${cable.conductor}|${cable.voltage_class}|${cable.cross_section_mm2}`;
  const base = IEC_CABLE_CATALOG[key];
  if (
    !base &&
    (cable.r_ohm_per_km == null || cable.x_ohm_per_km == null || cable.base_ampacity_a == null)
  ) {
    return null;
  }
  return {
    r_ohm_per_km: cable.r_ohm_per_km ?? base.r_ohm_per_km,
    x_ohm_per_km: cable.x_ohm_per_km ?? base.x_ohm_per_km,
    base_ampacity_a: cable.base_ampacity_a ?? base.base_ampacity_a,
  };
}

export function deriveTransformerLossesPreview(
  ratingKva: number,
  nominalEfficiencyPct = 98.5,
  p0Override?: number | null,
  pkOverride?: number | null,
): { p0Kw: number; pkKw: number } {
  const eff = Math.max(Math.min(nominalEfficiencyPct / 100, 0.9999), 0.5);
  const totalLoss = ratingKva * (1 / eff - 1);
  return {
    p0Kw: p0Override != null ? p0Override : totalLoss * 0.18,
    pkKw: pkOverride != null ? pkOverride : totalLoss * 0.82,
  };
}

export interface CablePreviewMetrics {
  voltageV: number;
  peakPowerKw: number;
  peakCurrentA: number;
  effectiveAmpacityA: number;
  utilizationPct: number;
  voltageDropPct: number;
  peakLossKw: number;
  status: "ok" | "warning" | "error";
}

export interface TransformerPreviewMetrics {
  peakPowerKw: number;
  peakKva: number;
  loadingPct: number;
  p0Kw: number;
  pkKw: number;
  peakTotalLossKw: number;
  status: "ok" | "warning" | "error";
}

export function computeCablePreview(
  cable: CableFeederConfig,
  voltageV: number,
  peakPowerKw: number,
): CablePreviewMetrics {
  const spec = resolveCableSpecPreview(cable);
  const pf = cable.power_factor ?? DEFAULT_POWER_FACTOR;
  const nRun = Math.max(1, cable.parallel_runs || 1);
  const lengthKm = Math.max(0, cable.length_m || 0) / 1000;
  const derating = cable.derating_factor ?? 0.85;

  if (!spec || voltageV <= 0) {
    return {
      voltageV,
      peakPowerKw,
      peakCurrentA: 0,
      effectiveAmpacityA: 0,
      utilizationPct: 0,
      voltageDropPct: 0,
      peakLossKw: 0,
      status: "error",
    };
  }

  const rEff = (spec.r_ohm_per_km * lengthKm) / nRun;
  const xEff = (spec.x_ohm_per_km * lengthKm) / nRun;
  const effectiveAmpacityA = nRun * spec.base_ampacity_a * derating;
  const peakCurrentA = (Math.abs(peakPowerKw) * 1000) / (SQRT3 * voltageV * pf);
  const peakLossKw = (3 * peakCurrentA * peakCurrentA * rEff) / 1000;
  const sinPhi = Math.sqrt(Math.max(1 - pf * pf, 0));
  const voltageDropPct =
    ((SQRT3 * peakCurrentA * (rEff * pf + xEff * sinPhi)) / voltageV) * 100;
  const utilizationPct = effectiveAmpacityA > 0 ? (peakCurrentA / effectiveAmpacityA) * 100 : 0;

  let status: "ok" | "warning" | "error" = "ok";
  const maxVdrop = cable.max_voltage_drop_pct ?? 3.0;
  const prot = cable.protection;
  if (peakCurrentA > effectiveAmpacityA) {
    status = "error";
  } else if (
    voltageDropPct > maxVdrop ||
    (prot && (peakCurrentA > prot.trip_at || prot.trip_at > prot.frame_af))
  ) {
    status = "warning";
  }

  return {
    voltageV,
    peakPowerKw,
    peakCurrentA,
    effectiveAmpacityA,
    utilizationPct,
    voltageDropPct,
    peakLossKw,
    status,
  };
}

export function computeTransformerPreview(
  trafo: TransformerNodeConfig,
  peakPowerKw: number,
  pf = DEFAULT_POWER_FACTOR,
): TransformerPreviewMetrics {
  const { p0Kw, pkKw } = deriveTransformerLossesPreview(
    trafo.rating_kva,
    trafo.nominal_efficiency_pct ?? 98.5,
    trafo.p0_kw,
    trafo.pk_kw,
  );
  const peakKva = Math.abs(peakPowerKw) / pf;
  const loadingPct = trafo.rating_kva > 0 ? (peakKva / trafo.rating_kva) * 100 : 0;
  const beta = loadingPct / 100;
  const peakTotalLossKw = p0Kw + pkKw * beta * beta;

  let status: "ok" | "warning" | "error" = "ok";
  if (loadingPct > 100) {
    status = "error";
  } else if (loadingPct > 85) {
    status = "warning";
  }

  return {
    peakPowerKw,
    peakKva,
    loadingPct,
    p0Kw,
    pkKw,
    peakTotalLossKw,
    status,
  };
}

export function computeComponentPeakKw(project: HybridProjectConfig): Record<string, number> {
  const { pv, bess, biomass, diesel } = project.components;
  return {
    pv: pv.enabled ? pv.inverter_ac_kw || pv.capacity_kwp : 0,
    bess: bess.enabled ? bess.max_discharge_kw : 0,
    biomass: biomass.enabled ? biomass.rated_capacity_kw : 0,
    diesel: diesel?.enabled ? diesel.rated_capacity_kw : 0,
    load: project.load_profile.peak_load_kw,
  };
}

function findPathToMain(
  start: string,
  target: string,
  cables: CableFeederConfig[],
): Array<{ cable: CableFeederConfig; nextNode: string }> | null {
  if (start === target) return [];
  const adj = new Map<string, Array<{ cable: CableFeederConfig; nextNode: string }>>();
  for (const c of cables) {
    const fwd = adj.get(c.source_id) ?? [];
    fwd.push({ cable: c, nextNode: c.target_id });
    adj.set(c.source_id, fwd);
    if (c.bidirectional) {
      const rev = adj.get(c.target_id) ?? [];
      rev.push({ cable: c, nextNode: c.source_id });
      adj.set(c.target_id, rev);
    }
  }
  const queue: string[] = [start];
  const parent = new Map<string, { prev: string; cable: CableFeederConfig } | null>();
  parent.set(start, null);
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === target) break;
    for (const edge of adj.get(curr) ?? []) {
      if (!parent.has(edge.nextNode)) {
        parent.set(edge.nextNode, { prev: curr, cable: edge.cable });
        queue.push(edge.nextNode);
      }
    }
  }
  if (!parent.has(target)) return null;
  const path: Array<{ cable: CableFeederConfig; nextNode: string }> = [];
  let cur = target;
  while (cur !== start) {
    const info = parent.get(cur);
    if (!info) break;
    path.push({ cable: info.cable, nextNode: cur });
    cur = info.prev;
  }
  path.reverse();
  return path;
}

export function inferCableVoltageV(
  cable: CableFeederConfig,
  network: ElectricalNetworkConfig,
): number {
  const panelById = new Map(network.panels.map((p) => [p.id, p]));
  const trafoById = new Map(network.transformers.map((t) => [t.id, t]));
  const srcById = new Map((network.source_nodes ?? []).map((s) => [s.id, s]));
  const pSrc = panelById.get(cable.source_id);
  if (pSrc) return pSrc.voltage_v;
  const pDst = panelById.get(cable.target_id);
  if (pDst) return pDst.voltage_v;
  const sSrc = srcById.get(cable.source_id);
  if (sSrc) return sSrc.voltage_v;
  const sDst = srcById.get(cable.target_id);
  if (sDst) return sDst.voltage_v;
  const tSrc = trafoById.get(cable.source_id);
  if (tSrc) return tSrc.secondary_voltage_v;
  const tDst = trafoById.get(cable.target_id);
  if (tDst) return tDst.primary_voltage_v;
  return cable.voltage_class === "12/20kV" ? 20000 : 400;
}

export interface NetworkPreviewMap {
  cables: Record<string, CablePreviewMetrics>;
  transformers: Record<string, TransformerPreviewMetrics>;
  panelConnectedCounts: Record<string, number>;
  totalPeakLossKw: number;
  totalElectricalCapex: number;
}

export function computeNetworkPreviewMap(
  network: ElectricalNetworkConfig,
  componentPeakKw: Record<string, number>,
): NetworkPreviewMap {
  const cablePower = new Map<string, number>();
  const trafoPower = new Map<string, number>();
  const nodeCounts = new Map<string, number>();

  for (const c of network.cables) {
    nodeCounts.set(c.source_id, (nodeCounts.get(c.source_id) ?? 0) + 1);
    nodeCounts.set(c.target_id, (nodeCounts.get(c.target_id) ?? 0) + 1);
  }

  const sourceNodes = network.source_nodes ?? [];
  for (const compKey of ["pv", "bess", "biomass", "diesel"] as const) {
    const pKw = componentPeakKw[compKey] ?? 0;
    if (pKw <= 0) continue;

    const matchingUnits = sourceNodes.filter((sn) => sn.kind === compKey);
    if (matchingUnits.length > 0) {
      const totalRated = matchingUnits.reduce(
        (acc, u) => acc + (u.rated_kw != null && u.rated_kw > 0 ? u.rated_kw : 0),
        0,
      );
      for (const unit of matchingUnits) {
        const share =
          totalRated > 0
            ? (unit.rated_kw != null && unit.rated_kw > 0 ? unit.rated_kw : 0) / totalRated
            : 1 / matchingUnits.length;
        const unitKw = pKw * share;
        if (unitKw <= 0) continue;
        const path = findPathToMain(unit.id, network.main_outgoing_node_id, network.cables);
        if (!path) continue;
        for (const step of path) {
          cablePower.set(step.cable.id, (cablePower.get(step.cable.id) ?? 0) + unitKw);
          trafoPower.set(step.nextNode, (trafoPower.get(step.nextNode) ?? 0) + unitKw);
        }
      }
    } else {
      const startNode = network.component_node_map[compKey] ?? compKey;
      const path = findPathToMain(startNode, network.main_outgoing_node_id, network.cables);
      if (!path) continue;
      for (const step of path) {
        cablePower.set(step.cable.id, (cablePower.get(step.cable.id) ?? 0) + pKw);
        trafoPower.set(step.nextNode, (trafoPower.get(step.nextNode) ?? 0) + pKw);
      }
    }
  }

  const cables: Record<string, CablePreviewMetrics> = {};
  const transformers: Record<string, TransformerPreviewMetrics> = {};
  let totalPeakLossKw = 0;
  let totalElectricalCapex = 0;

  for (const p of network.panels) {
    totalElectricalCapex += p.capex ?? 0;
  }

  for (const c of network.cables) {
    const v = inferCableVoltageV(c, network);
    const pKw = cablePower.get(c.id) ?? 0;
    const m = computeCablePreview(c, v, pKw);
    cables[c.id] = m;
    totalPeakLossKw += m.peakLossKw;
    totalElectricalCapex += (c.capex_per_m ?? 0) * c.length_m * c.parallel_runs;
  }

  for (const tr of network.transformers) {
    const pKw = trafoPower.get(tr.id) ?? 0;
    const m = computeTransformerPreview(tr, pKw);
    transformers[tr.id] = m;
    totalPeakLossKw += m.peakTotalLossKw;
    totalElectricalCapex += tr.capex ?? 0;
  }

  const panelConnectedCounts: Record<string, number> = {};
  for (const [id, count] of nodeCounts.entries()) {
    panelConnectedCounts[id] = count;
  }
  for (const p of network.panels) {
    if (panelConnectedCounts[p.id] == null) panelConnectedCounts[p.id] = 0;
  }

  return {
    cables,
    transformers,
    panelConnectedCounts,
    totalPeakLossKw,
    totalElectricalCapex,
  };
}

export function buildEquipmentScheduleCsv(
  network: ElectricalNetworkConfig,
  previewMap: NetworkPreviewMap,
  lang: LangCode,
): string {
  const lines: string[] = [];
  const q = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };

  lines.push(
    lang === "id"
      ? "Kategori,Kode,Nama,Spesifikasi Utama,Panjang/Kapasitas,Proteksi/Vektor,Rugi/Jatuh Tegangan,Estimasi CAPEX"
      : "Category,Code,Name,Main Specification,Length/Capacity,Protection/Vector,Loss/Voltage Drop,Estimated CAPEX",
  );

  for (const p of network.panels) {
    const prot = p.incomer_breaker
      ? `${p.incomer_breaker.breaker_type} ${p.incomer_breaker.frame_af}AF/${p.incomer_breaker.trip_at}AT`
      : "-";
    lines.push(
      [
        q("Panel"),
        q(p.id),
        q(p.name),
        q(`${p.voltage_v} V ${p.phases} ${p.busbar_rating_a} A`),
        q(`Isc ${p.short_circuit_ka ?? 25} kA`),
        q(prot),
        q("-"),
        q(p.capex ?? 0),
      ].join(","),
    );
  }

  for (const t of network.transformers) {
    const tm = previewMap.transformers[t.id];
    lines.push(
      [
        q("Transformer"),
        q(t.id),
        q(t.name),
        q(`${t.primary_voltage_v}/${t.secondary_voltage_v} V`),
        q(`${t.rating_kva} kVA`),
        q(`${t.vector_group ?? "Dyn11"} (${t.cooling ?? "ONAN"})`),
        q(tm ? `${tm.loadingPct.toFixed(1)}%` : "-"),
        q(t.capex ?? 0),
      ].join(","),
    );
  }

  network.cables.forEach((c, idx) => {
    const cm = previewMap.cables[c.id];
    const totalM = c.length_m * c.parallel_runs;
    const capex = (c.capex_per_m ?? 0) * totalM;
    const prot = c.protection
      ? `${c.protection.breaker_type} ${c.protection.frame_af}AF/${c.protection.trip_at}AT`
      : "-";
    lines.push(
      [
        q("Cable"),
        q(`C${idx + 1}`),
        q(`${c.name} (${c.source_id} -> ${c.target_id})`),
        q(`${c.conductor} ${c.insulation} ${c.parallel_runs}x${c.cross_section_mm2} mm2`),
        q(`${c.length_m} m (total ${totalM} m)`),
        q(prot),
        q(cm ? `dV ${cm.voltageDropPct.toFixed(2)}%` : "-"),
        q(capex),
      ].join(","),
    );
  });

  lines.push(
    [
      q("TOTAL"),
      q(""),
      q(lang === "id" ? "Total Estimasi CAPEX Kelistrikan" : "Total Estimated Electrical CAPEX"),
      q(""),
      q(""),
      q(""),
      q(""),
      q(previewMap.totalElectricalCapex),
    ].join(","),
  );

  return lines.join("\n");
}

// Fallback lokal yang identik dengan preset hybrid_20kv_full dari backend.
export const DEFAULT_HYBRID_20KV_PRESET: ElectricalNetworkConfig = {
  id: "hybrid_20kv_full",
  name_id: "Arsitektur Hybrid 20kV Lengkap (PV + BESS + Biomass + Aux Diesel)",
  name_en: "Full 20kV Hybrid Architecture (PV + BESS + Biomass + Aux Diesel)",
  main_outgoing_node_id: "mv-outgoing",
  component_node_map: {
    pv: "pv",
    bess: "bess",
    biomass: "biomass",
    diesel: "diesel",
    load: "load",
    grid: "mv-outgoing",
  },
  source_nodes: [
    {
      id: "pv",
      name: "Solar PV Array",
      kind: "pv",
      voltage_v: 630,
      rated_kw: 420,
      x: 180,
      y: 620,
    },
    {
      id: "bess",
      name: "BESS Inverter",
      kind: "bess",
      voltage_v: 630,
      rated_kw: 300,
      x: 440,
      y: 620,
    },
    {
      id: "diesel",
      name: "Diesel Generator",
      kind: "diesel",
      voltage_v: 400,
      rated_kw: 250,
      x: 700,
      y: 620,
    },
    {
      id: "biomass",
      name: "Biomass Generator",
      kind: "biomass",
      voltage_v: 400,
      rated_kw: 250,
      x: 960,
      y: 620,
    },
    {
      id: "load",
      name: "Beban Utama 20kV",
      kind: "load",
      voltage_v: 20000,
      rated_kw: 350,
      x: 1220,
      y: 100,
    },
  ],
  panels: [
    {
      id: "lv-panel-1",
      name: "LV AC Panel 1 (PV)",
      category: "lv_panel",
      voltage_v: 630,
      busbar_rating_a: 1000,
      phases: "3P3W",
      x: 180,
      y: 460,
      short_circuit_ka: 25,
      incomer_breaker: { breaker_type: "ACB", frame_af: 1000, trip_at: 800, icu_ka: 50 },
      ct_primary_a: 1000,
      ct_secondary_a: 5,
      relay_codes: ["50/51", "27/59"],
      has_lightning_arrester: true,
      capex: 120_000_000,
    },
    {
      id: "lv-panel-2",
      name: "LV AC Panel 2 (PV + BESS)",
      category: "lv_panel",
      voltage_v: 630,
      busbar_rating_a: 1600,
      phases: "3P3W",
      x: 440,
      y: 460,
      short_circuit_ka: 35,
      incomer_breaker: { breaker_type: "ACB", frame_af: 1600, trip_at: 1250, icu_ka: 50 },
      ct_primary_a: 1500,
      ct_secondary_a: 5,
      relay_codes: ["50/51", "50N/51N"],
      has_lightning_arrester: true,
      capex: 180_000_000,
    },
    {
      id: "aux-panel",
      name: "Aux Powerhouse Panel (400V)",
      category: "aux_panel",
      voltage_v: 400,
      busbar_rating_a: 800,
      phases: "3P4W",
      x: 700,
      y: 460,
      short_circuit_ka: 25,
      incomer_breaker: { breaker_type: "MCCB", frame_af: 800, trip_at: 630, icu_ka: 36 },
      ct_primary_a: 800,
      ct_secondary_a: 5,
      relay_codes: ["50/51"],
      has_lightning_arrester: false,
      capex: 65_000_000,
    },
    {
      id: "mv-inc-pvbess",
      name: "MV Switchgear Incoming (PV + BESS)",
      category: "mv_switchgear",
      voltage_v: 20000,
      busbar_rating_a: 630,
      phases: "3P3W",
      x: 180,
      y: 100,
      short_circuit_ka: 20,
      incomer_breaker: { breaker_type: "VCB", frame_af: 630, trip_at: 400, icu_ka: 25 },
      ct_primary_a: 100,
      ct_secondary_a: 5,
      vt_ratio: "20kV/110V",
      relay_codes: ["50/51", "50N/51N", "27/59"],
      has_lightning_arrester: true,
      capex: 320_000_000,
    },
    {
      id: "mv-inc-bio",
      name: "MV Switchgear Incoming (Biomass)",
      category: "mv_switchgear",
      voltage_v: 20000,
      busbar_rating_a: 630,
      phases: "3P3W",
      x: 700,
      y: 100,
      short_circuit_ka: 20,
      incomer_breaker: { breaker_type: "VCB", frame_af: 630, trip_at: 400, icu_ka: 25 },
      ct_primary_a: 100,
      ct_secondary_a: 5,
      vt_ratio: "20kV/110V",
      relay_codes: ["50/51", "50N/51N", "87T"],
      has_lightning_arrester: true,
      capex: 320_000_000,
    },
    {
      id: "mv-bus-20kv",
      name: "MV Bus 20kV",
      category: "mv_switchgear",
      voltage_v: 20000,
      busbar_rating_a: 1250,
      phases: "3P3W",
      x: 440,
      y: 100,
      short_circuit_ka: 25,
      incomer_breaker: { breaker_type: "VCB", frame_af: 1250, trip_at: 800, icu_ka: 25 },
      ct_primary_a: 200,
      ct_secondary_a: 5,
      vt_ratio: "20kV/110V",
      relay_codes: ["50/51", "50N/51N", "27/59"],
      has_lightning_arrester: true,
      capex: 250_000_000,
    },
    {
      id: "mv-outgoing",
      name: "MV Switchgear Outgoing (Beban & Grid)",
      category: "mv_switchgear",
      voltage_v: 20000,
      busbar_rating_a: 630,
      phases: "3P3W",
      x: 960,
      y: 100,
      short_circuit_ka: 20,
      incomer_breaker: { breaker_type: "VCB", frame_af: 630, trip_at: 400, icu_ka: 25 },
      ct_primary_a: 200,
      ct_secondary_a: 5,
      vt_ratio: "20kV/110V",
      relay_codes: ["50/51", "50N/51N", "67"],
      has_lightning_arrester: true,
      capex: 350_000_000,
    },
  ],
  transformers: [
    {
      id: "trafo-isolasi-pv",
      name: "Trafo Isolasi PV (630V/630V)",
      role: "isolation",
      rating_kva: 800,
      primary_voltage_v: 630,
      secondary_voltage_v: 630,
      nominal_efficiency_pct: 98.5,
      x: 180,
      y: 280,
      impedance_z_pct: 5.0,
      vector_group: "Dyn11",
      cooling: "Dry",
      mechanical_protections: ["OTI", "WTI"],
      capex: 260_000_000,
      om_annual: 4_000_000,
    },
    {
      id: "trafo-stepup-pvbess",
      name: "Trafo Step-Up PV+BESS (630V/20kV)",
      role: "step_up",
      rating_kva: 1250,
      primary_voltage_v: 630,
      secondary_voltage_v: 20000,
      nominal_efficiency_pct: 98.8,
      x: 440,
      y: 280,
      impedance_z_pct: 6.0,
      vector_group: "Dyn11",
      cooling: "ONAN",
      mechanical_protections: ["OTI", "WTI", "PRD", "Buchholz"],
      ngr_ohm: 40,
      ngr_ampere: 300,
      capex: 480_000_000,
      om_annual: 7_500_000,
    },
    {
      id: "trafo-stepup-bio",
      name: "Trafo Step-Up Biomass (400V/20kV)",
      role: "step_up",
      rating_kva: 630,
      primary_voltage_v: 400,
      secondary_voltage_v: 20000,
      nominal_efficiency_pct: 98.4,
      x: 960,
      y: 280,
      impedance_z_pct: 6.0,
      vector_group: "Dyn11",
      cooling: "ONAN",
      mechanical_protections: ["OTI", "WTI", "PRD", "Buchholz"],
      ngr_ohm: 40,
      ngr_ampere: 300,
      capex: 310_000_000,
      om_annual: 5_000_000,
    },
    {
      id: "trafo-aux",
      name: "Trafo Auxiliary (630V/400V)",
      role: "auxiliary",
      rating_kva: 500,
      primary_voltage_v: 630,
      secondary_voltage_v: 400,
      nominal_efficiency_pct: 98.2,
      x: 700,
      y: 280,
      impedance_z_pct: 4.5,
      vector_group: "Dyn11",
      cooling: "Dry",
      mechanical_protections: ["OTI", "WTI"],
      capex: 180_000_000,
      om_annual: 3_000_000,
    },
  ],
  cables: [
    {
      id: "cbl-pv-lv1",
      name: "Feeder PV ke LV AC Panel 1",
      source_id: "pv",
      target_id: "lv-panel-1",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 45,
      capex_per_m: 1_850_000,
      protection: {
        breaker_type: "ACB",
        frame_af: 1000,
        trip_at: 800,
        icu_ka: 50,
        ct_primary_a: 1000,
        relay_codes: ["50/51"],
      },
    },
    {
      id: "cbl-lv1-tiso",
      name: "Feeder LV AC Panel 1 ke Trafo Isolasi",
      source_id: "lv-panel-1",
      target_id: "trafo-isolasi-pv",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 20,
      capex_per_m: 1_850_000,
    },
    {
      id: "cbl-tiso-lv2",
      name: "Feeder Trafo Isolasi ke LV AC Panel 2",
      source_id: "trafo-isolasi-pv",
      target_id: "lv-panel-2",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 20,
      capex_per_m: 1_850_000,
    },
    {
      id: "cbl-bess-lv2",
      name: "Feeder BESS ke LV AC Panel 2 (Bidirectional)",
      source_id: "bess",
      target_id: "lv-panel-2",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 185,
      parallel_runs: 2,
      length_m: 30,
      capex_per_m: 1_450_000,
      protection: {
        breaker_type: "MCCB",
        frame_af: 800,
        trip_at: 630,
        icu_ka: 50,
        ct_primary_a: 800,
        relay_codes: ["50/51"],
      },
    },
    {
      id: "cbl-lv2-tstep-pvbess",
      name: "Feeder LV AC Panel 2 ke Trafo Step-Up PV+BESS",
      source_id: "lv-panel-2",
      target_id: "trafo-stepup-pvbess",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 300,
      parallel_runs: 3,
      length_m: 25,
      capex_per_m: 2_250_000,
    },
    {
      id: "cbl-tstep-mvinc-pvbess",
      name: "Feeder Trafo Step-Up PV+BESS ke MV Switchgear Incoming",
      source_id: "trafo-stepup-pvbess",
      target_id: "mv-inc-pvbess",
      bidirectional: true,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 95,
      parallel_runs: 1,
      length_m: 35,
      capex_per_m: 1_200_000,
    },
    {
      id: "cbl-mvinc-pvbess-bus",
      name: "Feeder MV Incoming (PV+BESS) ke MV Bus 20kV",
      source_id: "mv-inc-pvbess",
      target_id: "mv-bus-20kv",
      bidirectional: true,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 95,
      parallel_runs: 1,
      length_m: 15,
      capex_per_m: 1_200_000,
    },
    {
      id: "cbl-bio-tstep",
      name: "Feeder Biomass ke Trafo Step-Up Biomass",
      source_id: "biomass",
      target_id: "trafo-stepup-bio",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 185,
      parallel_runs: 2,
      length_m: 40,
      capex_per_m: 1_450_000,
      protection: {
        breaker_type: "ACB",
        frame_af: 800,
        trip_at: 630,
        icu_ka: 36,
        ct_primary_a: 800,
        relay_codes: ["50/51", "50N/51N"],
      },
    },
    {
      id: "cbl-tstep-bio-mvinc",
      name: "Feeder Trafo Step-Up Biomass ke MV Switchgear Incoming",
      source_id: "trafo-stepup-bio",
      target_id: "mv-inc-bio",
      bidirectional: false,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 70,
      parallel_runs: 1,
      length_m: 35,
      capex_per_m: 980_000,
    },
    {
      id: "cbl-mvinc-bio-bus",
      name: "Feeder MV Incoming (Biomass) ke MV Bus 20kV",
      source_id: "mv-inc-bio",
      target_id: "mv-bus-20kv",
      bidirectional: false,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 70,
      parallel_runs: 1,
      length_m: 15,
      capex_per_m: 980_000,
    },
    {
      id: "cbl-lv2-taux",
      name: "Feeder LV AC Panel 2 ke Trafo Auxiliary",
      source_id: "lv-panel-2",
      target_id: "trafo-aux",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 185,
      parallel_runs: 2,
      length_m: 25,
      capex_per_m: 1_450_000,
    },
    {
      id: "cbl-taux-auxpanel",
      name: "Feeder Trafo Auxiliary ke Aux Powerhouse Panel",
      source_id: "trafo-aux",
      target_id: "aux-panel",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 20,
      capex_per_m: 1_850_000,
    },
    {
      id: "cbl-diesel-auxpanel",
      name: "Feeder Diesel ke Aux Powerhouse Panel",
      source_id: "diesel",
      target_id: "aux-panel",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 185,
      parallel_runs: 2,
      length_m: 30,
      capex_per_m: 1_450_000,
      protection: {
        breaker_type: "MCCB",
        frame_af: 800,
        trip_at: 630,
        icu_ka: 36,
        ct_primary_a: 800,
        relay_codes: ["50/51"],
      },
    },
    {
      id: "cbl-mvbus-mvout",
      name: "Feeder MV Bus 20kV ke MV Switchgear Outgoing",
      source_id: "mv-bus-20kv",
      target_id: "mv-outgoing",
      bidirectional: true,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 150,
      parallel_runs: 1,
      length_m: 25,
      capex_per_m: 1_550_000,
    },
    {
      id: "cbl-mvout-load",
      name: "Feeder MV Switchgear Outgoing ke Beban Utama",
      source_id: "mv-outgoing",
      target_id: "load",
      bidirectional: true,
      conductor: "Cu",
      insulation: "N2XSY",
      voltage_class: "12/20kV",
      cross_section_mm2: 150,
      parallel_runs: 1,
      length_m: 30,
      capex_per_m: 1_550_000,
    },
  ],
};

export const DEFAULT_LV_SIMPLE_PRESET: ElectricalNetworkConfig = {
  id: "lv_simple",
  name_id: "Arsitektur LV Sederhana (400V)",
  name_en: "Simple LV Architecture (400V)",
  main_outgoing_node_id: "lv-main-panel",
  component_node_map: {
    pv: "pv",
    bess: "bess",
    load: "load",
  },
  source_nodes: [
    {
      id: "pv",
      name: "Solar PV Array",
      kind: "pv",
      voltage_v: 400,
      rated_kw: 250,
      x: 180,
      y: 620,
    },
    {
      id: "bess",
      name: "BESS Inverter",
      kind: "bess",
      voltage_v: 400,
      rated_kw: 150,
      x: 440,
      y: 620,
    },
    {
      id: "load",
      name: "Beban Utama 400V",
      kind: "load",
      voltage_v: 400,
      rated_kw: 300,
      x: 700,
      y: 460,
    },
  ],
  panels: [
    {
      id: "lv-main-panel",
      name: "LV Main Distribution Panel (400V)",
      category: "lv_panel",
      voltage_v: 400,
      busbar_rating_a: 1250,
      phases: "3P4W",
      x: 440,
      y: 460,
      short_circuit_ka: 35,
      incomer_breaker: { breaker_type: "ACB", frame_af: 1250, trip_at: 1000, icu_ka: 50 },
      ct_primary_a: 1200,
      ct_secondary_a: 5,
      relay_codes: ["50/51", "27/59"],
      has_lightning_arrester: true,
      capex: 95_000_000,
    },
  ],
  transformers: [],
  cables: [
    {
      id: "cbl-pv-lv",
      name: "Feeder PV ke LV Main Panel",
      source_id: "pv",
      target_id: "lv-main-panel",
      bidirectional: false,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 30,
      capex_per_m: 1_850_000,
      protection: {
        breaker_type: "MCCB",
        frame_af: 800,
        trip_at: 630,
        icu_ka: 50,
        ct_primary_a: 800,
        relay_codes: ["50/51"],
      },
    },
    {
      id: "cbl-bess-lv",
      name: "Feeder BESS ke LV Main Panel",
      source_id: "bess",
      target_id: "lv-main-panel",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 185,
      parallel_runs: 2,
      length_m: 25,
      capex_per_m: 1_450_000,
      protection: {
        breaker_type: "MCCB",
        frame_af: 630,
        trip_at: 500,
        icu_ka: 50,
        ct_primary_a: 600,
        relay_codes: ["50/51"],
      },
    },
    {
      id: "cbl-lv-load",
      name: "Feeder LV Main Panel ke Beban",
      source_id: "lv-main-panel",
      target_id: "load",
      bidirectional: true,
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 2,
      length_m: 25,
      capex_per_m: 1_850_000,
    },
  ],
};

export const EMPTY_SLD_NETWORK: ElectricalNetworkConfig = {
  id: "custom_empty",
  name_id: "Kanvas SLD Kustom",
  name_en: "Custom SLD Canvas",
  main_outgoing_node_id: "",
  component_node_map: {},
  source_nodes: [],
  panels: [],
  transformers: [],
  cables: [],
};
