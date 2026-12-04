"""Modul Audit Neraca Energi (Bus vs Primer), Momen Kritis, Inspektor 8.760 Jam, dan Audit Pack Excel/CSV."""

import csv
from dataclasses import dataclass
from io import BytesIO, StringIO
from typing import Any

import numpy as np
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.hybrid.lifetime import LifetimeSimulationResult
from app.hybrid.simulator import SimulationResult

_THIN_SIDE = Side(style="thin", color="E5EDF5")
_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)
_TITLE_FILL = PatternFill("solid", fgColor="533AFD")
_HEADER_FILL = PatternFill("solid", fgColor="F8FAFC")
_TOTAL_FILL = PatternFill("solid", fgColor="EEF2FF")
_PASS_FILL = PatternFill("solid", fgColor="DCFCE7")

_TITLE_FONT = Font(name="Calibri", size=12, bold=True, color="FFFFFF")
_SECTION_FONT = Font(name="Calibri", size=11, bold=True, color="061B31")
_HEADER_FONT = Font(name="Calibri", size=10, bold=True, color="061B31")
_BODY_FONT = Font(name="Calibri", size=10, bold=False, color="0B1F3A")
_TOTAL_FONT = Font(name="Calibri", size=10, bold=True, color="061B31")

_TS_HEADERS = [
    "Hour_Index",
    "Timestamp",
    "Month",
    "Tariff_Period",
    "PV_Potential_kW",
    "PV_Output_kW",
    "Biomass_kW",
    "Diesel_kW",
    "BESS_Discharge_kW",
    "Grid_Import_kW",
    "Load_Demand_kW",
    "Load_Served_kW",
    "BESS_Charge_kW",
    "Grid_Export_kW",
    "PV_Curtailed_kW",
    "System_Losses_kW",
    "Unmet_Load_kW",
    "BESS_SOC_pct",
    "Balance_Check_kW",
    "EMS_Reason",
]


@dataclass(frozen=True)
class AuditTimeSeries:
    """Deret waktu terkanonisasi untuk audit neraca bus dan neraca primer."""

    steps_count: int
    step_hours: float
    timestamps: tuple[str, ...]
    months: np.ndarray
    hours_of_day: np.ndarray
    is_wbp: np.ndarray
    tariff_periods: tuple[str, ...]
    pv_potential_kw: np.ndarray
    pv_output_kw: np.ndarray
    pv_curtailed_kw: np.ndarray
    biomass_kw: np.ndarray
    diesel_kw: np.ndarray
    bess_discharge_kw: np.ndarray
    grid_import_kw: np.ndarray
    load_demand_kw: np.ndarray
    load_served_kw: np.ndarray
    bess_charge_kw: np.ndarray
    grid_export_kw: np.ndarray
    system_losses_kw: np.ndarray
    unmet_load_kw: np.ndarray
    bess_soc_pct: np.ndarray
    bus_in_kw: np.ndarray
    bus_out_kw: np.ndarray
    balance_check_kw: np.ndarray
    re_served_kw: np.ndarray
    ems_reasons: tuple[str, ...]


def _resolve_wbp_bounds(result: SimulationResult, finance_cfg: Any = None) -> tuple[int, int]:
    if finance_cfg is not None and hasattr(finance_cfg, "wbp_start_hour") and hasattr(finance_cfg, "wbp_end_hour"):
        return int(finance_cfg.wbp_start_hour), int(finance_cfg.wbp_end_hour)
    if result.config.dispatch is not None:
        return int(result.config.dispatch.wbp_start_hour), int(result.config.dispatch.wbp_end_hour)
    return 18, 22


def _build_ems_reason(
    t: int,
    raw_reason: str | None,
    *,
    pv_out: float,
    pv_curt: float,
    bio: float,
    diesel: float,
    bess_chg: float,
    bess_dis: float,
    grid_imp: float,
    grid_exp: float,
    unmet: float,
    zero_export_policy: bool,
) -> str:
    if raw_reason and raw_reason.strip():
        return raw_reason.strip()
    parts: list[str] = []
    if pv_out > 1e-6:
        parts.append("PV memasok bus")
    if bio > 1e-6:
        parts.append("Biomassa beroperasi")
    if diesel > 1e-6:
        parts.append("Diesel beroperasi")
    if bess_dis > 1e-6:
        parts.append("BESS discharge")
    if bess_chg > 1e-6:
        parts.append("BESS charge")
    if grid_imp > 1e-6:
        parts.append("Impor grid")
    if grid_exp > 1e-6:
        parts.append("Ekspor grid")
    if pv_curt > 1e-6:
        if zero_export_policy:
            parts.append("Surplus PV di-curtail (Zero-Export)")
        else:
            parts.append("Surplus PV di-curtail")
    if unmet > 1e-6:
        parts.append("Terdapat unmet load")
    return "; ".join(parts) if parts else f"Siaga pada langkah {t}"


def extract_audit_time_series(
    result: SimulationResult,
    finance_cfg: Any = None,
) -> AuditTimeSeries:
    """Menurunkan deret waktu neraca bus (In/Out) dan neraca primer tanpa double-counting."""
    tc = result.config.time_config
    n = tc.steps_per_year
    h = tc.step_hours
    b = result.balance

    timestamps = tuple(tc.timestamp_labels())
    months = tc.month_indices()
    hours_of_day = np.floor(tc.hour_of_day()).astype(np.int64) % 24

    wbp_start, wbp_end = _resolve_wbp_bounds(result, finance_cfg)
    if wbp_start < wbp_end:
        is_wbp = (hours_of_day >= wbp_start) & (hours_of_day < wbp_end)
    else:
        is_wbp = (hours_of_day >= wbp_start) | (hours_of_day < wbp_end)
    tariff_periods = tuple("WBP" if bool(flag) else "LWBP" for flag in is_wbp)

    pv_potential_kw = b.effective_pv_generation_kw
    pv_curtailed_kw = np.minimum(b.curtailment_kw, pv_potential_kw)
    non_pv_curt_kw = np.maximum(b.curtailment_kw - pv_curtailed_kw, 0.0)
    pv_output_kw = pv_potential_kw - pv_curtailed_kw

    biomass_kw = b.effective_biomass_generation_kw
    diesel_kw = b.effective_diesel_generation_kw
    bess_discharge_kw = b.discharge_kw
    grid_import_kw = b.grid_import_kw

    load_demand_kw = b.load_kw
    load_served_kw = b.served_load_kw
    bess_charge_kw = b.charge_kw
    grid_export_kw = b.grid_export_kw
    system_losses_kw = b.losses_kw + non_pv_curt_kw
    unmet_load_kw = b.unmet_load_kw

    bess_soc_pct = (
        result.bess_soc * 100.0
        if result.bess_soc is not None
        else np.zeros(n, dtype=np.float64)
    )

    bus_in_kw = pv_output_kw + biomass_kw + diesel_kw + bess_discharge_kw + grid_import_kw
    bus_out_kw = load_served_kw + bess_charge_kw + grid_export_kw + system_losses_kw
    balance_check_kw = bus_in_kw - bus_out_kw

    bio_is_re = True
    if result.biomass_summary is not None:
        bio_is_re = result.biomass_summary.is_renewable
    diesel_is_re = False
    if result.diesel_summary is not None:
        diesel_is_re = result.diesel_summary.is_renewable

    non_re_bio = np.zeros(n, dtype=np.float64) if bio_is_re else biomass_kw
    non_re_diesel = np.zeros(n, dtype=np.float64) if diesel_is_re else diesel_kw
    re_served_kw = np.maximum(load_served_kw - grid_import_kw - non_re_bio - non_re_diesel, 0.0)

    zero_export_policy = bool(
        result.config.dispatch is not None and result.config.dispatch.export_policy == "zero_export"
    )
    raw_reasons = result.trace_reasons
    ems_reasons = tuple(
        _build_ems_reason(
            t,
            raw_reasons[t] if t < len(raw_reasons) else None,
            pv_out=float(pv_output_kw[t]),
            pv_curt=float(pv_curtailed_kw[t]),
            bio=float(biomass_kw[t]),
            diesel=float(diesel_kw[t]),
            bess_chg=float(bess_charge_kw[t]),
            bess_dis=float(bess_discharge_kw[t]),
            grid_imp=float(grid_import_kw[t]),
            grid_exp=float(grid_export_kw[t]),
            unmet=float(unmet_load_kw[t]),
            zero_export_policy=zero_export_policy,
        )
        for t in range(n)
    )

    return AuditTimeSeries(
        steps_count=n,
        step_hours=h,
        timestamps=timestamps,
        months=months,
        hours_of_day=hours_of_day,
        is_wbp=is_wbp,
        tariff_periods=tariff_periods,
        pv_potential_kw=pv_potential_kw,
        pv_output_kw=pv_output_kw,
        pv_curtailed_kw=pv_curtailed_kw,
        biomass_kw=biomass_kw,
        diesel_kw=diesel_kw,
        bess_discharge_kw=bess_discharge_kw,
        grid_import_kw=grid_import_kw,
        load_demand_kw=load_demand_kw,
        load_served_kw=load_served_kw,
        bess_charge_kw=bess_charge_kw,
        grid_export_kw=grid_export_kw,
        system_losses_kw=system_losses_kw,
        unmet_load_kw=unmet_load_kw,
        bess_soc_pct=bess_soc_pct,
        bus_in_kw=bus_in_kw,
        bus_out_kw=bus_out_kw,
        balance_check_kw=balance_check_kw,
        re_served_kw=re_served_kw,
        ems_reasons=ems_reasons,
    )


def _hourly_row_dict(ts: AuditTimeSeries, t: int) -> dict[str, Any]:
    steps_per_day = max(int(round(24.0 / ts.step_hours)), 1)
    return {
        "hour_index": t,
        "day_of_year": (t // steps_per_day) + 1,
        "month": int(ts.months[t]),
        "timestamp": ts.timestamps[t],
        "tariff_period": ts.tariff_periods[t],
        "pv_potential_kw": round(float(ts.pv_potential_kw[t]), 3),
        "pv_output_kw": round(float(ts.pv_output_kw[t]), 3),
        "biomass_kw": round(float(ts.biomass_kw[t]), 3),
        "diesel_kw": round(float(ts.diesel_kw[t]), 3),
        "bess_discharge_kw": round(float(ts.bess_discharge_kw[t]), 3),
        "grid_import_kw": round(float(ts.grid_import_kw[t]), 3),
        "load_demand_kw": round(float(ts.load_demand_kw[t]), 3),
        "load_served_kw": round(float(ts.load_served_kw[t]), 3),
        "bess_charge_kw": round(float(ts.bess_charge_kw[t]), 3),
        "grid_export_kw": round(float(ts.grid_export_kw[t]), 3),
        "pv_curtailed_kw": round(float(ts.pv_curtailed_kw[t]), 3),
        "system_losses_kw": round(float(ts.system_losses_kw[t]), 3),
        "unmet_load_kw": round(float(ts.unmet_load_kw[t]), 3),
        "bess_soc_pct": round(float(ts.bess_soc_pct[t]), 2),
        "bus_in_kw": round(float(ts.bus_in_kw[t]), 3),
        "bus_out_kw": round(float(ts.bus_out_kw[t]), 3),
        "balance_check_kw": round(float(ts.balance_check_kw[t]), 6),
        "ems_reason": ts.ems_reasons[t],
    }


def _build_critical_moments(result: SimulationResult, ts: AuditTimeSeries) -> list[dict[str, Any]]:
    steps_per_day = max(int(round(24.0 / ts.step_hours)), 1)
    moments: list[dict[str, Any]] = []
    pv_cap_kwp = float(
        getattr(
            result.config.pv,
            "effective_dc_capacity_kwp",
            getattr(result.config.pv, "capacity_kwp", 0.0),
        )
    )
    pv_active = pv_cap_kwp > 0.0
    bess_active = (
        result.config.bess is not None
        and result.config.bess.nominal_capacity_kwh > 0.0
        and result.bess_soc is not None
    )

    def make_item(moment_id: str, t: int, val: float, unit: str) -> dict[str, Any]:
        return {
            "id": moment_id,
            "hour_index": int(t),
            "day_of_year": (int(t) // steps_per_day) + 1,
            "month": int(ts.months[t]),
            "timestamp": ts.timestamps[t],
            "tariff_period": ts.tariff_periods[t],
            "metric_value": round(float(val), 3),
            "metric_unit": unit,
            "ems_reason": ts.ems_reasons[t],
            "hourly_proof": _hourly_row_dict(ts, int(t)),
        }

    # 1. Beban Puncak Tahunan
    idx_peak = int(np.argmax(ts.load_demand_kw))
    moments.append(make_item("peak_load", idx_peak, float(ts.load_demand_kw[idx_peak]), "kW"))

    # 2. Curtailment Tertinggi (hanya bila PV aktif dan > 0)
    max_curt_val = float(np.max(ts.pv_curtailed_kw))
    if pv_active and max_curt_val > 1e-6:
        idx_curt = int(np.argmax(ts.pv_curtailed_kw))
        moments.append(make_item("max_curtailment", idx_curt, max_curt_val, "kW"))

    # 3. SOC BESS Terendah (hanya bila BESS aktif)
    if bess_active:
        idx_soc = int(np.argmin(ts.bess_soc_pct))
        moments.append(make_item("min_soc", idx_soc, float(ts.bess_soc_pct[idx_soc]), "%"))

    # 4. Penghematan WBP 18:00-22:00 Tertinggi
    wbp_indices = np.where(ts.is_wbp)[0]
    if len(wbp_indices) > 0:
        wbp_re = ts.re_served_kw[wbp_indices]
        best_local = int(np.argmax(wbp_re))
        idx_wbp = int(wbp_indices[best_local])
        moments.append(make_item("max_wbp_saving", idx_wbp, float(ts.re_served_kw[idx_wbp]), "kW"))

    # 5. Hari Produksi PV Terendah (hanya bila PV aktif)
    if pv_active:
        pv_daily = ts.pv_potential_kw.reshape(365, steps_per_day).sum(axis=1) * ts.step_hours
        lowest_day = int(np.argmin(pv_daily))
        noon_offset = min(int(round(12.0 / ts.step_hours)), steps_per_day - 1)
        idx_low_pv = lowest_day * steps_per_day + noon_offset
        moments.append(make_item("lowest_pv_day", idx_low_pv, float(pv_daily[lowest_day]), "kWh/hari"))

    # 6. Jam Defisit / Unmet Load Tertinggi (hanya bila > 0)
    max_unmet_val = float(np.max(ts.unmet_load_kw))
    if max_unmet_val > 1e-6:
        idx_unmet = int(np.argmax(ts.unmet_load_kw))
        moments.append(make_item("max_unmet_load", idx_unmet, max_unmet_val, "kW"))

    return moments


def build_energy_audit(
    result: SimulationResult,
    lifetime_result: LifetimeSimulationResult | None = None,
    finance_cfg: Any = None,
) -> dict[str, Any]:
    """Menyusun objek kontrak energy_audit lengkap untuk response /v1/hybrid/simulate."""
    ts = extract_audit_time_series(result, finance_cfg=finance_cfg)
    h = ts.step_hours

    max_err_kw = float(np.max(np.abs(ts.balance_check_kw)))
    annual_err_kwh = float(np.sum(ts.balance_check_kw) * h)
    closure_status = "pass" if max_err_kw < 0.01 else "check"

    zero_export_policy = bool(
        result.config.dispatch is not None and result.config.dispatch.export_policy == "zero_export"
    )
    grid_export_kwh = float(np.sum(ts.grid_export_kw) * h)
    zero_export_verified = (grid_export_kwh <= 1e-3) if zero_export_policy else True

    unmet_load_kwh = float(np.sum(ts.unmet_load_kw) * h)
    unmet_hours = int(np.sum(ts.unmet_load_kw > 1e-6))

    short_hash = result.config_hash.removeprefix("sha256:")[:12]
    wm = result.weather.metadata

    integrity = {
        "closure_status": closure_status,
        "max_hourly_error_kw": round(max_err_kw, 6),
        "annual_balance_error_kwh": round(annual_err_kwh, 4),
        "zero_export_policy": zero_export_policy,
        "zero_export_verified": zero_export_verified,
        "grid_export_kwh": round(grid_export_kwh, 3),
        "soc_min_pct": round(float(np.min(ts.bess_soc_pct)), 2) if result.bess_soc is not None else 0.0,
        "soc_max_pct": round(float(np.max(ts.bess_soc_pct)), 2) if result.bess_soc is not None else 0.0,
        "unmet_load_kwh": round(unmet_load_kwh, 3),
        "unmet_hours": unmet_hours,
        "engine_version": result.engine_version,
        "config_hash": short_hash,
        "weather_source": f"{wm.provider} ({wm.dataset})",
    }

    pv_ac_kwh = float(np.sum(ts.pv_output_kw) * h)
    bio_kwh = float(np.sum(ts.biomass_kw) * h)
    diesel_kwh = float(np.sum(ts.diesel_kw) * h)
    bess_dis_kwh = float(np.sum(ts.bess_discharge_kw) * h)
    grid_imp_kwh = float(np.sum(ts.grid_import_kw) * h)
    total_in_kwh = pv_ac_kwh + bio_kwh + diesel_kwh + bess_dis_kwh + grid_imp_kwh

    load_served_kwh = float(np.sum(ts.load_served_kw) * h)
    bess_chg_kwh = float(np.sum(ts.bess_charge_kw) * h)
    sys_losses_kwh = float(np.sum(ts.system_losses_kw) * h)
    total_out_kwh = load_served_kwh + bess_chg_kwh + grid_export_kwh + sys_losses_kwh

    bus_balance = {
        "inputs": {
            "pv_ac_kwh": round(pv_ac_kwh, 3),
            "biomass_kwh": round(bio_kwh, 3),
            "diesel_kwh": round(diesel_kwh, 3),
            "bess_discharge_kwh": round(bess_dis_kwh, 3),
            "grid_import_kwh": round(grid_imp_kwh, 3),
            "total_in_kwh": round(total_in_kwh, 3),
        },
        "outputs": {
            "load_served_kwh": round(load_served_kwh, 3),
            "bess_charge_kwh": round(bess_chg_kwh, 3),
            "grid_export_kwh": round(grid_export_kwh, 3),
            "system_losses_kwh": round(sys_losses_kwh, 3),
            "total_out_kwh": round(total_out_kwh, 3),
        },
        "balance_diff_kwh": round(total_in_kwh - total_out_kwh, 4),
    }

    pv_potential_kwh = float(np.sum(ts.pv_potential_kw) * h)
    pv_curtailed_kwh = float(np.sum(ts.pv_curtailed_kw) * h)
    pv_utilization_pct = (pv_ac_kwh / pv_potential_kwh * 100.0) if pv_potential_kwh > 0.0 else 0.0

    bess_rt_loss_kwh = 0.0
    bess_rt_eff_pct = 0.0
    bess_efc = 0.0
    if result.bess_summary is not None and result.config.bess is not None:
        init_stored = result.config.bess.initial_soc_fraction * result.config.bess.nominal_capacity_kwh
        final_stored = (
            result.bess_summary.final_soc_fraction * result.bess_summary.final_effective_capacity_kwh
        )
        delta_stored = final_stored - init_stored
        bess_rt_loss_kwh = max(bess_chg_kwh - bess_dis_kwh - delta_stored, 0.0)
        bess_rt_eff_pct = (
            min(max((bess_chg_kwh - bess_rt_loss_kwh) / bess_chg_kwh * 100.0, 0.0), 100.0)
            if bess_chg_kwh > 1e-6
            else 0.0
        )
        bess_efc = result.bess_summary.equivalent_full_cycles

    wbp_mask = ts.is_wbp
    lwbp_mask = ~wbp_mask
    wbp_load_kwh = float(np.sum(ts.load_demand_kw[wbp_mask]) * h)
    wbp_re_served_kwh = float(np.sum(ts.re_served_kw[wbp_mask]) * h)
    wbp_re_share_pct = (wbp_re_served_kwh / wbp_load_kwh * 100.0) if wbp_load_kwh > 0.0 else 0.0
    wbp_grid_import_kwh = float(np.sum(ts.grid_import_kw[wbp_mask]) * h)

    lwbp_load_kwh = float(np.sum(ts.load_demand_kw[lwbp_mask]) * h)
    lwbp_re_served_kwh = float(np.sum(ts.re_served_kw[lwbp_mask]) * h)
    lwbp_re_share_pct = (lwbp_re_served_kwh / lwbp_load_kwh * 100.0) if lwbp_load_kwh > 0.0 else 0.0
    lwbp_grid_import_kwh = float(np.sum(ts.grid_import_kw[lwbp_mask]) * h)

    load_demand_kwh = float(np.sum(ts.load_demand_kw) * h)
    unmet_pct = (unmet_load_kwh / load_demand_kwh * 100.0) if load_demand_kwh > 0.0 else 0.0

    primary_audit = {
        "pv_potential_kwh": round(pv_potential_kwh, 3),
        "pv_output_kwh": round(pv_ac_kwh, 3),
        "pv_curtailed_kwh": round(pv_curtailed_kwh, 3),
        "pv_utilization_pct": round(pv_utilization_pct, 2),
        "renewable_fraction_pct": round(result.summary.renewable_fraction * 100.0, 2),
        "bess_charge_kwh": round(bess_chg_kwh, 3),
        "bess_discharge_kwh": round(bess_dis_kwh, 3),
        "bess_roundtrip_loss_kwh": round(bess_rt_loss_kwh, 3),
        "bess_roundtrip_efficiency_pct": round(bess_rt_eff_pct, 2),
        "bess_equivalent_cycles": round(bess_efc, 2),
        "wbp_load_kwh": round(wbp_load_kwh, 3),
        "wbp_re_served_kwh": round(wbp_re_served_kwh, 3),
        "wbp_re_share_pct": round(wbp_re_share_pct, 2),
        "wbp_grid_import_kwh": round(wbp_grid_import_kwh, 3),
        "lwbp_load_kwh": round(lwbp_load_kwh, 3),
        "lwbp_re_served_kwh": round(lwbp_re_served_kwh, 3),
        "lwbp_re_share_pct": round(lwbp_re_share_pct, 2),
        "lwbp_grid_import_kwh": round(lwbp_grid_import_kwh, 3),
        "load_demand_kwh": round(load_demand_kwh, 3),
        "load_served_kwh": round(load_served_kwh, 3),
        "unmet_load_kwh": round(unmet_load_kwh, 3),
        "unmet_pct": round(unmet_pct, 2),
    }

    lifetime_totals: dict[str, Any] | None = None
    if lifetime_result is not None and (
        lifetime_result.lifetime_config.project_lifetime_years > 1
        or (finance_cfg is not None and getattr(finance_cfg, "enable_multi_year_degradation", False))
    ):
        yr1_ratio = (
            (lifetime_result.total_served_load_kwh / load_served_kwh)
            if load_served_kwh > 1e-6
            else float(lifetime_result.lifetime_config.project_lifetime_years)
        )
        total_bess_chg_life = sum(y.bess_charge_kwh for y in lifetime_result.yearly)
        total_bess_dis_life = sum(y.bess_discharge_kwh for y in lifetime_result.yearly)
        lifetime_totals = {
            "project_lifetime_years": lifetime_result.lifetime_config.project_lifetime_years,
            "total_load_kwh": round(lifetime_result.total_load_kwh, 3),
            "total_pv_generation_kwh": round(lifetime_result.total_pv_generation_kwh, 3),
            "total_biomass_generation_kwh": round(lifetime_result.total_biomass_generation_kwh, 3),
            "total_diesel_generation_kwh": round(lifetime_result.total_diesel_generation_kwh, 3),
            "total_bess_charge_kwh": round(total_bess_chg_life, 3),
            "total_bess_discharge_kwh": round(total_bess_dis_life, 3),
            "total_grid_import_kwh": round(lifetime_result.total_grid_import_kwh, 3),
            "total_grid_export_kwh": round(lifetime_result.total_grid_export_kwh, 3),
            "total_served_load_kwh": round(lifetime_result.total_served_load_kwh, 3),
            "total_curtailment_kwh": round(lifetime_result.total_curtailment_kwh, 3),
            "total_unmet_load_kwh": round(lifetime_result.total_unmet_load_kwh, 3),
            "total_system_losses_kwh": round(sys_losses_kwh * yr1_ratio, 3),
        }

    # Sankey pre-computed
    denom = max(total_in_kwh, 1e-9)
    nodes = [
        {"id": "pv_potential", "label_key": "pv_potential", "group": "primary", "total_kwh": round(pv_potential_kwh, 3)},
        {"id": "biomass", "label_key": "biomass", "group": "source", "total_kwh": round(bio_kwh, 3)},
        {"id": "diesel", "label_key": "diesel", "group": "source", "total_kwh": round(diesel_kwh, 3)},
        {"id": "bess_discharge", "label_key": "bess_discharge", "group": "storage_in", "total_kwh": round(bess_dis_kwh, 3)},
        {"id": "grid_import", "label_key": "grid_import", "group": "source", "total_kwh": round(grid_imp_kwh, 3)},
        {"id": "ac_bus", "label_key": "ac_bus", "group": "bus", "total_kwh": round(total_in_kwh, 3)},
        {"id": "load_served", "label_key": "load_served", "group": "sink", "total_kwh": round(load_served_kwh, 3)},
        {"id": "bess_charge", "label_key": "bess_charge", "group": "storage_out", "total_kwh": round(bess_chg_kwh, 3)},
        {"id": "grid_export", "label_key": "grid_export", "group": "sink", "total_kwh": round(grid_export_kwh, 3)},
        {"id": "pv_curtailed", "label_key": "pv_curtailed", "group": "loss", "total_kwh": round(pv_curtailed_kwh, 3)},
        {"id": "system_losses", "label_key": "system_losses", "group": "loss", "total_kwh": round(sys_losses_kwh, 3)},
    ]
    raw_links = [
        ("pv_potential", "ac_bus", pv_ac_kwh, pv_potential_kwh),
        ("pv_potential", "pv_curtailed", pv_curtailed_kwh, pv_potential_kwh),
        ("biomass", "ac_bus", bio_kwh, denom),
        ("diesel", "ac_bus", diesel_kwh, denom),
        ("bess_discharge", "ac_bus", bess_dis_kwh, denom),
        ("grid_import", "ac_bus", grid_imp_kwh, denom),
        ("ac_bus", "load_served", load_served_kwh, denom),
        ("ac_bus", "bess_charge", bess_chg_kwh, denom),
        ("ac_bus", "grid_export", grid_export_kwh, denom),
        ("ac_bus", "system_losses", sys_losses_kwh, denom),
    ]
    links = [
        {
            "source": src,
            "target": tgt,
            "value_kwh": round(val, 3),
            "share_pct": round((val / ref * 100.0) if ref > 0.0 else 0.0, 2),
        }
        for src, tgt, val, ref in raw_links
        if val > 1e-6
    ]
    active_node_ids = {l["source"] for l in links} | {l["target"] for l in links}
    nodes = [nd for nd in nodes if nd["id"] in active_node_ids]

    # Matriks 12 Bulan
    monthly_matrix: list[dict[str, Any]] = []
    for m in range(1, 13):
        mask = ts.months == m
        m_pv = float(np.sum(ts.pv_output_kw[mask]) * h)
        m_bio = float(np.sum(ts.biomass_kw[mask]) * h)
        m_dsl = float(np.sum(ts.diesel_kw[mask]) * h)
        m_dis = float(np.sum(ts.bess_discharge_kw[mask]) * h)
        m_imp = float(np.sum(ts.grid_import_kw[mask]) * h)
        m_in = m_pv + m_bio + m_dsl + m_dis + m_imp

        m_served = float(np.sum(ts.load_served_kw[mask]) * h)
        m_chg = float(np.sum(ts.bess_charge_kw[mask]) * h)
        m_exp = float(np.sum(ts.grid_export_kw[mask]) * h)
        m_loss = float(np.sum(ts.system_losses_kw[mask]) * h)
        m_out = m_served + m_chg + m_exp + m_loss

        m_curt = float(np.sum(ts.pv_curtailed_kw[mask]) * h)
        m_unmet = float(np.sum(ts.unmet_load_kw[mask]) * h)

        m_wbp_mask = mask & ts.is_wbp
        m_wbp_load = float(np.sum(ts.load_demand_kw[m_wbp_mask]) * h)
        m_wbp_re = float(np.sum(ts.re_served_kw[m_wbp_mask]) * h)
        m_wbp_re_pct = (m_wbp_re / m_wbp_load * 100.0) if m_wbp_load > 0.0 else 0.0

        monthly_matrix.append(
            {
                "month": m,
                "pv_ac_kwh": round(m_pv, 3),
                "biomass_kwh": round(m_bio, 3),
                "diesel_kwh": round(m_dsl, 3),
                "bess_discharge_kwh": round(m_dis, 3),
                "grid_import_kwh": round(m_imp, 3),
                "total_in_kwh": round(m_in, 3),
                "load_served_kwh": round(m_served, 3),
                "bess_charge_kwh": round(m_chg, 3),
                "grid_export_kwh": round(m_exp, 3),
                "system_losses_kwh": round(m_loss, 3),
                "total_out_kwh": round(m_out, 3),
                "pv_curtailed_kwh": round(m_curt, 3),
                "unmet_load_kwh": round(m_unmet, 3),
                "wbp_re_share_pct": round(m_wbp_re_pct, 2),
                "balance_diff_kwh": round(m_in - m_out, 4),
            }
        )

    critical_moments = _build_critical_moments(result, ts)

    return {
        "integrity": integrity,
        "bus_balance": bus_balance,
        "primary_audit": primary_audit,
        "lifetime_totals": lifetime_totals,
        "sankey": {"nodes": nodes, "links": links},
        "monthly_matrix": monthly_matrix,
        "critical_moments": critical_moments,
    }


def build_hourly_audit_inspector(
    result: SimulationResult,
    *,
    finance_cfg: Any = None,
    day_of_year: int | None = None,
    month: int | None = None,
    filter_mode: str = "all",
    offset: int = 0,
    limit: int = 100,
) -> dict[str, Any]:
    """Menyediakan profil 24 jam untuk hari terpilih dan slice terfilter dari 8.760 jam."""
    ts = extract_audit_time_series(result, finance_cfg=finance_cfg)
    steps_per_day = max(int(round(24.0 / ts.step_hours)), 1)

    selected_day = 1 if day_of_year is None else max(1, min(365, int(day_of_year)))
    start_idx = (selected_day - 1) * steps_per_day
    end_idx = min(start_idx + steps_per_day, ts.steps_count)
    day_profile_24h = [_hourly_row_dict(ts, idx) for idx in range(start_idx, end_idx)]

    mask = np.ones(ts.steps_count, dtype=bool)
    if month is not None:
        mask &= ts.months == int(month)

    if filter_mode == "wbp":
        mask &= ts.is_wbp
    elif filter_mode == "curtailment":
        mask &= ts.pv_curtailed_kw > 1e-6
    elif filter_mode == "diesel_active":
        mask &= ts.diesel_kw > 1e-6
    elif filter_mode == "unmet":
        mask &= ts.unmet_load_kw > 1e-6

    matching_indices = np.where(mask)[0]
    total_matching = int(len(matching_indices))
    safe_offset = max(0, int(offset))
    safe_limit = max(1, min(500, int(limit)))
    sliced_indices = matching_indices[safe_offset : safe_offset + safe_limit]
    rows = [_hourly_row_dict(ts, int(idx)) for idx in sliced_indices]

    return {
        "selected_day_of_year": selected_day,
        "day_profile_24h": day_profile_24h,
        "rows": rows,
        "total_matching_hours": total_matching,
    }


def _style_banner(ws: Any, row_idx: int, title: str, col_span: int) -> None:
    ws.cell(row=row_idx, column=1, value=title)
    if col_span > 1:
        ws.merge_cells(start_row=row_idx, start_column=1, end_row=row_idx, end_column=col_span)
    for col in range(1, col_span + 1):
        cell = ws.cell(row=row_idx, column=col)
        cell.fill = _TITLE_FILL
        cell.font = _TITLE_FONT
        cell.alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[row_idx].height = 24


def _style_headers(ws: Any, row_idx: int, headers: list[str]) -> None:
    for col_idx, text in enumerate(headers, start=1):
        cell = ws.cell(row=row_idx, column=col_idx, value=text)
        cell.fill = _HEADER_FILL
        cell.font = _HEADER_FONT
        cell.border = _BORDER
        cell.alignment = Alignment(vertical="center", horizontal="left" if col_idx == 1 else "right")
    ws.row_dimensions[row_idx].height = 20


def _autofit(ws: Any, min_w: int = 12, max_w: int = 42) -> None:
    for col_cells in ws.columns:
        col_idx = col_cells[0].column
        max_len = max((len(str(c.value or "")) for c in col_cells if c.row > 1), default=0)
        ws.column_dimensions[get_column_letter(col_idx)].width = max(min_w, min(max_len + 4, max_w))


def build_audit_pack_xlsx_bytes(
    result: SimulationResult,
    lifetime_result: LifetimeSimulationResult | None = None,
    finance_cfg: Any = None,
) -> bytes:
    """Menghasilkan Audit Pack Excel (.xlsx) 5 sheet dengan rumus Excel hidup non-array."""
    ts = extract_audit_time_series(result, finance_cfg=finance_cfg)
    audit = build_energy_audit(result, lifetime_result=lifetime_result, finance_cfg=finance_cfg)
    integrity = audit["integrity"]

    wb = Workbook()

    # 1. Audit_Cover
    ws_cov = wb.active
    ws_cov.title = "Audit_Cover"
    _style_banner(ws_cov, 1, f"Audit Pack Neraca Energi: {result.config.project_name}", 3)
    _style_headers(ws_cov, 3, ["Parameter", "Nilai", "Keterangan"])

    pv_kwp = float(
        getattr(
            result.config.pv,
            "effective_dc_capacity_kwp",
            getattr(result.config.pv, "capacity_kwp", 0.0),
        )
    )
    bess_kwh = result.config.bess.nominal_capacity_kwh if result.config.bess is not None else 0.0
    bio_kw = result.config.biomass.rated_capacity_kw if result.config.biomass is not None else 0.0
    dsl_kw = result.config.diesel.rated_capacity_kw if result.config.diesel is not None else 0.0

    cover_rows: list[tuple[str, Any, str]] = [
        ("Nama Proyek", result.config.project_name, ""),
        ("Kapasitas PV", pv_kwp, "kWp"),
        ("Kapasitas BESS", bess_kwh, "kWh"),
        ("Kapasitas Biomassa", bio_kw, "kW"),
        ("Kapasitas Diesel", dsl_kw, "kW"),
        ("Kebijakan Ekspor", "Zero-Export" if integrity["zero_export_policy"] else "Standard", ""),
        ("Sumber Cuaca", integrity["weather_source"], ""),
        ("Versi Engine", integrity["engine_version"], ""),
        ("Config Hash", integrity["config_hash"], "SHA-256 (12 char)"),
        (
            "Status Verifikasi Kekekalan Energi",
            '=IF(AND(MAX(TimeSeries_8760!S2:S8761)<0.01,MIN(TimeSeries_8760!S2:S8761)>-0.01),"PASS","CHECK")',
            "Toleransi |Balance_Check_kW| < 0.01 kW untuk 8.760 jam",
        ),
        ("Galat Maksimum Per Jam (kW)", "=MAX(ABS(MIN(TimeSeries_8760!S2:S8761)),MAX(TimeSeries_8760!S2:S8761))", "kW"),
        ("Selisih Neraca Tahunan (kWh)", "=SUM(TimeSeries_8760!S2:S8761)", "kWh"),
    ]
    for offset_r, (k, v, note) in enumerate(cover_rows, start=4):
        ws_cov.cell(row=offset_r, column=1, value=k).font = _BODY_FONT
        c_val = ws_cov.cell(row=offset_r, column=2, value=v)
        c_val.font = _TOTAL_FONT if k.startswith("Status") else _BODY_FONT
        if k.startswith("Status"):
            c_val.fill = _PASS_FILL
        ws_cov.cell(row=offset_r, column=3, value=note).font = _BODY_FONT
        for col_i in (1, 2, 3):
            ws_cov.cell(row=offset_r, column=col_i).border = _BORDER
    _autofit(ws_cov)

    # 2. Neraca_Tahunan
    ws_ann = wb.create_sheet("Neraca_Tahunan")
    _style_banner(ws_ann, 1, "Neraca Bus Tahunan, Neraca Primer, dan Zona Tarif PLN", 3)
    _style_headers(ws_ann, 3, ["Komponen Energi", "Nilai Tahunan (kWh)", "Kategori"])
    annual_formula_rows = [
        ("PV Output AC (Bus In)", "=SUM(TimeSeries_8760!F2:F8761)", "Bus In"),
        ("Biomassa (Bus In)", "=SUM(TimeSeries_8760!G2:G8761)", "Bus In"),
        ("Diesel (Bus In)", "=SUM(TimeSeries_8760!H2:H8761)", "Bus In"),
        ("BESS Discharge (Bus In)", "=SUM(TimeSeries_8760!I2:I8761)", "Bus In"),
        ("Grid Import (Bus In)", "=SUM(TimeSeries_8760!J2:J8761)", "Bus In"),
        ("Total Energy In", "=SUM(B4:B8)", "Total In"),
        ("Load Served (Bus Out)", "=SUM(TimeSeries_8760!L2:L8761)", "Bus Out"),
        ("BESS Charge (Bus Out)", "=SUM(TimeSeries_8760!M2:M8761)", "Bus Out"),
        ("Grid Export (Bus Out)", "=SUM(TimeSeries_8760!N2:N8761)", "Bus Out"),
        ("System Losses (Bus Out)", "=SUM(TimeSeries_8760!P2:P8761)", "Bus Out"),
        ("Total Energy Out", "=SUM(B10:B13)", "Total Out"),
        ("Selisih Neraca (In - Out)", "=B9-B14", "Closure Check"),
        ("PV Potential (Primer)", "=SUM(TimeSeries_8760!E2:E8761)", "Primer"),
        ("PV Curtailed (Primer)", "=SUM(TimeSeries_8760!O2:O8761)", "Primer"),
        ("Load Demand (Primer)", "=SUM(TimeSeries_8760!K2:K8761)", "Primer"),
        ("Unmet Load (Primer)", "=SUM(TimeSeries_8760!Q2:Q8761)", "Primer"),
        ("Beban WBP (18:00-22:00)", '=SUMIF(TimeSeries_8760!$D$2:$D$8761,"WBP",TimeSeries_8760!K2:K8761)', "Zona PLN"),
        ("Impor Grid WBP", '=SUMIF(TimeSeries_8760!$D$2:$D$8761,"WBP",TimeSeries_8760!J2:J8761)', "Zona PLN"),
        ("Beban LWBP (22:00-18:00)", '=SUMIF(TimeSeries_8760!$D$2:$D$8761,"LWBP",TimeSeries_8760!K2:K8761)', "Zona PLN"),
        ("Impor Grid LWBP", '=SUMIF(TimeSeries_8760!$D$2:$D$8761,"LWBP",TimeSeries_8760!J2:J8761)', "Zona PLN"),
    ]
    for r_idx, (lbl, formula, cat) in enumerate(annual_formula_rows, start=4):
        is_tot = cat in ("Total In", "Total Out", "Closure Check")
        ws_ann.cell(row=r_idx, column=1, value=lbl).font = _TOTAL_FONT if is_tot else _BODY_FONT
        c_num = ws_ann.cell(row=r_idx, column=2, value=formula)
        c_num.font = _TOTAL_FONT if is_tot else _BODY_FONT
        c_num.number_format = "#,##0.00"
        c_num.alignment = Alignment(vertical="center", horizontal="right")
        ws_ann.cell(row=r_idx, column=3, value=cat).font = _TOTAL_FONT if is_tot else _BODY_FONT
        for col_i in (1, 2, 3):
            cell = ws_ann.cell(row=r_idx, column=col_i)
            cell.border = _BORDER
            if is_tot:
                cell.fill = _TOTAL_FILL
    _autofit(ws_ann)

    # 3. Neraca_Bulanan
    ws_mon = wb.create_sheet("Neraca_Bulanan")
    _style_banner(ws_mon, 1, "Matriks Neraca Energi 12 Bulan (Rumus SUMIFS Live)", 13)
    mon_headers = [
        "Bulan",
        "PV_Output_kWh",
        "Biomass_kWh",
        "Diesel_kWh",
        "BESS_Discharge_kWh",
        "Grid_Import_kWh",
        "Total_In_kWh",
        "Load_Served_kWh",
        "BESS_Charge_kWh",
        "Grid_Export_kWh",
        "System_Losses_kWh",
        "PV_Curtailed_kWh",
        "Unmet_Load_kWh",
    ]
    _style_headers(ws_mon, 3, mon_headers)
    # Mapping kolom di TimeSeries_8760 untuk SUMIFS
    ts_col_map = {
        2: "F",
        3: "G",
        4: "H",
        5: "I",
        6: "J",
        8: "L",
        9: "M",
        10: "N",
        11: "P",
        12: "O",
        13: "Q",
    }
    for m in range(1, 13):
        r_idx = 3 + m
        ws_mon.cell(row=r_idx, column=1, value=m).font = _BODY_FONT
        ws_mon.cell(row=r_idx, column=1).border = _BORDER
        for c_idx in range(2, 14):
            if c_idx == 7:
                val = f"=SUM(B{r_idx}:F{r_idx})"
            else:
                col_let = ts_col_map[c_idx]
                val = f"=SUMIFS(TimeSeries_8760!{col_let}$2:{col_let}$8761,TimeSeries_8760!$C$2:$C$8761,A{r_idx})"
            c_cell = ws_mon.cell(row=r_idx, column=c_idx, value=val)
            c_cell.font = _BODY_FONT
            c_cell.border = _BORDER
            c_cell.number_format = "#,##0.00"
            c_cell.alignment = Alignment(vertical="center", horizontal="right")

    tot_r = 16
    ws_mon.cell(row=tot_r, column=1, value="Total").font = _TOTAL_FONT
    ws_mon.cell(row=tot_r, column=1).fill = _TOTAL_FILL
    ws_mon.cell(row=tot_r, column=1).border = _BORDER
    for c_idx in range(2, 14):
        col_let = get_column_letter(c_idx)
        c_cell = ws_mon.cell(row=tot_r, column=c_idx, value=f"=SUM({col_let}4:{col_let}15)")
        c_cell.font = _TOTAL_FONT
        c_cell.fill = _TOTAL_FILL
        c_cell.border = _BORDER
        c_cell.number_format = "#,##0.00"
        c_cell.alignment = Alignment(vertical="center", horizontal="right")
    _autofit(ws_mon)

    # 4. Proyeksi_25_Tahun
    ws_proj = wb.create_sheet("Proyeksi_25_Tahun")
    _style_banner(ws_proj, 1, "Proyeksi Energi Multi-Tahun", 9)
    proj_headers = [
        "Tahun",
        "Faktor_PV_pct",
        "SOH_BESS_pct",
        "PV_kWh",
        "Biomass_kWh",
        "Diesel_kWh",
        "Grid_Import_kWh",
        "Curtailment_kWh",
        "Unmet_Load_kWh",
    ]
    _style_headers(ws_proj, 3, proj_headers)
    if lifetime_result is not None and lifetime_result.yearly:
        for idx, yt in enumerate(lifetime_result.yearly, start=4):
            vals = [
                yt.year,
                round(yt.pv_degradation_factor * 100.0, 2),
                round(yt.bess_soh_pct, 2),
                round(yt.pv_generation_kwh, 3),
                round(yt.biomass_generation_kwh, 3),
                round(yt.diesel_generation_kwh, 3),
                round(yt.grid_import_kwh, 3),
                round(yt.curtailment_kwh, 3),
                round(yt.unmet_load_kwh, 3),
            ]
            for c_idx, v in enumerate(vals, start=1):
                cell = ws_proj.cell(row=idx, column=c_idx, value=v)
                cell.font = _BODY_FONT
                cell.border = _BORDER
                if c_idx > 1:
                    cell.number_format = "#,##0.00"
                    cell.alignment = Alignment(vertical="center", horizontal="right")
    else:
        ws_proj.cell(row=4, column=1, value=1).font = _BODY_FONT
        ws_proj.cell(row=4, column=2, value=100.0).font = _BODY_FONT
        ws_proj.cell(row=4, column=3, value=100.0).font = _BODY_FONT
        ws_proj.cell(row=4, column=4, value="=Neraca_Tahunan!B4").font = _BODY_FONT
        ws_proj.cell(row=4, column=5, value="=Neraca_Tahunan!B5").font = _BODY_FONT
        ws_proj.cell(row=4, column=6, value="=Neraca_Tahunan!B6").font = _BODY_FONT
        ws_proj.cell(row=4, column=7, value="=Neraca_Tahunan!B8").font = _BODY_FONT
        ws_proj.cell(row=4, column=8, value="=Neraca_Tahunan!B17").font = _BODY_FONT
        ws_proj.cell(row=4, column=9, value="=Neraca_Tahunan!B19").font = _BODY_FONT
    _autofit(ws_proj)

    # 5. TimeSeries_8760
    ws_ts = wb.create_sheet("TimeSeries_8760")
    ws_ts.append(_TS_HEADERS)
    for col_idx in range(1, len(_TS_HEADERS) + 1):
        cell = ws_ts.cell(row=1, column=col_idx)
        cell.font = _HEADER_FONT
        cell.fill = _HEADER_FILL
        cell.border = _BORDER

    for t in range(ts.steps_count):
        excel_row = t + 2
        ws_ts.append(
            [
                t,
                ts.timestamps[t],
                int(ts.months[t]),
                ts.tariff_periods[t],
                round(float(ts.pv_potential_kw[t]), 3),
                round(float(ts.pv_output_kw[t]), 3),
                round(float(ts.biomass_kw[t]), 3),
                round(float(ts.diesel_kw[t]), 3),
                round(float(ts.bess_discharge_kw[t]), 3),
                round(float(ts.grid_import_kw[t]), 3),
                round(float(ts.load_demand_kw[t]), 3),
                round(float(ts.load_served_kw[t]), 3),
                round(float(ts.bess_charge_kw[t]), 3),
                round(float(ts.grid_export_kw[t]), 3),
                round(float(ts.pv_curtailed_kw[t]), 3),
                round(float(ts.system_losses_kw[t]), 3),
                round(float(ts.unmet_load_kw[t]), 3),
                round(float(ts.bess_soc_pct[t]), 2),
                f"=(F{excel_row}+G{excel_row}+H{excel_row}+I{excel_row}+J{excel_row})-(L{excel_row}+M{excel_row}+N{excel_row}+P{excel_row})",
                ts.ems_reasons[t],
            ]
        )

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_audit_pack_csv_bytes(
    result: SimulationResult,
    finance_cfg: Any = None,
) -> bytes:
    """Menghasilkan data mentah 8.760 jam UTF-8 CSV dengan kolom dan satuan baku."""
    ts = extract_audit_time_series(result, finance_cfg=finance_cfg)
    sio = StringIO()
    writer = csv.writer(sio)
    writer.writerow(_TS_HEADERS)
    for t in range(ts.steps_count):
        writer.writerow(
            [
                t,
                ts.timestamps[t],
                int(ts.months[t]),
                ts.tariff_periods[t],
                round(float(ts.pv_potential_kw[t]), 3),
                round(float(ts.pv_output_kw[t]), 3),
                round(float(ts.biomass_kw[t]), 3),
                round(float(ts.diesel_kw[t]), 3),
                round(float(ts.bess_discharge_kw[t]), 3),
                round(float(ts.grid_import_kw[t]), 3),
                round(float(ts.load_demand_kw[t]), 3),
                round(float(ts.load_served_kw[t]), 3),
                round(float(ts.bess_charge_kw[t]), 3),
                round(float(ts.grid_export_kw[t]), 3),
                round(float(ts.pv_curtailed_kw[t]), 3),
                round(float(ts.system_losses_kw[t]), 3),
                round(float(ts.unmet_load_kw[t]), 3),
                round(float(ts.bess_soc_pct[t]), 2),
                round(float(ts.balance_check_kw[t]), 6),
                ts.ems_reasons[t],
            ]
        )
    return sio.getvalue().encode("utf-8")
