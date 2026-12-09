"""Katalog preset lokasi, strategi dispatch, dan konfigurasi contoh hybrid."""

from typing import Any

from app.hybrid.biomass import BIOMASS_FUEL_PRESETS, BIOMASS_PLANT_SAMPLES
from app.hybrid.diesel import (
    DEFAULT_DIESEL_EMISSION_FACTOR_KG_PER_LITER,
    DEFAULT_DIESEL_FIXED_OM_IDR,
    DEFAULT_DIESEL_FUEL_PRICE_IDR,
    DEFAULT_DIESEL_MIN_LOAD_FRACTION,
    DEFAULT_DIESEL_OVERHAUL_HOURS,
    DEFAULT_DIESEL_SLOPE_L_PER_KWH,
)
from app.hybrid.ems import get_default_ems_rule_set_dict, get_ems_rule_presets
from app.version import ENGINE_VERSION

CONTRACT_VERSION = "0.5"
STAGE7_CONTRACT_VERSION = "0.6"
STAGE8B_CONTRACT_VERSION = "0.7"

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


def build_presets_payload() -> dict[str, Any]:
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
