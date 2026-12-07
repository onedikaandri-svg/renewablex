"""Endpoint HTTP FastAPI untuk sistem energi hybrid RenewableX (Tahap 5, 7, dan 8B)."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import datetime, timezone
from email import policy as email_policy
from email.parser import BytesParser
import json
import re
import threading
import time
from typing import Any
import uuid

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response
import numpy as np

from app.api.hybrid_schemas import (
    HybridAutoSizeRequest,
    HybridAuditHourlyRequest,
    HybridCapexPreviewRequest,
    HybridEMSValidateRequest,
    HybridElectricalAutoSizeRequest,
    HybridElectricalValidateRequest,
    HybridExcelExportRequest,
    HybridLoadPreviewRequest,
    HybridLoadProfileInput,
    HybridSensitivityRequest,
    HybridSimulateRequest,
    HybridSweepJobRequest,
    HybridUncertaintyRequest,
    HybridWeatherPreviewRequest,
)
from app.errors import EngineError
from app.hybrid.bess import BESSComponent
from app.hybrid.components import sanitize_finance_payload
from app.hybrid.effective_system import resolve_effective_system
from app.hybrid.biomass import BIOMASS_FUEL_PRESETS, BIOMASS_PLANT_SAMPLES, BiomassComponent
from app.hybrid.capex_boq import (
    BoqLineItemData,
    BoqPackageData,
    ComponentCapexBreakdownData,
    build_boq_template_csv_bytes,
    build_boq_template_xlsx_bytes,
    calculate_capex,
    parse_boq_text,
    parse_boq_xlsx_bytes,
)
from app.hybrid.cli import (
    _parse_bess_config,
    _parse_biomass_config,
    _parse_diesel_config,
    _parse_dispatch_config,
    _parse_pv_config,
)
from app.hybrid.ems import (
    get_default_ems_rule_set_dict,
    get_ems_rule_presets,
    validate_custom_ems_rules,
)
from app.hybrid.electrical_catalog import (
    STANDARD_CROSS_SECTIONS_MM2,
    build_hybrid_20kv_full_preset,
    build_lv_simple_preset,
)
from app.hybrid.electrical_network import (
    auto_size_electrical_network,
    evaluate_electrical_network,
)
from app.hybrid.diesel import (
    DEFAULT_DIESEL_EMISSION_FACTOR_KG_PER_LITER,
    DEFAULT_DIESEL_FIXED_OM_IDR,
    DEFAULT_DIESEL_FUEL_PRICE_IDR,
    DEFAULT_DIESEL_MIN_LOAD_FRACTION,
    DEFAULT_DIESEL_OVERHAUL_HOURS,
    DEFAULT_DIESEL_SLOPE_L_PER_KWH,
    DieselComponent,
)
from app.hybrid.energy_audit import (
    build_audit_pack_csv_bytes,
    build_audit_pack_xlsx_bytes,
    build_energy_audit,
    build_hourly_audit_inspector,
)
from app.hybrid.excel_export import build_hybrid_excel_bytes
from app.hybrid.finance import (
    FinanceResult,
    resolve_finance_config,
    resolve_lifetime_config,
    run_financial_analysis,
)
from app.hybrid.lifetime import (
    LifetimeSimulationResult,
    run_degraded_lifetime_from_year_1,
    run_lifetime_simulation,
)
from app.hybrid.load import LoadProfile, generate_synthetic_load, load_profile_from_csv
from app.hybrid.sensitivity import run_hybrid_sensitivity
from app.hybrid.autosize import run_hybrid_autosize
from app.hybrid.uncertainty import run_hybrid_uncertainty
from app.hybrid.simulator import SimulationConfig, SimulationResult, run_simulation
from app.hybrid.sweep import run_hybrid_sweep, validate_sweep_axis, validate_sweep_limits
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import PVGISTMYWeatherProvider, WeatherDataset, WeatherMetadata, load_weather_from_json
from app.providers.base import ResourceError, ResourceErrorKind
from app.version import ENGINE_VERSION

router = APIRouter(prefix="/v1/hybrid", tags=["hybrid"])

CONTRACT_VERSION = "0.5"
STAGE7_CONTRACT_VERSION = "0.6"
STAGE8B_CONTRACT_VERSION = "0.7"
MAX_JOBS = 50
JOB_TTL_SECONDS = 1800.0
MAX_SWEEP_JOBS = 15
SWEEP_JOB_TTL_SECONDS = 1800.0

_weather_provider = PVGISTMYWeatherProvider(cache_ttl_seconds=3600.0)
_job_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="hybrid-sim")
_jobs_lock = threading.Lock()
_jobs_store: dict[str, dict[str, Any]] = {}

_sweep_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="hybrid-sweep")
_sweep_jobs_lock = threading.Lock()
_sweep_jobs_store: dict[str, dict[str, Any]] = {}

LOCATION_PRESETS: list[dict[str, Any]] = [
    {"id": "jakarta", "name": "Jakarta (Jawa Barat) [REAL DATA]", "latitude": -6.20, "longitude": 106.80, "elevation_m": 12.0, "timezone": "Asia/Jakarta"},
    {"id": "cikarang", "name": "Cikarang Kawasan Industri [REAL DATA]", "latitude": -6.28, "longitude": 107.15, "elevation_m": 25.0, "timezone": "Asia/Jakarta"},
    {"id": "surabaya", "name": "Surabaya (Jawa Timur) [REAL DATA]", "latitude": -7.25, "longitude": 112.75, "elevation_m": 5.0, "timezone": "Asia/Jakarta"},
    {"id": "medan", "name": "Medan (Sumatera Utara) [REAL DATA]", "latitude": 3.59, "longitude": 98.67, "elevation_m": 25.0, "timezone": "Asia/Jakarta"},
    {"id": "makassar", "name": "Makassar (Sulawesi Selatan) [REAL DATA]", "latitude": -5.14, "longitude": 119.43, "elevation_m": 8.0, "timezone": "Asia/Makassar"},
    {"id": "kupang", "name": "Kupang (NTT) [REAL DATA]", "latitude": -10.17, "longitude": 123.61, "elevation_m": 45.0, "timezone": "Asia/Makassar"},
]

DISPATCH_STRATEGIES: list[dict[str, Any]] = [
    {
        "id": "self_consumption",
        "name_id": "Konsumsi Sendiri (Self-Consumption)",
        "name_en": "Self-Consumption",
        "description_id": "Surplus PV mengisi baterai terlebih dahulu; kekurangan beban ditutup baterai, biomass, lalu diesel bila aktif.",
        "description_en": "PV surplus charges BESS first; load deficit is covered by BESS discharge, biomass, and then diesel if enabled.",
        "default_params": {"allow_grid_import": False, "allow_grid_export": False},
    },
    {
        "id": "load_following",
        "name_id": "Mengikuti Beban (Load Following)",
        "name_en": "Load Following",
        "description_id": "Baterai, biomass, dan diesel menyesuaikan keluaran hanya untuk menutup sisa beban bersih setelah PV.",
        "description_en": "BESS, biomass, and diesel adjust output solely to cover residual net load after PV.",
        "default_params": {"allow_grid_import": False, "allow_grid_export": False},
    },
    {
        "id": "cycle_charging",
        "name_id": "Pengisian Siklus (Cycle Charging)",
        "name_en": "Cycle Charging",
        "description_id": "Saat pembangkit biomass, diesel, atau sumber pengisi aktif, baterai ikut diisi sampai target SOC.",
        "description_en": "When biomass, diesel, or charging supply runs, it operates higher to charge BESS toward target SOC.",
        "default_params": {"allow_grid_import": False, "allow_grid_export": False, "target_soc_fraction": 0.80},
    },
    {
        "id": "peak_shaving",
        "name_id": "Pemangkasan Beban Puncak (Peak Shaving)",
        "name_en": "Peak Shaving",
        "description_id": "Baterai, biomass, dan diesel memangkas beban di atas batas puncak agar daya sumber lain tetap terkendali.",
        "description_en": "BESS, biomass, and diesel shave peak load above the configured peak limit.",
        "default_params": {"allow_grid_import": True, "allow_grid_export": False, "peak_limit_kw": 250.0},
    },
    {
        "id": "time_of_use_arbitrage",
        "name_id": "Arbitrase Tarif Waktu (Time-of-Use)",
        "name_en": "Time-of-Use Arbitrage",
        "description_id": "Baterai mengisi saat jam luar puncak atau surplus PV, lalu melepaskan energi pada jam tarif puncak.",
        "description_en": "BESS charges during off-peak hours or PV surplus and discharges during peak tariff hours.",
        "default_params": {
            "allow_grid_import": True,
            "allow_grid_export": False,
            "peak_hours": [17, 18, 19, 20, 21],
            "off_peak_hours": [0, 1, 2, 3, 4, 5],
            "tou_charge_soc_target": 0.90,
            "tou_discharge_soc_floor": 0.25,
        },
    },
    {
        "id": "wbp_peak_shaving",
        "name_id": "Prioritas Pangkas WBP (18:00-22:00)",
        "name_en": "PLN WBP Peak Shaving (18:00-22:00)",
        "description_id": "Baterai memprioritaskan penyimpanan dari surplus PV atau daya LWBP sebelum 18:00, lalu discharge pada jam WBP (18:00-22:00).",
        "description_en": "BESS prioritizes charging from PV surplus or cheap LWBP power before 18:00 and discharges during WBP hours (18:00-22:00).",
        "default_params": {
            "allow_grid_import": True,
            "allow_grid_export": False,
            "wbp_start_hour": 18,
            "wbp_end_hour": 22,
            "tou_charge_soc_target": 0.95,
        },
    },
    {
        "id": "custom_ems",
        "name_id": "Aturan EMS Kustom (Supervisory Controller)",
        "name_en": "Custom Supervisory EMS Rules",
        "description_id": (
            "Menjalankan aturan prioritas berbasis kondisi (SOC baterai, jam operasi, surplus PV, "
            "beban bersih, dan batas ekspor) dengan pengawasan keselamatan otomatis."
        ),
        "description_en": (
            "Executes priority condition-action rules (battery SOC, hour of day, PV surplus, "
            "net load, and export limits) with automated supervisory safety checks."
        ),
        "default_params": {
            "allow_grid_import": False,
            "allow_grid_export": False,
            "ems_rules": get_default_ems_rule_set_dict(),
        },
    },
]


def _raise_engine_error(exc: EngineError) -> None:
    raise HTTPException(
        status_code=422,
        detail=[{
            "type": "value_error",
            "code": exc.code,
            "loc": ["body"],
            "msg": str(exc),
        }],
    ) from exc


def _map_resource_error(exc: ResourceError) -> tuple[str, str]:
    code = {
        ResourceErrorKind.OUT_OF_COVERAGE: "out_of_coverage",
        ResourceErrorKind.UNAVAILABLE: "provider_unavailable",
        ResourceErrorKind.TIMEOUT: "provider_timeout",
        ResourceErrorKind.INVALID_RESPONSE: "provider_invalid_response",
    }.get(exc.kind, "provider_error")
    return code, str(exc)


def _raise_resource_error(exc: ResourceError) -> None:
    code, msg = _map_resource_error(exc)
    raise HTTPException(
        status_code=422,
        detail=[{
            "type": "value_error",
            "code": code,
            "loc": ["body"],
            "msg": msg,
        }],
    ) from exc


def _make_zero_irradiance_weather(
    latitude: float,
    longitude: float,
    time_config: TimeConfig,
) -> WeatherDataset:
    """Profil cuaca default tanpa iradiasi surya untuk simulasi non-PV (Biomass/Diesel/Grid)."""
    import numpy as np

    n = time_config.steps_per_year
    zeros = np.zeros(n, dtype=np.float64)
    return WeatherDataset(
        ghi_w_m2=zeros,
        dni_w_m2=zeros.copy(),
        dhi_w_m2=zeros.copy(),
        temp_air_c=np.full(n, 27.0, dtype=np.float64),
        wind_speed_m_s=np.full(n, 2.0, dtype=np.float64),
        time_config=time_config,
        metadata=WeatherMetadata(
            provider="none",
            dataset="zero_irradiance",
            dataset_version="1.0",
            period="synthetic",
            latitude=latitude,
            longitude=longitude,
            elevation_m=0.0,
            timezone=time_config.timezone,
            timezone_offset_hours=0.0,
            retrieved_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        ),
    )


def _resolve_weather(
    latitude: float,
    longitude: float,
    time_config: TimeConfig,
    weather_source: str,
    weather_data: dict[str, Any] | None,
) -> WeatherDataset:
    if weather_source == "custom_json":
        if not weather_data:
            raise EngineError("invalid_weather_json", "weather_data wajib diisi saat weather_source adalah custom_json.")
        return load_weather_from_json(weather_data, time_config)
    if weather_source == "pvgis_tmy":
        return _weather_provider.get_weather(latitude, longitude, time_config)
    raise EngineError("unsupported_weather_source", f"Sumber cuaca tidak dikenal: {weather_source}.")


def _resolve_load(lp: HybridLoadProfileInput, time_config: TimeConfig) -> LoadProfile:
    if lp.mode == "csv":
        if lp.csv_text is None or not lp.csv_text.strip():
            raise EngineError("load_csv_required", "Isi berkas CSV beban wajib disediakan untuk mode csv.")
        if "\n" not in lp.csv_text and "\r" not in lp.csv_text:
            raise EngineError("invalid_csv_format", "Teks CSV beban harus berisi deret nilai per baris.")
        return load_profile_from_csv(lp.csv_text, time_config)
    if lp.mode == "synthetic":
        return generate_synthetic_load(
            base_load_kw=lp.base_load_kw,
            peak_load_kw=lp.peak_load_kw,
            time_config=time_config,
            seed=lp.seed,
            daily_profile=lp.daily_profile if lp.daily_profile is not None else lp.hourly_profile,
            monthly_factors=lp.monthly_factors,
            noise_fraction=lp.noise_fraction,
            preset_id=lp.preset_id,
            weekend_factor=lp.weekend_factor,
            scaling_mode=lp.scaling_mode,
            target_monthly_kwh=lp.target_monthly_kwh,
        )
    raise EngineError("unsupported_load_mode", f"Mode profil beban tidak dikenal: {lp.mode}.")


def _weather_metadata_dict(weather: WeatherDataset) -> dict[str, Any]:
    m = weather.metadata
    return {
        "provider": m.provider,
        "dataset": m.dataset,
        "dataset_version": m.dataset_version,
        "period": m.period,
        "latitude": m.latitude,
        "longitude": m.longitude,
        "elevation_m": m.elevation_m,
        "timezone": m.timezone,
        "timezone_offset_hours": m.timezone_offset_hours,
        "retrieved_at": m.retrieved_at,
    }


def _round_list(arr: np.ndarray, digits: int = 3) -> list[float]:
    return [round(float(v), digits) for v in arr.tolist()]


def _build_simulation_response(
    result: SimulationResult,
    lifetime_result: LifetimeSimulationResult,
    finance_result: FinanceResult | None,
    req: HybridSimulateRequest,
) -> dict[str, Any]:
    tc = result.config.time_config
    h = tc.step_hours
    month_idx = tc.month_indices()
    b = result.balance
    pv_gen = b.effective_pv_generation_kw
    bio_gen = b.effective_biomass_generation_kw
    diesel_gen = b.effective_diesel_generation_kw

    monthly_rows: list[dict[str, Any]] = []
    for m in range(1, 13):
        mask = month_idx == m
        monthly_rows.append({
            "month": m,
            "load_kwh": round(float(np.sum(b.load_kw[mask]) * h), 3),
            "pv_generation_kwh": round(float(np.sum(pv_gen[mask]) * h), 3),
            "biomass_generation_kwh": round(float(np.sum(bio_gen[mask]) * h), 3),
            "diesel_generation_kwh": round(float(np.sum(diesel_gen[mask]) * h), 3),
            "bess_charge_kwh": round(float(np.sum(b.charge_kw[mask]) * h), 3),
            "bess_discharge_kwh": round(float(np.sum(b.discharge_kw[mask]) * h), 3),
            "grid_import_kwh": round(float(np.sum(b.grid_import_kw[mask]) * h), 3),
            "grid_export_kwh": round(float(np.sum(b.grid_export_kw[mask]) * h), 3),
            "served_load_kwh": round(float(np.sum(b.served_load_kw[mask]) * h), 3),
            "unmet_load_kwh": round(float(np.sum(b.unmet_load_kw[mask]) * h), 3),
            "curtailment_kwh": round(float(np.sum(b.curtailment_kw[mask]) * h), 3),
        })

    summary_dict = asdict(result.summary)
    summary_dict["biomass_generation_kwh"] = (
        round(result.biomass_summary.total_generation_kwh, 3) if result.biomass_summary is not None else 0.0
    )
    summary_dict["diesel_generation_kwh"] = (
        round(result.diesel_summary.total_generation_kwh, 3) if result.diesel_summary is not None else 0.0
    )

    warnings: list[str] = []
    warning_codes: list[str] = []
    if result.summary.unmet_load_kwh > 1e-3:
        warnings.append("Sebagian beban listrik belum terpenuhi oleh sistem pada konfigurasi saat ini.")
        warning_codes.append("unmet_load_present")
    if lifetime_result.lifetime_config.multi_year_mode == "scaled_year_1":
        warnings.append("Simulasi multi-tahun memakai mode cepat scaled_year_1 dari hasil Tahun 1.")
        warning_codes.append("scaled_multi_year_mode")

    out: dict[str, Any] = {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "config_hash": result.config_hash,
        "calculated_at": result.calculated_at,
        "project_name": result.config.project_name,
        "dispatch_strategy": result.dispatch_strategy,
        "weather_source": _weather_metadata_dict(result.weather),
        "summary": summary_dict,
        "pv_loss_breakdown_kwh": {k: round(float(v), 3) for k, v in result.pv_output.loss_breakdown_kwh.items()},
        "monthly": monthly_rows,
        "bess_summary": asdict(result.bess_summary) if result.bess_summary is not None else None,
        "biomass_summary": asdict(result.biomass_summary) if result.biomass_summary is not None else None,
        "diesel_summary": asdict(result.diesel_summary) if result.diesel_summary is not None else None,
        "lifetime_summary": lifetime_result.to_summary_dict(),
        "finance_summary": asdict(finance_result.summary) if finance_result is not None else None,
        "tariff_breakdown": (
            asdict(finance_result.tariff_breakdown)
            if (finance_result is not None and finance_result.tariff_breakdown is not None)
            else None
        ),
        "lcoe_breakdown": asdict(finance_result.lcoe_breakdown) if finance_result is not None else None,
        "emissions_summary": asdict(finance_result.emissions) if finance_result is not None else None,
        "cashflow_schedule": [asdict(row) for row in finance_result.schedule] if finance_result is not None else [],
        "yearly_projection": (
            [
                {
                    "year": yt.year,
                    "pv_factor_pct": round(yt.pv_degradation_factor * 100.0, 2),
                    "bess_soh_pct": round(yt.bess_soh_pct, 2),
                    "pv_generation_kwh": round(yt.pv_generation_kwh, 3),
                    "curtailed_kwh": round(yt.curtailment_kwh, 3),
                    "grid_import_kwh": round(yt.grid_import_kwh, 3),
                    "renewable_fraction_pct": round(yt.renewable_fraction * 100.0, 2),
                    "electricity_savings_idr": round(cf.gross_revenue_or_savings, 2) if cf is not None else 0.0,
                    "om_cost_idr": round(cf.om_cost, 2) if cf is not None else 0.0,
                    "fuel_cost_idr": round(cf.fuel_and_logistics_cost, 2) if cf is not None else 0.0,
                    "replacement_capex_idr": round(cf.replacement_and_overhaul_cost, 2) if cf is not None else 0.0,
                    "net_cashflow_idr": round(cf.net_cash_flow, 2) if cf is not None else 0.0,
                    "cumulative_cashflow_idr": round(cf.cumulative_cash_flow, 2) if cf is not None else 0.0,
                    "co2_avoided_tco2": round(cf.co2_avoided_tco2, 4) if cf is not None else 0.0,
                }
                for yt, cf in zip(lifetime_result.yearly, finance_result.schedule[1:])
            ]
            if finance_result is not None
            else []
        ),
        "project_finance_summary": (
            asdict(finance_result.project_finance.summary)
            if (finance_result is not None and finance_result.project_finance is not None)
            else None
        ),
        "income_statement_schedule": (
            [asdict(r) for r in finance_result.project_finance.income_statement_schedule]
            if (finance_result is not None and finance_result.project_finance is not None)
            else None
        ),
        "debt_schedule": (
            [asdict(r) for r in finance_result.project_finance.debt_schedule]
            if (finance_result is not None and finance_result.project_finance is not None)
            else None
        ),
        "equity_cashflow_schedule": (
            [asdict(r) for r in finance_result.project_finance.equity_cashflow_schedule]
            if (finance_result is not None and finance_result.project_finance is not None)
            else None
        ),
        "subsidy_sensitivity": (
            [asdict(s) for s in finance_result.project_finance.subsidy_sensitivity]
            if (finance_result is not None and finance_result.project_finance is not None)
            else None
        ),
        "warnings": warnings,
        "warning_codes": warning_codes,
        "energy_audit": build_energy_audit(
            result,
            lifetime_result=lifetime_result,
            finance_cfg=req.finance if req.finance is not None else None,
        ),
    }
    if result.electrical_summary is not None:
        out["electrical_summary"] = result.electrical_summary
    if result.ems_summary is not None:
        out["ems_summary"] = result.ems_summary

    if req.output_options.include_daily:
        out["daily"] = [asdict(row) for row in result.daily]

    if req.output_options.include_hourly:
        hourly: dict[str, Any] = {
            "steps_count": tc.steps_per_year,
            "step_minutes": tc.step_minutes,
            "local_time": tc.timestamp_labels(),
            "load_kw": _round_list(b.load_kw, 3),
            "pv_generation_kw": _round_list(pv_gen, 3),
            "biomass_generation_kw": _round_list(bio_gen, 3),
            "diesel_generation_kw": _round_list(diesel_gen, 3),
            "diesel_fuel_liters": (
                _round_list(result.diesel_fuel_liters, 4)
                if result.diesel_fuel_liters is not None
                else [0.0] * tc.steps_per_year
            ),
            "bess_charge_kw": _round_list(b.charge_kw, 3),
            "bess_discharge_kw": _round_list(b.discharge_kw, 3),
            "grid_import_kw": _round_list(b.grid_import_kw, 3),
            "grid_export_kw": _round_list(b.grid_export_kw, 3),
            "served_load_kw": _round_list(b.served_load_kw, 3),
            "unmet_load_kw": _round_list(b.unmet_load_kw, 3),
            "curtailment_kw": _round_list(b.curtailment_kw, 3),
            "losses_kw": _round_list(b.losses_kw, 3),
            "bess_soc_fraction": _round_list(result.bess_soc, 4) if result.bess_soc is not None else None,
            "biomass_status": list(result.biomass_status) if result.biomass_status else None,
            "diesel_status": list(result.diesel_status) if result.diesel_status else None,
            "trace_reason": (
                list(result.trace_reasons)
                if (req.output_options.include_trace_reasons and result.trace_reasons)
                else None
            ),
            "trace_reasons": (
                list(result.trace_reasons)
                if (req.output_options.include_trace_reasons and result.trace_reasons)
                else None
            ),
        }
        out["hourly_year_1"] = hourly

    return out


def _build_core_inputs(req: HybridSimulateRequest) -> tuple[SimulationConfig, Any, Any, WeatherDataset, LoadProfile]:
    time_config = TimeConfig(
        step_minutes=req.simulation.step_minutes,
        timezone=req.project.timezone,
        leap_day_policy=req.simulation.leap_day_policy,
    )

    effective = resolve_effective_system(req)
    if effective.errors:
        first_err = effective.errors[0]
        raise EngineError(first_err.code, first_err.msg)

    active = effective.active

    pv_input = req.components.pv
    if active.pv:
        pv_raw = pv_input.model_dump(exclude_none=True) if pv_input is not None else {"model": "pvwatts_v1"}
        pv_raw["enabled"] = True
        if active.pv_kwp > 0.0:
            pv_raw["capacity_kwp"] = active.pv_kwp
            if pv_raw.get("inverter_ac_kw") is None or float(pv_raw.get("inverter_ac_kw", 0.0)) <= 0.0:
                pv_raw["inverter_ac_kw"] = active.pv_kwp
    else:
        pv_raw = {
            "model": pv_input.model if pv_input is not None else "pvwatts_v1",
            "capacity_kwp": 0.0,
            "inverter_ac_kw": 0.0,
        }
    pv_config = _parse_pv_config(pv_raw)

    if active.bess:
        bess_raw = req.components.bess.model_dump(exclude_none=True) if req.components.bess is not None else {}
        bess_raw["enabled"] = True
        if active.bess_kwh > 0.0:
            bess_raw["nominal_capacity_kwh"] = active.bess_kwh
    else:
        bess_raw = None
    bess_config = _parse_bess_config(bess_raw)
    if bess_config is not None:
        BESSComponent(bess_config).validate()

    if active.biomass:
        bio_raw = req.components.biomass.model_dump(exclude_none=True) if req.components.biomass is not None else {}
        bio_raw["enabled"] = True
        if active.biomass_kwe > 0.0:
            bio_raw["rated_capacity_kw"] = active.biomass_kwe
    else:
        bio_raw = None
    biomass_config = _parse_biomass_config(bio_raw)
    if biomass_config is not None:
        BiomassComponent(biomass_config).validate()

    if active.diesel:
        diesel_raw = req.components.diesel.model_dump(exclude_none=True) if req.components.diesel is not None else {}
        diesel_raw["enabled"] = True
        if active.diesel_kwe > 0.0:
            diesel_raw["rated_capacity_kw"] = active.diesel_kwe
    else:
        diesel_raw = None
    diesel_config = _parse_diesel_config(diesel_raw)
    if diesel_config is not None:
        DieselComponent(diesel_config).validate()

    sim_raw = req.simulation.model_dump(exclude_none=True)
    dispatch_config = _parse_dispatch_config(sim_raw)

    sim_config = SimulationConfig(
        project_name=req.project.project_name,
        time_config=time_config,
        pv=pv_config,
        contract_version=req.contract_version,
        bess=bess_config,
        dispatch=dispatch_config,
        biomass=biomass_config,
        diesel=diesel_config,
        topology_mode=req.simulation.topology_mode,
        electrical_network=(
            req.simulation.electrical_network.model_dump()
            if (req.simulation.topology_mode == "sld_detail" and req.simulation.electrical_network is not None)
            else None
        ),
    )

    fin_raw = req.finance.model_dump(exclude_none=True) if req.finance is not None else None
    fin_raw = sanitize_finance_payload(fin_raw, active)
    lifetime_cfg = resolve_lifetime_config(sim_raw, fin_raw)
    finance_cfg = resolve_finance_config(fin_raw, currency_code=req.project.currency_code) if fin_raw is not None else None

    if (
        dispatch_config is not None
        and dispatch_config.strategy == "wbp_peak_shaving"
        and finance_cfg is not None
        and finance_cfg.tariff_mode == "pln_tou"
    ):
        from dataclasses import replace as _dc_replace

        dispatch_config = _dc_replace(
            dispatch_config,
            wbp_start_hour=finance_cfg.wbp_start_hour,
            wbp_end_hour=finance_cfg.wbp_end_hour,
        )
        sim_config = _dc_replace(sim_config, dispatch=dispatch_config)

    if (
        dispatch_config is not None
        and dispatch_config.export_policy == "zero_credit_export"
        and finance_cfg is not None
    ):
        from dataclasses import replace as _dc_replace

        finance_cfg = _dc_replace(finance_cfg, grid_export_tariff_per_kwh=0.0)

    if active.pv:
        weather = _resolve_weather(
            latitude=req.project.latitude,
            longitude=req.project.longitude,
            time_config=time_config,
            weather_source=req.simulation.weather_source,
            weather_data=req.simulation.weather_data,
        )
    else:
        if req.simulation.weather_source == "custom_json" and not req.simulation.weather_data:
            weather = _make_zero_irradiance_weather(req.project.latitude, req.project.longitude, time_config)
        else:
            try:
                weather = _resolve_weather(
                    latitude=req.project.latitude,
                    longitude=req.project.longitude,
                    time_config=time_config,
                    weather_source=req.simulation.weather_source,
                    weather_data=req.simulation.weather_data,
                )
            except (EngineError, ResourceError):
                weather = _make_zero_irradiance_weather(req.project.latitude, req.project.longitude, time_config)
    load_profile = _resolve_load(req.load_profile, time_config)
    return sim_config, lifetime_cfg, finance_cfg, weather, load_profile


def _run_lifetime_from_inputs(
    sim_config: SimulationConfig,
    lifetime_cfg: Any,
    finance_cfg: Any,
    weather: WeatherDataset,
    load_profile: LoadProfile,
    on_year: Any = None,
) -> LifetimeSimulationResult:
    if finance_cfg is not None and finance_cfg.enable_multi_year_degradation:
        year_1_res = run_simulation(sim_config, weather, load_profile)
        bess_cap_kwh = sim_config.bess.nominal_capacity_kwh if sim_config.bess is not None else 0.0
        bess_kw = (
            max(sim_config.bess.rated_max_charge_kw, sim_config.bess.rated_max_discharge_kw)
            if sim_config.bess is not None
            else 0.0
        )
        if finance_cfg.capex_input_mode in ("component_breakdown", "boq_upload"):
            capex_bess_res = calculate_capex(
                capex_input_mode=finance_cfg.capex_input_mode,
                bess_kwh=bess_cap_kwh,
                bess_kw=bess_kw,
                fx_idr_per_usd=finance_cfg.fx_idr_per_usd,
                fx_jpy_to_idr=finance_cfg.fx_jpy_to_idr,
                vat_rate=finance_cfg.vat_rate,
                component_breakdown=finance_cfg.component_capex_breakdown,
                boq_packages=finance_cfg.boq_packages,
            )
            bess_capex_val = capex_bess_res.category_totals_idr["bess"]
        else:
            bess_capex_val = (
                finance_cfg.bess_capex
                if finance_cfg.bess_capex is not None
                else (bess_cap_kwh * finance_cfg.bess_capex_per_kwh)
            )
        bess_repl_cost = bess_capex_val * (finance_cfg.bess_replacement_cost_pct / 100.0)
        return run_degraded_lifetime_from_year_1(
            sim_config,
            year_1_res,
            lifetime_cfg,
            pv_degradation_pct_per_year=finance_cfg.pv_degradation_pct_per_year,
            bess_degradation_pct_per_year=finance_cfg.bess_degradation_pct_per_year,
            bess_replacement_year=finance_cfg.bess_replacement_year,
            bess_replacement_cost_amount=bess_repl_cost,
            progress_callback=on_year,
        )
    return run_lifetime_simulation(
        sim_config,
        weather,
        load_profile,
        lifetime_cfg,
        progress_callback=on_year,
    )


def _prepare_and_run(
    req: HybridSimulateRequest,
    progress_cb: Any = None,
) -> dict[str, Any]:
    sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req)

    if progress_cb is not None:
        progress_cb(8, "Menjalankan simulasi energi per jam")

    def on_year(year: int, total_years: int) -> None:
        if progress_cb is not None:
            pct = 10 + int(80 * year / max(total_years, 1))
            progress_cb(pct, f"Menjalankan tahun {year} dari {total_years}")

    lifetime_result = _run_lifetime_from_inputs(
        sim_config,
        lifetime_cfg,
        finance_cfg,
        weather,
        load_profile,
        on_year=on_year,
    )

    finance_result: FinanceResult | None = None
    if finance_cfg is not None:
        if progress_cb is not None:
            progress_cb(93, "Menghitung arus kas, LCOE, dan emisi")
        finance_result = run_financial_analysis(lifetime_result, finance_cfg)

    return _build_simulation_response(lifetime_result.year_1_result, lifetime_result, finance_result, req)


@router.get("/presets")
def get_presets() -> dict[str, Any]:
    """Mengembalikan katalog preset bahan bakar, sampel pembangkit, strategi EMS, dan sampel lokasi [REAL DATA]."""
    sample_config = {
        "contract_version": CONTRACT_VERSION,
        "project": {
            "project_name": "Pabrik Hybrid Cikarang [REAL DATA]",
            "latitude": -6.28,
            "longitude": 107.15,
            "elevation_m": 25.0,
            "timezone": "Asia/Jakarta",
            "currency_code": "IDR",
        },
        "simulation": {
            "step_minutes": 60,
            "leap_day_policy": "ignore_feb_29",
            "weather_source": "pvgis_tmy",
            "dispatch_strategy": "load_following",
            "dispatch_params": {
                "allow_grid_import": False,
                "allow_grid_export": False,
                "target_soc_fraction": 0.80,
            },
            "project_lifetime_years": 25,
            "multi_year_mode": "scaled_year_1",
        },
        "load_profile": {
            "mode": "synthetic",
            "base_load_kw": 120.0,
            "peak_load_kw": 350.0,
            "seed": 42,
            "noise_fraction": 0.05,
        },
        "components": {
            "pv": {
                "enabled": True,
                "model": "detailed_v1",
                "capacity_kwp": 500.0,
                "inverter_ac_kw": 420.0,
                "transposition_model": "perez",
                "tracking_mode": "fixed",
                "tilt_degrees": 10.0,
                "azimuth_degrees": 0.0,
                "cell_temp_model": "faiman",
                "dc_model": "pvwatts",
                "annual_degradation_fraction": 0.005,
            },
            "bess": {
                "enabled": True,
                "nominal_capacity_kwh": 600.0,
                "max_charge_kw": 300.0,
                "max_discharge_kw": 300.0,
                "soc_min_fraction": 0.20,
                "soc_max_fraction": 0.95,
                "initial_soc_fraction": 0.50,
                "replacement_cost": 1_800_000_000.0,
            },
            "biomass": {
                "enabled": True,
                "plant_sample": "sample_gasifier_250kw",
                "fuel_preset": "efb",
                "supply_period": "monthly",
                "supply_limit_tons": 220.0,
                "overhaul_cost": 150_000_000.0,
            },
        },
        "finance": {
            "tax_model": "pre_tax",
            "revenue_mode": "avoided_cost",
            "discount_rate": 0.10,
            "tariff_escalation_rate": 0.02,
            "om_escalation_rate": 0.02,
            "fuel_escalation_rate": 0.02,
            "replacement_escalation_rate": 0.0,
            "electricity_tariff_per_kwh": 1445.0,
            "grid_import_tariff_per_kwh": 1445.0,
            "grid_export_tariff_per_kwh": 0.0,
            "pv_capex_per_kwp": 11_500_000.0,
            "bess_capex_per_kwh": 3_500_000.0,
            "biomass_capex_per_kw": 18_000_000.0,
            "pv_om_fraction_of_capex": 0.015,
            "bess_fixed_om_per_kwh_year": 50_000.0,
            "inverter_replacement_year": 13,
            "inverter_replacement_cost": 420_000_000.0,
            "bess_design_life_years": 10.0,
            "inverter_design_life_years": 12.0,
            "biomass_overhaul_life_years": 5.0,
            "grid_emission_factor_kg_co2e_per_kwh": 0.78,
        },
    }
    diesel_defaults = {
        "rated_capacity_kw": 250.0,
        "min_load_fraction": DEFAULT_DIESEL_MIN_LOAD_FRACTION,
        "fuel_curve_model": "willans_linear",
        "slope_liters_per_kwh": DEFAULT_DIESEL_SLOPE_L_PER_KWH,
        "min_run_time_hours": 1.0,
        "min_down_time_hours": 1.0,
        "fuel_price_per_liter": DEFAULT_DIESEL_FUEL_PRICE_IDR,
        "fixed_om_per_kw_year": DEFAULT_DIESEL_FIXED_OM_IDR,
        "variable_om_per_operating_hour": 0.0,
        "startup_cost": 0.0,
        "overhaul_interval_operating_hours": DEFAULT_DIESEL_OVERHAUL_HOURS,
        "overhaul_cost": 120_000_000.0,
        "emission_factor_kg_co2e_per_liter": DEFAULT_DIESEL_EMISSION_FACTOR_KG_PER_LITER,
        "is_renewable": False,
        "diesel_capex_per_kw": 4_500_000.0,
        "diesel_overhaul_life_years": 5.0,
    }
    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": CONTRACT_VERSION,
        "fuel_presets": BIOMASS_FUEL_PRESETS,
        "plant_samples": BIOMASS_PLANT_SAMPLES,
        "diesel_defaults": diesel_defaults,
        "dispatch_strategies": DISPATCH_STRATEGIES,
        "ems_rule_presets": list(get_ems_rule_presets().values()),
        "location_presets": LOCATION_PRESETS,
        "sample_config": sample_config,
    }


@router.post("/ems/validate")
def validate_hybrid_ems_rules(req: HybridEMSValidateRequest) -> dict[str, Any]:
    """Memvalidasi dokumen aturan JSON EMS v0.1 tanpa menjalankan simulasi penuh."""
    try:
        report = validate_custom_ems_rules(req.ems_rules)
    except EngineError as exc:
        _raise_engine_error(exc)
    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": CONTRACT_VERSION,
        **report,
    }


@router.get("/electrical/presets")
def get_electrical_presets(
    pv_kw: float | None = None,
    bess_kw: float | None = None,
    biomass_kw: float | None = None,
    diesel_kw: float | None = None,
    load_kw: float | None = None,
) -> dict[str, Any]:
    """Mengembalikan preset arsitektur SLD multi-tegangan dan ukuran penampang kabel IEC."""
    presets = [build_hybrid_20kv_full_preset(), build_lv_simple_preset()]
    peaks: dict[str, float] = {}
    if pv_kw is not None:
        peaks["pv"] = pv_kw
    if bess_kw is not None:
        peaks["bess"] = bess_kw
    if biomass_kw is not None:
        peaks["biomass"] = biomass_kw
    if diesel_kw is not None:
        peaks["diesel"] = diesel_kw
    if load_kw is not None:
        peaks["load"] = load_kw
    if peaks:
        presets = [auto_size_electrical_network(p, component_peak_kw=peaks) for p in presets]
    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": STAGE8B_CONTRACT_VERSION,
        "presets": presets,
        "cable_cross_sections_mm2": list(STANDARD_CROSS_SECTIONS_MM2),
    }


@router.post("/electrical/validate")
def validate_electrical_sld(req: HybridElectricalValidateRequest) -> dict[str, Any]:
    """Memvalidasi jaringan SLD multi-tegangan dan menghitung pratinjau rugi serta BoQ."""
    res = evaluate_electrical_network(
        req.electrical_network,
        component_peak_kw=req.component_peak_kw,
    )
    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": STAGE8B_CONTRACT_VERSION,
        **res["summary"],
    }


@router.post("/electrical/auto-size")
def auto_size_electrical_sld(req: HybridElectricalAutoSizeRequest) -> dict[str, Any]:
    """Menyesuaikan ukuran jaringan SLD sesuai standar IEC dan mengembalikan hasil validasinya."""
    sized = auto_size_electrical_network(
        req.electrical_network,
        component_peak_kw=req.component_peak_kw,
        target_id=req.target_id,
    )
    res = evaluate_electrical_network(
        sized,
        component_peak_kw=req.component_peak_kw,
    )
    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": STAGE8B_CONTRACT_VERSION,
        "electrical_network": sized,
        **res["summary"],
    }


@router.post("/weather/preview")
def preview_weather(req: HybridWeatherPreviewRequest) -> dict[str, Any]:
    """Mengambil data cuaca per jam dan merangkum metrik tahunan serta bulanan."""
    try:
        time_config = TimeConfig(step_minutes=req.step_minutes, timezone=req.timezone)
        weather = _resolve_weather(
            latitude=req.latitude,
            longitude=req.longitude,
            time_config=time_config,
            weather_source=req.weather_source,
            weather_data=req.weather_data,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)

    h = time_config.step_hours
    month_idx = time_config.month_indices()
    monthly = []
    for m in range(1, 13):
        mask = month_idx == m
        monthly.append({
            "month": m,
            "ghi_kwh_m2": round(float(np.sum(weather.ghi_w_m2[mask]) * h / 1000.0), 2),
            "dni_kwh_m2": round(float(np.sum(weather.dni_w_m2[mask]) * h / 1000.0), 2),
            "dhi_kwh_m2": round(float(np.sum(weather.dhi_w_m2[mask]) * h / 1000.0), 2),
            "avg_temp_c": round(float(np.mean(weather.temp_air_c[mask])), 2),
            "avg_wind_m_s": round(float(np.mean(weather.wind_speed_m_s[mask])), 2),
        })

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": CONTRACT_VERSION,
        "weather_source": _weather_metadata_dict(weather),
        "annual_summary": {
            "steps_count": time_config.steps_per_year,
            "total_ghi_kwh_m2": round(float(np.sum(weather.ghi_w_m2) * h / 1000.0), 2),
            "total_dni_kwh_m2": round(float(np.sum(weather.dni_w_m2) * h / 1000.0), 2),
            "total_dhi_kwh_m2": round(float(np.sum(weather.dhi_w_m2) * h / 1000.0), 2),
            "avg_temp_c": round(float(np.mean(weather.temp_air_c)), 2),
            "min_temp_c": round(float(np.min(weather.temp_air_c)), 2),
            "max_temp_c": round(float(np.max(weather.temp_air_c)), 2),
            "avg_wind_m_s": round(float(np.mean(weather.wind_speed_m_s)), 2),
        },
        "monthly": monthly,
    }


@router.post("/load/preview")
def preview_load(req: HybridLoadPreviewRequest) -> dict[str, Any]:
    """Memvalidasi profil beban (sintetis atau CSV) dan mengembalikan ringkasan serta deret per jam."""
    try:
        time_config = TimeConfig(step_minutes=req.step_minutes, timezone=req.timezone)
        lp = _resolve_load(req.load_profile, time_config)
    except EngineError as exc:
        _raise_engine_error(exc)

    arr = lp.load_kw
    h = time_config.step_hours
    avg_kw = float(np.mean(arr))
    peak_kw = lp.peak_kw
    min_kw = float(np.min(arr))
    load_factor = (avg_kw / peak_kw) if peak_kw > 0.0 else 0.0

    # Agregasi profil harian rata-rata 24 jam (termasuk hari kerja vs akhir pekan).
    steps_per_day = time_config.steps_per_day
    hours_floor = (np.arange(time_config.steps_per_year) % steps_per_day) * time_config.step_minutes // 60
    is_weekend = (time_config.day_indices() % 7) >= 5
    daily_24h = []
    for hr in range(24):
        mask = hours_floor == hr
        slice_hr = arr[mask]
        slice_wkday = arr[mask & (~is_weekend)]
        slice_wkend = arr[mask & is_weekend]
        daily_24h.append({
            "hour": hr,
            "avg_kw": round(float(np.mean(slice_hr)), 3),
            "min_kw": round(float(np.min(slice_hr)), 3),
            "max_kw": round(float(np.max(slice_hr)), 3),
            "weekday_avg_kw": round(float(np.mean(slice_wkday)), 3) if len(slice_wkday) > 0 else 0.0,
            "weekend_avg_kw": round(float(np.mean(slice_wkend)), 3) if len(slice_wkend) > 0 else 0.0,
        })

    # Ringkasan porsi energi WBP (18:00 - 21:59) vs LWBP (22:00 - 17:59).
    wbp_mask = (hours_floor >= 18) & (hours_floor <= 21)
    wbp_energy_kwh = float(np.sum(arr[wbp_mask]) * h)
    lwbp_energy_kwh = float(np.sum(arr[~wbp_mask]) * h)
    total_kwh = wbp_energy_kwh + lwbp_energy_kwh
    wbp_share_pct = (wbp_energy_kwh / total_kwh * 100.0) if total_kwh > 0.0 else 0.0
    lwbp_share_pct = (lwbp_energy_kwh / total_kwh * 100.0) if total_kwh > 0.0 else 0.0

    month_idx = time_config.month_indices()
    monthly = []
    for m in range(1, 13):
        mask = month_idx == m
        monthly.append({
            "month": m,
            "load_kwh": round(float(np.sum(arr[mask]) * h), 3),
            "peak_kw": round(float(np.max(arr[mask])), 3),
        })

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": CONTRACT_VERSION,
        "source": lp.source,
        "summary": {
            "steps_count": time_config.steps_per_year,
            "step_minutes": time_config.step_minutes,
            "total_load_kwh": round(lp.total_energy_kwh, 3),
            "peak_load_kw": round(peak_kw, 3),
            "min_load_kw": round(min_kw, 3),
            "average_load_kw": round(avg_kw, 3),
            "load_factor": round(load_factor, 4),
            "wbp_energy_kwh": round(wbp_energy_kwh, 3),
            "wbp_share_pct": round(wbp_share_pct, 2),
            "lwbp_energy_kwh": round(lwbp_energy_kwh, 3),
            "lwbp_share_pct": round(lwbp_share_pct, 2),
        },
        "daily_average_24h": daily_24h,
        "monthly": monthly,
        "hourly_load_kw": _round_list(arr, 3),
    }


@router.post("/validate")
def validate_hybrid_preflight(req: HybridSimulateRequest) -> dict[str, Any]:
    """Validasi pre-flight cepat (Otoritas Mode Tunggal) tanpa simulasi 8.760 jam."""
    effective = resolve_effective_system(req)
    act = effective.active
    active_list: list[dict[str, Any]] = []
    if act.pv:
        active_list.append({"id": "pv", "capacity": round(act.pv_kwp, 3), "unit": "kWp"})
    if act.bess:
        active_list.append({"id": "bess", "capacity": round(act.bess_kwh, 3), "unit": "kWh"})
    if act.biomass:
        active_list.append({"id": "biomass", "capacity": round(act.biomass_kwe, 3), "unit": "kWe"})
    if act.diesel:
        active_list.append({"id": "diesel", "capacity": round(act.diesel_kwe, 3), "unit": "kWe"})
    if act.grid:
        active_list.append({"id": "grid", "capacity": None, "unit": "kW"})

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "status": effective.status,
        "effective_mode": {
            "topology_mode": effective.effective_mode.topology_mode,
            "capex_input_mode": effective.effective_mode.capex_input_mode,
            "finance_mode": effective.effective_mode.finance_mode,
            "load_mode": effective.effective_mode.load_mode,
            "horizon_mode": effective.effective_mode.horizon_mode,
        },
        "active_components": active_list,
        "errors": [e.to_dict() for e in effective.errors],
        "warnings": [w.to_dict() for w in effective.warnings],
    }


@router.post("/simulate")
def simulate_hybrid(req: HybridSimulateRequest) -> dict[str, Any]:
    """Menjalankan simulasi hybrid lengkap secara langsung dan mengembalikan hasil terstruktur."""
    try:
        return _prepare_and_run(req)
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)


def _prune_jobs_locked(now: float) -> None:
    expired = [
        jid for jid, job in _jobs_store.items()
        if job["status"] in ("completed", "failed") and (now - job["updated_at"]) > JOB_TTL_SECONDS
    ]
    for jid in expired:
        del _jobs_store[jid]

    if len(_jobs_store) >= MAX_JOBS:
        done_jobs = sorted(
            ((jid, job["updated_at"]) for jid, job in _jobs_store.items() if job["status"] in ("completed", "failed")),
            key=lambda item: item[1],
        )
        for jid, _ in done_jobs:
            if len(_jobs_store) < MAX_JOBS:
                break
            del _jobs_store[jid]


def _run_job(job_id: str, req: HybridSimulateRequest) -> None:
    def update_progress(pct: int, label: str) -> None:
        with _jobs_lock:
            job = _jobs_store.get(job_id)
            if job is not None:
                job["status"] = "running"
                job["progress_percent"] = max(0, min(99, int(pct)))
                job["current_step_label"] = label
                job["updated_at"] = time.monotonic()

    try:
        update_progress(2, "Menyiapkan konfigurasi dan data cuaca")
        result = _prepare_and_run(req, progress_cb=update_progress)
        with _jobs_lock:
            job = _jobs_store.get(job_id)
            if job is not None:
                job["status"] = "completed"
                job["progress_percent"] = 100
                job["current_step_label"] = "Simulasi selesai"
                job["result"] = result
                job["updated_at"] = time.monotonic()
    except EngineError as exc:
        with _jobs_lock:
            job = _jobs_store.get(job_id)
            if job is not None:
                job["status"] = "failed"
                job["current_step_label"] = "Simulasi gagal"
                job["error"] = {"code": exc.code, "msg": str(exc)}
                job["updated_at"] = time.monotonic()
    except ResourceError as exc:
        code, msg = _map_resource_error(exc)
        with _jobs_lock:
            job = _jobs_store.get(job_id)
            if job is not None:
                job["status"] = "failed"
                job["current_step_label"] = "Gagal mengambil data cuaca"
                job["error"] = {"code": code, "msg": msg}
                job["updated_at"] = time.monotonic()
    except Exception as exc:
        with _jobs_lock:
            job = _jobs_store.get(job_id)
            if job is not None:
                job["status"] = "failed"
                job["current_step_label"] = "Kesalahan internal simulasi"
                job["error"] = {"code": "internal_simulation_error", "msg": str(exc)}
                job["updated_at"] = time.monotonic()


@router.post("/jobs", status_code=202)
def create_hybrid_job(req: HybridSimulateRequest) -> JSONResponse:
    """Mendaftarkan simulasi hybrid ke antrean job asinkron di memori."""
    job_id = str(uuid.uuid4())
    now = time.monotonic()
    with _jobs_lock:
        _prune_jobs_locked(now)
        if len(_jobs_store) >= MAX_JOBS:
            raise HTTPException(
                status_code=422,
                detail=[{
                    "type": "value_error",
                    "code": "job_capacity_exceeded",
                    "loc": ["body"],
                    "msg": "Antrean simulasi sedang penuh. Coba beberapa saat lagi.",
                }],
            )
        _jobs_store[job_id] = {
            "job_id": job_id,
            "status": "queued",
            "progress_percent": 0,
            "current_step_label": "Menunggu giliran antrean",
            "result": None,
            "error": None,
            "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "updated_at": now,
        }

    _job_executor.submit(_run_job, job_id, req)
    return JSONResponse(
        status_code=202,
        content={
            "job_id": job_id,
            "status": "queued",
            "progress_percent": 0,
            "current_step_label": "Menunggu giliran antrean",
        },
    )


@router.get("/jobs/{job_id}")
def get_hybrid_job(job_id: str) -> dict[str, Any]:
    """Mengambil status progres dan hasil simulasi asinkron berdasarkan job_id."""
    with _jobs_lock:
        job = _jobs_store.get(job_id)
        if job is None:
            raise HTTPException(
                status_code=404,
                detail=[{
                    "type": "value_error",
                    "code": "job_not_found",
                    "loc": ["path", "job_id"],
                    "msg": "Job simulasi tidak ditemukan atau sudah kedaluwarsa.",
                }],
            )
        return {
            "job_id": job["job_id"],
            "status": job["status"],
            "progress_percent": job["progress_percent"],
            "current_step_label": job["current_step_label"],
            "created_at": job["created_at"],
            "result": job["result"],
            "error": job["error"],
        }


# ---------------------------------------------------------------------------
# Endpoint Tahap 7 & 8B: Sapuan Kombinasi, Sensitivitas Hybrid, dan Ekspor Excel
# ---------------------------------------------------------------------------


def _prune_sweep_jobs_locked(now: float) -> None:
    terminal = ("completed", "failed", "cancelled")
    expired = [
        jid for jid, job in _sweep_jobs_store.items()
        if job["status"] in terminal and (now - job["updated_at"]) > SWEEP_JOB_TTL_SECONDS
    ]
    for jid in expired:
        del _sweep_jobs_store[jid]

    if len(_sweep_jobs_store) >= MAX_SWEEP_JOBS:
        done_jobs = sorted(
            ((jid, job["updated_at"]) for jid, job in _sweep_jobs_store.items() if job["status"] in terminal),
            key=lambda item: item[1],
        )
        for jid, _ in done_jobs:
            if len(_sweep_jobs_store) < MAX_SWEEP_JOBS:
                break
            del _sweep_jobs_store[jid]


def _run_sweep_job(job_id: str, req: HybridSweepJobRequest, cancel_event: threading.Event) -> None:
    def set_state(status: str, pct: int, done_cnt: int, label: str) -> None:
        with _sweep_jobs_lock:
            job = _sweep_jobs_store.get(job_id)
            if job is not None:
                job["status"] = status
                job["progress_percent"] = max(0, min(99, int(pct)))
                job["completed_combinations"] = done_cnt
                job["current_step_label"] = label
                job["updated_at"] = time.monotonic()

    try:
        if cancel_event.is_set():
            raise EngineError("sweep_job_cancelled", "Job sapuan kombinasi dibatalkan oleh pengguna.")

        set_state("running", 3, 0, "Menyiapkan data cuaca dan profil beban")
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req.base_request)
        if finance_cfg is None:
            finance_cfg = resolve_finance_config({}, currency_code=req.base_request.project.currency_code)

        def on_combo(done_idx: int, total_cnt: int, combo_id: str) -> None:
            pct = 5 + int(92 * done_idx / max(total_cnt, 1))
            set_state("running", pct, done_idx, f"Mengevaluasi {done_idx} dari {total_cnt} ({combo_id})")

        sweep_out = run_hybrid_sweep(
            base_sim_config=sim_config,
            weather=weather,
            load_profile=load_profile,
            base_lifetime_config=lifetime_cfg,
            base_finance_config=finance_cfg,
            pv_values=req.sweep.pv_capacity_kwp_values,
            bess_values=req.sweep.bess_capacity_kwh_values,
            biomass_values=req.sweep.biomass_capacity_kw_values,
            diesel_values=req.sweep.diesel_capacity_kw_values,
            inverter_sizing_mode=req.sweep.pv_inverter_sizing_mode,
            scale_replacement_costs=req.sweep.scale_replacement_costs,
            bess_replacement_cost_per_kwh=req.sweep.bess_replacement_cost_per_kwh,
            max_unmet_load_fraction=req.constraints.max_unmet_load_fraction,
            min_renewable_fraction=req.constraints.min_renewable_fraction,
            sort_by=req.ranking.sort_by,
            feasible_first=req.ranking.feasible_first,
            progress_callback=on_combo,
            cancel_event=cancel_event,
        )
        sweep_out["weather_source"] = _weather_metadata_dict(weather)

        with _sweep_jobs_lock:
            job = _sweep_jobs_store.get(job_id)
            if job is not None:
                job["status"] = "completed"
                job["progress_percent"] = 100
                job["completed_combinations"] = sweep_out["total_combinations"]
                job["current_step_label"] = f"Sapuan selesai: {sweep_out['total_combinations']} kombinasi dievaluasi"
                job["result"] = sweep_out
                job["updated_at"] = time.monotonic()
    except EngineError as exc:
        with _sweep_jobs_lock:
            job = _sweep_jobs_store.get(job_id)
            if job is not None:
                if exc.code == "sweep_job_cancelled":
                    job["status"] = "cancelled"
                    job["current_step_label"] = "Sapuan dibatalkan"
                else:
                    job["status"] = "failed"
                    job["current_step_label"] = "Sapuan gagal"
                job["error"] = {"code": exc.code, "msg": str(exc)}
                job["updated_at"] = time.monotonic()
    except ResourceError as exc:
        code, msg = _map_resource_error(exc)
        with _sweep_jobs_lock:
            job = _sweep_jobs_store.get(job_id)
            if job is not None:
                job["status"] = "failed"
                job["current_step_label"] = "Gagal mengambil data cuaca"
                job["error"] = {"code": code, "msg": msg}
                job["updated_at"] = time.monotonic()
    except Exception as exc:
        with _sweep_jobs_lock:
            job = _sweep_jobs_store.get(job_id)
            if job is not None:
                job["status"] = "failed"
                job["current_step_label"] = "Kesalahan internal sapuan"
                job["error"] = {"code": "internal_simulation_error", "msg": str(exc)}
                job["updated_at"] = time.monotonic()


@router.post("/sweep/jobs", status_code=202)
def create_hybrid_sweep_job(req: HybridSweepJobRequest) -> JSONResponse:
    """Mendaftarkan job sapuan kombinasi gaya HOMER secara asinkron."""
    try:
        if req.base_request.components.pv is None or not req.base_request.components.pv.enabled:
            raise EngineError("invalid_pv_config", "Komponen PV harus diaktifkan pada sapuan hybrid.")
        pv_vals = validate_sweep_axis(req.sweep.pv_capacity_kwp_values, "pv_capacity_kwp_values", allow_zero=False)
        bess_vals = validate_sweep_axis(req.sweep.bess_capacity_kwh_values, "bess_capacity_kwh_values", allow_zero=True)
        bio_vals = validate_sweep_axis(req.sweep.biomass_capacity_kw_values, "biomass_capacity_kw_values", allow_zero=True)
        diesel_vals = (
            validate_sweep_axis(req.sweep.diesel_capacity_kw_values, "diesel_capacity_kw_values", allow_zero=True)
            if req.sweep.diesel_capacity_kw_values is not None
            else None
        )
        total_combos = validate_sweep_limits(
            pv_vals,
            bess_vals,
            bio_vals,
            req.base_request.simulation.multi_year_mode,
            diesel_values=diesel_vals,
        )
    except EngineError as exc:
        _raise_engine_error(exc)

    job_id = str(uuid.uuid4())
    now = time.monotonic()
    cancel_event = threading.Event()
    with _sweep_jobs_lock:
        _prune_sweep_jobs_locked(now)
        if len(_sweep_jobs_store) >= MAX_SWEEP_JOBS:
            raise HTTPException(
                status_code=422,
                detail=[{
                    "type": "value_error",
                    "code": "job_capacity_exceeded",
                    "loc": ["body"],
                    "msg": "Antrean sapuan kombinasi sedang penuh. Coba beberapa saat lagi.",
                }],
            )
        _sweep_jobs_store[job_id] = {
            "job_id": job_id,
            "engine_version": ENGINE_VERSION,
            "contract_version": req.contract_version,
            "status": "queued",
            "progress_percent": 0,
            "completed_combinations": 0,
            "total_combinations": total_combos,
            "current_step_label": "Menunggu giliran antrean sapuan",
            "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "updated_at": now,
            "result": None,
            "error": None,
            "cancel_event": cancel_event,
        }

    _sweep_executor.submit(_run_sweep_job, job_id, req, cancel_event)
    return JSONResponse(
        status_code=202,
        content={
            "job_id": job_id,
            "engine_version": ENGINE_VERSION,
            "contract_version": req.contract_version,
            "status": "queued",
            "progress_percent": 0,
            "completed_combinations": 0,
            "total_combinations": total_combos,
            "current_step_label": "Menunggu giliran antrean sapuan",
        },
    )


@router.get("/sweep/jobs/{job_id}")
def get_hybrid_sweep_job(job_id: str) -> dict[str, Any]:
    """Mengambil status progres dan hasil terurut sapuan kombinasi."""
    with _sweep_jobs_lock:
        job = _sweep_jobs_store.get(job_id)
        if job is None:
            raise HTTPException(
                status_code=404,
                detail=[{
                    "type": "value_error",
                    "code": "sweep_job_not_found",
                    "loc": ["path", "job_id"],
                    "msg": "Job sapuan kombinasi tidak ditemukan atau sudah kedaluwarsa di server.",
                }],
            )
        return {
            "job_id": job["job_id"],
            "engine_version": job["engine_version"],
            "contract_version": job["contract_version"],
            "status": job["status"],
            "progress_percent": job["progress_percent"],
            "completed_combinations": job["completed_combinations"],
            "total_combinations": job["total_combinations"],
            "current_step_label": job["current_step_label"],
            "created_at": job["created_at"],
            "result": job["result"],
            "error": job["error"],
        }


@router.post("/sweep/jobs/{job_id}/cancel")
def cancel_hybrid_sweep_job(job_id: str) -> dict[str, Any]:
    """Mengirim sinyal pembatalan kooperatif ke job sapuan kombinasi."""
    with _sweep_jobs_lock:
        job = _sweep_jobs_store.get(job_id)
        if job is None:
            raise HTTPException(
                status_code=404,
                detail=[{
                    "type": "value_error",
                    "code": "sweep_job_not_found",
                    "loc": ["path", "job_id"],
                    "msg": "Job sapuan kombinasi tidak ditemukan atau sudah kedaluwarsa.",
                }],
            )
        job["cancel_event"].set()
        if job["status"] == "queued":
            job["status"] = "cancelled"
            job["current_step_label"] = "Sapuan dibatalkan sebelum dijalankan"
            job["error"] = {"code": "sweep_job_cancelled", "msg": "Job sapuan dibatalkan oleh pengguna."}
            job["updated_at"] = time.monotonic()
        return {
            "job_id": job["job_id"],
            "status": job["status"],
            "current_step_label": job["current_step_label"],
        }


@router.post("/sensitivity")
def sensitivity_hybrid(req: HybridSensitivityRequest) -> dict[str, Any]:
    """Menjalankan analisis sensitivitas Tornado dan Matriks 5x5 untuk sistem hybrid."""
    try:
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req.base_request)
        if finance_cfg is None:
            finance_cfg = resolve_finance_config({}, currency_code=req.base_request.project.currency_code)

        res = run_hybrid_sensitivity(
            base_sim_config=sim_config,
            weather=weather,
            load_profile=load_profile,
            base_lifetime_config=lifetime_cfg,
            base_finance_config=finance_cfg,
            variables=req.variables,
            shifts=req.shifts,
            matrix=req.matrix.model_dump() if req.matrix is not None else None,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "calculated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **res,
    }


@router.post("/autosize")
def autosize_hybrid(req: HybridAutoSizeRequest) -> dict[str, Any]:
    """Menjalankan Auto-Sizing & Pareto Optimizer kapasitas PV dan BESS."""
    try:
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req.base_request)
        if finance_cfg is None:
            finance_cfg = resolve_finance_config({}, currency_code=req.base_request.project.currency_code)

        res = run_hybrid_autosize(
            base_sim_config=sim_config,
            weather=weather,
            load_profile=load_profile,
            base_lifetime_config=lifetime_cfg,
            base_finance_config=finance_cfg,
            objective=req.objective,
            pv_min_kwp=req.pv_min_kwp,
            pv_max_kwp=req.pv_max_kwp,
            bess_min_kwh=req.bess_min_kwh,
            bess_max_kwh=req.bess_max_kwh,
            grid_steps=req.grid_steps,
            min_renewable_fraction_pct=req.min_renewable_fraction_pct,
            max_unmet_load_pct=req.max_unmet_load_pct,
            max_capex_budget=req.max_capex_budget,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "calculated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **res,
    }


@router.post("/uncertainty")
def uncertainty_hybrid(req: HybridUncertaintyRequest) -> dict[str, Any]:
    """Menjalankan analisis ketidakpastian cuaca & risiko produksi (P50/P75/P90)."""
    try:
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req.base_request)
        if finance_cfg is None:
            finance_cfg = resolve_finance_config({}, currency_code=req.base_request.project.currency_code)

        res = run_hybrid_uncertainty(
            base_sim_config=sim_config,
            weather=weather,
            load_profile=load_profile,
            base_lifetime_config=lifetime_cfg,
            base_finance_config=finance_cfg,
            interannual_irradiance_cv=req.interannual_irradiance_cv,
            model_uncertainty_cv=req.model_uncertainty_cv,
            availability_uncertainty_cv=req.availability_uncertainty_cv,
            n_samples=req.n_samples,
            seed=req.seed,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "calculated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **res,
    }


@router.post("/autosize")
def autosize_hybrid(req: HybridAutoSizeRequest) -> dict[str, Any]:
    """Menjalankan Auto-Sizing & Pareto Optimizer kapasitas PV dan BESS."""
    try:
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req.base_request)
        if finance_cfg is None:
            finance_cfg = resolve_finance_config({}, currency_code=req.base_request.project.currency_code)

        res = run_hybrid_autosize(
            base_sim_config=sim_config,
            weather=weather,
            load_profile=load_profile,
            base_lifetime_config=lifetime_cfg,
            base_finance_config=finance_cfg,
            objective=req.objective,
            pv_min_kwp=req.pv_min_kwp,
            pv_max_kwp=req.pv_max_kwp,
            bess_min_kwh=req.bess_min_kwh,
            bess_max_kwh=req.bess_max_kwh,
            grid_steps=req.grid_steps,
            min_renewable_fraction_pct=req.min_renewable_fraction_pct,
            max_unmet_load_pct=req.max_unmet_load_pct,
            max_capex_budget=req.max_capex_budget,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)

    return {
        "engine_version": ENGINE_VERSION,
        "contract_version": req.contract_version,
        "calculated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **res,
    }


@router.post("/export/excel")
def export_hybrid_excel(req: HybridExcelExportRequest) -> Response:
    """Menghasilkan buku kerja Excel (.xlsx) multi-sheet dari hasil simulasi hybrid."""
    try:
        xlsx_bytes = build_hybrid_excel_bytes(
            project_config=req.project_config,
            simulation_result=req.simulation_result,
            language=req.language,
            sweep_result=req.sweep_result,
            sensitivity_result=req.sensitivity_result,
        )
    except EngineError as exc:
        _raise_engine_error(exc)

    raw_name = str(req.simulation_result.get("project_name") or "proyek-hybrid").lower()
    slug = re.sub(r"[^a-z0-9]+", "-", raw_name).strip("-") or "proyek-hybrid"
    filename = f"{slug}-laporan-hybrid.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/audit/hourly")
def inspect_hybrid_audit_hourly(req: HybridAuditHourlyRequest) -> dict[str, Any]:
    """Mengembalikan profil 24 jam hari terpilih dan baris terfilter dari 8.760 jam untuk inspektor audit."""
    try:
        sim_req = HybridSimulateRequest(
            contract_version=req.contract_version,
            project=req.project,
            simulation=req.simulation,
            load_profile=req.load_profile,
            components=req.components,
            finance=req.finance,
            output_options=req.output_options,
        )
        sim_config, _lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(sim_req)
        result = run_simulation(sim_config, weather, load_profile)
        return build_hourly_audit_inspector(
            result,
            finance_cfg=finance_cfg,
            day_of_year=req.day_of_year,
            month=req.month,
            filter_mode=req.filter_mode,
            offset=req.offset,
            limit=req.limit,
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)


@router.post("/audit/export")
def export_hybrid_audit_pack(
    req: HybridSimulateRequest,
    format: str = Query(default="xlsx", pattern=r"^(xlsx|csv)$"),
) -> Response:
    """Mengekspor Audit Pack 5 sheet (.xlsx dengan rumus hidup) atau data mentah 8.760 jam (.csv)."""
    try:
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(req)
        lifetime_result = _run_lifetime_from_inputs(
            sim_config,
            lifetime_cfg,
            finance_cfg,
            weather,
            load_profile,
        )
        year_1 = lifetime_result.year_1_result

        raw_name = str(req.project.project_name or "proyek-hybrid").lower()
        slug = re.sub(r"[^a-z0-9]+", "-", raw_name).strip("-") or "proyek-hybrid"

        if format == "csv":
            csv_bytes = build_audit_pack_csv_bytes(year_1, finance_cfg=finance_cfg)
            filename = f"{slug}-audit-8760.csv"
            return Response(
                content=csv_bytes,
                media_type="text/csv; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )

        xlsx_bytes = build_audit_pack_xlsx_bytes(
            year_1,
            lifetime_result=lifetime_result,
            finance_cfg=finance_cfg,
        )
        filename = f"{slug}-audit-pack.xlsx"
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)


@router.get("/boq/template")
def download_boq_template(
    format: str = Query(default="xlsx"),
    fx_idr_per_usd: float = Query(default=17_500.0, gt=0.0),
    fx_idr_per_jpy: float = Query(default=107.58, gt=0.0),
) -> Response:
    """Mengunduh template BoQ 6 kolom dalam format .xlsx (3 sheet) atau .csv."""
    fmt = format.strip().lower()
    if fmt == "xlsx":
        content = build_boq_template_xlsx_bytes(
            fx_idr_per_usd=fx_idr_per_usd,
            fx_jpy_to_idr=fx_idr_per_jpy,
        )
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="renewablex-boq-template.xlsx"'},
        )
    if fmt == "csv":
        content = build_boq_template_csv_bytes()
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="renewablex-boq-template.csv"'},
        )
    raise HTTPException(
        status_code=422,
        detail=[{
            "type": "value_error",
            "code": "invalid_template_format",
            "loc": ["query", "format"],
            "msg": f"Format template '{format}' tidak didukung (gunakan xlsx atau csv).",
        }],
    )


@router.post("/boq/parse")
async def parse_boq_endpoint(request: Request) -> JSONResponse:
    """Mem-parsing file BoQ (.xlsx/.csv) atau teks copy-paste tabel (TSV/CSV) beserta validasi baris."""
    raw_ct = request.headers.get("content-type", "")
    fx_usd = 17_500.0
    fx_jpy = 107.58
    file_bytes: bytes | None = None
    filename = ""
    raw_text: str | None = None

    if "multipart/form-data" in raw_ct.lower():
        body_bytes = await request.body()
        msg = BytesParser(policy=email_policy.default).parsebytes(
            f"Content-Type: {raw_ct}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body_bytes
        )
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            part_filename = part.get_filename()
            payload = part.get_payload(decode=True) or b""
            if name == "file" or part_filename:
                file_bytes = payload
                filename = part_filename or ""
            elif name == "raw_text":
                raw_text = payload.decode("utf-8", errors="replace")
            elif name == "fx_idr_per_usd":
                try:
                    fx_usd = float(payload.decode("utf-8").strip())
                except ValueError:
                    pass
            elif name in ("fx_idr_per_jpy", "fx_jpy_to_idr"):
                try:
                    fx_jpy = float(payload.decode("utf-8").strip())
                except ValueError:
                    pass
    else:
        try:
            body_json = json.loads((await request.body()).decode("utf-8") or "{}")
        except Exception as exc:
            raise HTTPException(
                status_code=422,
                detail=[{"type": "json_invalid", "code": "invalid_json", "loc": ["body"], "msg": str(exc)}],
            ) from exc
        if not isinstance(body_json, dict):
            raise HTTPException(
                status_code=422,
                detail=[{"type": "value_error", "code": "invalid_boq_payload", "loc": ["body"], "msg": "Body JSON harus berupa objek."}],
            )
        raw_text = body_json.get("raw_text")
        if body_json.get("fx_idr_per_usd") is not None:
            fx_usd = float(body_json["fx_idr_per_usd"])
        if body_json.get("fx_idr_per_jpy") is not None:
            fx_jpy = float(body_json["fx_idr_per_jpy"])
        elif body_json.get("fx_jpy_to_idr") is not None:
            fx_jpy = float(body_json["fx_jpy_to_idr"])

    try:
        if file_bytes is not None:
            is_xlsx = filename.lower().endswith(".xlsx") or file_bytes[:2] == b"PK"
            if is_xlsx:
                parsed = parse_boq_xlsx_bytes(
                    file_bytes,
                    fx_idr_per_usd=fx_usd,
                    fx_jpy_to_idr=fx_jpy,
                )
            else:
                text_decoded = file_bytes.decode("utf-8-sig", errors="replace")
                parsed = parse_boq_text(
                    text_decoded,
                    fx_idr_per_usd=fx_usd,
                    fx_jpy_to_idr=fx_jpy,
                    strict_category=True,
                )
        elif raw_text is not None:
            parsed = parse_boq_text(
                raw_text,
                fx_idr_per_usd=fx_usd,
                fx_jpy_to_idr=fx_jpy,
                strict_category=False,
            )
        else:
            raise EngineError("boq_empty_input", "Unggah file .xlsx/.csv atau kirim raw_text untuk diparse.")
    except EngineError as exc:
        _raise_engine_error(exc)

    if parsed["row_errors"]:
        return JSONResponse(
            status_code=422,
            content={
                "code": "boq_validation_error",
                "message": "Terdapat kesalahan validasi pada baris BoQ.",
                "row_errors": parsed["row_errors"],
                "detail": [
                    {
                        "type": "value_error",
                        "code": "boq_validation_error",
                        "loc": ["body"],
                        "msg": "Terdapat kesalahan validasi pada baris BoQ.",
                        "row_errors": parsed["row_errors"],
                    }
                ],
            },
        )

    if not parsed["items"]:
        return JSONResponse(
            status_code=422,
            content={
                "code": "boq_empty_input",
                "message": "Tidak ada baris item BoQ yang valid untuk diproses.",
                "row_errors": [],
                "detail": [
                    {
                        "type": "value_error",
                        "code": "boq_empty_input",
                        "loc": ["body"],
                        "msg": "Tidak ada baris item BoQ yang valid untuk diproses.",
                    }
                ],
            },
        )

    return JSONResponse(
        status_code=200,
        content={
            "fx_idr_per_usd": fx_usd,
            "fx_idr_per_jpy": fx_jpy,
            "items": parsed["items"],
            "category_subtotals_idr": parsed["category_subtotals_idr"],
            "total_idr": parsed["total_idr"],
            "audit_warnings": parsed["audit_warnings"],
        },
    )


@router.post("/capex/preview")
def preview_capex(req: HybridCapexPreviewRequest) -> dict[str, Any]:
    """Menghitung pratinjau CAPEX 9 kategori EPC, effective unit rates, dan ringkasan per paket."""
    bd_data = (
        ComponentCapexBreakdownData(**req.component_capex_breakdown.model_dump())
        if req.component_capex_breakdown is not None
        else None
    )
    pkgs_data = (
        tuple(
            BoqPackageData(
                package_id=pkg.package_id,
                package_name=pkg.package_name,
                vendor_name=pkg.vendor_name,
                profit_overhead_pct=pkg.profit_overhead_pct,
                prices_include_vat=pkg.prices_include_vat,
                items=tuple(BoqLineItemData(**it.model_dump()) for it in pkg.items),
            )
            for pkg in req.boq_packages
        )
        if req.boq_packages is not None
        else None
    )
    try:
        res = calculate_capex(
            capex_input_mode=req.capex_input_mode,
            pv_kwp=req.pv_kwp,
            bess_kwh=req.bess_kwh,
            bess_kw=req.bess_kw,
            biomass_kwe=req.biomass_kwe,
            diesel_kwe=req.diesel_kwe,
            pv_capex=req.pv_capex,
            pv_capex_per_kwp=req.pv_capex_per_kwp,
            bess_capex=req.bess_capex,
            bess_capex_per_kwh=req.bess_capex_per_kwh,
            biomass_capex=req.biomass_capex,
            biomass_capex_per_kw=req.biomass_capex_per_kw,
            diesel_capex=req.diesel_capex,
            diesel_capex_per_kw=req.diesel_capex_per_kw,
            electrical_bos_capex=req.electrical_bos_capex,
            bos_and_other_capex=req.bos_and_other_capex,
            land_and_site_capex=req.land_and_site_capex,
            development_and_consultancy_capex=req.development_and_consultancy_capex,
            fx_idr_per_usd=req.fx_idr_per_usd,
            fx_jpy_to_idr=req.fx_jpy_to_idr,
            contingency_fraction_of_epc=req.contingency_fraction_of_epc,
            vat_rate=req.vat_rate,
            capex_vat_creditable_fraction=req.capex_vat_creditable_fraction,
            component_breakdown=bd_data,
            boq_packages=pkgs_data,
        )
    except EngineError as exc:
        _raise_engine_error(exc)

    return {
        "capex_input_mode": res.capex_input_mode,
        "category_totals_idr": {k: round(v, 2) for k, v in res.category_totals_idr.items()},
        "effective_unit_rates": {k: round(v, 2) for k, v in res.effective_unit_rates.items()},
        "epc_subtotal_idr": round(res.epc_subtotal_idr, 2),
        "non_epc_subtotal_idr": round(res.non_epc_subtotal_idr, 2),
        "profit_overhead_total_idr": round(res.profit_overhead_total_idr, 2),
        "contingency_idr": round(res.contingency_idr, 2),
        "vat_idr": round(res.vat_idr, 2),
        "non_recoverable_vat_idr": round(res.non_recoverable_vat_idr, 2),
        "total_capex_pre_idc_idr": round(res.total_capex_pre_idc_idr, 2),
        "total_capex_incl_vat_idr": round(res.total_capex_incl_vat_idr, 2),
        "package_summaries": [
            {
                "package_id": p.package_id,
                "package_name": p.package_name,
                "vendor_name": p.vendor_name,
                "direct_subtotal_idr": round(p.direct_subtotal_idr, 2),
                "profit_overhead_pct": p.profit_overhead_pct,
                "profit_overhead_idr": round(p.profit_overhead_idr, 2),
                "gross_incl_oh_idr": round(p.gross_incl_oh_idr, 2),
                "prices_include_vat": p.prices_include_vat,
                "extracted_vat_idr": round(p.extracted_vat_idr, 2),
                "ex_vat_subtotal_idr": round(p.ex_vat_subtotal_idr, 2),
                "item_count": p.item_count,
            }
            for p in res.package_summaries
        ],
        "warnings": [
            {
                "code": w.code,
                "severity": w.severity,
                "component": w.component,
                "current_value_idr": w.current_value_idr,
                "suggested_min_idr": w.suggested_min_idr,
                "suggested_multiplier": w.suggested_multiplier,
            }
            for w in res.warnings
        ],
    }
