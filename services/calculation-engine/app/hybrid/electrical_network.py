"""Mesin validasi kelistrikan dan kalkulasi rugi-rugi SLD multi-tegangan (8.760 jam)."""

from collections import deque
from dataclasses import dataclass
import math
from typing import Any

import numpy as np

from app.hybrid.electrical_catalog import (
    CableSpec,
    derive_transformer_losses,
    resolve_cable_spec,
)

DEFAULT_POWER_FACTOR = 0.95
CUMULATIVE_VDROP_LIMIT_PCT = 5.0
SQRT3 = math.sqrt(3.0)


@dataclass(frozen=True)
class ElectricalValidationIssue:
    """Satu temuan validasi kelistrikan (error atau warning)."""

    code: str
    severity: str  # "error" | "warning"
    target_type: str  # "node" | "edge"
    target_id: str
    message: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "severity": self.severity,
            "target_type": self.target_type,
            "target_id": self.target_id,
            "message": self.message,
        }


def _as_dict(obj: Any) -> dict[str, Any]:
    if hasattr(obj, "model_dump"):
        return obj.model_dump()
    if isinstance(obj, dict):
        return obj
    raise TypeError(f"Tipe konfigurasi kelistrikan tidak didukung: {type(obj)}")


def _build_graph_indices(net: dict[str, Any]) -> tuple[
    dict[str, dict[str, Any]],
    dict[str, dict[str, Any]],
    dict[str, dict[str, Any]],
    dict[str, dict[str, Any]],
    set[str],
    list[ElectricalValidationIssue],
]:
    issues: list[ElectricalValidationIssue] = []
    panels: dict[str, dict[str, Any]] = {}
    transformers: dict[str, dict[str, Any]] = {}
    source_nodes: dict[str, dict[str, Any]] = {}
    cables: dict[str, dict[str, Any]] = {}

    for p in net.get("panels", []):
        pid = str(p["id"])
        if pid in panels or pid in transformers or pid in source_nodes:
            issues.append(ElectricalValidationIssue(
                code="duplicate_node_id",
                severity="error",
                target_type="node",
                target_id=pid,
                message=f"ID node '{pid}' digunakan lebih dari satu kali pada jaringan listrik.",
            ))
        else:
            panels[pid] = p

    for tr in net.get("transformers", []):
        tid = str(tr["id"])
        if tid in panels or tid in transformers or tid in source_nodes:
            issues.append(ElectricalValidationIssue(
                code="duplicate_node_id",
                severity="error",
                target_type="node",
                target_id=tid,
                message=f"ID node '{tid}' digunakan lebih dari satu kali pada jaringan listrik.",
            ))
        else:
            transformers[tid] = tr

    for sn in net.get("source_nodes", []):
        sid = str(sn["id"])
        if sid in panels or sid in transformers or sid in source_nodes:
            issues.append(ElectricalValidationIssue(
                code="duplicate_node_id",
                severity="error",
                target_type="node",
                target_id=sid,
                message=f"ID node '{sid}' digunakan lebih dari satu kali pada jaringan listrik.",
            ))
        else:
            source_nodes[sid] = sn

    for c in net.get("cables", []):
        cid = str(c["id"])
        if cid in cables:
            issues.append(ElectricalValidationIssue(
                code="duplicate_edge_id",
                severity="error",
                target_type="edge",
                target_id=cid,
                message=f"ID kabel '{cid}' digunakan lebih dari satu kali.",
            ))
        else:
            cables[cid] = c

    comp_map: dict[str, str] = net.get("component_node_map") or {}
    if source_nodes:
        terminal_ids: set[str] = set(source_nodes.keys()) | {str(v) for v in comp_map.values()}
    else:
        terminal_ids = {"pv", "bess", "biomass", "diesel", "load", "grid"}
        for term in comp_map.values():
            terminal_ids.add(str(term))

    return panels, transformers, source_nodes, cables, terminal_ids, issues


def _infer_edge_voltage_v(
    cable: dict[str, Any],
    panels: dict[str, dict[str, Any]],
    transformers: dict[str, dict[str, Any]],
    panel_voltages: dict[str, float],
    source_node_voltages: dict[str, float] | None = None,
) -> float:
    src = str(cable["source_id"])
    dst = str(cable["target_id"])
    if src in panel_voltages:
        return panel_voltages[src]
    if dst in panel_voltages:
        return panel_voltages[dst]
    if source_node_voltages:
        if src in source_node_voltages:
            return source_node_voltages[src]
        if dst in source_node_voltages:
            return source_node_voltages[dst]
    if src in transformers:
        tr = transformers[src]
        return float(tr["secondary_voltage_v"])
    if dst in transformers:
        tr = transformers[dst]
        return float(tr["primary_voltage_v"])
    return 20000.0 if cable.get("voltage_class") == "12/20kV" else 400.0


def _find_path_to_target(
    start: str,
    target: str,
    cables_list: list[dict[str, Any]],
) -> list[tuple[dict[str, Any], str, float]] | None:
    """Mencari jalur aliran daya dari node awal menuju bus utama.

    Mengembalikan daftar (cable_dict, next_node_id, direction_sign).
    Arah forward (source -> target) memakai +1, arah reverse pada kabel bidirectional memakai -1.
    """
    if start == target:
        return []

    adj: dict[str, list[tuple[dict[str, Any], str, float]]] = {}
    for c in cables_list:
        u = str(c["source_id"])
        v = str(c["target_id"])
        adj.setdefault(u, []).append((c, v, 1.0))
        if c.get("bidirectional", False):
            adj.setdefault(v, []).append((c, u, -1.0))

    queue: deque[str] = deque([start])
    parent: dict[str, tuple[str, dict[str, Any], float] | None] = {start: None}
    while queue:
        curr = queue.popleft()
        if curr == target:
            break
        for c, nxt, sign in adj.get(curr, []):
            if nxt not in parent:
                parent[nxt] = (curr, c, sign)
                queue.append(nxt)

    if target not in parent:
        return None

    path: list[tuple[dict[str, Any], str, float]] = []
    cur = target
    while cur != start:
        prev_info = parent[cur]
        assert prev_info is not None
        prev_node, c, sign = prev_info
        path.append((c, cur, sign))
        cur = prev_node
    path.reverse()
    return path


def _check_directed_cycle(
    node_ids: set[str],
    cables_list: list[dict[str, Any]],
) -> str | None:
    """Mendeteksi siklus berarah pada graf source_id -> target_id."""
    adj: dict[str, list[str]] = {}
    for c in cables_list:
        u = str(c["source_id"])
        v = str(c["target_id"])
        adj.setdefault(u, []).append(v)

    state: dict[str, int] = {}  # 0=unvisited, 1=visiting, 2=visited

    def dfs(u: str) -> str | None:
        state[u] = 1
        for v in adj.get(u, []):
            st = state.get(v, 0)
            if st == 1:
                return v
            if st == 0:
                found = dfs(v)
                if found is not None:
                    return found
        state[u] = 2
        return None

    for n in sorted(node_ids):
        if state.get(n, 0) == 0:
            cyc = dfs(n)
            if cyc is not None:
                return cyc
    return None


def _compute_cable_metrics(
    cable: dict[str, Any],
    spec: CableSpec,
    voltage_v: float,
    power_series_kw: np.ndarray,
) -> dict[str, Any]:
    pf = float(cable.get("power_factor", DEFAULT_POWER_FACTOR))
    n_run = int(cable.get("parallel_runs", 1))
    length_km = float(cable.get("length_m", 0.0)) / 1000.0
    derating = float(cable.get("derating_factor", 0.85))

    r_eff = (spec.r_ohm_per_km * length_km) / n_run
    x_eff = (spec.x_ohm_per_km * length_km) / n_run
    eff_ampacity_a = n_run * spec.base_ampacity_a * derating

    # I(t) = |P(t)| * 1000 / (sqrt(3) * V_LL * PF)
    abs_p_kw = np.abs(power_series_kw)
    current_a = (abs_p_kw * 1000.0) / (SQRT3 * voltage_v * pf)
    loss_kw = (3.0 * (current_a ** 2) * r_eff) / 1000.0

    peak_current_a = float(np.max(current_a)) if current_a.size > 0 else 0.0
    sin_phi = math.sqrt(max(1.0 - pf * pf, 0.0))
    peak_vdrop_pct = (
        (SQRT3 * peak_current_a * (r_eff * pf + x_eff * sin_phi)) / voltage_v
    ) * 100.0

    utilization_pct = (peak_current_a / eff_ampacity_a * 100.0) if eff_ampacity_a > 0.0 else 0.0

    return {
        "loss_kw_series": loss_kw,
        "peak_current_a": peak_current_a,
        "effective_ampacity_a": eff_ampacity_a,
        "ampacity_utilization_pct": utilization_pct,
        "peak_voltage_drop_pct": peak_vdrop_pct,
        "r_eff_ohm": r_eff,
        "x_eff_ohm": x_eff,
    }


def _compute_transformer_metrics(
    trafo: dict[str, Any],
    power_series_kw: np.ndarray,
    power_factor: float = DEFAULT_POWER_FACTOR,
) -> dict[str, Any]:
    rating_kva = float(trafo["rating_kva"])
    eff_pct = float(trafo.get("nominal_efficiency_pct", 98.5))
    p0_kw, pk_kw = derive_transformer_losses(
        rating_kva=rating_kva,
        nominal_efficiency_pct=eff_pct,
        p0_kw=trafo.get("p0_kw"),
        pk_kw=trafo.get("pk_kw"),
    )

    s_kva = np.abs(power_series_kw) / power_factor
    beta = s_kva / rating_kva
    p0_series = np.full_like(s_kva, p0_kw, dtype=np.float64)
    pk_series = pk_kw * (beta ** 2)
    total_loss_series = p0_series + pk_series

    peak_kva = float(np.max(s_kva)) if s_kva.size > 0 else 0.0
    peak_loading_pct = (peak_kva / rating_kva) * 100.0

    return {
        "p0_kw": p0_kw,
        "pk_kw": pk_kw,
        "p0_series_kw": p0_series,
        "pk_series_kw": pk_series,
        "loss_kw_series": total_loss_series,
        "peak_kva": peak_kva,
        "peak_loading_pct": peak_loading_pct,
    }


def _build_equipment_schedule(
    panels: dict[str, dict[str, Any]],
    transformers: dict[str, dict[str, Any]],
    cables_list: list[dict[str, Any]],
) -> dict[str, Any]:
    panel_items: list[dict[str, Any]] = []
    panel_capex = 0.0
    for p in panels.values():
        capex = float(p.get("capex", 0.0))
        panel_capex += capex
        panel_items.append({
            "id": p["id"],
            "name": p["name"],
            "category": p["category"],
            "voltage_v": float(p["voltage_v"]),
            "busbar_rating_a": float(p["busbar_rating_a"]),
            "phases": p.get("phases", "3P4W"),
            "short_circuit_ka": float(p.get("short_circuit_ka", 25.0)),
            "incomer_breaker": p.get("incomer_breaker"),
            "ct_primary_a": p.get("ct_primary_a"),
            "ct_secondary_a": p.get("ct_secondary_a"),
            "vt_ratio": p.get("vt_ratio"),
            "relay_codes": list(p.get("relay_codes") or []),
            "has_lightning_arrester": bool(p.get("has_lightning_arrester", False)),
            "capex": round(capex, 2),
        })

    trafo_items: list[dict[str, Any]] = []
    trafo_capex = 0.0
    total_om_annual = 0.0
    for tr in transformers.values():
        capex = float(tr.get("capex", 0.0))
        om_annual = float(tr.get("om_annual", 0.0))
        trafo_capex += capex
        total_om_annual += om_annual
        trafo_items.append({
            "id": tr["id"],
            "name": tr["name"],
            "role": tr["role"],
            "rating_kva": float(tr["rating_kva"]),
            "primary_voltage_v": float(tr["primary_voltage_v"]),
            "secondary_voltage_v": float(tr["secondary_voltage_v"]),
            "vector_group": tr.get("vector_group", "Dyn11"),
            "cooling": tr.get("cooling", "ONAN"),
            "mechanical_protections": list(tr.get("mechanical_protections") or []),
            "ngr_ohm": tr.get("ngr_ohm"),
            "ngr_ampere": tr.get("ngr_ampere"),
            "capex": round(capex, 2),
            "om_annual": round(om_annual, 2),
        })

    cable_items: list[dict[str, Any]] = []
    cable_capex = 0.0
    for c in cables_list:
        runs = int(c.get("parallel_runs", 1))
        length_m = float(c.get("length_m", 0.0))
        total_m = runs * length_m
        capex = float(c.get("capex_per_m", 0.0)) * total_m
        cable_capex += capex
        cable_items.append({
            "id": c["id"],
            "name": c["name"],
            "conductor": c.get("conductor", "Cu"),
            "insulation": c.get("insulation", "XLPE/PVC"),
            "voltage_class": c.get("voltage_class", "0.6/1kV"),
            "cross_section_mm2": float(c["cross_section_mm2"]),
            "parallel_runs": runs,
            "length_m": length_m,
            "total_cable_m": round(total_m, 2),
            "protection": c.get("protection"),
            "capex": round(capex, 2),
        })

    total_capex = panel_capex + trafo_capex + cable_capex
    return {
        "panels": panel_items,
        "transformers": trafo_items,
        "cables": cable_items,
        "electrical_capex_panel": round(panel_capex, 2),
        "electrical_capex_transformer": round(trafo_capex, 2),
        "electrical_capex_cable": round(cable_capex, 2),
        "total_electrical_capex": round(total_capex, 2),
        "total_electrical_om_annual": round(total_om_annual, 2),
    }


def _compute_unit_weights(units: list[dict[str, Any]]) -> list[tuple[str, float]]:
    if len(units) == 1:
        return [(str(units[0]["id"]), 1.0)]
    weights = [float(u.get("rated_kw") or 0.0) for u in units]
    total_w = sum(weights)
    if total_w > 0.0:
        return [(str(u["id"]), w / total_w) for u, w in zip(units, weights)]
    equal_w = 1.0 / len(units)
    return [(str(u["id"]), equal_w) for u in units]


def evaluate_electrical_network(
    network_cfg: Any,
    component_hourly_kw: dict[str, np.ndarray] | None = None,
    component_peak_kw: dict[str, float] | None = None,
    step_hours: float = 1.0,
) -> dict[str, Any]:
    """Memvalidasi jaringan SLD dan menghitung rugi-rugi serta jadwal peralatan.

    Dapat dijalankan baik untuk pratinjau cepat (hanya ``component_peak_kw``) maupun
    simulasi penuh 8.760 jam (``component_hourly_kw``).
    """
    net = _as_dict(network_cfg)
    panels, transformers, source_nodes, cables, terminal_ids, issues = _build_graph_indices(net)
    cables_list = list(net.get("cables", []))
    main_id = str(net.get("main_outgoing_node_id", ""))

    if not main_id or main_id not in panels:
        issues.append(ElectricalValidationIssue(
            code="missing_main_outgoing_node",
            severity="error",
            target_type="node",
            target_id=main_id or "main_outgoing",
            message=f"Panel outgoing utama '{main_id}' tidak ditemukan pada daftar panel.",
        ))

    known_nodes = set(panels.keys()) | set(transformers.keys()) | terminal_ids
    panel_voltages: dict[str, float] = {pid: float(p["voltage_v"]) for pid, p in panels.items()}
    source_node_voltages: dict[str, float] = {
        sid: float(sn["voltage_v"])
        for sid, sn in source_nodes.items()
        if sn.get("voltage_v") is not None
    }

    # Cek referensi edge & self-loop
    valid_cables: list[dict[str, Any]] = []
    for c in cables_list:
        cid = str(c["id"])
        u = str(c["source_id"])
        v = str(c["target_id"])
        if u not in known_nodes or v not in known_nodes:
            issues.append(ElectricalValidationIssue(
                code="invalid_edge_reference",
                severity="error",
                target_type="edge",
                target_id=cid,
                message=f"Kabel '{cid}' merujuk node '{u}' atau '{v}' yang tidak terdaftar.",
            ))
            continue
        if u == v:
            issues.append(ElectricalValidationIssue(
                code="self_loop_edge",
                severity="error",
                target_type="edge",
                target_id=cid,
                message=f"Kabel '{cid}' menghubungkan node '{u}' ke dirinya sendiri.",
            ))
            continue
        valid_cables.append(c)

    # Cek siklus berarah pada graf
    cycle_node = _check_directed_cycle(known_nodes, valid_cables)
    if cycle_node is not None:
        issues.append(ElectricalValidationIssue(
            code="network_cycle_detected",
            severity="error",
            target_type="node",
            target_id=cycle_node,
            message=f"Terdeteksi loop/siklus berarah pada jalur distribusi melalui node '{cycle_node}'.",
        ))

    # Cek keterhubungan semua panel, trafo, dan source_nodes terhadap main_outgoing_node_id
    disconnected_reported: set[str] = set()
    if main_id in panels:
        for pid in panels:
            if pid == main_id:
                continue
            if (
                _find_path_to_target(pid, main_id, valid_cables) is None
                and _find_path_to_target(main_id, pid, valid_cables) is None
            ):
                disconnected_reported.add(pid)
                issues.append(ElectricalValidationIssue(
                    code="disconnected_node",
                    severity="error",
                    target_type="node",
                    target_id=pid,
                    message=f"Panel '{pid}' tidak terhubung ke panel outgoing utama '{main_id}'.",
                ))
        for tid in transformers:
            if (
                _find_path_to_target(tid, main_id, valid_cables) is None
                and _find_path_to_target(main_id, tid, valid_cables) is None
            ):
                disconnected_reported.add(tid)
                issues.append(ElectricalValidationIssue(
                    code="disconnected_node",
                    severity="error",
                    target_type="node",
                    target_id=tid,
                    message=f"Transformator '{tid}' tidak terhubung ke panel outgoing utama '{main_id}'.",
                ))
        for sid, sn in source_nodes.items():
            if sid == main_id:
                continue
            kind = str(sn.get("kind", ""))
            if kind in ("load", "grid"):
                connected = (
                    _find_path_to_target(main_id, sid, valid_cables) is not None
                    or _find_path_to_target(sid, main_id, valid_cables) is not None
                )
            else:
                connected = _find_path_to_target(sid, main_id, valid_cables) is not None
            if not connected:
                disconnected_reported.add(sid)
                issues.append(ElectricalValidationIssue(
                    code="disconnected_node",
                    severity="error",
                    target_type="node",
                    target_id=sid,
                    message=f"Titik komponen '{sn.get('name', sid)}' tidak terhubung ke panel outgoing utama '{main_id}'.",
                ))

    # Cek mismatch tegangan pada kabel langsung antar-panel, source_node-panel, dan sisi transformator
    trafo_side_voltages: dict[str, tuple[set[float], set[float]]] = {
        tid: (set(), set()) for tid in transformers
    }
    for c in valid_cables:
        cid = str(c["id"])
        u = str(c["source_id"])
        v = str(c["target_id"])
        if u in panel_voltages and v in panel_voltages:
            vu = panel_voltages[u]
            vv = panel_voltages[v]
            if not math.isclose(vu, vv, rel_tol=1e-6):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Kabel '{cid}' menghubungkan panel '{u}' ({vu:.0f} V) dan '{v}' ({vv:.0f} V) "
                        "secara langsung tanpa transformator."
                    ),
                ))
        elif u in source_node_voltages and v in panel_voltages:
            vu = source_node_voltages[u]
            vv = panel_voltages[v]
            if not math.isclose(vu, vv, rel_tol=1e-6):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Kabel '{cid}' menghubungkan unit '{u}' ({vu:.0f} V) dan panel '{v}' ({vv:.0f} V) "
                        "secara langsung tanpa transformator."
                    ),
                ))
        elif u in panel_voltages and v in source_node_voltages:
            vu = panel_voltages[u]
            vv = source_node_voltages[v]
            if not math.isclose(vu, vv, rel_tol=1e-6):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Kabel '{cid}' menghubungkan panel '{u}' ({vu:.0f} V) dan unit '{v}' ({vv:.0f} V) "
                        "secara langsung tanpa transformator."
                    ),
                ))

        if u in panel_voltages and v in transformers:
            trafo_side_voltages[v][0].add(panel_voltages[u])
        elif u in source_node_voltages and v in transformers:
            trafo_side_voltages[v][0].add(source_node_voltages[u])
        if u in transformers and v in panel_voltages:
            trafo_side_voltages[u][1].add(panel_voltages[v])
        elif u in transformers and v in source_node_voltages:
            trafo_side_voltages[u][1].add(source_node_voltages[v])

        # Cek kesesuaian kelas tegangan kabel vs panel/unit
        v_edge = _infer_edge_voltage_v(c, panels, transformers, panel_voltages, source_node_voltages)
        v_class = str(c.get("voltage_class", "0.6/1kV"))
        if v_class == "0.6/1kV" and v_edge > 1000.0:
            issues.append(ElectricalValidationIssue(
                code="cable_voltage_class_mismatch",
                severity="warning",
                target_type="edge",
                target_id=cid,
                message=f"Kabel '{cid}' memakai kelas tegangan 0.6/1kV pada bus {v_edge:.0f} V.",
            ))
        elif v_class == "12/20kV" and v_edge <= 1000.0:
            issues.append(ElectricalValidationIssue(
                code="cable_voltage_class_mismatch",
                severity="warning",
                target_type="edge",
                target_id=cid,
                message=f"Kabel '{cid}' memakai kelas tegangan 12/20kV pada bus tegangan rendah {v_edge:.0f} V.",
            ))

    for tid, (in_vs, out_vs) in trafo_side_voltages.items():
        tr = transformers[tid]
        vp = float(tr["primary_voltage_v"])
        vs = float(tr["secondary_voltage_v"])
        for v_in in in_vs:
            if not math.isclose(v_in, vp, rel_tol=1e-6) and not math.isclose(v_in, vs, rel_tol=1e-6):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="node",
                    target_id=tid,
                    message=(
                        f"Tegangan sisi masuk ({v_in:.0f} V) pada transformator '{tid}' tidak cocok "
                        f"dengan rasio {vp:.0f} V / {vs:.0f} V."
                    ),
                ))
        for v_out in out_vs:
            if not math.isclose(v_out, vp, rel_tol=1e-6) and not math.isclose(v_out, vs, rel_tol=1e-6):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="node",
                    target_id=tid,
                    message=(
                        f"Tegangan sisi keluar ({v_out:.0f} V) pada transformator '{tid}' tidak cocok "
                        f"dengan rasio {vp:.0f} V / {vs:.0f} V."
                    ),
                ))
        if not math.isclose(vp, vs, rel_tol=1e-6) and in_vs and out_vs:
            if any(math.isclose(vi, vo, rel_tol=1e-6) for vi in in_vs for vo in out_vs):
                issues.append(ElectricalValidationIssue(
                    code="voltage_mismatch",
                    severity="error",
                    target_type="node",
                    target_id=tid,
                    message=(
                        f"Transformator '{tid}' ({vp:.0f} V / {vs:.0f} V) terhubung ke tegangan yang sama "
                        "pada sisi masuk dan sisi keluar."
                    ),
                ))

    # Siapkan deret daya per komponen (kW)
    if component_hourly_kw is not None:
        n_steps = 0
        for arr in component_hourly_kw.values():
            n_steps = len(arr)
            break
        if n_steps == 0:
            n_steps = 1
        hourly_sources = {k: np.asarray(v, dtype=np.float64) for k, v in component_hourly_kw.items()}
    else:
        n_steps = 1
        peaks = component_peak_kw or {}
        hourly_sources = {
            k: np.array([float(v)], dtype=np.float64)
            for k, v in peaks.items()
            if float(v) != 0.0
        }

    # Kelompokkan unit pembangkit/penyimpanan/sink dari source_nodes
    units_by_kind: dict[str, list[dict[str, Any]]] = {}
    for sn in net.get("source_nodes", []):
        units_by_kind.setdefault(str(sn["kind"]), []).append(sn)

    # Alirkan daya tiap unit pembangkit/penyimpanan menuju main_outgoing_node_id
    comp_map: dict[str, str] = net.get("component_node_map") or {}
    cable_flows_kw: dict[str, np.ndarray] = {
        str(c["id"]): np.zeros(n_steps, dtype=np.float64) for c in valid_cables
    }
    trafo_flows_kw: dict[str, np.ndarray] = {
        tid: np.zeros(n_steps, dtype=np.float64) for tid in transformers
    }
    panel_flows_kw: dict[str, np.ndarray] = {
        pid: np.zeros(n_steps, dtype=np.float64) for pid in panels
    }
    component_paths: dict[str, list[tuple[dict[str, Any], str, float]]] = {}

    if main_id in panels:
        for comp_key, p_series in hourly_sources.items():
            if comp_key in ("load", "grid"):
                continue
            units = units_by_kind.get(comp_key)
            if units:
                unit_shares = _compute_unit_weights(units)
            elif not source_nodes or comp_key in comp_map:
                unit_shares = [(str(comp_map.get(comp_key, comp_key)), 1.0)]
            else:
                issues.append(ElectricalValidationIssue(
                    code="invalid_component_mapping",
                    severity="error",
                    target_type="node",
                    target_id=comp_key,
                    message=f"Komponen '{comp_key}' tidak memiliki titik terminal pada daftar source_nodes.",
                ))
                continue

            for start_node, frac in unit_shares:
                if start_node not in known_nodes:
                    issues.append(ElectricalValidationIssue(
                        code="invalid_component_mapping",
                        severity="error",
                        target_type="node",
                        target_id=start_node,
                        message=f"Node awal komponen '{comp_key}' ('{start_node}') tidak ditemukan pada jaringan.",
                    ))
                    continue
                path = _find_path_to_target(start_node, main_id, valid_cables)
                if path is None:
                    if start_node not in disconnected_reported:
                        disconnected_reported.add(start_node)
                        issues.append(ElectricalValidationIssue(
                            code="disconnected_node",
                            severity="error",
                            target_type="node",
                            target_id=start_node,
                            message=f"Jalur komponen '{comp_key}' dari '{start_node}' tidak mencapai '{main_id}'.",
                        ))
                    continue
                unit_series = p_series * frac
                component_paths[start_node] = path
                if start_node in panels:
                    panel_flows_kw[start_node] += unit_series
                for c, next_node, sign in path:
                    cid = str(c["id"])
                    cable_flows_kw[cid] += sign * unit_series
                    if next_node in transformers:
                        trafo_flows_kw[next_node] += unit_series
                    elif next_node in panels:
                        panel_flows_kw[next_node] += unit_series

        # Alirkan daya ke sink ("load" dan "grid") yang menjadi node terpisah dari main_id
        for sink_kind in ("load", "grid"):
            sink_units = [u for u in units_by_kind.get(sink_kind, []) if str(u["id"]) != main_id]
            if not sink_units:
                continue
            if sink_kind in hourly_sources:
                sink_series = hourly_sources[sink_kind]
            elif sink_kind == "load" and np.any(panel_flows_kw[main_id] != 0.0):
                # Untuk pratinjau cepat bila load tidak dikirim terpisah, gunakan total daya di bus utama
                sink_series = panel_flows_kw[main_id].copy()
            else:
                continue

            for sink_id, frac in _compute_unit_weights(sink_units):
                path_out = _find_path_to_target(main_id, sink_id, valid_cables)
                if path_out is None:
                    rev_path = _find_path_to_target(sink_id, main_id, valid_cables)
                    if rev_path is not None:
                        path_out = [(c, nxt, -sign) for c, nxt, sign in rev_path]
                if path_out is None:
                    if sink_id not in disconnected_reported:
                        disconnected_reported.add(sink_id)
                        issues.append(ElectricalValidationIssue(
                            code="disconnected_node",
                            severity="error",
                            target_type="node",
                            target_id=sink_id,
                            message=f"Jalur keluar dari '{main_id}' ke '{sink_id}' tidak terhubung.",
                        ))
                    continue
                unit_sink_series = sink_series * frac
                component_paths[sink_id] = path_out
                for c, next_node, sign in path_out:
                    cid = str(c["id"])
                    cable_flows_kw[cid] += sign * unit_sink_series
                    if next_node in transformers and next_node != main_id:
                        trafo_flows_kw[next_node] += unit_sink_series
                    elif next_node in panels and next_node != main_id:
                        panel_flows_kw[next_node] += unit_sink_series

    # Hitung metrik kabel dan validasi ampacity, voltage drop, serta proteksi
    cable_specs: dict[str, CableSpec] = {}
    cable_metrics: dict[str, dict[str, Any]] = {}
    cable_results: list[dict[str, Any]] = []
    total_cable_loss_series = np.zeros(n_steps, dtype=np.float64)

    for c in valid_cables:
        cid = str(c["id"])
        spec = resolve_cable_spec(
            conductor=str(c.get("conductor", "Cu")),
            voltage_class=str(c.get("voltage_class", "0.6/1kV")),
            cross_section_mm2=float(c["cross_section_mm2"]),
            r_override=c.get("r_ohm_per_km"),
            x_override=c.get("x_ohm_per_km"),
            ampacity_override=c.get("base_ampacity_a"),
        )
        if spec is None:
            issues.append(ElectricalValidationIssue(
                code="unsupported_cable_spec",
                severity="error",
                target_type="edge",
                target_id=cid,
                message=(
                    f"Penampang kabel {c['cross_section_mm2']} mm2 pada '{cid}' tidak tersedia di katalog IEC "
                    "dan nilai R/X/ampacity manual belum diisi."
                ),
            ))
            continue

        cable_specs[cid] = spec
        v_ll = _infer_edge_voltage_v(c, panels, transformers, panel_voltages, source_node_voltages)
        metrics = _compute_cable_metrics(c, spec, v_ll, cable_flows_kw[cid])
        cable_metrics[cid] = metrics
        total_cable_loss_series += metrics["loss_kw_series"]

        i_peak = metrics["peak_current_a"]
        eff_amp = metrics["effective_ampacity_a"]
        vdrop = metrics["peak_voltage_drop_pct"]
        max_vdrop = float(c.get("max_voltage_drop_pct", 3.0))

        edge_status = "ok"
        if i_peak > eff_amp:
            edge_status = "error"
            issues.append(ElectricalValidationIssue(
                code="cable_overcurrent",
                severity="error",
                target_type="edge",
                target_id=cid,
                message=(
                    f"Arus puncak kabel '{c['name']}' ({i_peak:.1f} A) melebihi kapasitas hantar efektif "
                    f"({eff_amp:.1f} A)."
                ),
            ))
        if vdrop > max_vdrop:
            if edge_status == "ok":
                edge_status = "warning"
            issues.append(ElectricalValidationIssue(
                code="cable_voltage_drop_exceeded",
                severity="warning",
                target_type="edge",
                target_id=cid,
                message=(
                    f"Jatuh tegangan kabel '{c['name']}' ({vdrop:.2f}%) melebihi batas segmen "
                    f"({max_vdrop:.2f}%)."
                ),
            ))

        prot = c.get("protection")
        if prot is not None:
            frame_af = float(prot["frame_af"])
            trip_at = float(prot["trip_at"])
            icu_ka = float(prot["icu_ka"])
            ct_pri = prot.get("ct_primary_a")

            if trip_at > frame_af:
                if edge_status == "ok":
                    edge_status = "warning"
                issues.append(ElectricalValidationIssue(
                    code="breaker_trip_above_frame",
                    severity="warning",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Setelan trip breaker ({trip_at:.0f} A) pada '{c['name']}' melebihi frame "
                        f"({frame_af:.0f} A)."
                    ),
                ))
            if i_peak > trip_at:
                if edge_status == "ok":
                    edge_status = "warning"
                issues.append(ElectricalValidationIssue(
                    code="breaker_trip_exceeded",
                    severity="warning",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Arus puncak ({i_peak:.1f} A) pada '{c['name']}' melebihi rating trip breaker "
                        f"({trip_at:.0f} A)."
                    ),
                ))

            adj_sc_ka = 0.0
            for end_id in (str(c["source_id"]), str(c["target_id"])):
                if end_id in panels:
                    adj_sc_ka = max(adj_sc_ka, float(panels[end_id].get("short_circuit_ka", 25.0)))
            if adj_sc_ka > 0.0 and icu_ka < adj_sc_ka:
                if edge_status == "ok":
                    edge_status = "warning"
                issues.append(ElectricalValidationIssue(
                    code="breaker_icu_insufficient",
                    severity="warning",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Kapasitas pemutusan breaker Icu ({icu_ka:.1f} kA) pada '{c['name']}' lebih kecil "
                        f"dari arus hubung singkat panel ({adj_sc_ka:.1f} kA)."
                    ),
                ))

            if ct_pri is not None and i_peak > 0.0 and float(ct_pri) < 1.25 * i_peak:
                if edge_status == "ok":
                    edge_status = "warning"
                issues.append(ElectricalValidationIssue(
                    code="ct_undersized",
                    severity="warning",
                    target_type="edge",
                    target_id=cid,
                    message=(
                        f"Rasio primer CT ({float(ct_pri):.0f} A) pada '{c['name']}' kurang dari 125% "
                        f"arus puncak ({1.25 * i_peak:.1f} A)."
                    ),
                ))

        cable_results.append({
            "id": cid,
            "name": c["name"],
            "peak_current_a": round(i_peak, 3),
            "effective_ampacity_a": round(eff_amp, 3),
            "ampacity_utilization_pct": round(metrics["ampacity_utilization_pct"], 2),
            "peak_voltage_drop_pct": round(vdrop, 3),
            "annual_loss_kwh": round(float(np.sum(metrics["loss_kw_series"]) * step_hours), 3),
            "status": edge_status,
        })

    # Cek jatuh tegangan kumulatif per jalur sumber (> 5.0%)
    for comp_key, path in component_paths.items():
        cum_vdrop = sum(
            cable_metrics[str(c["id"])]["peak_voltage_drop_pct"]
            for c, _, _ in path
            if str(c["id"]) in cable_metrics
        )
        if cum_vdrop > CUMULATIVE_VDROP_LIMIT_PCT:
            issues.append(ElectricalValidationIssue(
                code="cumulative_voltage_drop_exceeded",
                severity="warning",
                target_type="node",
                target_id=comp_key,
                message=(
                    f"Jatuh tegangan kumulatif jalur '{comp_key}' menuju '{main_id}' ({cum_vdrop:.2f}%) "
                    f"melebihi batas {CUMULATIVE_VDROP_LIMIT_PCT:.1f}%."
                ),
            ))

    # Cek proteksi incomer & CT pada panel
    for pid, p in panels.items():
        v_panel = float(p["voltage_v"])
        p_series = panel_flows_kw.get(pid, np.zeros(n_steps, dtype=np.float64))
        i_panel_peak = float(np.max(np.abs(p_series)) * 1000.0 / (SQRT3 * v_panel * DEFAULT_POWER_FACTOR))
        sc_ka = float(p.get("short_circuit_ka", 25.0))

        inc = p.get("incomer_breaker")
        if inc is not None:
            frame_af = float(inc["frame_af"])
            trip_at = float(inc["trip_at"])
            icu_ka = float(inc["icu_ka"])
            if trip_at > frame_af:
                issues.append(ElectricalValidationIssue(
                    code="breaker_trip_above_frame",
                    severity="warning",
                    target_type="node",
                    target_id=pid,
                    message=f"Setelan trip incomer ({trip_at:.0f} A) pada panel '{p['name']}' melebihi frame ({frame_af:.0f} A).",
                ))
            if i_panel_peak > trip_at:
                issues.append(ElectricalValidationIssue(
                    code="breaker_trip_exceeded",
                    severity="warning",
                    target_type="node",
                    target_id=pid,
                    message=f"Arus puncak panel '{p['name']}' ({i_panel_peak:.1f} A) melebihi trip incomer ({trip_at:.0f} A).",
                ))
            if icu_ka < sc_ka:
                issues.append(ElectricalValidationIssue(
                    code="breaker_icu_insufficient",
                    severity="warning",
                    target_type="node",
                    target_id=pid,
                    message=(
                        f"Kapasitas pemutusan incomer Icu ({icu_ka:.1f} kA) pada panel '{p['name']}' "
                        f"kurang dari arus hubung singkat busbar ({sc_ka:.1f} kA)."
                    ),
                ))

        ct_pri = p.get("ct_primary_a")
        if ct_pri is not None and i_panel_peak > 0.0 and float(ct_pri) < 1.25 * i_panel_peak:
            issues.append(ElectricalValidationIssue(
                code="ct_undersized",
                severity="warning",
                target_type="node",
                target_id=pid,
                message=(
                    f"Rasio primer CT ({float(ct_pri):.0f} A) pada panel '{p['name']}' kurang dari 125% "
                    f"arus puncak ({1.25 * i_panel_peak:.1f} A)."
                ),
            ))

    # Hitung metrik transformator dan validasi overload (>85% warning, >100% error)
    trafo_results: list[dict[str, Any]] = []
    total_trafo_p0_series = np.zeros(n_steps, dtype=np.float64)
    total_trafo_pk_series = np.zeros(n_steps, dtype=np.float64)

    for tid, tr in transformers.items():
        metrics = _compute_transformer_metrics(tr, trafo_flows_kw[tid])
        total_trafo_p0_series += metrics["p0_series_kw"]
        total_trafo_pk_series += metrics["pk_series_kw"]

        peak_loading = metrics["peak_loading_pct"]
        tr_status = "ok"
        if peak_loading > 100.0:
            tr_status = "error"
            issues.append(ElectricalValidationIssue(
                code="transformer_overload",
                severity="error",
                target_type="node",
                target_id=tid,
                message=(
                    f"Beban puncak transformator '{tr['name']}' ({metrics['peak_kva']:.1f} kVA, "
                    f"{peak_loading:.1f}%) melebihi kapasitas rating ({tr['rating_kva']:.1f} kVA)."
                ),
            ))
        elif peak_loading > 85.0:
            tr_status = "warning"
            issues.append(ElectricalValidationIssue(
                code="transformer_overload_warning",
                severity="warning",
                target_type="node",
                target_id=tid,
                message=(
                    f"Beban puncak transformator '{tr['name']}' ({peak_loading:.1f}%) melampaui 85% "
                    "kapasitas rating (margin kapasitas tipis)."
                ),
            ))

        p0_kwh = float(np.sum(metrics["p0_series_kw"]) * step_hours)
        pk_kwh = float(np.sum(metrics["pk_series_kw"]) * step_hours)
        trafo_results.append({
            "id": tid,
            "name": tr["name"],
            "peak_kva": round(metrics["peak_kva"], 3),
            "peak_loading_pct": round(peak_loading, 2),
            "annual_loss_kwh": round(p0_kwh + pk_kwh, 3),
            "p0_loss_kwh": round(p0_kwh, 3),
            "pk_loss_kwh": round(pk_kwh, 3),
            "status": tr_status,
        })

    total_p0_kwh = float(np.sum(total_trafo_p0_series) * step_hours)
    total_pk_kwh = float(np.sum(total_trafo_pk_series) * step_hours)
    total_trafo_loss_kwh = total_p0_kwh + total_pk_kwh
    total_cable_loss_kwh = float(np.sum(total_cable_loss_series) * step_hours)
    total_dist_loss_kwh = total_trafo_loss_kwh + total_cable_loss_kwh
    total_loss_kw_series = total_trafo_p0_series + total_trafo_pk_series + total_cable_loss_series

    total_injected_kwh = sum(
        float(np.sum(np.abs(arr)) * step_hours)
        for k, arr in hourly_sources.items()
        if k not in ("load", "grid")
    )
    dist_loss_pct = (total_dist_loss_kwh / total_injected_kwh * 100.0) if total_injected_kwh > 0.0 else 0.0

    errors = [i.to_dict() for i in issues if i.severity == "error"]
    warnings = [i.to_dict() for i in issues if i.severity == "warning"]

    return {
        "total_loss_kw_series": total_loss_kw_series,
        "summary": {
            "total_transformer_loss_kwh": round(total_trafo_loss_kwh, 3),
            "total_transformer_p0_loss_kwh": round(total_p0_kwh, 3),
            "total_transformer_pk_loss_kwh": round(total_pk_kwh, 3),
            "total_cable_loss_kwh": round(total_cable_loss_kwh, 3),
            "total_distribution_loss_kwh": round(total_dist_loss_kwh, 3),
            "distribution_loss_pct": round(dist_loss_pct, 3),
            "transformers": trafo_results,
            "cables": cable_results,
            "validation": {
                "valid": len(errors) == 0,
                "errors": errors,
                "warnings": warnings,
            },
            "equipment_schedule": _build_equipment_schedule(panels, transformers, valid_cables),
        },
    }
