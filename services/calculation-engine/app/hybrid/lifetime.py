"""Orkestrator simulasi umur proyek multi-tahun dengan degradasi dan penggantian komponen."""

from collections.abc import Callable
from dataclasses import asdict, dataclass, replace
import math
from typing import Any, Literal

import numpy as np

from app.errors import EngineError
from app.hybrid.biomass import fixed_overhaul_hours_for_year, is_fixed_overhaul_year
from app.hybrid.components import LifecycleEvent, PVWattsConfig
from app.hybrid.load import LoadProfile
from app.hybrid.pv_detailed import PVDetailedConfig
from app.hybrid.simulator import SimulationConfig, SimulationResult, run_simulation
from app.hybrid.weather import WeatherDataset

MultiYearMode = Literal["full_hourly", "scaled_year_1"]
DEFAULT_PVWATTS_DEGRADATION_FRACTION = 0.005  # [REAL DATA] 0.5% per tahun sesuai docs/assumptions.md


@dataclass(frozen=True)
class LifetimeConfig:
    """Konfigurasi simulasi umur proyek multi-tahun."""

    project_lifetime_years: int = 25
    multi_year_mode: MultiYearMode = "full_hourly"
    pv_annual_degradation_fraction: float | None = None
    inverter_replacement_year: int | None = None
    inverter_replacement_cost: float = 0.0
    scaled_bess_replacement_interval_years: int | None = None
    scaled_biomass_overhaul_interval_years: int | None = None
    scaled_diesel_overhaul_interval_years: int | None = None


def validate_lifetime_config(config: LifetimeConfig) -> None:
    """Memvalidasi parameter konfigurasi simulasi multi-tahun."""
    if isinstance(config.project_lifetime_years, bool) or not isinstance(config.project_lifetime_years, int):
        raise EngineError("invalid_lifetime_config", "project_lifetime_years harus berupa bilangan bulat.")
    if not (1 <= config.project_lifetime_years <= 40):
        raise EngineError("invalid_lifetime_config", "project_lifetime_years harus berada di antara 1 dan 40 tahun.")
    if config.multi_year_mode not in ("full_hourly", "scaled_year_1"):
        raise EngineError(
            "invalid_lifetime_config",
            f"multi_year_mode tidak dikenal: {config.multi_year_mode}.",
        )
    if config.pv_annual_degradation_fraction is not None:
        deg = config.pv_annual_degradation_fraction
        if not math.isfinite(deg) or not (0.0 <= deg < 1.0):
            raise EngineError(
                "invalid_lifetime_config",
                "pv_annual_degradation_fraction harus berada di antara 0 dan kurang dari 1.",
            )
    if config.inverter_replacement_year is not None:
        yr = config.inverter_replacement_year
        if isinstance(yr, bool) or not isinstance(yr, int) or not (1 <= yr <= config.project_lifetime_years):
            raise EngineError(
                "invalid_lifetime_config",
                "inverter_replacement_year harus berada di rentang 1..project_lifetime_years.",
            )
    if not math.isfinite(config.inverter_replacement_cost) or config.inverter_replacement_cost < 0.0:
        raise EngineError("invalid_lifetime_config", "inverter_replacement_cost tidak boleh negatif.")
    for name, iv in (
        ("scaled_bess_replacement_interval_years", config.scaled_bess_replacement_interval_years),
        ("scaled_biomass_overhaul_interval_years", config.scaled_biomass_overhaul_interval_years),
        ("scaled_diesel_overhaul_interval_years", config.scaled_diesel_overhaul_interval_years),
    ):
        if iv is not None and (isinstance(iv, bool) or not isinstance(iv, int) or iv <= 0):
            raise EngineError("invalid_lifetime_config", f"{name} harus berupa bilangan bulat positif.")


@dataclass(frozen=True)
class YearlyTechnicalResult:
    """Ringkasan hasil teknis dan kejadian umur proyek untuk satu tahun simulasi."""

    year: int
    pv_degradation_factor: float
    total_load_kwh: float
    pv_generation_kwh: float
    biomass_generation_kwh: float
    served_load_kwh: float
    unmet_load_kwh: float
    curtailment_kwh: float
    grid_import_kwh: float
    grid_export_kwh: float
    renewable_fraction: float
    max_balance_error_kw: float
    bess_charge_kwh: float = 0.0
    bess_discharge_kwh: float = 0.0
    bess_yearly_efc: float = 0.0
    bess_final_effective_capacity_kwh: float = 0.0
    bess_replacement_count: int = 0
    biomass_operating_hours: float = 0.0
    biomass_fuel_tons: float = 0.0
    biomass_fuel_cost: float = 0.0
    biomass_logistics_cost: float = 0.0
    biomass_variable_om_cost: float = 0.0
    biomass_fixed_om_cost: float = 0.0
    biomass_startup_cost: float = 0.0
    biomass_co2e_kg: float = 0.0
    biomass_overhaul_count: int = 0
    biomass_thermal_output_kwh_th: float = 0.0
    lifecycle_events: tuple[LifecycleEvent, ...] = ()
    diesel_generation_kwh: float = 0.0
    diesel_operating_hours: float = 0.0
    diesel_fuel_liters: float = 0.0
    diesel_fuel_cost: float = 0.0
    diesel_variable_om_cost: float = 0.0
    diesel_fixed_om_cost: float = 0.0
    diesel_startup_cost: float = 0.0
    diesel_co2e_kg: float = 0.0
    diesel_overhaul_count: int = 0
    bess_soh_pct: float = 100.0
    scheduled_outage_hours: float = 0.0
    overhaul_downtime_hours: float = 0.0
    unplanned_outage_hours: float = 0.0
    biomass_gross_generation_kwh: float = 0.0
    effective_heat_rate_kj_per_kwh: float = 0.0
    effective_lhv_mj_per_kg: float = 0.0


@dataclass(frozen=True)
class LifetimeSimulationResult:
    """Keluaran lengkap simulasi umur proyek multi-tahun."""

    lifetime_config: LifetimeConfig
    year_1_result: SimulationResult
    yearly: tuple[YearlyTechnicalResult, ...]
    all_lifecycle_events: tuple[LifecycleEvent, ...]
    total_load_kwh: float
    total_pv_generation_kwh: float
    total_biomass_generation_kwh: float
    total_served_load_kwh: float
    total_unmet_load_kwh: float
    total_curtailment_kwh: float
    total_grid_import_kwh: float
    total_grid_export_kwh: float
    total_bess_replacements: int
    total_biomass_overhauls: int
    max_balance_error_kw: float
    total_diesel_generation_kwh: float = 0.0
    total_diesel_overhauls: int = 0

    def to_summary_dict(self) -> dict[str, Any]:
        """Mengembalikan ringkasan umur proyek siap serialisasi JSON."""
        return {
            "project_lifetime_years": self.lifetime_config.project_lifetime_years,
            "multi_year_mode": self.lifetime_config.multi_year_mode,
            "total_load_kwh": self.total_load_kwh,
            "total_pv_generation_kwh": self.total_pv_generation_kwh,
            "total_biomass_generation_kwh": self.total_biomass_generation_kwh,
            "total_diesel_generation_kwh": self.total_diesel_generation_kwh,
            "total_served_load_kwh": self.total_served_load_kwh,
            "total_unmet_load_kwh": self.total_unmet_load_kwh,
            "total_curtailment_kwh": self.total_curtailment_kwh,
            "total_grid_import_kwh": self.total_grid_import_kwh,
            "total_grid_export_kwh": self.total_grid_export_kwh,
            "total_bess_replacements": self.total_bess_replacements,
            "total_biomass_overhauls": self.total_biomass_overhauls,
            "total_diesel_overhauls": self.total_diesel_overhauls,
            "max_balance_error_kw": self.max_balance_error_kw,
            "lifecycle_events": [asdict(ev) for ev in self.all_lifecycle_events],
            "yearly": [
                {
                    "year": r.year,
                    "pv_degradation_factor": r.pv_degradation_factor,
                    "total_load_kwh": r.total_load_kwh,
                    "pv_generation_kwh": r.pv_generation_kwh,
                    "biomass_generation_kwh": r.biomass_generation_kwh,
                    "diesel_generation_kwh": r.diesel_generation_kwh,
                    "served_load_kwh": r.served_load_kwh,
                    "unmet_load_kwh": r.unmet_load_kwh,
                    "curtailment_kwh": r.curtailment_kwh,
                    "grid_import_kwh": r.grid_import_kwh,
                    "grid_export_kwh": r.grid_export_kwh,
                    "renewable_fraction": r.renewable_fraction,
                    "bess_yearly_efc": r.bess_yearly_efc,
                    "bess_final_effective_capacity_kwh": r.bess_final_effective_capacity_kwh,
                    "bess_replacement_count": r.bess_replacement_count,
                    "biomass_fuel_tons": r.biomass_fuel_tons,
                    "biomass_overhaul_count": r.biomass_overhaul_count,
                    "scheduled_outage_hours": r.scheduled_outage_hours,
                    "overhaul_downtime_hours": r.overhaul_downtime_hours,
                    "unplanned_outage_hours": r.unplanned_outage_hours,
                    "biomass_operating_hours": r.biomass_operating_hours,
                    "biomass_gross_generation_kwh": r.biomass_gross_generation_kwh,
                    "effective_heat_rate_kj_per_kwh": r.effective_heat_rate_kj_per_kwh,
                    "effective_lhv_mj_per_kg": r.effective_lhv_mj_per_kg,
                    "diesel_fuel_liters": r.diesel_fuel_liters,
                    "diesel_overhaul_count": r.diesel_overhaul_count,
                }
                for r in self.yearly
            ],
        }


def _resolve_pv_degradation(config: SimulationConfig, lifetime_config: LifetimeConfig) -> float:
    if lifetime_config.pv_annual_degradation_fraction is not None:
        return float(lifetime_config.pv_annual_degradation_fraction)
    if isinstance(config.pv, PVDetailedConfig):
        return float(config.pv.annual_degradation_fraction)
    return DEFAULT_PVWATTS_DEGRADATION_FRACTION


def _make_year_sim_config(
    base_config: SimulationConfig,
    year: int,
    pv_deg: float,
) -> SimulationConfig:
    if isinstance(base_config.pv, PVDetailedConfig):
        pv_year = replace(
            base_config.pv,
            simulation_year=year,
            annual_degradation_fraction=pv_deg,
        )
    else:
        deg_factor = (1.0 - pv_deg) ** (year - 1)
        pv_year = replace(
            base_config.pv,
            capacity_kwp=max(base_config.pv.capacity_kwp * deg_factor, 1e-9) if base_config.pv.capacity_kwp > 0.0 else 0.0,
        )

    biomass_year = base_config.biomass
    if biomass_year is not None:
        biomass_year = replace(biomass_year, outage_seed=base_config.biomass.outage_seed + (year - 1))

    return replace(base_config, pv=pv_year, biomass=biomass_year)


def _inverter_event_for_year(
    lifetime_config: LifetimeConfig,
    year: int,
    pv_capacity_kwp: float = 1.0,
) -> list[LifecycleEvent]:
    if pv_capacity_kwp > 0.0 and lifetime_config.inverter_replacement_year == year:
        return [
            LifecycleEvent(
                year=year,
                event_type="inverter_replacement",
                description=f"Penggantian inverter terjadwal pada tahun ke-{year}.",
                cost_amount=float(lifetime_config.inverter_replacement_cost),
            )
        ]
    return []


def _extract_yearly_row(
    sim_res: SimulationResult,
    year: int,
    deg_factor: float,
    prev_bess_efc: float,
    extra_events: list[LifecycleEvent],
) -> tuple[YearlyTechnicalResult, float]:
    h = sim_res.config.time_config.step_hours
    grid_imp_kwh = float(np.sum(sim_res.balance.grid_import_kw) * h)
    grid_exp_kwh = float(np.sum(sim_res.balance.grid_export_kw) * h)

    bess_chg = 0.0
    bess_dis = 0.0
    bess_yearly_efc = 0.0
    bess_cap_end = 0.0
    bess_repl = 0
    new_efc_total = prev_bess_efc
    if sim_res.bess_summary is not None:
        bess_chg = sim_res.bess_summary.total_charge_kwh
        bess_dis = sim_res.bess_summary.total_discharge_kwh
        new_efc_total = sim_res.bess_summary.equivalent_full_cycles
        bess_yearly_efc = max(new_efc_total - prev_bess_efc, 0.0)
        bess_cap_end = sim_res.bess_summary.final_effective_capacity_kwh
        bess_repl = sim_res.bess_summary.replacement_count

    bio_gen = 0.0
    bio_hrs = 0.0
    bio_tons = 0.0
    bio_fuel_cost = 0.0
    bio_log_cost = 0.0
    bio_var_om = 0.0
    bio_fix_om = 0.0
    bio_start_cost = 0.0
    bio_co2 = 0.0
    bio_oh = 0
    bio_th = 0.0
    bio_sched_out = 0.0
    bio_oh_down = 0.0
    bio_unplanned_out = 0.0
    bio_gross_kwh = 0.0
    bio_eff_hr = 0.0
    bio_eff_lhv = 0.0
    if sim_res.biomass_summary is not None:
        bs = sim_res.biomass_summary
        bio_gen = bs.total_generation_kwh
        bio_hrs = bs.total_operating_hours
        bio_tons = bs.total_fuel_tons
        bio_fuel_cost = bs.total_fuel_cost
        bio_log_cost = bs.total_logistics_cost
        bio_var_om = bs.total_variable_om_cost
        bio_fix_om = bs.total_fixed_om_cost
        bio_start_cost = bs.total_startup_cost
        bio_co2 = bs.total_co2e_kg
        bio_oh = bs.overhaul_count
        bio_th = bs.total_thermal_output_kwh_th
        bio_sched_out = bs.scheduled_outage_hours
        bio_oh_down = bs.overhaul_downtime_hours
        bio_unplanned_out = bs.unplanned_outage_hours
        bio_gross_kwh = bs.biomass_gross_generation_kwh
        bio_eff_hr = bs.effective_heat_rate_kj_per_kwh
        bio_eff_lhv = bs.effective_lhv_mj_per_kg

    diesel_gen = 0.0
    diesel_hrs = 0.0
    diesel_liters = 0.0
    diesel_fuel_cost = 0.0
    diesel_var_om = 0.0
    diesel_fix_om = 0.0
    diesel_start_cost = 0.0
    diesel_co2 = 0.0
    diesel_oh = 0
    if sim_res.diesel_summary is not None:
        ds = sim_res.diesel_summary
        diesel_gen = ds.total_generation_kwh
        diesel_hrs = ds.total_operating_hours
        diesel_liters = ds.total_fuel_liters
        diesel_fuel_cost = ds.total_fuel_cost
        diesel_var_om = ds.total_variable_om_cost
        diesel_fix_om = ds.total_fixed_om_cost
        diesel_start_cost = ds.total_startup_cost
        diesel_co2 = ds.total_co2e_kg
        diesel_oh = ds.overhaul_count

    events = tuple(list(sim_res.lifecycle_events) + extra_events)
    row = YearlyTechnicalResult(
        year=year,
        pv_degradation_factor=deg_factor,
        total_load_kwh=sim_res.summary.total_load_kwh,
        pv_generation_kwh=sim_res.summary.pv_generation_kwh,
        biomass_generation_kwh=bio_gen,
        served_load_kwh=sim_res.summary.served_load_kwh,
        unmet_load_kwh=sim_res.summary.unmet_load_kwh,
        curtailment_kwh=sim_res.summary.curtailment_kwh,
        grid_import_kwh=grid_imp_kwh,
        grid_export_kwh=grid_exp_kwh,
        renewable_fraction=sim_res.summary.renewable_fraction,
        max_balance_error_kw=sim_res.summary.max_balance_error_kw,
        bess_charge_kwh=bess_chg,
        bess_discharge_kwh=bess_dis,
        bess_yearly_efc=bess_yearly_efc,
        bess_final_effective_capacity_kwh=bess_cap_end,
        bess_replacement_count=bess_repl,
        biomass_operating_hours=bio_hrs,
        biomass_fuel_tons=bio_tons,
        biomass_fuel_cost=bio_fuel_cost,
        biomass_logistics_cost=bio_log_cost,
        biomass_variable_om_cost=bio_var_om,
        biomass_fixed_om_cost=bio_fix_om,
        biomass_startup_cost=bio_start_cost,
        biomass_co2e_kg=bio_co2,
        biomass_overhaul_count=bio_oh,
        biomass_thermal_output_kwh_th=bio_th,
        lifecycle_events=events,
        diesel_generation_kwh=diesel_gen,
        diesel_operating_hours=diesel_hrs,
        diesel_fuel_liters=diesel_liters,
        diesel_fuel_cost=diesel_fuel_cost,
        diesel_variable_om_cost=diesel_var_om,
        diesel_fixed_om_cost=diesel_fix_om,
        diesel_startup_cost=diesel_start_cost,
        diesel_co2e_kg=diesel_co2,
        diesel_overhaul_count=diesel_oh,
        scheduled_outage_hours=bio_sched_out,
        overhaul_downtime_hours=bio_oh_down,
        unplanned_outage_hours=bio_unplanned_out,
        biomass_gross_generation_kwh=bio_gross_kwh,
        effective_heat_rate_kj_per_kwh=bio_eff_hr,
        effective_lhv_mj_per_kg=bio_eff_lhv,
    )
    return row, new_efc_total


def run_scaled_lifetime_from_year_1(
    config: SimulationConfig,
    year_1_result: SimulationResult,
    lifetime_config: LifetimeConfig,
    progress_callback: Callable[[int, int], None] | None = None,
) -> LifetimeSimulationResult:
    """Membangun hasil multi-tahun mode scaled_year_1 langsung dari SimulationResult Tahun 1."""
    validate_lifetime_config(lifetime_config)
    pv_deg = _resolve_pv_degradation(config, lifetime_config)
    yearly_rows: list[YearlyTechnicalResult] = []
    all_events: list[LifecycleEvent] = []

    row1, _ = _extract_yearly_row(
        year_1_result,
        1,
        1.0,
        0.0,
        _inverter_event_for_year(lifetime_config, 1, config.pv.capacity_kwp),
    )
    yearly_rows.append(row1)
    all_events.extend(row1.lifecycle_events)
    if progress_callback is not None:
        progress_callback(1, lifetime_config.project_lifetime_years)

    y1_pv_to_load = max(
        row1.served_load_kwh - row1.grid_import_kwh - row1.biomass_generation_kwh - row1.diesel_generation_kwh,
        0.0,
    )
    for year in range(2, lifetime_config.project_lifetime_years + 1):
        deg_factor = (1.0 - pv_deg) ** (year - 1)
        pv_kwh = row1.pv_generation_kwh * deg_factor
        pv_served = y1_pv_to_load * deg_factor
        pv_drop = y1_pv_to_load - pv_served

        extra_events = _inverter_event_for_year(lifetime_config, year, config.pv.capacity_kwp)
        bess_repl = 0
        if (
            config.bess is not None
            and lifetime_config.scaled_bess_replacement_interval_years is not None
            and year % lifetime_config.scaled_bess_replacement_interval_years == 0
        ):
            bess_repl = 1
            extra_events.append(
                LifecycleEvent(
                    year=year,
                    event_type="bess_replacement",
                    description=f"Penggantian BESS terjadwal (scaled_year_1) pada tahun ke-{year}.",
                    cost_amount=float(config.bess.replacement_cost),
                )
            )

        bio_oh = 0
        bio_oh_down_hrs = 0.0
        bio_scale = 1.0
        if config.biomass is not None:
            if config.biomass.overhaul_schedule_mode == "fixed_years":
                if is_fixed_overhaul_year(config.biomass, year):
                    bio_oh = 1
                    extra_events.append(
                        LifecycleEvent(
                            year=year,
                            event_type="biomass_overhaul",
                            description=f"Overhaul Biomass terjadwal (fixed_years) pada tahun ke-{year}.",
                            cost_amount=float(config.biomass.overhaul_cost),
                        )
                    )
                bio_oh_down_hrs = fixed_overhaul_hours_for_year(config.biomass, year)
                base_avail_hrs = max(8760.0 - row1.overhaul_downtime_hours, 1e-9)
                bio_scale = max(8760.0 - bio_oh_down_hrs, 0.0) / base_avail_hrs
            elif (
                lifetime_config.scaled_biomass_overhaul_interval_years is not None
                and year % lifetime_config.scaled_biomass_overhaul_interval_years == 0
            ):
                bio_oh = 1
                extra_events.append(
                    LifecycleEvent(
                        year=year,
                        event_type="biomass_overhaul",
                        description=f"Overhaul Biomass terjadwal (scaled_year_1) pada tahun ke-{year}.",
                        cost_amount=float(config.biomass.overhaul_cost),
                    )
                )

        bio_gen_y = row1.biomass_generation_kwh * bio_scale
        bio_drop = row1.biomass_generation_kwh - bio_gen_y

        diesel_oh = 0
        if (
            config.diesel is not None
            and lifetime_config.scaled_diesel_overhaul_interval_years is not None
            and year % lifetime_config.scaled_diesel_overhaul_interval_years == 0
        ):
            diesel_oh = 1
            extra_events.append(
                LifecycleEvent(
                    year=year,
                    event_type="diesel_overhaul",
                    description=f"Overhaul Diesel Generator terjadwal (scaled_year_1) pada tahun ke-{year}.",
                    cost_amount=float(config.diesel.overhaul_cost),
                )
            )

        if row1.grid_import_kwh > 0.0:
            grid_imp = row1.grid_import_kwh + pv_drop + bio_drop
            served = row1.served_load_kwh
            unmet = row1.unmet_load_kwh
        else:
            grid_imp = 0.0
            served = min(
                pv_served + bio_gen_y + row1.diesel_generation_kwh,
                row1.total_load_kwh,
            )
            unmet = max(row1.total_load_kwh - served, 0.0)

        curtail = row1.curtailment_kwh * deg_factor
        grid_exp = row1.grid_export_kwh * deg_factor
        non_ren_bio = (
            bio_gen_y
            if (config.biomass is not None and not config.biomass.effective_is_renewable)
            else 0.0
        )
        non_ren_diesel = (
            row1.diesel_generation_kwh
            if (config.diesel is not None and not config.diesel.is_renewable)
            else 0.0
        )
        ren_frac = (
            min(max((served - grid_imp - non_ren_bio - non_ren_diesel) / row1.total_load_kwh, 0.0), 1.0)
            if row1.total_load_kwh > 0.0
            else 0.0
        )

        row_y = replace(
            row1,
            year=year,
            pv_degradation_factor=deg_factor,
            pv_generation_kwh=pv_kwh,
            biomass_generation_kwh=bio_gen_y,
            biomass_operating_hours=row1.biomass_operating_hours * bio_scale,
            biomass_fuel_tons=row1.biomass_fuel_tons * bio_scale,
            biomass_fuel_cost=row1.biomass_fuel_cost * bio_scale,
            biomass_logistics_cost=row1.biomass_logistics_cost * bio_scale,
            biomass_variable_om_cost=row1.biomass_variable_om_cost * bio_scale,
            biomass_co2e_kg=row1.biomass_co2e_kg * bio_scale,
            biomass_thermal_output_kwh_th=row1.biomass_thermal_output_kwh_th * bio_scale,
            biomass_gross_generation_kwh=row1.biomass_gross_generation_kwh * bio_scale,
            overhaul_downtime_hours=bio_oh_down_hrs,
            served_load_kwh=served,
            unmet_load_kwh=unmet,
            curtailment_kwh=curtail,
            grid_import_kwh=grid_imp,
            grid_export_kwh=grid_exp,
            renewable_fraction=ren_frac,
            bess_replacement_count=bess_repl,
            biomass_overhaul_count=bio_oh,
            diesel_overhaul_count=diesel_oh,
            lifecycle_events=tuple(extra_events),
        )
        yearly_rows.append(row_y)
        all_events.extend(extra_events)

    return LifetimeSimulationResult(
        lifetime_config=lifetime_config,
        year_1_result=year_1_result,
        yearly=tuple(yearly_rows),
        all_lifecycle_events=tuple(all_events),
        total_load_kwh=sum(r.total_load_kwh for r in yearly_rows),
        total_pv_generation_kwh=sum(r.pv_generation_kwh for r in yearly_rows),
        total_biomass_generation_kwh=sum(r.biomass_generation_kwh for r in yearly_rows),
        total_served_load_kwh=sum(r.served_load_kwh for r in yearly_rows),
        total_unmet_load_kwh=sum(r.unmet_load_kwh for r in yearly_rows),
        total_curtailment_kwh=sum(r.curtailment_kwh for r in yearly_rows),
        total_grid_import_kwh=sum(r.grid_import_kwh for r in yearly_rows),
        total_grid_export_kwh=sum(r.grid_export_kwh for r in yearly_rows),
        total_bess_replacements=sum(r.bess_replacement_count for r in yearly_rows),
        total_biomass_overhauls=sum(r.biomass_overhaul_count for r in yearly_rows),
        max_balance_error_kw=max(r.max_balance_error_kw for r in yearly_rows),
        total_diesel_generation_kwh=sum(r.diesel_generation_kwh for r in yearly_rows),
        total_diesel_overhauls=sum(r.diesel_overhaul_count for r in yearly_rows),
    )


def run_degraded_lifetime_from_year_1(
    config: SimulationConfig,
    year_1_result: SimulationResult,
    lifetime_config: LifetimeConfig,
    pv_degradation_pct_per_year: float = 0.0,
    bess_degradation_pct_per_year: float = 0.0,
    bess_replacement_year: int | None = None,
    bess_replacement_cost_amount: float = 0.0,
    progress_callback: Callable[[int, int], None] | None = None,
) -> LifetimeSimulationResult:
    """Menghitung proyeksi multi-tahun tervektorisasi dengan degradasi PV, SOH BESS, dan penggantian BESS."""
    validate_lifetime_config(lifetime_config)
    h = config.time_config.step_hours
    yearly_rows: list[YearlyTechnicalResult] = []
    all_events: list[LifecycleEvent] = []

    row1, _ = _extract_yearly_row(
        year_1_result,
        1,
        1.0,
        0.0,
        _inverter_event_for_year(lifetime_config, 1, config.pv.capacity_kwp),
    )
    row1 = replace(row1, bess_soh_pct=100.0)
    yearly_rows.append(row1)
    all_events.extend(row1.lifecycle_events)
    if progress_callback is not None:
        progress_callback(1, lifetime_config.project_lifetime_years)

    bal = year_1_result.balance
    pv_y1_kw = bal.effective_pv_generation_kw
    curtail_y1_kw = bal.curtailment_kw
    grid_imp_y1_kw = bal.grid_import_kw
    served_y1_kw = bal.served_load_kw
    unmet_y1_kw = bal.unmet_load_kw
    bess_dis_y1_kw = bal.discharge_kw
    diesel_y1_kw = bal.effective_diesel_generation_kw

    allow_grid_import = config.dispatch is not None and config.dispatch.allow_grid_import

    prev_bess_soh_pct = 100.0
    pv_deg_frac = pv_degradation_pct_per_year / 100.0

    for year in range(2, lifetime_config.project_lifetime_years + 1):
        pv_factor = (1.0 - pv_deg_frac) ** (year - 1)
        extra_events = _inverter_event_for_year(lifetime_config, year, config.pv.capacity_kwp)

        bio_oh = 0
        bio_oh_down_hrs = 0.0
        bio_scale = 1.0
        if config.biomass is not None and config.biomass.overhaul_schedule_mode == "fixed_years":
            if is_fixed_overhaul_year(config.biomass, year):
                bio_oh = 1
                extra_events.append(
                    LifecycleEvent(
                        year=year,
                        event_type="biomass_overhaul",
                        description=f"Overhaul Biomass terjadwal (fixed_years) pada tahun ke-{year}.",
                        cost_amount=float(config.biomass.overhaul_cost),
                    )
                )
            bio_oh_down_hrs = fixed_overhaul_hours_for_year(config.biomass, year)
            base_avail_hrs = max(8760.0 - row1.overhaul_downtime_hours, 1e-9)
            bio_scale = max(8760.0 - bio_oh_down_hrs, 0.0) / base_avail_hrs

        bio_gen_y = row1.biomass_generation_kwh * bio_scale
        bio_drop_kwh = row1.biomass_generation_kwh - bio_gen_y
        non_ren_bio = (
            bio_gen_y
            if (config.biomass is not None and not config.biomass.effective_is_renewable)
            else 0.0
        )

        bess_repl = 0
        if bess_replacement_year is not None and year == bess_replacement_year:
            bess_soh_pct = 100.0
            if config.bess is not None or bess_replacement_cost_amount > 0.0:
                bess_repl = 1
                extra_events.append(
                    LifecycleEvent(
                        year=year,
                        event_type="bess_replacement",
                        description=f"Penggantian BESS terjadwal pada tahun ke-{year}.",
                        cost_amount=float(bess_replacement_cost_amount),
                    )
                )
        else:
            bess_soh_pct = max(0.0, prev_bess_soh_pct - bess_degradation_pct_per_year)
        prev_bess_soh_pct = bess_soh_pct

        pv_y_kw = pv_y1_kw * pv_factor
        delta_pv_kw = pv_y1_kw - pv_y_kw
        curtail_absorbed_kw = np.minimum(curtail_y1_kw, delta_pv_kw)
        curtail_y_kw = curtail_y1_kw - curtail_absorbed_kw
        pv_drop_absorbed_kw = delta_pv_kw - curtail_absorbed_kw

        bess_dis_y_kw = bess_dis_y1_kw * (bess_soh_pct / 100.0)
        bess_drop_kw = bess_dis_y1_kw - bess_dis_y_kw
        deficit_kw = pv_drop_absorbed_kw + bess_drop_kw

        diesel_gen_y_kwh = row1.diesel_generation_kwh
        diesel_liters_y = row1.diesel_fuel_liters
        diesel_fuel_cost_y = row1.diesel_fuel_cost
        diesel_co2e_y = row1.diesel_co2e_kg

        if allow_grid_import:
            grid_imp_y_kw = grid_imp_y1_kw + deficit_kw
            served_y_kw = served_y1_kw
            unmet_y_kw = unmet_y1_kw
        elif config.diesel is not None and row1.diesel_generation_kwh > 0.0:
            headroom_kw = np.maximum(config.diesel.rated_capacity_kw - diesel_y1_kw, 0.0)
            diesel_extra_kw = np.minimum(deficit_kw, headroom_kw)
            diesel_gen_y_kwh = row1.diesel_generation_kwh + float(np.sum(diesel_extra_kw) * h)
            ratio = (diesel_gen_y_kwh / row1.diesel_generation_kwh) if row1.diesel_generation_kwh > 0.0 else 1.0
            diesel_liters_y = row1.diesel_fuel_liters * ratio
            diesel_fuel_cost_y = row1.diesel_fuel_cost * ratio
            diesel_co2e_y = row1.diesel_co2e_kg * ratio
            rem_unmet_kw = deficit_kw - diesel_extra_kw
            grid_imp_y_kw = grid_imp_y1_kw
            served_y_kw = np.maximum(served_y1_kw - rem_unmet_kw, 0.0)
            unmet_y_kw = unmet_y1_kw + rem_unmet_kw
        else:
            grid_imp_y_kw = grid_imp_y1_kw
            served_y_kw = np.maximum(served_y1_kw - deficit_kw, 0.0)
            unmet_y_kw = unmet_y1_kw + deficit_kw

        pv_kwh = float(np.sum(pv_y_kw) * h)
        curtail_kwh = float(np.sum(curtail_y_kw) * h)
        grid_imp_kwh = float(np.sum(grid_imp_y_kw) * h)
        served_kwh = float(np.sum(served_y_kw) * h)
        unmet_kwh = float(np.sum(unmet_y_kw) * h)
        if bio_drop_kwh > 0.0:
            if allow_grid_import:
                grid_imp_kwh += bio_drop_kwh
            else:
                served_adj = min(served_kwh, bio_drop_kwh)
                served_kwh -= served_adj
                unmet_kwh += served_adj
        grid_exp_kwh = row1.grid_export_kwh * pv_factor

        non_ren_diesel = (
            diesel_gen_y_kwh if (config.diesel is not None and not config.diesel.is_renewable) else 0.0
        )
        ren_frac = (
            min(max((served_kwh - grid_imp_kwh - non_ren_bio - non_ren_diesel) / row1.total_load_kwh, 0.0), 1.0)
            if row1.total_load_kwh > 0.0
            else 0.0
        )

        row_y = replace(
            row1,
            year=year,
            pv_degradation_factor=pv_factor,
            pv_generation_kwh=pv_kwh,
            biomass_generation_kwh=bio_gen_y,
            biomass_operating_hours=row1.biomass_operating_hours * bio_scale,
            biomass_fuel_tons=row1.biomass_fuel_tons * bio_scale,
            biomass_fuel_cost=row1.biomass_fuel_cost * bio_scale,
            biomass_logistics_cost=row1.biomass_logistics_cost * bio_scale,
            biomass_variable_om_cost=row1.biomass_variable_om_cost * bio_scale,
            biomass_co2e_kg=row1.biomass_co2e_kg * bio_scale,
            biomass_thermal_output_kwh_th=row1.biomass_thermal_output_kwh_th * bio_scale,
            biomass_gross_generation_kwh=row1.biomass_gross_generation_kwh * bio_scale,
            overhaul_downtime_hours=bio_oh_down_hrs,
            biomass_overhaul_count=bio_oh,
            served_load_kwh=served_kwh,
            unmet_load_kwh=unmet_kwh,
            curtailment_kwh=curtail_kwh,
            grid_import_kwh=grid_imp_kwh,
            grid_export_kwh=grid_exp_kwh,
            renewable_fraction=ren_frac,
            bess_discharge_kwh=float(np.sum(bess_dis_y_kw) * h),
            bess_final_effective_capacity_kwh=row1.bess_final_effective_capacity_kwh * (bess_soh_pct / 100.0),
            bess_replacement_count=bess_repl,
            bess_soh_pct=bess_soh_pct,
            diesel_generation_kwh=diesel_gen_y_kwh,
            diesel_fuel_liters=diesel_liters_y,
            diesel_fuel_cost=diesel_fuel_cost_y,
            diesel_co2e_kg=diesel_co2e_y,
            lifecycle_events=tuple(extra_events),
        )
        yearly_rows.append(row_y)
        all_events.extend(extra_events)
        if progress_callback is not None:
            progress_callback(year, lifetime_config.project_lifetime_years)

    return LifetimeSimulationResult(
        lifetime_config=lifetime_config,
        year_1_result=year_1_result,
        yearly=tuple(yearly_rows),
        all_lifecycle_events=tuple(all_events),
        total_load_kwh=sum(r.total_load_kwh for r in yearly_rows),
        total_pv_generation_kwh=sum(r.pv_generation_kwh for r in yearly_rows),
        total_biomass_generation_kwh=sum(r.biomass_generation_kwh for r in yearly_rows),
        total_served_load_kwh=sum(r.served_load_kwh for r in yearly_rows),
        total_unmet_load_kwh=sum(r.unmet_load_kwh for r in yearly_rows),
        total_curtailment_kwh=sum(r.curtailment_kwh for r in yearly_rows),
        total_grid_import_kwh=sum(r.grid_import_kwh for r in yearly_rows),
        total_grid_export_kwh=sum(r.grid_export_kwh for r in yearly_rows),
        total_bess_replacements=sum(r.bess_replacement_count for r in yearly_rows),
        total_biomass_overhauls=sum(r.biomass_overhaul_count for r in yearly_rows),
        max_balance_error_kw=max(r.max_balance_error_kw for r in yearly_rows),
        total_diesel_generation_kwh=sum(r.diesel_generation_kwh for r in yearly_rows),
        total_diesel_overhauls=sum(r.diesel_overhaul_count for r in yearly_rows),
    )


def run_lifetime_simulation(
    config: SimulationConfig,
    weather: WeatherDataset,
    load_profile: LoadProfile,
    lifetime_config: LifetimeConfig | None = None,
    progress_callback: Callable[[int, int], None] | None = None,
    pv_output_cache: dict[tuple[Any, int], Any] | None = None,
) -> LifetimeSimulationResult:
    """Menjalankan simulasi multi-tahun (full_hourly atau scaled_year_1) beserta kejadian umur."""
    lc = lifetime_config if lifetime_config is not None else LifetimeConfig()
    validate_lifetime_config(lc)
    pv_deg = _resolve_pv_degradation(config, lc)

    if lc.multi_year_mode != "full_hourly":
        yr1_cfg = _make_year_sim_config(config, 1, pv_deg)
        res1 = run_simulation(yr1_cfg, weather, load_profile, simulation_year=1, pv_output_cache=pv_output_cache)
        return run_scaled_lifetime_from_year_1(
            config,
            res1,
            lc,
            progress_callback=progress_callback,
        )

    yearly_rows: list[YearlyTechnicalResult] = []
    all_events: list[LifecycleEvent] = []
    year_1_res: SimulationResult | None = None

    bess_state: dict[str, Any] | None = None
    biomass_state: dict[str, Any] | None = None
    diesel_state: dict[str, Any] | None = None
    prev_efc = 0.0

    for year in range(1, lc.project_lifetime_years + 1):
        yr_cfg = _make_year_sim_config(config, year, pv_deg)
        res = run_simulation(
            yr_cfg,
            weather,
            load_profile,
            initial_bess_state=bess_state,
            initial_biomass_state=biomass_state,
            simulation_year=year,
            pv_output_cache=pv_output_cache,
            initial_diesel_state=diesel_state,
        )
        if year == 1:
            year_1_res = res

        bess_state = res.final_bess_state
        biomass_state = res.final_biomass_state
        diesel_state = res.final_diesel_state
        deg_factor = (1.0 - pv_deg) ** (year - 1)
        inv_events = _inverter_event_for_year(lc, year, config.pv.capacity_kwp)
        row, prev_efc = _extract_yearly_row(res, year, deg_factor, prev_efc, inv_events)
        yearly_rows.append(row)
        all_events.extend(row.lifecycle_events)
        if progress_callback is not None:
            progress_callback(year, lc.project_lifetime_years)

    assert year_1_res is not None
    return LifetimeSimulationResult(
        lifetime_config=lc,
        year_1_result=year_1_res,
        yearly=tuple(yearly_rows),
        all_lifecycle_events=tuple(all_events),
        total_load_kwh=sum(r.total_load_kwh for r in yearly_rows),
        total_pv_generation_kwh=sum(r.pv_generation_kwh for r in yearly_rows),
        total_biomass_generation_kwh=sum(r.biomass_generation_kwh for r in yearly_rows),
        total_served_load_kwh=sum(r.served_load_kwh for r in yearly_rows),
        total_unmet_load_kwh=sum(r.unmet_load_kwh for r in yearly_rows),
        total_curtailment_kwh=sum(r.curtailment_kwh for r in yearly_rows),
        total_grid_import_kwh=sum(r.grid_import_kwh for r in yearly_rows),
        total_grid_export_kwh=sum(r.grid_export_kwh for r in yearly_rows),
        total_bess_replacements=sum(r.bess_replacement_count for r in yearly_rows),
        total_biomass_overhauls=sum(r.biomass_overhaul_count for r in yearly_rows),
        max_balance_error_kw=max(r.max_balance_error_kw for r in yearly_rows),
        total_diesel_generation_kwh=sum(r.diesel_generation_kwh for r in yearly_rows),
        total_diesel_overhauls=sum(r.diesel_overhaul_count for r in yearly_rows),
    )
