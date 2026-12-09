"""Store dan runner job asinkron untuk simulasi hybrid dan sapuan kombinasi."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import threading
import time
from typing import Any, Callable
import uuid

from fastapi import HTTPException
from fastapi.responses import JSONResponse

from app.api.hybrid_builders import (
    _build_core_inputs,
    _map_resource_error,
    _prepare_and_run,
    _raise_engine_error,
    _weather_metadata_dict,
)
from app.api.hybrid_schemas import HybridSimulateRequest, HybridSweepJobRequest
from app.errors import EngineError
from app.hybrid.finance import resolve_finance_config
from app.hybrid.sweep import run_hybrid_sweep, validate_sweep_axis, validate_sweep_limits
from app.providers.base import ResourceError
from app.version import ENGINE_VERSION

MAX_JOBS = 50
JOB_TTL_SECONDS = 1800.0
MAX_SWEEP_JOBS = 15
SWEEP_JOB_TTL_SECONDS = 1800.0

_job_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="hybrid-sim")
_jobs_lock = threading.Lock()
_jobs_store: dict[str, dict[str, Any]] = {}

_sweep_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="hybrid-sweep")
_sweep_jobs_lock = threading.Lock()
_sweep_jobs_store: dict[str, dict[str, Any]] = {}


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


def _run_job(
    job_id: str,
    req: HybridSimulateRequest,
    prepare_and_run_fn: Callable[..., dict[str, Any]] | None = None,
) -> None:
    run_fn = prepare_and_run_fn or _prepare_and_run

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
        result = run_fn(req, progress_cb=update_progress)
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


def create_hybrid_job_response(
    req: HybridSimulateRequest,
    prepare_and_run_fn: Callable[..., dict[str, Any]] | None = None,
) -> JSONResponse:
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

    _job_executor.submit(_run_job, job_id, req, prepare_and_run_fn)
    return JSONResponse(
        status_code=202,
        content={
            "job_id": job_id,
            "status": "queued",
            "progress_percent": 0,
            "current_step_label": "Menunggu giliran antrean",
        },
    )


def get_hybrid_job_payload(job_id: str) -> dict[str, Any]:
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


def _run_sweep_job(
    job_id: str,
    req: HybridSweepJobRequest,
    cancel_event: threading.Event,
    build_core_inputs_fn: Callable[..., Any] | None = None,
) -> None:
    inputs_fn = build_core_inputs_fn or _build_core_inputs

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
        sim_config, lifetime_cfg, finance_cfg, weather, load_profile = inputs_fn(req.base_request)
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


def create_hybrid_sweep_job_response(
    req: HybridSweepJobRequest,
    build_core_inputs_fn: Callable[..., Any] | None = None,
) -> JSONResponse:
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

    _sweep_executor.submit(_run_sweep_job, job_id, req, cancel_event, build_core_inputs_fn)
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


def get_hybrid_sweep_job_payload(job_id: str) -> dict[str, Any]:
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


def cancel_hybrid_sweep_job_payload(job_id: str) -> dict[str, Any]:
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
