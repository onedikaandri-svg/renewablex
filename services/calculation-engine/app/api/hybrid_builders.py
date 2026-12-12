"""Helper builder untuk input simulasi, cuaca, profil beban, dan respons API hybrid."""

from dataclasses import asdict
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import HTTPException
import numpy as np

from app.api.hybrid_presets import CONTRACT_VERSION
from app.api.hybrid_schemas import (
    HybridLoadPreviewRequest,
    HybridLoadProfileInput,
    HybridSimulateRequest,
    HybridWeatherPreviewRequest,
)
from app.errors import EngineError
from app.hybrid.bess import BESSComponent
from app.hybrid.biomass import BiomassComponent
from app.hybrid.capex_boq import calculate_capex
from app.hybrid.cli import (
    _parse_bess_config,
    _parse_biomass_config,
    _parse_diesel_config,
    _parse_dispatch_config,
    _parse_pv_config,
)
from app.hybrid.components import sanitize_finance_payload
from app.hybrid.diesel import DieselComponent
from app.hybrid.effective_system import resolve_effective_system
from app.hybrid.energy_audit import build_energy_audit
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
from app.hybrid.simulator import SimulationConfig, SimulationResult, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import PVGISTMYWeatherProvider, WeatherDataset, WeatherMetadata, load_weather_from_json
from app.providers.base import ResourceError, ResourceErrorKind
from app.version import ENGINE_VERSION

_weather_provider = PVGISTMYWeatherProvider(cache_ttl_seconds=3600.0)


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
        "driver_sensitivity": (
            [asdict(d) for d in finance_result.project_finance.driver_sensitivity]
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


def _build_core_inputs(
    req: HybridSimulateRequest,
    resolve_weather_fn: Callable[..., WeatherDataset] | None = None,
) -> tuple[SimulationConfig, Any, Any, WeatherDataset, LoadProfile]:
    weather_fn = resolve_weather_fn or _resolve_weather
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
        weather = weather_fn(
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
                weather = weather_fn(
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
    resolve_weather_fn: Callable[..., WeatherDataset] | None = None,
) -> dict[str, Any]:
    sim_config, lifetime_cfg, finance_cfg, weather, load_profile = _build_core_inputs(
        req,
        resolve_weather_fn=resolve_weather_fn,
    )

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


def build_weather_preview_payload(
    req: HybridWeatherPreviewRequest,
    resolve_weather_fn: Callable[..., WeatherDataset] | None = None,
) -> dict[str, Any]:
    """Mengambil data cuaca per jam dan merangkum metrik tahunan serta bulanan."""
    weather_fn = resolve_weather_fn or _resolve_weather
    try:
        time_config = TimeConfig(step_minutes=req.step_minutes, timezone=req.timezone)
        weather = weather_fn(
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


def build_load_preview_payload(req: HybridLoadPreviewRequest) -> dict[str, Any]:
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


def build_preflight_payload(req: HybridSimulateRequest) -> dict[str, Any]:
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
