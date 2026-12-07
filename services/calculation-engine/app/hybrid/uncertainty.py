"""Mesin analisis ketidakpastian cuaca & risiko produksi (P50 / P75 / P90 / P99).

Metodologi mengacu pada praktik evaluasi ketidakpastian energi surya (IEC 61724):
1. Deviasi standar gabungan tahunan (sigma_total) dihitung sebagai root-sum-square (RSS)
   dari variabilitas iradiasi antar-tahun, ketidakpastian model, dan ketidakpastian ketersediaan.
2. Evaluasi simulasi fisika + umur proyek + finansial penuh dijalankan pada 7 titik jangkar
   kuantil (z = -3..+3 sigma) agar efek non-linear BESS, curtailment, dan BBM tetap akurat.
3. Pengambilan sampel Monte Carlo deterministik (numpy.random.default_rng(seed)) diinterpolasikan
   terhadap kurva 7 jangkar tersebut untuk menghasilkan metrik exceedance P50, P75, P90, P99
   serta histogram distribusi produksi PV dan NPV.
"""

from dataclasses import replace
import math
from typing import Any

import numpy as np

from app.errors import EngineError
from app.hybrid.components import PVWattsConfig
from app.hybrid.finance import (
    FinanceConfig,
    _extract_electrical_financials,
    run_financial_analysis_from_yearly,
)
from app.hybrid.lifetime import LifetimeConfig, run_lifetime_simulation
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import SimulationConfig
from app.hybrid.weather import WeatherDataset

ANCHOR_Z_SCORES: tuple[float, ...] = (-3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0)
MIN_SCALE_FACTOR = 0.50
MAX_SCALE_FACTOR = 1.50


def _validate_cv(value: float, name: str) -> float:
    val = float(value)
    if not math.isfinite(val) or val < 0.0 or val > 0.25:
        raise EngineError(
            "invalid_uncertainty_cv",
            f"Nilai ketidakpastian {name} harus berada pada rentang 0.00 sampai 0.25.",
        )
    return val


def _scale_weather(weather: WeatherDataset, factor: float) -> WeatherDataset:
    if abs(factor - 1.0) <= 1e-12:
        return weather
    return replace(
        weather,
        ghi_w_m2=weather.ghi_w_m2 * factor,
        dni_w_m2=weather.dni_w_m2 * factor,
        dhi_w_m2=weather.dhi_w_m2 * factor,
    )


def _exceedance_higher_better(values: np.ndarray, digits: int) -> dict[str, float]:
    # Exceedance P90 berarti peluang 90% hasil >= nilai tersebut (persentil ke-10).
    return {
        "p50": round(float(np.percentile(values, 50)), digits),
        "p75": round(float(np.percentile(values, 25)), digits),
        "p90": round(float(np.percentile(values, 10)), digits),
        "p99": round(float(np.percentile(values, 1)), digits),
        "mean": round(float(np.mean(values)), digits),
        "std_dev": round(float(np.std(values, ddof=0)), digits),
    }


def _exceedance_lower_better(values: np.ndarray, digits: int) -> dict[str, float]:
    # Untuk LCOE, lebih rendah lebih baik sehingga P90 = persentil ke-90.
    return {
        "p50": round(float(np.percentile(values, 50)), digits),
        "p75": round(float(np.percentile(values, 75)), digits),
        "p90": round(float(np.percentile(values, 90)), digits),
        "p99": round(float(np.percentile(values, 99)), digits),
        "mean": round(float(np.mean(values)), digits),
        "std_dev": round(float(np.std(values, ddof=0)), digits),
    }


def _build_histogram(values: np.ndarray, bins: int = 10, digits: int = 2) -> list[dict[str, Any]]:
    if len(values) == 0:
        return []
    vmin = float(np.min(values))
    vmax = float(np.max(values))
    if abs(vmax - vmin) <= 1e-12:
        return [
            {
                "bin_start": round(vmin, digits),
                "bin_end": round(vmax, digits),
                "count": int(len(values)),
            }
        ]
    counts, edges = np.histogram(values, bins=bins)
    out: list[dict[str, Any]] = []
    for idx in range(len(counts)):
        out.append(
            {
                "bin_start": round(float(edges[idx]), digits),
                "bin_end": round(float(edges[idx + 1]), digits),
                "count": int(counts[idx]),
            }
        )
    return out


def run_hybrid_uncertainty(
    *,
    base_sim_config: SimulationConfig,
    weather: WeatherDataset,
    load_profile: LoadProfile,
    base_lifetime_config: LifetimeConfig,
    base_finance_config: FinanceConfig,
    interannual_irradiance_cv: float = 0.04,
    model_uncertainty_cv: float = 0.03,
    availability_uncertainty_cv: float = 0.015,
    n_samples: int = 250,
    seed: int = 42,
) -> dict[str, Any]:
    """Menjalankan analisis ketidakpastian cuaca & risiko produksi P50/P75/P90 secara deterministik."""
    irr_cv = _validate_cv(interannual_irradiance_cv, "interannual_irradiance_cv")
    mod_cv = _validate_cv(model_uncertainty_cv, "model_uncertainty_cv")
    avail_cv = _validate_cv(availability_uncertainty_cv, "availability_uncertainty_cv")

    if n_samples < 20 or n_samples > 2000:
        raise EngineError("invalid_uncertainty_samples", "Jumlah sampel n_samples harus antara 20 dan 2000.")

    if base_sim_config.pv is None:
        raise EngineError(
            "uncertainty_requires_pv",
            "Analisis ketidakpastian cuaca memerlukan komponen PV aktif pada sistem.",
        )

    sigma_total = math.sqrt(irr_cv**2 + mod_cv**2 + avail_cv**2)

    pv_kwp = (
        base_sim_config.pv.capacity_kwp
        if isinstance(base_sim_config.pv, PVWattsConfig)
        else base_sim_config.pv.effective_dc_capacity_kwp
    )
    bess_kwh = base_sim_config.bess.nominal_capacity_kwh if base_sim_config.bess is not None else 0.0
    bio_kw = base_sim_config.biomass.rated_capacity_kw if base_sim_config.biomass is not None else 0.0
    diesel_kw = base_sim_config.diesel.rated_capacity_kw if base_sim_config.diesel is not None else 0.0

    anchor_scenarios: list[dict[str, Any]] = []
    seen_factors: dict[float, dict[str, Any]] = {}

    for z in ANCHOR_Z_SCORES:
        factor = round(min(MAX_SCALE_FACTOR, max(MIN_SCALE_FACTOR, 1.0 + z * sigma_total)), 8)
        if factor in seen_factors:
            anchor_scenarios.append({**seen_factors[factor], "z_score": z})
            continue

        scaled_weather = _scale_weather(weather, factor)
        lifetime_res = run_lifetime_simulation(
            base_sim_config,
            scaled_weather,
            load_profile,
            base_lifetime_config,
        )
        e_panel, e_trafo, e_cable, e_om = _extract_electrical_financials(lifetime_res.year_1_result)
        fin_res = run_financial_analysis_from_yearly(
            yearly=lifetime_res.yearly,
            finance_config=base_finance_config,
            pv_capacity_kwp=pv_kwp,
            bess_capacity_kwh=bess_kwh,
            biomass_capacity_kw=bio_kw,
            diesel_capacity_kw=diesel_kw,
            electrical_capex_panel=e_panel,
            electrical_capex_transformer=e_trafo,
            electrical_capex_cable=e_cable,
            electrical_om_annual=e_om,
        )

        y1_summary = lifetime_res.year_1_result.summary
        fin_summary = fin_res.summary
        row = {
            "z_score": z,
            "irradiance_factor": factor,
            "pv_energy_year_1_kwh": round(float(y1_summary.pv_generation_kwh), 2),
            "renewable_fraction_pct": round(float(y1_summary.renewable_fraction * 100.0), 3),
            "npv": round(float(fin_summary.npv), 2),
            "lcoe": round(float(fin_summary.lcoe), 4),
            "irr_pct": None if fin_summary.irr is None else round(float(fin_summary.irr * 100.0), 4),
        }
        seen_factors[factor] = row
        anchor_scenarios.append(row)

    # Urutkan titik jangkar unik berdasarkan irradiance_factor untuk np.interp.
    unique_anchors = sorted(seen_factors.values(), key=lambda r: r["irradiance_factor"])
    xp = np.array([r["irradiance_factor"] for r in unique_anchors], dtype=float)

    rng = np.random.default_rng(int(seed))
    if sigma_total <= 1e-12:
        sample_factors = np.ones(n_samples, dtype=float)
    else:
        sample_factors = np.clip(rng.normal(1.0, sigma_total, size=n_samples), MIN_SCALE_FACTOR, MAX_SCALE_FACTOR)

    pv_samples = np.interp(sample_factors, xp, np.array([r["pv_energy_year_1_kwh"] for r in unique_anchors], dtype=float))
    rf_samples = np.interp(sample_factors, xp, np.array([r["renewable_fraction_pct"] for r in unique_anchors], dtype=float))
    npv_samples = np.interp(sample_factors, xp, np.array([r["npv"] for r in unique_anchors], dtype=float))
    lcoe_samples = np.interp(sample_factors, xp, np.array([r["lcoe"] for r in unique_anchors], dtype=float))

    valid_irr_anchors = [r for r in unique_anchors if r["irr_pct"] is not None]
    irr_percentiles: dict[str, float] | None = None
    if len(valid_irr_anchors) >= 1:
        irr_xp = np.array([r["irradiance_factor"] for r in valid_irr_anchors], dtype=float)
        irr_yp = np.array([float(r["irr_pct"]) for r in valid_irr_anchors], dtype=float)
        irr_samples = np.interp(sample_factors, irr_xp, irr_yp)
        irr_percentiles = _exceedance_higher_better(irr_samples, 4)

    prob_positive_npv_pct = round(float(np.mean(npv_samples > 0.0) * 100.0), 2)

    return {
        "methodology": "rss_7_anchor_deterministic_monte_carlo_v1",
        "uncertainty_params": {
            "interannual_irradiance_cv": irr_cv,
            "model_uncertainty_cv": mod_cv,
            "availability_uncertainty_cv": avail_cv,
            "combined_sigma_total": round(sigma_total, 6),
            "n_samples": int(n_samples),
            "seed": int(seed),
        },
        "summary_percentiles": {
            "pv_energy_year_1_kwh": _exceedance_higher_better(pv_samples, 2),
            "renewable_fraction_pct": _exceedance_higher_better(rf_samples, 3),
            "npv": _exceedance_higher_better(npv_samples, 2),
            "lcoe": _exceedance_lower_better(lcoe_samples, 4),
            "irr_pct": irr_percentiles,
            "prob_positive_npv_pct": prob_positive_npv_pct,
        },
        "histograms": {
            "pv_energy_year_1_kwh": _build_histogram(pv_samples, bins=10, digits=2),
            "npv": _build_histogram(npv_samples, bins=10, digits=2),
        },
        "anchor_scenarios": anchor_scenarios,
    }
