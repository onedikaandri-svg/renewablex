"""Mesin Auto-Sizing & Pareto Optimizer untuk kombinasi kapasitas PV dan BESS (Tahap 14A).

Menggunakan mesin simulasi fisika & finansial penuh melalui `run_hybrid_sweep`,
menyaring kandidat berdasarkan batasan teknis/anggaran (min renewable fraction,
max unmet load, max CAPEX), memilih solusi optimal sesuai objektif, serta
mengekstrak himpunan Pareto-optimal pada trade-off Total NPC vs Porsi Energi Terbarukan.
"""

import math
from typing import Any, Literal

import numpy as np

from app.errors import EngineError
from app.hybrid.components import PVWattsConfig
from app.hybrid.finance import FinanceConfig
from app.hybrid.lifetime import LifetimeConfig
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import SimulationConfig
from app.hybrid.sweep import SortByMode, run_hybrid_sweep
from app.hybrid.weather import WeatherDataset

AutoSizeObjective = Literal[
    "max_npv",
    "min_lcoe",
    "min_npc",
    "max_irr",
    "max_renewable_fraction",
]

OBJECTIVE_TO_SWEEP_SORT: dict[AutoSizeObjective, SortByMode] = {
    "max_npv": "npv_desc",
    "min_lcoe": "lcoe_asc",
    "min_npc": "total_npc_asc",
    "max_irr": "irr_desc",
    "max_renewable_fraction": "renewable_fraction_desc",
}


def _round_clean_step(val: float) -> float:
    if val <= 0.0:
        return 0.0
    if val < 100.0:
        return round(val, 1)
    if val < 1000.0:
        return float(round(val / 5.0) * 5)
    return float(round(val / 50.0) * 50)


def _build_grid(vmin: float, vmax: float, steps: int, *, allow_zero: bool) -> list[float]:
    if not math.isfinite(vmin) or not math.isfinite(vmax):
        raise EngineError("invalid_autosize_bounds", "Batas pencarian auto-sizing harus berupa angka hingga.")
    if vmin > vmax:
        raise EngineError("invalid_autosize_bounds", "Nilai minimum tidak boleh lebih besar dari nilai maksimum.")
    if not allow_zero and vmin <= 0.0:
        raise EngineError("invalid_autosize_bounds", "Batas minimum PV harus lebih besar dari 0 kWp.")
    if allow_zero and vmin < 0.0:
        raise EngineError("invalid_autosize_bounds", "Batas minimum BESS tidak boleh negatif.")

    raw_pts = np.linspace(vmin, vmax, steps)
    pts: list[float] = []
    for p in raw_pts:
        rounded = _round_clean_step(float(p))
        if not allow_zero and rounded <= 0.0:
            rounded = round(float(p), 2)
        if not any(abs(existing - rounded) <= 1e-6 for existing in pts):
            pts.append(rounded)
    return pts


def _extract_pareto_frontier(feasible_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Mengekstrak himpunan non-dominated Pareto (NPC minimum vs Renewable Fraction maksimum)."""
    if not feasible_rows:
        return []
    ordered = sorted(
        feasible_rows,
        key=lambda r: (r["total_npc"], -r["renewable_fraction_pct"], r["pv_kwp"], r["bess_kwh"]),
    )
    pareto: list[dict[str, Any]] = []
    best_rf = -1.0
    for row in ordered:
        rf = row["renewable_fraction_pct"]
        if rf > best_rf + 1e-9 or not pareto:
            best_rf = max(best_rf, rf)
            pareto.append(row)
    return pareto


def run_hybrid_autosize(
    *,
    base_sim_config: SimulationConfig,
    weather: WeatherDataset,
    load_profile: LoadProfile,
    base_lifetime_config: LifetimeConfig,
    base_finance_config: FinanceConfig,
    objective: AutoSizeObjective = "max_npv",
    pv_min_kwp: float | None = None,
    pv_max_kwp: float | None = None,
    bess_min_kwh: float | None = None,
    bess_max_kwh: float | None = None,
    grid_steps: int = 5,
    min_renewable_fraction_pct: float = 0.0,
    max_unmet_load_pct: float = 100.0,
    max_capex_budget: float | None = None,
) -> dict[str, Any]:
    """Menjalankan pencarian ukuran PV + BESS optimal beserta kurva Pareto."""
    if base_sim_config.pv is None:
        raise EngineError(
            "autosize_requires_pv",
            "Auto-sizing membutuhkan komponen Solar PV aktif pada proyek.",
        )
    if grid_steps < 3 or grid_steps > 8:
        raise EngineError("invalid_autosize_grid_steps", "Jumlah langkah grid_steps harus antara 3 dan 8.")
    if objective not in OBJECTIVE_TO_SWEEP_SORT:
        raise EngineError("invalid_autosize_objective", f"Objektif optimasi tidak dikenal: {objective}")

    peak_load_kw = float(np.max(load_profile.load_kw)) if len(load_profile.load_kw) > 0 else 100.0
    peak_ref = max(10.0, peak_load_kw)

    base_pv_kwp = (
        base_sim_config.pv.capacity_kwp
        if isinstance(base_sim_config.pv, PVWattsConfig)
        else base_sim_config.pv.effective_dc_capacity_kwp
    )
    pv_lo = pv_min_kwp if pv_min_kwp is not None else max(10.0, min(base_pv_kwp * 0.5, peak_ref * 0.5))
    pv_hi = pv_max_kwp if pv_max_kwp is not None else max(pv_lo * 1.5, base_pv_kwp * 2.0, peak_ref * 2.5)
    pv_candidates = _build_grid(pv_lo, pv_hi, grid_steps, allow_zero=False)

    if base_sim_config.bess is not None:
        base_bess_kwh = base_sim_config.bess.nominal_capacity_kwh
        bess_lo = bess_min_kwh if bess_min_kwh is not None else 0.0
        bess_hi = bess_max_kwh if bess_max_kwh is not None else max(base_bess_kwh * 2.0, peak_ref * 2.0, 50.0)
        bess_candidates = _build_grid(bess_lo, bess_hi, grid_steps, allow_zero=True)
    else:
        bess_candidates = [0.0]

    bio_candidates = [base_sim_config.biomass.rated_capacity_kw] if base_sim_config.biomass is not None else [0.0]
    diesel_candidates = [base_sim_config.diesel.rated_capacity_kw] if base_sim_config.diesel is not None else [0.0]

    sweep_res = run_hybrid_sweep(
        base_sim_config=base_sim_config,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=base_lifetime_config,
        base_finance_config=base_finance_config,
        pv_values=pv_candidates,
        bess_values=bess_candidates,
        biomass_values=bio_candidates,
        diesel_values=diesel_candidates,
        sort_by=OBJECTIVE_TO_SWEEP_SORT[objective],
        min_renewable_fraction=min_renewable_fraction_pct / 100.0,
        max_unmet_load_fraction=max_unmet_load_pct / 100.0,
        feasible_first=True,
    )

    all_candidates: list[dict[str, Any]] = []
    feasible_rows: list[dict[str, Any]] = []

    for combo in sweep_res["combinations"]:
        sz = combo["sizing"]
        tech = combo["technical"]
        fin = combo["finance"]
        gross_capex = float(fin["gross_capex"])
        budget_ok = max_capex_budget is None or gross_capex <= max_capex_budget
        is_feasible = bool(combo["feasible"]) and budget_ok
        reasons = list(combo["infeasible_reasons"])
        if not budget_ok:
            reasons.append("exceeds_max_capex_budget")

        row = {
            "combination_id": combo["combination_id"],
            "pv_kwp": sz["pv_capacity_kwp"],
            "bess_kwh": sz["bess_nominal_capacity_kwh"],
            "gross_capex": gross_capex,
            "total_npc": float(fin["total_npc"]),
            "npv": float(fin["npv"]),
            "lcoe": float(fin["lcoe"]),
            "irr": fin["irr"],
            "simple_payback_years": fin["simple_payback_years"],
            "viability_status": fin["viability_status"],
            "renewable_fraction_pct": round(float(tech["renewable_fraction"]) * 100.0, 2),
            "unmet_load_pct": round(float(tech["unmet_load_fraction"]) * 100.0, 3),
            "pv_generation_kwh": float(tech["pv_generation_kwh"]),
            "feasible": is_feasible,
            "infeasible_reasons": reasons,
            "is_pareto": False,
        }
        all_candidates.append(row)
        if is_feasible:
            feasible_rows.append(row)

    pareto_frontier = _extract_pareto_frontier(feasible_rows)
    pareto_ids = {r["combination_id"] for r in pareto_frontier}
    for row in all_candidates:
        if row["combination_id"] in pareto_ids:
            row["is_pareto"] = True

    recommended = feasible_rows[0] if feasible_rows else None
    status = "optimal_found" if recommended is not None else "no_feasible_solution"

    return {
        "status": status,
        "objective": objective,
        "constraints": {
            "min_renewable_fraction_pct": min_renewable_fraction_pct,
            "max_unmet_load_pct": max_unmet_load_pct,
            "max_capex_budget": max_capex_budget,
        },
        "search_grid": {
            "pv_candidates_kwp": pv_candidates,
            "bess_candidates_kwh": bess_candidates,
            "total_evaluated": len(all_candidates),
            "feasible_count": len(feasible_rows),
        },
        "recommended": recommended,
        "pareto_frontier": pareto_frontier,
        "all_candidates": all_candidates,
    }
