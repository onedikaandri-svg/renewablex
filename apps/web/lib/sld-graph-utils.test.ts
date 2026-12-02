import { describe, expect, it } from "vitest";
import {
  DEFAULT_HYBRID_20KV_PRESET,
  EMPTY_SLD_NETWORK,
} from "./electrical-preview";
import {
  SLD_GRID_SIZE,
  SLD_NODE_W,
  SLD_SWIMLANES,
  addSldCable,
  addSldComponent,
  autoLayoutSldNetwork,
  computeOrthogonalEdgeRoute,
  computeRoutedEdgeMap,
  createSldHistory,
  deleteSldElement,
  duplicateSldNode,
  ensureSourceNodes,
  getAllSldNodes,
  getNodePositionMap,
  moveSldNode,
  pushSldHistory,
  redoSldHistory,
  snapToSldGrid,
  undoSldHistory,
} from "./sld-graph-utils";

describe("sld-graph-utils", () => {
  it("snaps coordinates to 20px grid", () => {
    expect(snapToSldGrid(189)).toBe(180);
    expect(snapToSldGrid(191)).toBe(200);
    expect(snapToSldGrid(200)).toBe(200);
    expect(SLD_GRID_SIZE).toBe(20);
  });

  it("adds panels, transformers, and source nodes with auto main_outgoing_node_id", () => {
    let net = EMPTY_SLD_NETWORK;

    const pvRes = addSldComponent(net, "pv");
    net = pvRes.network;
    expect(pvRes.selection.kind).toBe("source");
    expect(net.source_nodes).toHaveLength(1);
    expect(net.component_node_map.pv).toBe(pvRes.selection.id);

    const lvRes = addSldComponent(net, "lv_panel");
    net = lvRes.network;
    expect(lvRes.selection.kind).toBe("panel");
    expect(net.panels).toHaveLength(1);
    expect(net.main_outgoing_node_id).toBe(lvRes.selection.id);

    const trRes = addSldComponent(net, "step_up");
    net = trRes.network;
    expect(trRes.selection.kind).toBe("transformer");
    expect(net.transformers).toHaveLength(1);
    expect(net.transformers[0].secondary_voltage_v).toBe(20000);

    const mvRes = addSldComponent(net, "mv_switchgear");
    net = mvRes.network;
    expect(net.panels).toHaveLength(2);
    // main_outgoing_node_id tetap pada panel valid pertama sampai diubah manual
    expect(net.main_outgoing_node_id).toBe(lvRes.selection.id);
  });

  it("moves nodes with grid snap and lower clamp", () => {
    const net = moveSldNode(DEFAULT_HYBRID_20KV_PRESET, "lv-panel-1", 213, 37);
    const moved = net.panels.find((p) => p.id === "lv-panel-1");
    expect(moved?.x).toBe(220);
    expect(moved?.y).toBe(60);
  });

  it("duplicates node with shifted coordinates and unique id", () => {
    const dup = duplicateSldNode(DEFAULT_HYBRID_20KV_PRESET, {
      kind: "transformer",
      id: "trafo-stepup-pvbess",
    });
    expect(dup.network.transformers).toHaveLength(5);
    expect(dup.selection.id).not.toBe("trafo-stepup-pvbess");
    const created = dup.network.transformers.find((t) => t.id === dup.selection.id);
    expect(created?.name).toContain("(Salinan)");
    expect(created?.x).toBe(480);
    expect(created?.y).toBe(320);
  });

  it("deletes node, automatically removes connected cables, and updates main_outgoing_node_id", () => {
    const startCount = DEFAULT_HYBRID_20KV_PRESET.cables.length;
    const connectedCount = DEFAULT_HYBRID_20KV_PRESET.cables.filter(
      (c) => c.source_id === "mv-outgoing" || c.target_id === "mv-outgoing",
    ).length;
    expect(connectedCount).toBe(2);

    const next = deleteSldElement(DEFAULT_HYBRID_20KV_PRESET, {
      kind: "panel",
      id: "mv-outgoing",
    });
    expect(next.panels.some((p) => p.id === "mv-outgoing")).toBe(false);
    expect(next.cables).toHaveLength(startCount - connectedCount);
    expect(next.main_outgoing_node_id).not.toBe("mv-outgoing");
    expect(next.panels.some((p) => p.id === next.main_outgoing_node_id)).toBe(true);
  });

  it("creates cables with voltage-aware defaults and prevents self-loop or duplicates", () => {
    let net = EMPTY_SLD_NETWORK;
    const pv = addSldComponent(net, "pv");
    net = pv.network;
    const lv = addSldComponent(net, "lv_panel");
    net = lv.network;
    const mv = addSldComponent(net, "mv_switchgear");
    net = mv.network;
    const load = addSldComponent(net, "load");
    net = load.network;

    const selfLoop = addSldCable(net, pv.selection.id, pv.selection.id);
    expect(selfLoop.cable).toBeNull();
    expect(selfLoop.error).toBeTruthy();

    const lvCable = addSldCable(net, pv.selection.id, lv.selection.id);
    expect(lvCable.cable).not.toBeNull();
    expect(lvCable.cable?.voltage_class).toBe("0.6/1kV");
    net = lvCable.network;

    const dupCable = addSldCable(net, lv.selection.id, pv.selection.id);
    expect(dupCable.cable).toBeNull();

    const mvCable = addSldCable(net, mv.selection.id, load.selection.id);
    expect(mvCable.cable?.voltage_class).toBe("12/20kV");
    expect(mvCable.cable?.bidirectional).toBe(true);
  });

  it("auto-layouts 6+ nodes per swimlane without horizontal overlap", () => {
    let net = EMPTY_SLD_NETWORK;
    for (let i = 0; i < 6; i++) {
      net = addSldComponent(net, "pv").network;
    }
    for (let i = 0; i < 6; i++) {
      net = addSldComponent(net, "lv_panel").network;
    }

    const laidOut = autoLayoutSldNetwork(net);
    const nodes = getAllSldNodes(laidOut);
    const genNodes = nodes.filter((n) => n.category === "source").sort((a, b) => a.x - b.x);
    const lvNodes = nodes.filter((n) => n.category === "panel").sort((a, b) => a.x - b.x);

    expect(genNodes).toHaveLength(6);
    expect(lvNodes).toHaveLength(6);

    for (let i = 1; i < genNodes.length; i++) {
      expect(genNodes[i].x - genNodes[i - 1].x).toBeGreaterThanOrEqual(SLD_NODE_W + 40);
      expect(genNodes[i].y).toBe(genNodes[0].y);
    }
    for (let i = 1; i < lvNodes.length; i++) {
      expect(lvNodes[i].x - lvNodes[i - 1].x).toBeGreaterThanOrEqual(SLD_NODE_W + 40);
      expect(lvNodes[i].y).toBe(lvNodes[0].y);
    }
  });

  it("computes strictly orthogonal edge segments", () => {
    const route = computeOrthogonalEdgeRoute(
      { cx: 180, cy: 460, w: 212, h: 82 },
      { cx: 700, cy: 280, w: 212, h: 82 },
    );
    expect(route.points.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < route.points.length; i++) {
      const [x0, y0] = route.points[i - 1];
      const [x1, y1] = route.points[i];
      expect(x0 === x1 || y0 === y1).toBe(true);
    }
  });

  it("hydrates source_nodes for legacy electrical networks without source_nodes", () => {
    const { source_nodes: _omitted, ...legacy } = DEFAULT_HYBRID_20KV_PRESET;
    const hydrated = ensureSourceNodes(legacy);
    expect(hydrated.source_nodes?.length).toBeGreaterThanOrEqual(5);
    expect(hydrated.source_nodes?.some((s) => s.id === "pv")).toBe(true);
  });

  it("keeps >= 120px clear vertical gap between swimlanes and separates cable lanes", () => {
    for (let i = 1; i < SLD_SWIMLANES.length; i++) {
      const prevBottom = SLD_SWIMLANES[i - 1].y + SLD_SWIMLANES[i - 1].h;
      expect(SLD_SWIMLANES[i].y - prevBottom).toBeGreaterThanOrEqual(120);
    }

    const laidOut = autoLayoutSldNetwork(DEFAULT_HYBRID_20KV_PRESET);
    const posMap = getNodePositionMap(laidOut);
    const routes = computeRoutedEdgeMap(laidOut.cables, posMap);
    const offsets = Object.values(routes).map((r) => r.laneOffset);
    // Pastikan ada kabel yang diberi laneOffset berbeda pada koridor yang sama
    expect(new Set(offsets).size).toBeGreaterThan(1);
  });

  it("supports Undo/Redo history stack up to max steps", () => {
    let hist = createSldHistory(EMPTY_SLD_NETWORK);
    const step1 = addSldComponent(hist.present, "pv").network;
    hist = pushSldHistory(hist, step1);
    const step2 = addSldComponent(hist.present, "lv_panel").network;
    hist = pushSldHistory(hist, step2);

    expect(hist.past).toHaveLength(2);
    expect(hist.present.panels).toHaveLength(1);

    hist = undoSldHistory(hist);
    expect(hist.present.panels).toHaveLength(0);
    expect(hist.present.source_nodes).toHaveLength(1);
    expect(hist.future).toHaveLength(1);

    hist = redoSldHistory(hist);
    expect(hist.present.panels).toHaveLength(1);
    expect(hist.future).toHaveLength(0);
  });
});
