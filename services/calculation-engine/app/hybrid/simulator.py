"""Simulator neraca daya tertutup dan agregator hasil dari jam ke tahun."""

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
import hashlib
import json
from typing import Any

import numpy as np

from app.errors import EngineError
from app.hybrid.bess import BESSComponent, BESSConfig
from app.hybrid.biomass import BiomassComponent, BiomassConfig
from app.hybrid.components import (
    LifecycleEvent,
    PVHourlyOutput,
    PVWattsComponent,
    PVWattsConfig,
)
from app.hybrid.diesel import DieselComponent, DieselConfig
from app.hybrid.dispatch import (
    DispatchConfig,
    DispatchContext,
    create_dispatch_strategy,
)
from app.hybrid.electrical_network import evaluate_electrical_network
from app.hybrid.load import LoadProfile
from app.hybrid.pv_detailed import PVDetailedComponent, PVDetailedConfig
from app.hybrid.time_grid import DAYS_PER_MONTH, TimeConfig
from app.hybrid.weather import WeatherDataset
from app.version import ENGINE_VERSION

BALANCE_TOLERANCE_KW = 1e-6


@dataclass(frozen=True)
class SimulationConfig:
    """Konfigurasi lengkap simulasi sistem hybrid."""

    project_name: str
    time_config: TimeConfig
    pv: PVWattsConfig | PVDetailedConfig
    contract_version: str = "0.1"
    bess: BESSConfig | None = None
    dispatch: DispatchConfig | None = None
    biomass: BiomassConfig | None = None
    diesel: DieselConfig | None = None
    topology_mode: str = "simple"
    electrical_network: dict[str, Any] | None = None


@dataclass(frozen=True)
class PowerBalanceSeries:
    """Deret waktu neraca daya per langkah waktu dalam satuan kW."""

    load_kw: np.ndarray
    pv_available_kw: np.ndarray
    generation_kw: np.ndarray
    charge_kw: np.ndarray
    discharge_kw: np.ndarray
    grid_import_kw: np.ndarray
    grid_export_kw: np.ndarray
    served_load_kw: np.ndarray
    unmet_load_kw: np.ndarray
    curtailment_kw: np.ndarray
    losses_kw: np.ndarray
    pv_generation_kw: np.ndarray | None = None
    biomass_generation_kw: np.ndarray | None = None
    diesel_generation_kw: np.ndarray | None = None

    @property
    def effective_pv_generation_kw(self) -> np.ndarray:
        return self.pv_generation_kw if self.pv_generation_kw is not None else self.generation_kw

    @property
    def effective_biomass_generation_kw(self) -> np.ndarray:
        if self.biomass_generation_kw is not None:
            return self.biomass_generation_kw
        return np.zeros_like(self.generation_kw)

    @property
    def effective_diesel_generation_kw(self) -> np.ndarray:
        if self.diesel_generation_kw is not None:
            return self.diesel_generation_kw
        return np.zeros_like(self.generation_kw)

    def balance_residuals_kw(self) -> np.ndarray:
        """Selisih sisi pasokan dan sisi penggunaan pada setiap langkah waktu."""
        supply = self.generation_kw + self.discharge_kw + self.grid_import_kw
        demand_and_sink = (
            self.served_load_kw
            + self.charge_kw
            + self.grid_export_kw
            + self.curtailment_kw
            + self.losses_kw
        )
        return supply - demand_and_sink

    def max_balance_error_kw(self) -> float:
        return float(np.max(np.abs(self.balance_residuals_kw())))


@dataclass(frozen=True)
class DailyRow:
    day: int
    load_kwh: float
    pv_generation_kwh: float
    served_load_kwh: float
    unmet_load_kwh: float
    curtailment_kwh: float
    peak_load_kw: float
    peak_pv_kw: float


@dataclass(frozen=True)
class MonthlyRow:
    month: int
    load_kwh: float
    pv_generation_kwh: float
    served_load_kwh: float
    unmet_load_kwh: float
    curtailment_kwh: float


@dataclass(frozen=True)
class AnnualSummary:
    steps_count: int
    step_minutes: int
    total_load_kwh: float
    pv_generation_kwh: float
    served_load_kwh: float
    unmet_load_kwh: float
    curtailment_kwh: float
    renewable_fraction: float
    pv_capacity_factor: float
    pv_specific_yield_kwh_per_kwp: float
    max_balance_error_kw: float
    diesel_generation_kwh: float = 0.0
    pv_potential_kwh: float = 0.0
    pv_utilized_kwh: float = 0.0
    pv_curtailed_kwh: float = 0.0
    curtailment_pct: float = 0.0
    curtailment_hours: int = 0
    monthly_curtailment_kwh: tuple[float, ...] = ()


@dataclass(frozen=True)
class BESSSummary:
    """Ringkasan tahunan kinerja dan degradasi BESS."""

    total_charge_kwh: float
    total_discharge_kwh: float
    conversion_losses_kwh: float
    aux_load_kwh: float
    equivalent_full_cycles: float
    final_soc_fraction: float
    final_effective_capacity_kwh: float
    replacement_count: int


@dataclass(frozen=True)
class BiomassSummary:
    """Ringkasan tahunan kinerja, bahan bakar, biaya operasi, dan emisi pembangkit biomassa."""

    fuel_name: str
    fuel_preset: str | None
    total_generation_kwh: float
    total_operating_hours: float
    startup_count: int
    overhaul_count: int
    total_fuel_tons: float
    total_fuel_cost: float
    total_logistics_cost: float
    total_variable_om_cost: float
    total_fixed_om_cost: float
    total_startup_cost: float
    total_co2e_kg: float
    total_thermal_output_kwh_th: float
    is_renewable: bool


@dataclass(frozen=True)
class DieselSummary:
    """Ringkasan tahunan kinerja, konsumsi solar, biaya operasi, dan emisi diesel generator."""

    total_generation_kwh: float
    total_operating_hours: float
    startup_count: int
    overhaul_count: int
    total_fuel_liters: float
    total_fuel_cost: float
    total_variable_om_cost: float
    total_fixed_om_cost: float
    total_startup_cost: float
    total_co2e_kg: float
    is_renewable: bool = False


@dataclass(frozen=True)
class SimulationResult:
    """Keluaran lengkap simulasi hybrid beserta provenance dan ringkasan berjenjang."""

    engine_version: str
    contract_version: str
    config_hash: str
    calculated_at: str
    config: SimulationConfig
    weather: WeatherDataset
    pv_output: PVHourlyOutput
    balance: PowerBalanceSeries
    daily: list[DailyRow]
    monthly: list[MonthlyRow]
    summary: AnnualSummary
    bess_soc: np.ndarray | None = None
    bess_effective_capacity_kwh: np.ndarray | None = None
    bess_summary: BESSSummary | None = None
    lifecycle_events: tuple[LifecycleEvent, ...] = ()
    trace_reasons: tuple[str, ...] = ()
    dispatch_strategy: str | None = None
    biomass_generation_kw: np.ndarray | None = None
    biomass_status: tuple[str, ...] = ()
    biomass_fuel_tons: np.ndarray | None = None
    biomass_summary: BiomassSummary | None = None
    final_bess_state: dict[str, Any] | None = None
    final_biomass_state: dict[str, Any] | None = None
    diesel_generation_kw: np.ndarray | None = None
    diesel_fuel_liters: np.ndarray | None = None
    diesel_status: tuple[str, ...] = ()
    diesel_summary: DieselSummary | None = None
    final_diesel_state: dict[str, Any] | None = None
    electrical_summary: dict[str, Any] | None = None

    def to_summary_dict(self) -> dict[str, Any]:
        """Mengembalikan ringkasan terstruktur siap serialisasi JSON."""
        m = self.weather.metadata
        out: dict[str, Any] = {
            "engine_version": self.engine_version,
            "contract_version": self.contract_version,
            "config_hash": self.config_hash,
            "calculated_at": self.calculated_at,
            "project_name": self.config.project_name,
            "weather_source": {
                "provider": m.provider,
                "dataset": m.dataset,
                "dataset_version": m.dataset_version,
                "period": m.period,
                "latitude": m.latitude,
                "longitude": m.longitude,
                "elevation_m": m.elevation_m,
                "timezone": m.timezone,
            },
            "summary": asdict(self.summary),
            "pv_loss_breakdown_kwh": dict(self.pv_output.loss_breakdown_kwh),
            "monthly": [asdict(row) for row in self.monthly],
        }
        if self.dispatch_strategy is not None:
            out["dispatch_strategy"] = self.dispatch_strategy
        if self.bess_summary is not None:
            out["bess_summary"] = asdict(self.bess_summary)
        if self.biomass_summary is not None:
            out["biomass_summary"] = asdict(self.biomass_summary)
        if self.diesel_summary is not None:
            out["diesel_summary"] = asdict(self.diesel_summary)
        if self.electrical_summary is not None:
            out["electrical_summary"] = self.electrical_summary
        if self.lifecycle_events:
            out["lifecycle_events"] = [asdict(ev) for ev in self.lifecycle_events]
        return out


def _compute_config_hash(config: SimulationConfig, weather: WeatherDataset, load_profile: LoadProfile) -> str:
    # Jaga hash Tahap 1 dan Tahap 2 tetap identik bila Biomass dan Diesel tidak dipakai.
    is_stage_1_only = (
        config.contract_version == "0.1"
        and isinstance(config.pv, PVWattsConfig)
        and config.bess is None
        and config.dispatch is None
        and config.biomass is None
        and config.diesel is None
    )
    payload: dict[str, Any] = {
        "contract_version": config.contract_version,
        "project_name": config.project_name,
        "time_config": asdict(config.time_config),
        "pv": asdict(config.pv),
        "weather_meta": asdict(weather.metadata),
        "load_source": load_profile.source,
        "load_total_kwh": round(load_profile.total_energy_kwh, 6),
    }
    if not is_stage_1_only:
        payload["pv_model"] = "detailed_v1" if isinstance(config.pv, PVDetailedConfig) else "pvwatts_v1"
        payload["bess"] = asdict(config.bess) if config.bess is not None else None
        payload["dispatch"] = asdict(config.dispatch) if config.dispatch is not None else None
        if config.biomass is not None:
            payload["biomass"] = asdict(config.biomass)
        if config.diesel is not None:
            payload["diesel"] = asdict(config.diesel)
        if config.topology_mode == "sld_detail" and config.electrical_network is not None:
            payload["topology_mode"] = config.topology_mode
            payload["electrical_network"] = config.electrical_network

    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return f"sha256:{hashlib.sha256(encoded).hexdigest()}"


def _aggregate_daily(balance: PowerBalanceSeries, time_config: TimeConfig) -> list[DailyRow]:
    steps_per_day = time_config.steps_per_day
    h = time_config.step_hours
    pv_gen = balance.effective_pv_generation_kw

    load_2d = balance.load_kw.reshape(365, steps_per_day)
    pv_2d = pv_gen.reshape(365, steps_per_day)
    served_2d = balance.served_load_kw.reshape(365, steps_per_day)
    unmet_2d = balance.unmet_load_kw.reshape(365, steps_per_day)
    curtail_2d = balance.curtailment_kw.reshape(365, steps_per_day)

    load_kwh = (load_2d.sum(axis=1) * h).tolist()
    pv_kwh = (pv_2d.sum(axis=1) * h).tolist()
    served_kwh = (served_2d.sum(axis=1) * h).tolist()
    unmet_kwh = (unmet_2d.sum(axis=1) * h).tolist()
    curtail_kwh = (curtail_2d.sum(axis=1) * h).tolist()
    peak_load = load_2d.max(axis=1).tolist()
    peak_pv = pv_2d.max(axis=1).tolist()

    return [
        DailyRow(
            day=d + 1,
            load_kwh=float(load_kwh[d]),
            pv_generation_kwh=float(pv_kwh[d]),
            served_load_kwh=float(served_kwh[d]),
            unmet_load_kwh=float(unmet_kwh[d]),
            curtailment_kwh=float(curtail_kwh[d]),
            peak_load_kw=float(peak_load[d]),
            peak_pv_kw=float(peak_pv[d]),
        )
        for d in range(365)
    ]


def _aggregate_monthly(balance: PowerBalanceSeries, time_config: TimeConfig) -> list[MonthlyRow]:
    steps_per_day = time_config.steps_per_day
    h = time_config.step_hours
    pv_gen = balance.effective_pv_generation_kw
    rows: list[MonthlyRow] = []
    start = 0
    for m, days in enumerate(DAYS_PER_MONTH, start=1):
        end = start + days * steps_per_day
        rows.append(
            MonthlyRow(
                month=m,
                load_kwh=float(np.sum(balance.load_kw[start:end]) * h),
                pv_generation_kwh=float(np.sum(pv_gen[start:end]) * h),
                served_load_kwh=float(np.sum(balance.served_load_kw[start:end]) * h),
                unmet_load_kwh=float(np.sum(balance.unmet_load_kw[start:end]) * h),
                curtailment_kwh=float(np.sum(balance.curtailment_kw[start:end]) * h),
            )
        )
        start = end
    return rows


def run_simulation(
    config: SimulationConfig,
    weather: WeatherDataset,
    load_profile: LoadProfile,
    initial_bess_state: dict[str, Any] | None = None,
    initial_biomass_state: dict[str, Any] | None = None,
    simulation_year: int | None = None,
    pv_output_cache: dict[tuple[Any, int], PVHourlyOutput] | None = None,
    initial_diesel_state: dict[str, Any] | None = None,
) -> SimulationResult:
    """Menjalankan simulasi hybrid per langkah waktu dan memverifikasi neraca energi."""
    if weather.time_config != config.time_config:
        raise EngineError(
            "time_config_mismatch",
            "TimeConfig pada data cuaca tidak sama dengan konfigurasi simulasi.",
        )
    if load_profile.time_config != config.time_config:
        raise EngineError(
            "time_config_mismatch",
            "TimeConfig pada profil beban tidak sama dengan konfigurasi simulasi.",
        )

    if simulation_year is not None:
        sim_year = int(simulation_year)
    elif isinstance(config.pv, PVDetailedConfig):
        sim_year = config.pv.simulation_year
    else:
        sim_year = 1

    pv_component: PVWattsComponent | PVDetailedComponent | None = None
    if isinstance(config.pv, PVDetailedConfig):
        pv_cap_kwp = config.pv.effective_dc_capacity_kwp
        if pv_cap_kwp > 0.0:
            pv_component = PVDetailedComponent(config.pv)
    else:
        pv_cap_kwp = config.pv.capacity_kwp
        if pv_cap_kwp > 0.0:
            pv_component = PVWattsComponent(config.pv)

    if pv_component is None:
        zeros = np.zeros(config.time_config.steps_per_year, dtype=np.float64)
        pv_output = PVHourlyOutput(
            poa_w_m2=zeros,
            cell_temp_c=weather.temp_air_c,
            dc_nominal_kw=zeros,
            dc_after_temp_kw=zeros,
            dc_after_system_loss_kw=zeros,
            ac_before_clip_kw=zeros,
            ac_net_kw=zeros,
            loss_breakdown_kwh={
                "dc_nominal_kwh": 0.0,
                "temperature_loss_kwh": 0.0,
                "system_loss_kwh": 0.0,
                "inverter_loss_kwh": 0.0,
                "clipping_loss_kwh": 0.0,
                "ac_net_kwh": 0.0,
            },
        )
    else:
        cache_key = (config.pv, sim_year)
        if pv_output_cache is not None and cache_key in pv_output_cache:
            pv_output = pv_component.set_precomputed_output(weather, pv_output_cache[cache_key])
        else:
            pv_output = pv_component.prepare(weather)
            if pv_output_cache is not None:
                pv_output_cache[cache_key] = pv_output

    bess_component: BESSComponent | None = None
    bess_state: dict[str, Any] = {}
    if config.bess is not None:
        bess_component = BESSComponent(config.bess)
        if initial_bess_state is not None:
            bess_component.validate()
            bess_state = dict(initial_bess_state)
            bess_state["current_year"] = sim_year
            bess_state["events"] = []
        else:
            bess_state = bess_component.initial_state(year=sim_year)

    biomass_component: BiomassComponent | None = None
    biomass_state: dict[str, Any] = {}
    if config.biomass is not None:
        biomass_component = BiomassComponent(config.biomass)
        biomass_component.prepare_outage_masks(config.time_config)
        if initial_biomass_state is not None:
            biomass_component.validate()
            biomass_state = dict(initial_biomass_state)
            biomass_state["total_operating_hours"] = 0.0
            biomass_state["startup_count"] = 0
            biomass_state["overhaul_count"] = 0
            biomass_state["fuel_consumed_total_tons"] = 0.0
            biomass_state["co2e_emitted_kg"] = 0.0
            biomass_state["current_period_key"] = None
            biomass_state["current_year"] = sim_year
            biomass_state["events"] = []
        else:
            biomass_state = biomass_component.initial_state(year=sim_year)

    diesel_component: DieselComponent | None = None
    diesel_state: dict[str, Any] = {}
    if config.diesel is not None:
        diesel_component = DieselComponent(config.diesel)
        if initial_diesel_state is not None:
            diesel_component.validate()
            diesel_state = dict(initial_diesel_state)
            diesel_state["total_operating_hours"] = 0.0
            diesel_state["startup_count"] = 0
            diesel_state["overhaul_count"] = 0
            diesel_state["fuel_consumed_total_liters"] = 0.0
            diesel_state["co2e_emitted_kg"] = 0.0
            diesel_state["current_year"] = sim_year
            diesel_state["events"] = []
        else:
            diesel_state = diesel_component.initial_state(year=sim_year)

    is_stage_1_loop = (
        bess_component is None
        and biomass_component is None
        and diesel_component is None
        and config.dispatch is None
        and isinstance(config.pv, PVWattsConfig)
    )

    dispatch_cfg = config.dispatch if config.dispatch is not None else DispatchConfig(strategy="self_consumption")
    strategy = None if is_stage_1_loop else create_dispatch_strategy(dispatch_cfg)

    n = config.time_config.steps_per_year
    load_kw = load_profile.load_kw

    pv_available = np.zeros(n, dtype=np.float64)
    pv_generation_kw = np.zeros(n, dtype=np.float64)
    biomass_generation_kw = np.zeros(n, dtype=np.float64)
    diesel_generation_kw = np.zeros(n, dtype=np.float64)
    generation_kw = np.zeros(n, dtype=np.float64)
    charge_kw = np.zeros(n, dtype=np.float64)
    discharge_kw = np.zeros(n, dtype=np.float64)
    grid_import_kw = np.zeros(n, dtype=np.float64)
    grid_export_kw = np.zeros(n, dtype=np.float64)
    served_load_kw = np.zeros(n, dtype=np.float64)
    unmet_load_kw = np.zeros(n, dtype=np.float64)
    curtailment_kw = np.zeros(n, dtype=np.float64)
    losses_kw = np.zeros(n, dtype=np.float64)

    bess_soc_series = np.zeros(n, dtype=np.float64) if bess_component is not None else None
    bess_cap_series = np.zeros(n, dtype=np.float64) if bess_component is not None else None
    bess_conv_losses_kw = np.zeros(n, dtype=np.float64) if bess_component is not None else None
    bess_aux_served_kw = np.zeros(n, dtype=np.float64) if bess_component is not None else None

    bio_fuel_series = np.zeros(n, dtype=np.float64) if biomass_component is not None else None
    bio_status_list: list[str] = []
    bio_total_fuel_cost = 0.0
    bio_total_logistics_cost = 0.0
    bio_total_var_om_cost = 0.0
    bio_total_startup_cost = 0.0
    bio_total_thermal_kwh_th = 0.0

    diesel_fuel_series = np.zeros(n, dtype=np.float64) if diesel_component is not None else None
    diesel_status_list: list[str] = []
    diesel_total_fuel_cost = 0.0
    diesel_total_var_om_cost = 0.0
    diesel_total_startup_cost = 0.0

    trace_reasons: list[str] = []

    hours_local = config.time_config.hour_of_day()
    months_local = config.time_config.month_indices()
    h = config.time_config.step_hours

    pv_state: dict[str, Any] = {}
    if is_stage_1_loop:
        for t in range(n):
            if pv_component is not None:
                avail = pv_component.available_power_kw(t, weather, pv_state)
                demand = float(load_kw[t])
                served = min(avail, demand)
                step_res = pv_component.step(t, served, weather, pv_state)
                pv_state = step_res.state_out
                pv_avail_val = step_res.available_kw
                pv_gen_val = step_res.generation_kw
                pv_loss_val = step_res.losses_kw
            else:
                demand = float(load_kw[t])
                served = 0.0
                pv_avail_val = 0.0
                pv_gen_val = 0.0
                pv_loss_val = 0.0

            pv_available[t] = pv_avail_val
            pv_generation_kw[t] = pv_gen_val
            generation_kw[t] = pv_gen_val
            served_load_kw[t] = served
            unmet_load_kw[t] = max(demand - served, 0.0)
            curtailment_kw[t] = max(pv_gen_val - served, 0.0)
            losses_kw[t] = pv_loss_val
    else:
        assert strategy is not None
        for t in range(n):
            avail = pv_component.available_power_kw(t, weather, pv_state) if pv_component is not None else 0.0
            demand = float(load_kw[t])
            pv_night_tare = pv_component.night_tare_power_kw(t, weather) if pv_component is not None else 0.0
            bess_aux = bess_component.config.aux_load_kw if bess_component is not None else 0.0
            parasitic = pv_night_tare + bess_aux

            if bess_component is not None:
                soc_now = float(bess_state["soc_fraction"])
                max_chg = bess_component.max_charge_power_kw(weather, bess_state)
                max_dis = bess_component.available_power_kw(t, weather, bess_state)
            else:
                soc_now = 0.0
                max_chg = 0.0
                max_dis = 0.0

            if biomass_component is not None:
                bio_limits = biomass_component.inspect_step_limits(t, weather, biomass_state)
                bio_status_now = str(bio_limits["status"])
                bio_avail = float(bio_limits["available_kw"])
                bio_curr = float(bio_limits["current_power_kw"])
                bio_min_kw = float(bio_limits["min_load_kw"])
                bio_can_start = bool(bio_limits["can_start"])
                bio_can_stop = bool(bio_limits["can_stop"])
                bio_fuel_rem = bio_limits["fuel_remaining_tons"]
            else:
                bio_limits = None
                bio_status_now = "off"
                bio_avail = 0.0
                bio_curr = 0.0
                bio_min_kw = 0.0
                bio_can_start = False
                bio_can_stop = True
                bio_fuel_rem = None

            if diesel_component is not None:
                diesel_limits = diesel_component.inspect_step_limits(t, weather, diesel_state)
                diesel_status_now = str(diesel_limits["status"])
                diesel_avail = float(diesel_limits["available_kw"])
                diesel_curr = float(diesel_limits["current_power_kw"])
                diesel_min_kw = float(diesel_limits["min_load_kw"])
                diesel_can_start = bool(diesel_limits["can_start"])
                diesel_can_stop = bool(diesel_limits["can_stop"])
            else:
                diesel_limits = None
                diesel_status_now = "off"
                diesel_avail = 0.0
                diesel_curr = 0.0
                diesel_min_kw = 0.0
                diesel_can_start = False
                diesel_can_stop = True

            ctx = DispatchContext(
                step_idx=t,
                hour_of_day=int(hours_local[t]),
                month=int(months_local[t]),
                load_kw=demand,
                pv_available_kw=avail,
                bess_soc=soc_now,
                bess_max_charge_kw=max_chg,
                bess_max_discharge_kw=max_dis,
                allow_grid_import=dispatch_cfg.allow_grid_import,
                allow_grid_export=dispatch_cfg.allow_grid_export,
                export_policy=dispatch_cfg.export_policy,
                zero_export_min_import_kw=dispatch_cfg.zero_export_min_import_kw,
                zero_export_min_import_pct=dispatch_cfg.zero_export_min_import_pct,
                parasitic_load_kw=parasitic,
                biomass_status=bio_status_now,
                biomass_available_kw=bio_avail,
                biomass_current_power_kw=bio_curr,
                biomass_min_load_kw=bio_min_kw,
                biomass_can_start=bio_can_start,
                biomass_can_stop=bio_can_stop,
                biomass_fuel_remaining_tons=bio_fuel_rem,
                diesel_status=diesel_status_now,
                diesel_available_kw=diesel_avail,
                diesel_current_power_kw=diesel_curr,
                diesel_min_load_kw=diesel_min_kw,
                diesel_can_start=diesel_can_start,
                diesel_can_stop=diesel_can_stop,
            )
            decision = strategy.decide(ctx)

            if pv_component is not None:
                pv_step = pv_component.step(t, demand, weather, pv_state)
                pv_state = pv_step.state_out
                pv_gen = pv_step.generation_kw
                pv_avail_t = pv_step.available_kw
                pv_losses_t = pv_step.losses_kw
            else:
                pv_gen = 0.0
                pv_avail_t = 0.0
                pv_losses_t = 0.0

            bio_gen = 0.0
            bio_losses = 0.0
            step_reason = decision.trace_reason
            if biomass_component is not None:
                assert bio_limits is not None
                bio_step = biomass_component.step(
                    t,
                    decision.biomass_command_kw,
                    weather,
                    biomass_state,
                    start_request=decision.biomass_start_request,
                    stop_request=decision.biomass_stop_request,
                    precomputed_limits=bio_limits,
                )
                biomass_state = bio_step.state_out
                bio_gen = bio_step.generation_kw
                bio_losses = bio_step.losses_kw
                assert bio_fuel_series is not None
                bio_fuel_series[t] = float(biomass_state["last_step_fuel_tons"])
                bio_status_list.append(str(biomass_state["status"]))
                bio_total_fuel_cost += float(biomass_state["last_step_fuel_cost"])
                bio_total_logistics_cost += float(biomass_state["last_step_logistics_cost"])
                bio_total_var_om_cost += float(biomass_state["last_step_om_cost"])
                bio_total_startup_cost += float(biomass_state["last_step_startup_cost"])
                bio_total_thermal_kwh_th += float(biomass_state["thermal_output_kw_th"]) * h
                if biomass_state.get("last_step_note"):
                    step_reason = f"{step_reason} ({biomass_state['last_step_note']})"

            diesel_gen = 0.0
            diesel_losses = 0.0
            if diesel_component is not None:
                assert diesel_limits is not None
                diesel_step = diesel_component.step(
                    t,
                    decision.diesel_command_kw,
                    weather,
                    diesel_state,
                    precomputed_limits=diesel_limits,
                )
                diesel_state = diesel_step.state_out
                diesel_gen = diesel_step.generation_kw
                diesel_losses = diesel_step.losses_kw
                assert diesel_fuel_series is not None
                diesel_fuel_series[t] = float(diesel_state["last_step_fuel_liters"])
                diesel_status_list.append(str(diesel_state["status"]))
                diesel_total_fuel_cost += float(diesel_state["last_step_fuel_cost"])
                diesel_total_var_om_cost += float(diesel_state["last_step_om_cost"])
                diesel_total_startup_cost += float(diesel_state["last_step_startup_cost"])

            trace_reasons.append(step_reason)

            total_gen = pv_gen + bio_gen + diesel_gen

            chg = 0.0
            dis = 0.0
            effective_allow_export = (
                False
                if dispatch_cfg.export_policy == "zero_export"
                else (
                    True
                    if dispatch_cfg.export_policy == "zero_credit_export"
                    else dispatch_cfg.allow_grid_export
                )
            )
            min_import_t = (
                max(
                    dispatch_cfg.zero_export_min_import_kw,
                    demand * (dispatch_cfg.zero_export_min_import_pct / 100.0),
                )
                if dispatch_cfg.export_policy == "zero_export"
                else 0.0
            )

            if bess_component is not None:
                cmd = decision.bess_command_kw
                if cmd > 0.0 and not dispatch_cfg.allow_grid_import:
                    max_local_chg = max(total_gen - max(demand - min_import_t, 0.0) - parasitic, 0.0)
                    cmd = min(cmd, max_local_chg)
                elif cmd < 0.0 and not effective_allow_export and (
                    biomass_component is not None or diesel_component is not None
                ):
                    max_local_dis = max(max(demand - min_import_t, 0.0) + parasitic - total_gen, 0.0)
                    cmd = -min(-cmd, max_local_dis)
                bess_step = bess_component.step(t, cmd, weather, bess_state)
                bess_state = bess_step.state_out
                chg = bess_step.charge_kw
                dis = bess_step.discharge_kw
                assert bess_soc_series is not None
                assert bess_cap_series is not None
                assert bess_conv_losses_kw is not None
                bess_soc_series[t] = float(bess_state["soc_fraction"])
                bess_cap_series[t] = float(bess_state["effective_capacity_kwh"])
                bess_conv_losses_kw[t] = bess_step.losses_kw

            if dispatch_cfg.allow_grid_import:
                g_import = max((demand + parasitic + chg) - (total_gen + dis), min_import_t)
            elif min_import_t > 0.0:
                g_import = min_import_t
            else:
                g_import = 0.0

            total_supply = total_gen + dis + g_import
            served_parasitic = min(total_supply, parasitic)
            remaining_for_load = max(total_supply - served_parasitic - chg, 0.0)
            served = min(remaining_for_load, demand)
            surplus_after = max(total_supply - served_parasitic - chg - served, 0.0)

            if effective_allow_export:
                g_export = surplus_after
                curtail = 0.0
            else:
                g_export = 0.0
                curtail = surplus_after

            if bess_aux_served_kw is not None and parasitic > 0.0:
                bess_aux_served_kw[t] = served_parasitic * (bess_aux / parasitic)

            pv_available[t] = pv_avail_t
            pv_generation_kw[t] = pv_gen
            biomass_generation_kw[t] = bio_gen
            diesel_generation_kw[t] = diesel_gen
            generation_kw[t] = total_gen
            charge_kw[t] = chg
            discharge_kw[t] = dis
            grid_import_kw[t] = g_import
            grid_export_kw[t] = g_export
            served_load_kw[t] = served
            unmet_load_kw[t] = max(demand - served, 0.0)
            curtailment_kw[t] = curtail
            losses_kw[t] = pv_losses_t + bio_losses + diesel_losses + served_parasitic

    electrical_summary: dict[str, Any] | None = None
    if config.topology_mode == "sld_detail" and config.electrical_network is not None:
        component_hourly_kw: dict[str, np.ndarray] = {
            "load": served_load_kw,
        }
        active_sld: set[str] = {"load"}
        if pv_component is not None:
            component_hourly_kw["pv"] = pv_generation_kw
            active_sld.add("pv")
        if bess_component is not None:
            component_hourly_kw["bess"] = discharge_kw - charge_kw
            active_sld.add("bess")
        if biomass_component is not None:
            component_hourly_kw["biomass"] = biomass_generation_kw
            active_sld.add("biomass")
        if diesel_component is not None:
            component_hourly_kw["diesel"] = diesel_generation_kw
            active_sld.add("diesel")
        if dispatch_cfg.allow_grid_import or dispatch_cfg.allow_grid_export:
            component_hourly_kw["grid"] = grid_import_kw - grid_export_kw
            active_sld.add("grid")

        elec_eval = evaluate_electrical_network(
            config.electrical_network,
            component_hourly_kw=component_hourly_kw,
            step_hours=h,
            active_components=active_sld,
        )
        electrical_summary = elec_eval["summary"]
        val_info = electrical_summary["validation"]
        if not val_info["valid"]:
            first_err = val_info["errors"][0]
            raise EngineError(
                "invalid_electrical_network",
                f"Validasi jaringan SLD gagal ({first_err['code']}): {first_err['message']}",
            )

        sld_loss_series = elec_eval["total_loss_kw_series"]
        eff_allow_export_sld = (
            False
            if dispatch_cfg.export_policy == "zero_export"
            else (
                True
                if dispatch_cfg.export_policy == "zero_credit_export"
                else dispatch_cfg.allow_grid_export
            )
        )
        for t in range(n):
            sld_loss_t = float(sld_loss_series[t])
            if sld_loss_t <= 0.0:
                continue
            demand_t = float(load_kw[t])
            total_gen_t = float(generation_kw[t])
            dis_t = float(discharge_kw[t])
            chg_t = float(charge_kw[t])
            base_losses_t = float(losses_kw[t])
            min_imp_sld = (
                max(
                    dispatch_cfg.zero_export_min_import_kw,
                    demand_t * (dispatch_cfg.zero_export_min_import_pct / 100.0),
                )
                if dispatch_cfg.export_policy == "zero_export"
                else 0.0
            )

            if dispatch_cfg.allow_grid_import:
                g_import_t = max(
                    (demand_t + base_losses_t + sld_loss_t + chg_t) - (total_gen_t + dis_t),
                    min_imp_sld,
                )
            elif min_imp_sld > 0.0:
                g_import_t = max(float(grid_import_kw[t]), min_imp_sld)
            else:
                g_import_t = float(grid_import_kw[t])

            total_supply_t = total_gen_t + dis_t + g_import_t
            avail_for_sld = max(total_supply_t - base_losses_t - chg_t, 0.0)
            served_sld_t = min(avail_for_sld, sld_loss_t)
            remaining_for_load_t = max(avail_for_sld - served_sld_t, 0.0)
            served_t = min(remaining_for_load_t, demand_t)
            surplus_t = max(remaining_for_load_t - served_t, 0.0)

            if eff_allow_export_sld:
                g_export_t = surplus_t
                curtail_t = 0.0
            else:
                g_export_t = 0.0
                curtail_t = surplus_t

            grid_import_kw[t] = g_import_t
            grid_export_kw[t] = g_export_t
            served_load_kw[t] = served_t
            unmet_load_kw[t] = max(demand_t - served_t, 0.0)
            curtailment_kw[t] = curtail_t
            losses_kw[t] = base_losses_t + served_sld_t

    balance = PowerBalanceSeries(
        load_kw=load_kw,
        pv_available_kw=pv_available,
        generation_kw=generation_kw,
        charge_kw=charge_kw,
        discharge_kw=discharge_kw,
        grid_import_kw=grid_import_kw,
        grid_export_kw=grid_export_kw,
        served_load_kw=served_load_kw,
        unmet_load_kw=unmet_load_kw,
        curtailment_kw=curtailment_kw,
        losses_kw=losses_kw,
        pv_generation_kw=pv_generation_kw,
        biomass_generation_kw=biomass_generation_kw,
        diesel_generation_kw=diesel_generation_kw,
    )

    max_err = balance.max_balance_error_kw()
    if max_err > BALANCE_TOLERANCE_KW:
        raise EngineError(
            "power_balance_violation",
            f"Neraca daya tidak tertutup: galat maksimum {max_err} kW.",
        )

    total_load_kwh = float(np.sum(load_kw) * h)
    pv_gen_kwh = float(np.sum(pv_generation_kw) * h)
    bio_gen_kwh = float(np.sum(biomass_generation_kw) * h)
    diesel_gen_kwh = float(np.sum(diesel_generation_kw) * h)
    served_kwh = float(np.sum(served_load_kw) * h)
    unmet_kwh = float(np.sum(unmet_load_kw) * h)
    curtail_kwh = float(np.sum(curtailment_kw) * h)
    grid_imp_kwh = float(np.sum(grid_import_kw) * h)

    non_renewable_bio_kwh = (
        bio_gen_kwh if (biomass_component is not None and not biomass_component.config.effective_is_renewable) else 0.0
    )
    non_renewable_diesel_kwh = (
        diesel_gen_kwh if (diesel_component is not None and not diesel_component.config.is_renewable) else 0.0
    )
    if total_load_kwh > 0.0:
        renewable_fraction = min(
            max((served_kwh - grid_imp_kwh - non_renewable_bio_kwh - non_renewable_diesel_kwh) / total_load_kwh, 0.0),
            1.0,
        )
    else:
        renewable_fraction = 0.0
    total_hours = n * h
    capacity_factor = (pv_gen_kwh / (pv_cap_kwp * total_hours)) if (pv_cap_kwp > 0.0 and total_hours > 0.0) else 0.0
    specific_yield = (pv_gen_kwh / pv_cap_kwp) if pv_cap_kwp > 0.0 else 0.0

    pv_curtailed_series_kw = np.minimum(curtailment_kw, pv_generation_kw)
    pv_potential_kwh = pv_gen_kwh
    pv_curtailed_kwh = float(np.sum(pv_curtailed_series_kw) * h)
    pv_utilized_kwh = max(pv_potential_kwh - pv_curtailed_kwh, 0.0)
    curtailment_pct = (pv_curtailed_kwh / pv_potential_kwh * 100.0) if pv_potential_kwh > 0.0 else 0.0
    curtailment_hours = int(np.sum(curtailment_kw > 1e-6))
    month_idx_arr = config.time_config.month_indices()
    monthly_curtailment = tuple(
        round(float(np.sum(pv_curtailed_series_kw[month_idx_arr == m]) * h), 3) for m in range(1, 13)
    )

    summary = AnnualSummary(
        steps_count=n,
        step_minutes=config.time_config.step_minutes,
        total_load_kwh=total_load_kwh,
        pv_generation_kwh=pv_gen_kwh,
        served_load_kwh=served_kwh,
        unmet_load_kwh=unmet_kwh,
        curtailment_kwh=curtail_kwh,
        renewable_fraction=renewable_fraction,
        pv_capacity_factor=capacity_factor,
        pv_specific_yield_kwh_per_kwp=specific_yield,
        max_balance_error_kw=max_err,
        diesel_generation_kwh=diesel_gen_kwh,
        pv_potential_kwh=pv_potential_kwh,
        pv_utilized_kwh=pv_utilized_kwh,
        pv_curtailed_kwh=pv_curtailed_kwh,
        curtailment_pct=curtailment_pct,
        curtailment_hours=curtailment_hours,
        monthly_curtailment_kwh=monthly_curtailment,
    )

    bess_summary: BESSSummary | None = None
    events: list[LifecycleEvent] = []
    if bess_component is not None:
        assert bess_conv_losses_kw is not None
        assert bess_aux_served_kw is not None
        bess_events = list(bess_state.get("events", []))
        bess_repl_count = len(bess_events) if initial_bess_state is not None else int(bess_state["replacement_count"])
        bess_summary = BESSSummary(
            total_charge_kwh=float(np.sum(charge_kw) * h),
            total_discharge_kwh=float(np.sum(discharge_kw) * h),
            conversion_losses_kwh=float(np.sum(bess_conv_losses_kw) * h),
            aux_load_kwh=float(np.sum(bess_aux_served_kw) * h),
            equivalent_full_cycles=float(bess_state["equivalent_full_cycles"]),
            final_soc_fraction=float(bess_state["soc_fraction"]),
            final_effective_capacity_kwh=float(bess_state["effective_capacity_kwh"]),
            replacement_count=bess_repl_count,
        )
        events.extend(bess_events)

    biomass_summary: BiomassSummary | None = None
    if biomass_component is not None:
        fuel_params = biomass_component.config.effective_fuel_params
        fixed_om_cost = biomass_component.config.rated_capacity_kw * biomass_component.config.fixed_om_per_kw_year
        biomass_summary = BiomassSummary(
            fuel_name=fuel_params.fuel_name,
            fuel_preset=biomass_component.config.fuel_preset,
            total_generation_kwh=bio_gen_kwh,
            total_operating_hours=float(biomass_state["total_operating_hours"]),
            startup_count=int(biomass_state["startup_count"]),
            overhaul_count=int(biomass_state["overhaul_count"]),
            total_fuel_tons=float(biomass_state["fuel_consumed_total_tons"]),
            total_fuel_cost=bio_total_fuel_cost,
            total_logistics_cost=bio_total_logistics_cost,
            total_variable_om_cost=bio_total_var_om_cost,
            total_fixed_om_cost=fixed_om_cost,
            total_startup_cost=bio_total_startup_cost,
            total_co2e_kg=float(biomass_state["co2e_emitted_kg"]),
            total_thermal_output_kwh_th=bio_total_thermal_kwh_th,
            is_renewable=fuel_params.is_renewable,
        )
        events.extend(biomass_state.get("events", []))

    diesel_summary: DieselSummary | None = None
    if diesel_component is not None:
        diesel_fixed_om_cost = diesel_component.config.rated_capacity_kw * diesel_component.config.fixed_om_per_kw_year
        diesel_summary = DieselSummary(
            total_generation_kwh=diesel_gen_kwh,
            total_operating_hours=float(diesel_state["total_operating_hours"]),
            startup_count=int(diesel_state["startup_count"]),
            overhaul_count=int(diesel_state["overhaul_count"]),
            total_fuel_liters=float(diesel_state["fuel_consumed_total_liters"]),
            total_fuel_cost=diesel_total_fuel_cost,
            total_variable_om_cost=diesel_total_var_om_cost,
            total_fixed_om_cost=diesel_fixed_om_cost,
            total_startup_cost=diesel_total_startup_cost,
            total_co2e_kg=float(diesel_state["co2e_emitted_kg"]),
            is_renewable=diesel_component.config.is_renewable,
        )
        events.extend(diesel_state.get("events", []))

    return SimulationResult(
        engine_version=ENGINE_VERSION,
        contract_version=config.contract_version,
        config_hash=_compute_config_hash(config, weather, load_profile),
        calculated_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        config=config,
        weather=weather,
        pv_output=pv_output,
        balance=balance,
        daily=_aggregate_daily(balance, config.time_config),
        monthly=_aggregate_monthly(balance, config.time_config),
        summary=summary,
        bess_soc=bess_soc_series,
        bess_effective_capacity_kwh=bess_cap_series,
        bess_summary=bess_summary,
        lifecycle_events=tuple(events),
        trace_reasons=tuple(trace_reasons),
        dispatch_strategy=None if is_stage_1_loop else dispatch_cfg.strategy,
        biomass_generation_kw=biomass_generation_kw if biomass_component is not None else None,
        biomass_status=tuple(bio_status_list),
        biomass_fuel_tons=bio_fuel_series,
        biomass_summary=biomass_summary,
        final_bess_state=dict(bess_state) if bess_component is not None else None,
        final_biomass_state=dict(biomass_state) if biomass_component is not None else None,
        diesel_generation_kw=diesel_generation_kw if diesel_component is not None else None,
        diesel_fuel_liters=diesel_fuel_series,
        diesel_status=tuple(diesel_status_list),
        diesel_summary=diesel_summary,
        final_diesel_state=dict(diesel_state) if diesel_component is not None else None,
        electrical_summary=electrical_summary,
    )
