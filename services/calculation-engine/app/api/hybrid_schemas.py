"""Skema Pydantic ketat untuk endpoint sistem hybrid Tahap 5 sampai 8B."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class HybridStrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class HybridWeatherPreviewRequest(HybridStrictModel):
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    timezone: str = Field(default="Asia/Jakarta", min_length=1, max_length=64)
    weather_source: Literal["pvgis_tmy", "custom_json"] = "pvgis_tmy"
    step_minutes: int = 60
    weather_data: dict[str, Any] | None = None


class HybridLoadProfileInput(HybridStrictModel):
    mode: Literal["synthetic", "csv"] = "synthetic"
    base_load_kw: float | None = None
    peak_load_kw: float | None = None
    seed: int = 42
    daily_profile: list[float] | None = None
    hourly_profile: list[float] | None = None
    monthly_factors: list[float] | None = None
    noise_fraction: float = 0.05
    preset_id: str | None = None
    weekend_factor: float | None = None
    scaling_mode: Literal["peak_kw", "monthly_kwh"] = "peak_kw"
    target_monthly_kwh: float | None = None
    csv_text: str | None = None


class HybridLoadPreviewRequest(HybridStrictModel):
    step_minutes: int = 60
    timezone: str = Field(default="Asia/Jakarta", min_length=1, max_length=64)
    load_profile: HybridLoadProfileInput


class HybridProjectInput(HybridStrictModel):
    project_name: str = Field(min_length=1, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    elevation_m: float | None = None
    timezone: str = Field(default="Asia/Jakarta", min_length=1, max_length=64)
    currency_code: str = Field(default="IDR", pattern=r"^[A-Z]{3}$")


class PvRoutingGroupRuleInput(HybridStrictModel):
    group_id: str = Field(min_length=1, max_length=64)
    label: str = Field(default="", max_length=120)
    share_fraction: float = Field(ge=0.0, le=1.0)
    target: Literal["hybrid_default", "bess_priority", "grid_direct", "load_only"] = "hybrid_default"


class HybridDispatchParamsInput(HybridStrictModel):
    allow_grid_import: bool = False
    allow_grid_export: bool = False
    export_policy: Literal["allow_export", "zero_export", "zero_credit_export"] = "allow_export"
    zero_export_min_import_kw: float = Field(default=0.0, ge=0.0)
    zero_export_min_import_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    target_soc_fraction: float = 0.80
    peak_limit_kw: float | None = None
    peak_hours: list[int] = Field(default_factory=lambda: [17, 18, 19, 20, 21])
    off_peak_hours: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5])
    tou_charge_soc_target: float = 0.90
    tou_discharge_soc_floor: float = 0.25
    wbp_start_hour: int = Field(default=18, ge=0, le=23)
    wbp_end_hour: int = Field(default=22, ge=1, le=24)
    ems_rules: dict[str, Any] | None = None
    pv_routing_rules: list[PvRoutingGroupRuleInput] | None = None


class HybridEMSValidateRequest(HybridStrictModel):
    ems_rules: dict[str, Any]


class IncomerBreakerConfig(HybridStrictModel):
    breaker_type: Literal["MCCB", "ACB", "VCB", "LBS"] = "ACB"
    frame_af: float = Field(gt=0.0)
    trip_at: float = Field(gt=0.0)
    icu_ka: float = Field(gt=0.0)


class PanelNodeConfig(HybridStrictModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    category: Literal["lv_panel", "mv_switchgear", "aux_panel"]
    voltage_v: float = Field(gt=0.0)
    busbar_rating_a: float = Field(gt=0.0)
    phases: Literal["3P3W", "3P4W"] = "3P4W"
    x: float | None = None
    y: float | None = None
    short_circuit_ka: float = Field(default=25.0, gt=0.0)
    incomer_breaker: IncomerBreakerConfig | None = None
    ct_primary_a: float | None = Field(default=None, gt=0.0)
    ct_secondary_a: float | None = Field(default=5.0, gt=0.0)
    vt_ratio: str | None = Field(default=None, max_length=32)
    relay_codes: list[str] = Field(default_factory=list)
    has_lightning_arrester: bool = False
    capex: float = Field(default=0.0, ge=0.0)


class TransformerNodeConfig(HybridStrictModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    role: Literal["isolation", "step_up", "auxiliary"]
    rating_kva: float = Field(gt=0.0)
    primary_voltage_v: float = Field(gt=0.0)
    secondary_voltage_v: float = Field(gt=0.0)
    nominal_efficiency_pct: float = Field(default=98.5, gt=50.0, le=100.0)
    x: float | None = None
    y: float | None = None
    p0_kw: float | None = Field(default=None, ge=0.0)
    pk_kw: float | None = Field(default=None, ge=0.0)
    impedance_z_pct: float = Field(default=6.0, gt=0.0, le=25.0)
    vector_group: str = Field(default="Dyn11", min_length=1, max_length=32)
    cooling: Literal["ONAN", "Dry"] = "ONAN"
    mechanical_protections: list[str] = Field(default_factory=lambda: ["OTI", "WTI", "PRD", "Buchholz"])
    ngr_ohm: float | None = Field(default=None, ge=0.0)
    ngr_ampere: float | None = Field(default=None, gt=0.0)
    capex: float = Field(default=0.0, ge=0.0)
    om_annual: float = Field(default=0.0, ge=0.0)


class TerminalNodeConfig(HybridStrictModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    kind: Literal["pv", "bess", "biomass", "diesel", "load", "grid"]
    voltage_v: float = Field(default=400.0, gt=0.0)
    rated_kw: float | None = Field(default=None, ge=0.0)
    x: float | None = None
    y: float | None = None


class FeederProtectionConfig(HybridStrictModel):
    breaker_type: Literal["MCCB", "ACB", "VCB", "LBS"] = "MCCB"
    frame_af: float = Field(gt=0.0)
    trip_at: float = Field(gt=0.0)
    icu_ka: float = Field(gt=0.0)
    ct_primary_a: float | None = Field(default=None, gt=0.0)
    relay_codes: list[str] = Field(default_factory=list)


class CableFeederConfig(HybridStrictModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    source_id: str = Field(min_length=1, max_length=64)
    target_id: str = Field(min_length=1, max_length=64)
    bidirectional: bool = False
    conductor: Literal["Cu", "Al"] = "Cu"
    insulation: str = Field(default="XLPE/PVC", min_length=1, max_length=32)
    voltage_class: Literal["0.6/1kV", "12/20kV"] = "0.6/1kV"
    cross_section_mm2: float = Field(gt=0.0)
    parallel_runs: int = Field(default=1, ge=1, le=20)
    length_m: float = Field(ge=0.0)
    r_ohm_per_km: float | None = Field(default=None, ge=0.0)
    x_ohm_per_km: float | None = Field(default=None, ge=0.0)
    base_ampacity_a: float | None = Field(default=None, gt=0.0)
    derating_factor: float = Field(default=0.85, gt=0.0, le=1.2)
    operating_temp_c: float = Field(default=90.0, gt=0.0, le=150.0)
    power_factor: float = Field(default=0.95, gt=0.1, le=1.0)
    max_voltage_drop_pct: float = Field(default=3.0, gt=0.0, le=20.0)
    capex_per_m: float = Field(default=0.0, ge=0.0)
    protection: FeederProtectionConfig | None = None


class ElectricalNetworkConfig(HybridStrictModel):
    id: str | None = Field(default=None, max_length=64)
    name_id: str | None = Field(default=None, max_length=160)
    name_en: str | None = Field(default=None, max_length=160)
    main_outgoing_node_id: str = Field(default="", max_length=64)
    component_node_map: dict[Literal["pv", "bess", "biomass", "diesel", "load", "grid"], str] = Field(
        default_factory=dict
    )
    source_nodes: list[TerminalNodeConfig] = Field(default_factory=list)
    panels: list[PanelNodeConfig] = Field(default_factory=list)
    transformers: list[TransformerNodeConfig] = Field(default_factory=list)
    cables: list[CableFeederConfig] = Field(default_factory=list)


class HybridElectricalValidateRequest(HybridStrictModel):
    electrical_network: ElectricalNetworkConfig
    component_peak_kw: dict[Literal["pv", "bess", "biomass", "diesel", "load", "grid"], float] | None = None


class HybridElectricalAutoSizeRequest(HybridStrictModel):
    electrical_network: ElectricalNetworkConfig
    component_peak_kw: dict[Literal["pv", "bess", "biomass", "diesel", "load", "grid"], float] | None = None
    target_id: str | None = Field(default=None, max_length=64)


class HybridSimulationInput(HybridStrictModel):
    step_minutes: int = 60
    leap_day_policy: Literal["ignore_feb_29"] = "ignore_feb_29"
    weather_source: Literal["pvgis_tmy", "custom_json"] = "pvgis_tmy"
    weather_data: dict[str, Any] | None = None
    topology_mode: Literal["simple", "sld_detail"] = "simple"
    electrical_network: ElectricalNetworkConfig | None = None
    dispatch_strategy: Literal[
        "self_consumption",
        "load_following",
        "cycle_charging",
        "peak_shaving",
        "time_of_use_arbitrage",
        "wbp_peak_shaving",
        "custom_ems",
    ] = "load_following"
    dispatch_params: HybridDispatchParamsInput = Field(default_factory=HybridDispatchParamsInput)
    project_lifetime_years: int = Field(default=25, ge=1, le=40)
    multi_year_mode: Literal["scaled_year_1", "full_hourly"] = "scaled_year_1"
    pv_annual_degradation_fraction: float | None = None
    scaled_bess_replacement_interval_years: int | None = None
    scaled_biomass_overhaul_interval_years: int | None = None
    scaled_diesel_overhaul_interval_years: int | None = None


class HybridPVInput(HybridStrictModel):
    enabled: bool = True
    model: Literal["pvwatts_v1", "detailed_v1"] = "detailed_v1"
    capacity_kwp: float = Field(default=0.0, ge=0.0, le=10_000_000.0)
    inverter_ac_kw: float | None = Field(default=None, ge=0.0)
    decompose_ghi_if_missing: bool = True
    transposition_model: Literal["isotropic", "hay_davies", "perez"] = "perez"
    albedo: float = 0.2
    tracking_mode: Literal["fixed", "single_axis", "two_axis"] = "fixed"
    tilt_degrees: float = 10.0
    azimuth_degrees: float = 0.0
    max_angle_deg: float = 60.0
    backtracking: bool = True
    gcr: float = 0.35
    iam_b0: float = 0.05
    soiling_monthly: list[float] | None = None
    snow_loss_monthly: list[float] | None = None
    cell_temp_model: Literal["noct", "faiman"] = "faiman"
    noct_c: float = 45.0
    faiman_u0: float = 25.0
    faiman_u1: float = 6.84
    dc_model: Literal["pvwatts", "single_diode"] = "pvwatts"
    temp_coeff_per_c: float = -0.004
    i_sc: float = 13.8
    v_oc: float = 49.5
    i_mp: float = 13.0
    v_mp: float = 41.5
    alpha_sc: float = 0.0069
    beta_voc: float = -0.1386
    cells_in_series: int = 72
    n_modules_series: int | None = None
    n_strings_parallel: int | None = None
    system_loss_fraction: float = 0.14
    mismatch_fraction: float = 0.02
    dc_wiring_fraction: float = 0.02
    shading_fraction: float = 0.0
    availability_fraction: float = 0.01
    lid_fraction: float = 0.015
    annual_degradation_fraction: float = 0.005
    inverter_model: Literal["constant", "efficiency_curve"] = "constant"
    inverter_efficiency: float = 0.96
    efficiency_curve_points: list[list[float]] | None = None
    night_tare_kw: float = 0.0


class HybridBESSInput(HybridStrictModel):
    enabled: bool = False
    nominal_capacity_kwh: float = 0.0
    max_charge_kw: float | None = None
    max_discharge_kw: float | None = None
    c_rate_charge: float | None = None
    c_rate_discharge: float | None = None
    soc_min_fraction: float = 0.20
    soc_max_fraction: float = 0.95
    initial_soc_fraction: float = 0.50
    charge_efficiency: float = 0.94
    discharge_efficiency: float = 0.94
    pcs_loss_fraction: float = 0.02
    aux_load_kw: float = 0.0
    calendar_fade_per_year: float = 0.015
    cycle_fade_per_efc: float = 0.00005
    eol_capacity_fraction: float = 0.80
    replacement_cost: float = 0.0


class HybridBiomassInput(HybridStrictModel):
    enabled: bool = False
    plant_sample: str | None = None
    rated_capacity_kw: float | None = None
    min_load_fraction: float | None = None
    min_load_kw: float | None = None
    ramp_up_kw_per_hour: float | None = None
    ramp_down_kw_per_hour: float | None = None
    startup_time_hours: float | None = None
    shutdown_time_hours: float | None = None
    min_up_time_hours: float | None = None
    min_down_time_hours: float | None = None
    startup_fuel_tons: float | None = None
    fuel_curve_model: Literal["piecewise_heat_rate", "piecewise_efficiency", "willans_linear"] | None = None
    fuel_curve_points: list[list[float]] | None = None
    no_load_fuel_kw_th: float | None = None
    slope_kw_th_per_kw_el: float | None = None
    fuel_preset: Literal["efb", "wood_pellet", "pks", "woodchip", "rice_husk", "custom"] | None = None
    fuel_name: str | None = None
    moisture_fraction: float | None = None
    lhv_mj_per_kg: float | None = None
    lhv_basis: Literal["as_received", "dry"] | None = None
    fuel_price_per_ton: float | None = None
    logistics_cost_per_ton: float | None = None
    supply_period: Literal["unlimited", "daily", "monthly", "annual"] | None = None
    supply_limit_tons: float | None = None
    scheduled_outage_windows: list[dict[str, Any]] | None = None
    unplanned_outage_rate: float | None = None
    mean_time_to_repair_hours: float | None = None
    outage_seed: int | None = None
    fixed_om_per_kw_year: float | None = None
    variable_om_per_kwh: float | None = None
    startup_cost: float | None = None
    overhaul_schedule_mode: Literal["operating_hours", "fixed_years"] | None = None
    overhaul_interval_operating_hours: float | None = None
    overhaul_interval_years: int | None = None
    overhaul_first_year: int | None = None
    overhaul_start_day: int | None = None
    overhaul_downtime_days: float | None = None
    overhaul_cost: float | None = None
    emission_factor_kg_co2e_per_kg_fuel: float | None = None
    emission_factor_kg_co2e_per_kwh: float | None = None
    supply_chain_emission_kg_co2e_per_ton: float | None = None
    biogenic_co2_accounting: Literal["zero_net", "gross"] | None = None
    is_renewable: bool | None = None
    emission_source_note: str | None = None
    chp_enabled: bool | None = None
    heat_to_power_ratio: float | None = None
    thermal_efficiency_fraction: float | None = None
    auxiliary_consumption_fraction: float | None = None
    plant_heat_rate_kj_per_kwh: float | None = None


class HybridDieselInput(HybridStrictModel):
    enabled: bool = False
    rated_capacity_kw: float | None = None
    min_load_fraction: float | None = None
    fuel_curve_model: Literal["willans_linear", "piecewise_sfc"] | None = None
    no_load_fuel_liters_per_hour: float | None = None
    slope_liters_per_kwh: float | None = None
    fuel_curve_points: list[list[float]] | None = None
    min_run_time_hours: float | None = None
    min_down_time_hours: float | None = None
    fuel_price_per_liter: float | None = None
    fixed_om_per_kw_year: float | None = None
    variable_om_per_operating_hour: float | None = None
    startup_cost: float | None = None
    overhaul_interval_operating_hours: float | None = None
    overhaul_cost: float | None = None
    emission_factor_kg_co2e_per_liter: float | None = None
    is_renewable: bool | None = None


class HybridComponentsInput(HybridStrictModel):
    pv: HybridPVInput | None = None
    bess: HybridBESSInput | None = None
    biomass: HybridBiomassInput | None = None
    diesel: HybridDieselInput | None = None


class HybridGrantInput(HybridStrictModel):
    program: Literal["jcm", "global_south", "nedo", "custom"] = "jcm"
    program_label: str | None = Field(default=None, max_length=120)
    target_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    eligible_share: float = Field(default=1.0, ge=0.0, le=1.0)
    max_rate: float = Field(default=1.0, ge=0.0, le=1.0)
    cap_amount: float = Field(default=0.0, ge=0.0)
    timing: Literal["construction", "reimbursement"] = "construction"
    reimbursement_years_after_cod: int = Field(default=1, ge=0, le=40)
    advance_fraction: float = Field(default=0.0, ge=0.0, le=1.0)
    bridge_loan_interest_rate: float = Field(default=0.0, ge=0.0)
    accounting_mode: Literal[
        "none",
        "reduce_depreciable_base",
        "deferred_income",
        "income_at_receipt",
    ] = "none"


class HybridFinanceInput(HybridStrictModel):
    currency_code: str | None = None
    tax_model: Literal["pre_tax", "after_tax"] = "pre_tax"
    revenue_mode: Literal["avoided_cost", "ppa_generation"] = "avoided_cost"
    discount_rate: float = 0.10
    general_inflation_rate: float = 0.0
    tariff_escalation_rate: float = 0.02
    om_escalation_rate: float = 0.02
    fuel_escalation_rate: float = 0.02
    replacement_escalation_rate: float = 0.0
    electricity_tariff_per_kwh: float = 1445.0
    ppa_tariff_idr_per_kwh: float | None = Field(default=None, ge=0.0)
    grid_import_tariff_per_kwh: float = 1445.0
    grid_export_tariff_per_kwh: float = 0.0
    unmet_load_penalty_per_kwh: float = 0.0
    pv_capex: float | None = None
    pv_capex_per_kwp: float = 11_500_000.0
    bess_capex: float | None = None
    bess_capex_per_kwh: float = 3_500_000.0
    biomass_capex: float | None = None
    biomass_capex_per_kw: float = 18_000_000.0
    diesel_capex: float | None = None
    diesel_capex_per_kw: float = 4_500_000.0
    bos_and_other_capex: float = 0.0
    capital_grant_amount: float = 0.0
    capital_grant_fraction: float = 0.0
    tax_credit_fraction: float = 0.0
    pv_fixed_om_per_kwp_year: float = 0.0
    pv_om_fraction_of_capex: float | None = 0.015
    bess_fixed_om_per_kwh_year: float = 50_000.0
    bess_om_fraction_of_capex: float | None = None
    biomass_fixed_om_override: float | None = None
    diesel_fixed_om_override: float | None = None
    inverter_replacement_year: int | None = 13
    inverter_replacement_cost: float = 420_000_000.0
    bess_design_life_years: float | None = 10.0
    inverter_design_life_years: float | None = 12.0
    biomass_overhaul_life_years: float | None = 5.0
    diesel_overhaul_life_years: float | None = 5.0
    residual_salvage_fraction_of_capex: float = 0.0
    corporate_tax_rate: float = 0.22
    depreciation_years: int | None = None
    grid_emission_factor_kg_co2e_per_kwh: float = 0.78
    viability_irr_margin: float = 0.02

    finance_mode: Literal["simple", "project_finance"] = "simple"
    fx_idr_per_usd: float = 17500.0
    fx_jpy_per_usd: float = 155.0
    construction_years: int = Field(default=0, ge=0, le=10)
    operation_years: int | None = Field(default=None, ge=1, le=40)
    year_1_ramp_up_fraction: float = Field(default=1.0, gt=0.0, le=1.0)
    land_and_site_capex: float = Field(default=0.0, ge=0.0)
    development_and_consultancy_capex: float = Field(default=0.0, ge=0.0)
    contingency_fraction_of_epc: float = Field(default=0.0, ge=0.0, lt=1.0)
    vat_rate: float = Field(default=0.0, ge=0.0, lt=1.0)
    capex_vat_creditable_fraction: float = Field(default=1.0, ge=0.0, le=1.0)
    working_capital_months_of_yr1_opex: float = Field(default=0.0, ge=0.0)
    jcm_grant_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    grant: HybridGrantInput | None = None
    equity_ratio: float = Field(default=1.0, ge=0.0, le=1.0)
    debt_ratio: float | None = Field(default=None, ge=0.0, le=1.0)
    debt_interest_rate: float = Field(default=0.0, ge=0.0)
    loan_tenor_years: int = Field(default=0, ge=0, le=40)
    grace_period_years: int | None = Field(default=None, ge=0, le=10)
    cost_of_equity: float | None = Field(default=None, gt=-1.0)
    wacc_override: float | None = Field(default=None, gt=-1.0)
    fuel_escalation_step_years: int = Field(default=1, ge=1, le=40)
    insurance_fraction_of_capex_incl_idc: float = Field(default=0.0, ge=0.0, lt=1.0)
    om_vat_creditable_fraction: float = Field(default=1.0, ge=0.0, le=1.0)
    main_equipment_capex_share: float = Field(default=1.0, ge=0.0, le=1.0)
    main_equipment_useful_life_years: int = Field(default=20, ge=1, le=40)
    other_assets_useful_life_years: int = Field(default=15, ge=1, le=40)
    tax_exempt_years: int = Field(default=0, ge=0, le=40)
    reduced_tax_years: int = Field(default=0, ge=0, le=40)
    reduced_tax_rate: float = Field(default=0.0, ge=0.0, lt=1.0)

    tariff_mode: Literal["flat", "pln_tou"] = "flat"
    lwbp_tariff_idr_per_kwh: float | None = Field(default=None, ge=0.0)
    wbp_multiplier_k: float = Field(default=1.4, gt=0.0)
    wbp_tariff_idr_per_kwh: float | None = Field(default=None, ge=0.0)
    wbp_start_hour: int = Field(default=18, ge=0, le=23)
    wbp_end_hour: int = Field(default=22, ge=1, le=24)
    apply_minimum_charge: bool = False
    contracted_power_kva: float | None = Field(default=None, ge=0.0)
    minimum_charge_hours: float = Field(default=40.0, ge=0.0)

    enable_multi_year_degradation: bool = False
    pv_degradation_pct_per_year: float = Field(default=0.0, ge=0.0, lt=100.0)
    bess_degradation_pct_per_year: float = Field(default=0.0, ge=0.0, lt=100.0)
    bess_replacement_year: int | None = Field(default=None, ge=1, le=40)
    bess_replacement_cost_pct: float = Field(default=60.0, ge=0.0, le=500.0)
    tariff_escalation_pct_per_year: float = Field(default=0.0, ge=-50.0, le=100.0)
    fuel_escalation_pct_per_year: float = Field(default=0.0, ge=-50.0, le=100.0)
    om_escalation_pct_per_year: float = Field(default=0.0, ge=-50.0, le=100.0)

    grid_emission_region: str | None = None
    custom_grid_emission_factor_kg_per_kwh: float | None = Field(default=None, ge=0.0)
    diesel_emission_factor_kg_per_liter: float = Field(default=2.68, ge=0.0)
    biomass_emission_factor_kg_per_kwh: float = Field(default=0.0, ge=0.0)
    carbon_price_idr_per_tco2: float = Field(default=0.0, ge=0.0)

    capex_input_mode: Literal["unit_rate", "component_breakdown", "boq_upload"] = "unit_rate"
    fx_jpy_to_idr: float = Field(default=107.58, gt=0.0)
    component_capex_breakdown: "ComponentCapexBreakdownInput | None" = None
    boq_packages: "list[BoqPackageInput] | None" = None


class ComponentCapexBreakdownInput(HybridStrictModel):
    module_idr_per_kwp: float = Field(default=0.0, ge=0.0)
    inverter_idr_per_kwp: float = Field(default=0.0, ge=0.0)
    mounting_idr_per_kwp: float = Field(default=0.0, ge=0.0)
    bos_install_idr_per_kwp: float = Field(default=0.0, ge=0.0)
    other_fixed_idr: float = Field(default=0.0, ge=0.0)

    battery_pack_idr_per_kwh: float = Field(default=0.0, ge=0.0)
    pcs_idr_per_kw: float = Field(default=0.0, ge=0.0)
    ems_bms_fixed_idr: float = Field(default=0.0, ge=0.0)
    install_civil_fixed_idr: float = Field(default=0.0, ge=0.0)

    boiler_gasifier_idr_per_kwe: float = Field(default=0.0, ge=0.0)
    turbine_gen_idr_per_kwe: float = Field(default=0.0, ge=0.0)
    fuel_handling_fixed_idr: float = Field(default=0.0, ge=0.0)
    civil_mechanical_fixed_idr: float = Field(default=0.0, ge=0.0)
    electrical_interconnection_fixed_idr: float = Field(default=0.0, ge=0.0)

    genset_idr_per_kwe: float = Field(default=0.0, ge=0.0)
    fuel_system_fixed_idr: float = Field(default=0.0, ge=0.0)
    install_sync_fixed_idr: float = Field(default=0.0, ge=0.0)

    electrical_bos_fixed_idr: float = Field(default=0.0, ge=0.0)
    ems_scada_fixed_idr: float = Field(default=0.0, ge=0.0)
    civil_work_fixed_idr: float = Field(default=0.0, ge=0.0)
    indirect_epc_fixed_idr: float = Field(default=0.0, ge=0.0)


class BoqLineItemInput(HybridStrictModel):
    category: Literal[
        "pv",
        "bess",
        "biomass",
        "diesel",
        "electrical_bos",
        "ems_scada",
        "civil_work",
        "indirect_epc",
        "non_epc",
    ]
    item_name: str = Field(min_length=1)
    qty: float = Field(ge=0.0)
    unit: str = Field(default="LOT", min_length=1)
    unit_price: float = Field(ge=0.0)
    currency: Literal["IDR", "USD", "JPY"] = "IDR"


class BoqPackageInput(HybridStrictModel):
    package_id: str = Field(min_length=1)
    package_name: str = Field(min_length=1)
    vendor_name: str | None = None
    profit_overhead_pct: float = Field(default=0.0, ge=0.0)
    prices_include_vat: bool = False
    items: list[BoqLineItemInput] = Field(default_factory=list)


class HybridCapexPreviewRequest(HybridStrictModel):
    pv_kwp: float = Field(default=0.0, ge=0.0)
    bess_kwh: float = Field(default=0.0, ge=0.0)
    bess_kw: float = Field(default=0.0, ge=0.0)
    biomass_kwe: float = Field(default=0.0, ge=0.0)
    diesel_kwe: float = Field(default=0.0, ge=0.0)
    capex_input_mode: Literal["unit_rate", "component_breakdown", "boq_upload"] = "unit_rate"
    pv_capex: float | None = Field(default=None, ge=0.0)
    pv_capex_per_kwp: float = Field(default=11_500_000.0, ge=0.0)
    bess_capex: float | None = Field(default=None, ge=0.0)
    bess_capex_per_kwh: float = Field(default=3_500_000.0, ge=0.0)
    biomass_capex: float | None = Field(default=None, ge=0.0)
    biomass_capex_per_kw: float = Field(default=18_000_000.0, ge=0.0)
    diesel_capex: float | None = Field(default=None, ge=0.0)
    diesel_capex_per_kw: float = Field(default=4_500_000.0, ge=0.0)
    electrical_bos_capex: float = Field(default=0.0, ge=0.0)
    bos_and_other_capex: float = Field(default=0.0, ge=0.0)
    land_and_site_capex: float = Field(default=0.0, ge=0.0)
    development_and_consultancy_capex: float = Field(default=0.0, ge=0.0)
    fx_idr_per_usd: float = Field(default=17_500.0, gt=0.0)
    fx_jpy_to_idr: float = Field(default=107.58, gt=0.0)
    contingency_fraction_of_epc: float = Field(default=0.0, ge=0.0, lt=1.0)
    vat_rate: float = Field(default=0.0, ge=0.0, lt=1.0)
    capex_vat_creditable_fraction: float = Field(default=1.0, ge=0.0, le=1.0)
    component_capex_breakdown: ComponentCapexBreakdownInput | None = None
    boq_packages: list[BoqPackageInput] | None = None


class HybridOutputOptions(HybridStrictModel):
    include_hourly: bool = True
    include_daily: bool = False
    include_trace_reasons: bool = True


class HybridSimulateRequest(HybridStrictModel):
    contract_version: Literal["0.5", "0.6", "0.7", "0.8"] = "0.5"
    project: HybridProjectInput
    simulation: HybridSimulationInput = Field(default_factory=HybridSimulationInput)
    load_profile: HybridLoadProfileInput
    components: HybridComponentsInput
    finance: HybridFinanceInput | None = None
    output_options: HybridOutputOptions = Field(default_factory=HybridOutputOptions)


class HybridSweepAxisConfig(HybridStrictModel):
    pv_capacity_kwp_values: list[float]
    bess_capacity_kwh_values: list[float]
    biomass_capacity_kw_values: list[float]
    diesel_capacity_kw_values: list[float] | None = None
    pv_inverter_sizing_mode: Literal["keep_dc_ac_ratio", "fixed"] = "keep_dc_ac_ratio"
    scale_replacement_costs: bool = True
    bess_replacement_cost_per_kwh: float | None = Field(default=None, ge=0.0)


class HybridSweepConstraints(HybridStrictModel):
    max_unmet_load_fraction: float | None = Field(default=None, ge=0.0, le=1.0)
    min_renewable_fraction: float | None = Field(default=None, ge=0.0, le=1.0)


class HybridSweepRanking(HybridStrictModel):
    sort_by: Literal[
        "lcoe_asc",
        "total_npc_asc",
        "npv_desc",
        "irr_desc",
        "renewable_fraction_desc",
    ] = "lcoe_asc"
    feasible_first: bool = True


class HybridSweepJobRequest(HybridStrictModel):
    contract_version: Literal["0.6", "0.7"] = "0.6"
    base_request: HybridSimulateRequest
    sweep: HybridSweepAxisConfig
    constraints: HybridSweepConstraints = Field(default_factory=HybridSweepConstraints)
    ranking: HybridSweepRanking = Field(default_factory=HybridSweepRanking)


class HybridSensitivityMatrixInput(HybridStrictModel):
    x_variable: str
    x_shifts: list[float]
    y_variable: str
    y_shifts: list[float]


class HybridSensitivityRequest(HybridStrictModel):
    contract_version: Literal["0.6", "0.7"] = "0.6"
    base_request: HybridSimulateRequest
    variables: list[str] | None = None
    shifts: list[float] | None = None
    matrix: HybridSensitivityMatrixInput | None = None
    capex_sensitivity_mode: Literal["scale_with_capex", "hold_financing_constant"] = "scale_with_capex"


class HybridUncertaintyRequest(HybridStrictModel):
    contract_version: Literal["0.7", "0.8"] = "0.8"
    base_request: HybridSimulateRequest
    interannual_irradiance_cv: float = Field(default=0.04, ge=0.0, le=0.25)
    model_uncertainty_cv: float = Field(default=0.03, ge=0.0, le=0.25)
    availability_uncertainty_cv: float = Field(default=0.015, ge=0.0, le=0.25)
    n_samples: int = Field(default=250, ge=20, le=2000)
    seed: int = Field(default=42, ge=0, le=2_147_483_647)


class HybridAutoSizeRequest(HybridStrictModel):
    contract_version: Literal["0.7", "0.8"] = "0.8"
    base_request: HybridSimulateRequest
    objective: Literal[
        "max_npv",
        "min_lcoe",
        "min_npc",
        "max_irr",
        "max_renewable_fraction",
    ] = "max_npv"
    pv_min_kwp: float | None = Field(default=None, gt=0.0)
    pv_max_kwp: float | None = Field(default=None, gt=0.0)
    bess_min_kwh: float | None = Field(default=None, ge=0.0)
    bess_max_kwh: float | None = Field(default=None, ge=0.0)
    grid_steps: int = Field(default=5, ge=3, le=8)
    min_renewable_fraction_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    max_unmet_load_pct: float = Field(default=100.0, ge=0.0, le=100.0)
    max_capex_budget: float | None = Field(default=None, gt=0.0)


class HybridExcelExportRequest(HybridStrictModel):
    contract_version: Literal["0.6", "0.7"] = "0.6"
    language: Literal["id", "en"] = "id"
    project_config: dict[str, Any]
    simulation_result: dict[str, Any]
    sweep_result: dict[str, Any] | None = None
    sensitivity_result: dict[str, Any] | None = None


class HybridAuditHourlyRequest(HybridSimulateRequest):
    day_of_year: int | None = Field(default=None, ge=1, le=365)
    month: int | None = Field(default=None, ge=1, le=12)
    filter_mode: Literal["all", "wbp", "curtailment", "diesel_active", "unmet"] = "all"
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=100, ge=1, le=500)
