"""Endpoint HTTP FastAPI untuk sistem energi hybrid RenewableX (Tahap 5, 7, dan 8B)."""

from datetime import datetime, timezone
import re
import threading
from typing import Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse, Response

from app.api.hybrid_boq import (
    build_boq_template_response,
    build_capex_preview_payload,
    parse_boq_request,
)
from app.api.hybrid_builders import (
    _build_core_inputs as _builders_build_core_inputs,
    _build_simulation_response,
    _make_zero_irradiance_weather,
    _map_resource_error,
    _prepare_and_run as _builders_prepare_and_run,
    _raise_engine_error,
    _raise_resource_error,
    _resolve_load,
    _resolve_weather,
    _round_list,
    _run_lifetime_from_inputs,
    _weather_metadata_dict,
    _weather_provider,
    build_load_preview_payload,
    build_preflight_payload,
    build_weather_preview_payload,
)
from app.api.hybrid_jobs import (
    JOB_TTL_SECONDS,
    MAX_JOBS,
    MAX_SWEEP_JOBS,
    SWEEP_JOB_TTL_SECONDS,
    _job_executor,
    _jobs_lock,
    _jobs_store,
    _prune_jobs_locked,
    _prune_sweep_jobs_locked,
    _run_job,
    _run_sweep_job,
    _sweep_executor,
    _sweep_jobs_lock,
    _sweep_jobs_store,
    cancel_hybrid_sweep_job_payload,
    create_hybrid_job_response,
    create_hybrid_sweep_job_response,
    get_hybrid_job_payload,
    get_hybrid_sweep_job_payload,
)
from app.api.hybrid_presets import (
    CONTRACT_VERSION,
    DISPATCH_STRATEGIES,
    LOCATION_PRESETS,
    STAGE7_CONTRACT_VERSION,
    STAGE8B_CONTRACT_VERSION,
    build_presets_payload,
)
from app.api.hybrid_schemas import (
    HybridAuditHourlyRequest,
    HybridAutoSizeRequest,
    HybridCapexPreviewRequest,
    HybridEMSValidateRequest,
    HybridElectricalAutoSizeRequest,
    HybridElectricalValidateRequest,
    HybridExcelExportRequest,
    HybridLoadPreviewRequest,
    HybridSensitivityRequest,
    HybridSimulateRequest,
    HybridSweepJobRequest,
    HybridUncertaintyRequest,
    HybridWeatherPreviewRequest,
)
from app.errors import EngineError
from app.hybrid.autosize import run_hybrid_autosize
from app.hybrid.electrical_catalog import (
    STANDARD_CROSS_SECTIONS_MM2,
    build_hybrid_20kv_full_preset,
    build_lv_simple_preset,
)
from app.hybrid.electrical_network import (
    auto_size_electrical_network,
    evaluate_electrical_network,
)
from app.hybrid.ems import validate_custom_ems_rules
from app.hybrid.energy_audit import (
    build_audit_pack_csv_bytes,
    build_audit_pack_xlsx_bytes,
    build_hourly_audit_inspector,
)
from app.hybrid.excel_export import build_hybrid_excel_bytes
from app.hybrid.finance import resolve_finance_config
from app.hybrid.load import LoadProfile
from app.hybrid.sensitivity import run_hybrid_sensitivity
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.uncertainty import run_hybrid_uncertainty
from app.hybrid.weather import WeatherDataset
from app.providers.base import ResourceError
from app.version import ENGINE_VERSION

router = APIRouter(prefix="/v1/hybrid", tags=["hybrid"])


def _build_core_inputs(
    req: HybridSimulateRequest,
) -> tuple[SimulationConfig, Any, Any, WeatherDataset, LoadProfile]:
    """Membungkus builder agar patch app.api.hybrid._resolve_weather tetap berlaku."""
    return _builders_build_core_inputs(req, resolve_weather_fn=_resolve_weather)


def _prepare_and_run(
    req: HybridSimulateRequest,
    progress_cb: Any = None,
) -> dict[str, Any]:
    """Membungkus eksekusi simulasi agar patch app.api.hybrid._resolve_weather tetap berlaku."""
    return _builders_prepare_and_run(
        req,
        progress_cb=progress_cb,
        resolve_weather_fn=_resolve_weather,
    )


@router.get("/presets")
def get_presets() -> dict[str, Any]:
    """Mengembalikan katalog preset bahan bakar, sampel pembangkit, strategi EMS, dan sampel lokasi [REAL DATA]."""
    return build_presets_payload()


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
    return build_weather_preview_payload(req, resolve_weather_fn=_resolve_weather)


@router.post("/load/preview")
def preview_load(req: HybridLoadPreviewRequest) -> dict[str, Any]:
    """Memvalidasi profil beban (sintetis atau CSV) dan mengembalikan ringkasan serta deret per jam."""
    return build_load_preview_payload(req)


@router.post("/validate")
def validate_hybrid_preflight(req: HybridSimulateRequest) -> dict[str, Any]:
    """Validasi pre-flight cepat (Otoritas Mode Tunggal) tanpa simulasi 8.760 jam."""
    return build_preflight_payload(req)


@router.post("/simulate")
def simulate_hybrid(req: HybridSimulateRequest) -> dict[str, Any]:
    """Menjalankan simulasi hybrid lengkap secara langsung dan mengembalikan hasil terstruktur."""
    try:
        return _prepare_and_run(req)
    except EngineError as exc:
        _raise_engine_error(exc)
    except ResourceError as exc:
        _raise_resource_error(exc)


@router.post("/jobs", status_code=202)
def create_hybrid_job(req: HybridSimulateRequest) -> JSONResponse:
    """Mendaftarkan simulasi hybrid ke antrean job asinkron di memori."""
    return create_hybrid_job_response(req, prepare_and_run_fn=_prepare_and_run)


@router.get("/jobs/{job_id}")
def get_hybrid_job(job_id: str) -> dict[str, Any]:
    """Mengambil status progres dan hasil simulasi asinkron berdasarkan job_id."""
    return get_hybrid_job_payload(job_id)


@router.post("/sweep/jobs", status_code=202)
def create_hybrid_sweep_job(req: HybridSweepJobRequest) -> JSONResponse:
    """Mendaftarkan job sapuan kombinasi gaya HOMER secara asinkron."""
    return create_hybrid_sweep_job_response(req, build_core_inputs_fn=_build_core_inputs)


@router.get("/sweep/jobs/{job_id}")
def get_hybrid_sweep_job(job_id: str) -> dict[str, Any]:
    """Mengambil status progres dan hasil terurut sapuan kombinasi."""
    return get_hybrid_sweep_job_payload(job_id)


@router.post("/sweep/jobs/{job_id}/cancel")
def cancel_hybrid_sweep_job(job_id: str) -> dict[str, Any]:
    """Mengirim sinyal pembatalan kooperatif ke job sapuan kombinasi."""
    return cancel_hybrid_sweep_job_payload(job_id)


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
            capex_sensitivity_mode=req.capex_sensitivity_mode,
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
    return build_boq_template_response(format, fx_idr_per_usd, fx_idr_per_jpy)


@router.post("/boq/parse")
async def parse_boq_endpoint(request: Request) -> JSONResponse:
    """Mem-parsing file BoQ (.xlsx/.csv) atau teks copy-paste tabel (TSV/CSV) beserta validasi baris."""
    return await parse_boq_request(request)


@router.post("/capex/preview")
def preview_capex(req: HybridCapexPreviewRequest) -> dict[str, Any]:
    """Menghitung pratinjau CAPEX 9 kategori EPC, effective unit rates, dan ringkasan per paket."""
    return build_capex_preview_payload(req)
