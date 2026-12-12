export type CapexInputMode = "unit_rate" | "component_breakdown" | "boq_upload";

export type CapexCategory =
  | "pv"
  | "bess"
  | "biomass"
  | "diesel"
  | "electrical_bos"
  | "ems_scada"
  | "civil_work"
  | "indirect_epc"
  | "non_epc";

export type BoqCurrency = "IDR" | "USD" | "JPY";

export interface ComponentCapexBreakdown {
  module_idr_per_kwp: number;
  inverter_idr_per_kwp: number;
  mounting_idr_per_kwp: number;
  bos_install_idr_per_kwp: number;
  other_fixed_idr: number;
  battery_pack_idr_per_kwh: number;
  pcs_idr_per_kw: number;
  ems_bms_fixed_idr: number;
  install_civil_fixed_idr: number;
  boiler_gasifier_idr_per_kwe: number;
  turbine_gen_idr_per_kwe: number;
  fuel_handling_fixed_idr: number;
  civil_mechanical_fixed_idr: number;
  electrical_interconnection_fixed_idr: number;
  genset_idr_per_kwe: number;
  fuel_system_fixed_idr: number;
  install_sync_fixed_idr: number;
  electrical_bos_fixed_idr: number;
  ems_scada_fixed_idr: number;
  civil_work_fixed_idr: number;
  indirect_epc_fixed_idr: number;
}

export interface BoqLineItem {
  category: CapexCategory;
  item_name: string;
  qty: number;
  unit: string;
  unit_price: number;
  currency: BoqCurrency;
}

export interface BoqPackage {
  package_id: string;
  package_name: string;
  vendor_name?: string | null;
  profit_overhead_pct: number;
  prices_include_vat: boolean;
  items: BoqLineItem[];
}

export interface BoqParsedItem extends BoqLineItem {
  subtotal_orig: number;
  subtotal_idr: number;
  category_inferred: boolean;
}

export interface BoqAuditWarning {
  row: number;
  item_name: string;
  expected_idr: number;
  reported_idr: number;
  diff_idr: number;
  message: string;
}

export interface BoqParseResponse {
  fx_idr_per_usd: number;
  fx_idr_per_jpy: number;
  items: BoqParsedItem[];
  category_subtotals_idr: Record<CapexCategory, number>;
  total_idr: number;
  audit_warnings: BoqAuditWarning[];
}

export interface CapexPreviewPackageSummary {
  package_id: string;
  package_name: string;
  vendor_name: string | null;
  direct_subtotal_idr: number;
  profit_overhead_pct: number;
  profit_overhead_idr: number;
  gross_incl_oh_idr: number;
  prices_include_vat: boolean;
  extracted_vat_idr: number;
  ex_vat_subtotal_idr: number;
  item_count: number;
}

export interface CapexWarning {
  code: "zero_capex_active_component" | "low_unit_rate_warning";
  severity: "warning";
  component: "pv" | "bess" | "biomass" | "diesel";
  current_value_idr: number;
  suggested_min_idr: number | null;
  suggested_multiplier: number | null;
}

export interface CapexPreviewResponse {
  capex_input_mode: CapexInputMode;
  category_totals_idr: Record<CapexCategory, number>;
  effective_unit_rates: {
    pv_idr_per_kwp: number;
    bess_idr_per_kwh: number;
    biomass_idr_per_kwe: number;
    diesel_idr_per_kwe: number;
  };
  epc_subtotal_idr: number;
  non_epc_subtotal_idr: number;
  profit_overhead_total_idr: number;
  contingency_idr: number;
  vat_idr: number;
  non_recoverable_vat_idr: number;
  total_capex_pre_idc_idr: number;
  total_capex_incl_vat_idr: number;
  package_summaries: CapexPreviewPackageSummary[];
  warnings?: CapexWarning[];
}

export type DispatchStrategyId =
  | "self_consumption"
  | "load_following"
  | "cycle_charging"
  | "peak_shaving"
  | "time_of_use_arbitrage"
  | "wbp_peak_shaving"
  | "custom_ems";

export type PvRoutingTarget = "hybrid_default" | "bess_priority" | "grid_direct" | "load_only";

export interface HybridPvRoutingGroupRule {
  group_id: string;
  label: string;
  share_fraction: number;
  target: PvRoutingTarget;
}

export interface HybridEmsPvAllocation {
  to_load_kwh: number;
  to_bess_kwh: number;
  to_grid_direct_kwh: number;
  curtailed_kwh: number;
}

export interface HybridEmsPvGroupBreakdownItem {
  group_id: string;
  label: string;
  target: PvRoutingTarget;
  share_fraction: number;
  energy_kwh: number;
}

export interface HybridEmsDecisionHoursItem {
  category: string;
  hours: number;
  share_pct: number;
}

export interface HybridEmsSummary {
  pv_allocation_kwh: HybridEmsPvAllocation;
  pv_group_breakdown: HybridEmsPvGroupBreakdownItem[];
  decision_hours: HybridEmsDecisionHoursItem[];
}

export interface HybridEmsRuleAction {
  action: string;
  limit?: string | number;
  target?: string | number;
}

export interface HybridEmsRuleItem {
  id: string;
  enabled?: boolean;
  priority: number;
  mode_scope: string[];
  when: Record<string, unknown>;
  then: HybridEmsRuleAction[];
}

export interface HybridEmsRuleSet {
  ems_schema_version: string;
  name: string;
  description?: string;
  params?: Record<string, number>;
  priority?: string[];
  fallback_mode_dispatcher?: boolean;
  rules: HybridEmsRuleItem[];
}

export interface HybridEmsRulePreset {
  id: string;
  name_id: string;
  name_en: string;
  description_id: string;
  description_en: string;
  rule_set: HybridEmsRuleSet;
}

export interface HybridEmsValidationResponse {
  engine_version?: string;
  contract_version?: string;
  valid: boolean;
  schema_version: string;
  name: string;
  description: string;
  rule_count: number;
  enabled_rule_count: number;
  priority_order?: string[];
  fallback_mode_dispatcher?: boolean;
}

export type FinanceMode = "simple" | "project_finance";
export type HybridCurrencyCode = "IDR" | "USD" | "JPY";
export type IrrStatus = "ok" | "no_sign_change" | "ambiguous" | "not_found";

export type GrantProgramId = "jcm" | "global_south" | "nedo" | "custom";
export type GrantTiming = "construction" | "reimbursement";
export type GrantAccountingMode =
  | "none"
  | "reduce_depreciable_base"
  | "deferred_income"
  | "income_at_receipt";

export interface GrantConfigInput {
  program: GrantProgramId;
  program_label?: string | null;
  target_ratio: number;
  eligible_share: number;
  max_rate: number;
  cap_amount: number;
  timing: GrantTiming;
  reimbursement_years_after_cod: number;
  advance_fraction: number;
  bridge_loan_interest_rate: number;
  accounting_mode: GrantAccountingMode;
}

export interface ScheduledOutageWindowInput {
  start_day?: number | null;
  end_day?: number | null;
  start_hour_of_year?: number | null;
  end_hour_of_year?: number | null;
}

export type MultiYearMode = "scaled_year_1" | "full_hourly";
export type BiomassPresetId = "efb" | "wood_pellet" | "pks" | "woodchip" | "rice_husk";
export type BiomassPlantSampleId = "sample_gasifier_250kw" | "sample_steam_turbine_1000kw";
export type DieselFuelCurveModel = "willans_linear" | "piecewise_sfc";

export type TopologyNodeKind = "ac_bus" | "pv" | "bess" | "biomass" | "diesel" | "load" | "grid";

export type TopologyEdgeFlowType =
  | "dc_ac_generation"
  | "bidirectional_storage"
  | "ac_generation"
  | "ac_load"
  | "bidirectional_grid";

export interface TopologyNode {
  id: string;
  kind: TopologyNodeKind;
  label?: string;
  x: number;
  y: number;
}

export interface TopologyEdge {
  id: string;
  source: string;
  target: string;
  flowType: TopologyEdgeFlowType;
}

export interface TopologyViewport {
  panX: number;
  panY: number;
  zoom: number;
}

export interface HybridSystemTopology {
  version: "1.0";
  viewport: TopologyViewport;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

export type TopologyIssueSeverity = "error" | "warning";

export type TopologyIssueCode =
  | "missing_ac_bus"
  | "no_active_component"
  | "missing_pv_node"
  | "pv_not_connected"
  | "missing_bess_node"
  | "bess_not_connected"
  | "missing_biomass_node"
  | "biomass_not_connected"
  | "missing_diesel_node"
  | "diesel_not_connected"
  | "missing_grid_node"
  | "grid_not_connected"
  | "missing_load_node"
  | "load_not_connected"
  | "invalid_edge_connection"
  | "invalid_component_params"
  | "disconnected_optional_node"
  | "pv_dc_ac_ratio_warning";

export interface TopologyIssue {
  code: TopologyIssueCode;
  severity: TopologyIssueSeverity;
  nodeId?: string;
  field?: string;
  messageId: string;
  messageEn: string;
}

export interface TopologyValidationResult {
  valid: boolean;
  errors: TopologyIssue[];
  warnings: TopologyIssue[];
}

export type TopologyMode = "simple" | "sld_detail";
export type BreakerType = "MCCB" | "ACB" | "VCB" | "LBS";
export type TerminalNodeKind = "pv" | "bess" | "biomass" | "diesel" | "load" | "grid";

export interface TerminalNodeConfig {
  id: string;
  name: string;
  kind: TerminalNodeKind;
  voltage_v: number;
  rated_kw?: number | null;
  x?: number | null;
  y?: number | null;
}

export interface IncomerBreakerConfig {
  breaker_type: BreakerType;
  frame_af: number;
  trip_at: number;
  icu_ka: number;
}

export interface FeederProtectionConfig {
  breaker_type: BreakerType;
  frame_af: number;
  trip_at: number;
  icu_ka: number;
  ct_primary_a?: number | null;
  relay_codes?: string[];
}

export interface PanelNodeConfig {
  id: string;
  name: string;
  category: "lv_panel" | "mv_switchgear" | "aux_panel";
  voltage_v: number;
  busbar_rating_a: number;
  phases: "3P3W" | "3P4W";
  x?: number | null;
  y?: number | null;
  short_circuit_ka?: number;
  incomer_breaker?: IncomerBreakerConfig | null;
  ct_primary_a?: number | null;
  ct_secondary_a?: number | null;
  vt_ratio?: string | null;
  relay_codes?: string[];
  has_lightning_arrester?: boolean;
  capex?: number;
}

export interface TransformerNodeConfig {
  id: string;
  name: string;
  role: "isolation" | "step_up" | "auxiliary";
  rating_kva: number;
  primary_voltage_v: number;
  secondary_voltage_v: number;
  nominal_efficiency_pct?: number;
  x?: number | null;
  y?: number | null;
  p0_kw?: number | null;
  pk_kw?: number | null;
  impedance_z_pct?: number;
  vector_group?: string;
  cooling?: "ONAN" | "Dry";
  mechanical_protections?: string[];
  ngr_ohm?: number | null;
  ngr_ampere?: number | null;
  capex?: number;
  om_annual?: number;
}

export interface CableFeederConfig {
  id: string;
  name: string;
  source_id: string;
  target_id: string;
  bidirectional?: boolean;
  conductor: "Cu" | "Al";
  insulation: string;
  voltage_class: "0.6/1kV" | "12/20kV";
  cross_section_mm2: number;
  parallel_runs: number;
  length_m: number;
  r_ohm_per_km?: number | null;
  x_ohm_per_km?: number | null;
  base_ampacity_a?: number | null;
  derating_factor?: number;
  operating_temp_c?: number;
  power_factor?: number;
  max_voltage_drop_pct?: number;
  capex_per_m?: number;
  protection?: FeederProtectionConfig | null;
}

export interface ElectricalNetworkConfig {
  id?: string | null;
  name_id?: string | null;
  name_en?: string | null;
  main_outgoing_node_id: string;
  component_node_map: Partial<Record<"pv" | "bess" | "biomass" | "diesel" | "load" | "grid", string>>;
  source_nodes?: TerminalNodeConfig[];
  panels: PanelNodeConfig[];
  transformers: TransformerNodeConfig[];
  cables: CableFeederConfig[];
}

export interface ElectricalValidationIssue {
  code: string;
  severity: "error" | "warning";
  target_type: "node" | "edge" | "network";
  target_id: string;
  message: string;
}

export interface ElectricalValidationResult {
  valid: boolean;
  errors: ElectricalValidationIssue[];
  warnings: ElectricalValidationIssue[];
}

export interface ElectricalTransformerSummary {
  id: string;
  name: string;
  peak_kva: number;
  peak_loading_pct: number;
  annual_loss_kwh: number;
  p0_loss_kwh: number;
  pk_loss_kwh: number;
  status: "ok" | "warning" | "error";
}

export interface ElectricalCableSummary {
  id: string;
  name: string;
  peak_current_a: number;
  effective_ampacity_a: number;
  ampacity_utilization_pct: number;
  peak_voltage_drop_pct: number;
  annual_loss_kwh: number;
  status: "ok" | "warning" | "error";
}

export interface ElectricalEquipmentSchedule {
  panels: Array<PanelNodeConfig & { capex: number }>;
  transformers: Array<TransformerNodeConfig & { capex: number; om_annual: number }>;
  cables: Array<{
    id: string;
    name: string;
    conductor: "Cu" | "Al";
    insulation: string;
    voltage_class: "0.6/1kV" | "12/20kV";
    cross_section_mm2: number;
    parallel_runs: number;
    length_m: number;
    total_cable_m: number;
    protection?: FeederProtectionConfig | null;
    capex: number;
  }>;
  total_electrical_capex: number;
  electrical_capex_panel?: number;
  electrical_capex_transformer?: number;
  electrical_capex_cable?: number;
  total_electrical_om_annual?: number;
}

export interface ElectricalSummary {
  total_transformer_loss_kwh: number;
  total_transformer_p0_loss_kwh: number;
  total_transformer_pk_loss_kwh: number;
  total_cable_loss_kwh: number;
  total_distribution_loss_kwh: number;
  distribution_loss_pct: number;
  transformers: ElectricalTransformerSummary[];
  cables: ElectricalCableSummary[];
  validation: ElectricalValidationResult;
  equipment_schedule: ElectricalEquipmentSchedule;
}

export interface ElectricalPresetsResponse {
  engine_version?: string;
  contract_version?: string;
  presets: ElectricalNetworkConfig[];
  cable_cross_sections_mm2: number[];
}

export interface ElectricalValidateResponse extends ElectricalSummary {
  engine_version?: string;
  contract_version?: string;
}

export interface ElectricalAutoSizeResponse extends ElectricalValidateResponse {
  electrical_network: ElectricalNetworkConfig;
}

export interface HybridDieselComponentConfig {
  enabled: boolean;
  rated_capacity_kw: number;
  min_load_fraction: number;
  fuel_curve_model: DieselFuelCurveModel;
  no_load_fuel_liters_per_hour: number | null;
  slope_liters_per_kwh: number;
  min_run_time_hours: number;
  min_down_time_hours: number;
  fuel_price_per_liter: number;
  fixed_om_per_kw_year: number;
  variable_om_per_operating_hour: number;
  startup_cost: number;
  overhaul_interval_operating_hours: number;
  overhaul_cost: number;
  emission_factor_kg_co2e_per_liter: number;
}

export interface HybridCustomWeatherData {
  metadata?: {
    provider?: string;
    dataset?: string | null;
    dataset_version?: string | null;
    period?: string | null;
    latitude?: number;
    longitude?: number;
    elevation_m?: number | null;
    retrieved_at?: string;
  };
  hourly: {
    ghi_w_m2: number[];
    dni_w_m2: number[];
    dhi_w_m2: number[];
    temp_air_c: number[];
    wind_speed_m_s: number[];
  };
}

export interface HybridProjectConfig {
  id: string;
  schemaVersion: "0.5" | "0.6" | "0.7" | "0.8";
  updatedAt: string;
  topology?: HybridSystemTopology;
  project: {
    project_name: string;
    latitude: number;
    longitude: number;
    elevation_m: number | null;
    timezone: string;
    currency_code: "IDR" | "USD";
    tags?: string[];
    client_name?: string;
    folder_label?: string;
  };
  simulation: {
    step_minutes: 60;
    leap_day_policy: "ignore_feb_29";
    weather_source: "pvgis_tmy" | "custom_json";
    weather_data?: HybridCustomWeatherData | null;
    weather_filename?: string;
    topology_mode?: TopologyMode;
    electrical_network?: ElectricalNetworkConfig | null;
    dispatch_strategy: DispatchStrategyId;
    dispatch_params: {
      allow_grid_import: boolean;
      allow_grid_export: boolean;
      export_policy?: "allow_export" | "zero_export" | "zero_credit_export";
      zero_export_min_import_kw?: number;
      zero_export_min_import_pct?: number;
      target_soc_fraction: number;
      peak_limit_kw: number | null;
      peak_hours: number[];
      off_peak_hours: number[];
      tou_charge_soc_target: number;
      tou_discharge_soc_floor: number;
      wbp_start_hour?: number;
      wbp_end_hour?: number;
      ems_rules?: HybridEmsRuleSet | null;
      pv_routing_rules?: HybridPvRoutingGroupRule[] | null;
    };
    project_lifetime_years: number;
    multi_year_mode: MultiYearMode;
  };
  load_profile: {
    mode: "synthetic" | "csv";
    base_load_kw: number;
    peak_load_kw: number;
    seed: number;
    noise_fraction: number;
    daily_profile: number[] | null;
    monthly_factors: number[] | null;
    preset_id?: string | null;
    weekend_factor?: number;
    scaling_mode?: "peak_kw" | "monthly_kwh";
    target_monthly_kwh?: number;
    csv_text: string;
    csv_filename: string;
  };
  components: {
    pv: {
      enabled: boolean;
      model: "pvwatts_v1" | "detailed_v1";
      capacity_kwp: number;
      inverter_ac_kw: number;
      transposition_model: "isotropic" | "hay_davies" | "perez";
      albedo?: number;
      tracking_mode: "fixed" | "single_axis" | "two_axis";
      tilt_degrees: number;
      azimuth_degrees: number;
      iam_b0?: number;
      soiling_monthly?: number[] | null;
      cell_temp_model: "noct" | "faiman";
      noct_c?: number;
      faiman_u0?: number;
      faiman_u1?: number;
      dc_model: "pvwatts" | "single_diode";
      temp_coeff_per_c?: number;
      i_sc?: number;
      v_oc?: number;
      i_mp?: number;
      v_mp?: number;
      alpha_sc?: number;
      beta_voc?: number;
      cells_in_series?: number;
      system_loss_fraction: number;
      mismatch_fraction?: number;
      dc_wiring_fraction?: number;
      shading_fraction?: number;
      availability_fraction?: number;
      lid_fraction?: number;
      annual_degradation_fraction: number;
      inverter_efficiency: number;
      night_tare_kw?: number;
    };
    bess: {
      enabled: boolean;
      nominal_capacity_kwh: number;
      max_charge_kw: number;
      max_discharge_kw: number;
      soc_min_fraction: number;
      soc_max_fraction: number;
      initial_soc_fraction: number;
      charge_efficiency: number;
      discharge_efficiency: number;
      pcs_loss_fraction: number;
      aux_load_kw?: number;
      calendar_fade_per_year: number;
      cycle_fade_per_efc: number;
      eol_capacity_fraction: number;
      replacement_cost: number;
    };
    biomass: {
      enabled: boolean;
      plant_sample: BiomassPlantSampleId | null;
      rated_capacity_kw: number;
      min_load_fraction: number;
      fuel_preset: BiomassPresetId;
      supply_period: "unlimited" | "daily" | "monthly" | "annual";
      supply_limit_tons: number;
      fuel_price_per_ton: number | null;
      logistics_cost_per_ton: number | null;
      moisture_fraction: number | null;
      /** Pemakaian sendiri sebagai fraksi kapasitas gross (0 sampai 0,4). */
      auxiliary_consumption_fraction: number;
      /** Heat rate pembangkit neto (kJ/kWh). Null: ikuti kurva sampel pembangkit. */
      plant_heat_rate_kj_per_kwh: number | null;
      /** LHV kondisi terima (MJ/kg). Null: ikuti preset bahan bakar. */
      lhv_mj_per_kg: number | null;
      fixed_om_per_kw_year: number;
      variable_om_per_kwh: number;
      overhaul_schedule_mode?: "operating_hours" | "fixed_years";
      overhaul_interval_operating_hours: number;
      overhaul_interval_years?: number | null;
      overhaul_first_year?: number | null;
      overhaul_start_day?: number;
      overhaul_downtime_days?: number;
      overhaul_cost: number;
      scheduled_outage_windows?: ScheduledOutageWindowInput[];
      unplanned_outage_rate?: number;
      mean_time_to_repair_hours?: number;
    };
    diesel: HybridDieselComponentConfig;
  };
  finance: {
    tax_model: "pre_tax" | "after_tax";
    revenue_mode: "avoided_cost" | "ppa_generation";
    discount_rate: number;
    general_inflation_rate: number;
    tariff_escalation_rate: number;
    om_escalation_rate: number;
    fuel_escalation_rate: number;
    replacement_escalation_rate: number;
    electricity_tariff_per_kwh: number;
    ppa_tariff_idr_per_kwh?: number | null;
    grid_import_tariff_per_kwh: number;
    grid_export_tariff_per_kwh: number;
    unmet_load_penalty_per_kwh?: number;
    pv_capex?: number | null;
    pv_capex_per_kwp: number;
    bess_capex?: number | null;
    bess_capex_per_kwh: number;
    biomass_capex?: number | null;
    biomass_capex_per_kw: number;
    diesel_capex?: number | null;
    diesel_capex_per_kw: number;
    bos_and_other_capex: number;
    pv_om_fraction_of_capex: number;
    bess_fixed_om_per_kwh_year: number;
    capital_grant_amount: number;
    capital_grant_fraction?: number;
    tax_credit_fraction: number;
    corporate_tax_rate: number;
    depreciation_years?: number | null;
    residual_salvage_fraction_of_capex?: number;
    inverter_replacement_year: number | null;
    inverter_replacement_cost: number;
    bess_design_life_years: number;
    inverter_design_life_years: number;
    biomass_overhaul_life_years: number;
    diesel_overhaul_life_years: number;
    grid_emission_factor_kg_co2e_per_kwh: number;
    // Field Tahap 9 (kontrak v0.8). Proyek lama tanpa field ini diisi nilai bawaan aman saat dimuat.
    finance_mode: FinanceMode;
    currency_code: HybridCurrencyCode | null;
    fx_idr_per_usd: number;
    fx_jpy_per_usd: number;
    construction_years: number;
    operation_years: number | null;
    year_1_ramp_up_fraction: number;
    land_and_site_capex: number;
    development_and_consultancy_capex: number;
    contingency_fraction_of_epc: number;
    vat_rate: number;
    capex_vat_creditable_fraction: number;
    working_capital_months_of_yr1_opex: number;
    jcm_grant_ratio: number;
    grant?: GrantConfigInput | null;
    equity_ratio: number;
    debt_ratio: number | null;
    debt_interest_rate: number;
    loan_tenor_years: number;
    grace_period_years: number | null;
    cost_of_equity: number | null;
    wacc_override: number | null;
    fuel_escalation_step_years: number;
    insurance_fraction_of_capex_incl_idc: number;
    om_vat_creditable_fraction: number;
    main_equipment_capex_share: number;
    main_equipment_useful_life_years: number;
    other_assets_useful_life_years: number;
    tax_exempt_years: number;
    reduced_tax_years: number;
    reduced_tax_rate: number;
    // Konfigurasi Tarif PLN (Flat vs WBP/LWBP) dan Rekening Minimum
    tariff_mode?: "flat" | "pln_tou";
    lwbp_tariff_idr_per_kwh?: number | null;
    wbp_multiplier_k?: number;
    wbp_tariff_idr_per_kwh?: number | null;
    wbp_start_hour?: number;
    wbp_end_hour?: number;
    apply_minimum_charge?: boolean;
    contracted_power_kva?: number | null;
    minimum_charge_hours?: number;
    // Proyeksi Degradasi Multi-Tahun & Emisi Grid Regional ESDM
    enable_multi_year_degradation?: boolean;
    pv_degradation_pct_per_year?: number;
    bess_degradation_pct_per_year?: number;
    bess_replacement_year?: number | null;
    bess_replacement_cost_pct?: number;
    tariff_escalation_pct_per_year?: number;
    fuel_escalation_pct_per_year?: number;
    om_escalation_pct_per_year?: number;
    // CAPEX Multi-Mode (Unit Rate, Component Breakdown, BoQ Multi-Paket)
    capex_input_mode?: CapexInputMode;
    fx_jpy_to_idr?: number;
    component_capex_breakdown?: ComponentCapexBreakdown | null;
    boq_packages?: BoqPackage[] | null;
    grid_emission_region?: string | null;
    custom_grid_emission_factor_kg_per_kwh?: number | null;
    diesel_emission_factor_kg_per_liter?: number;
    biomass_emission_factor_kg_per_kwh?: number;
    carbon_price_idr_per_tco2?: number;
  };
  weatherPreview?: HybridWeatherPreviewResponse | null;
  loadPreview?: HybridLoadPreviewResponse | null;
}

export interface HybridWeatherPreviewResponse {
  engine_version: string;
  contract_version: string;
  weather_source: {
    provider: string;
    dataset: string | null;
    dataset_version: string | null;
    period: string | null;
    latitude: number;
    longitude: number;
    elevation_m: number | null;
    timezone: string;
    timezone_offset_hours: number;
    retrieved_at: string;
  };
  annual_summary: {
    steps_count: number;
    total_ghi_kwh_m2: number;
    total_dni_kwh_m2: number;
    total_dhi_kwh_m2: number;
    avg_temp_c: number;
    min_temp_c: number;
    max_temp_c: number;
    avg_wind_m_s: number;
  };
  monthly: Array<{
    month: number;
    ghi_kwh_m2: number;
    dni_kwh_m2: number;
    dhi_kwh_m2: number;
    avg_temp_c: number;
    avg_wind_m_s: number;
  }>;
}

export interface HybridLoadPreviewResponse {
  engine_version: string;
  contract_version: string;
  source: string;
  summary: {
    steps_count: number;
    step_minutes: number;
    total_load_kwh: number;
    peak_load_kw: number;
    min_load_kw: number;
    average_load_kw: number;
    load_factor: number;
    wbp_energy_kwh?: number;
    wbp_share_pct?: number;
    lwbp_energy_kwh?: number;
    lwbp_share_pct?: number;
  };
  daily_average_24h: Array<{
    hour: number;
    avg_kw: number;
    min_kw: number;
    max_kw: number;
    weekday_avg_kw?: number;
    weekend_avg_kw?: number;
  }>;
  monthly: Array<{
    month: number;
    load_kwh: number;
    peak_kw: number;
  }>;
  hourly_load_kw: number[];
}

export interface HybridPresetsResponse {
  engine_version: string;
  contract_version: string;
  fuel_presets: Record<string, {
    fuel_name: string;
    moisture_fraction: number;
    lhv_mj_per_kg: number;
    lhv_basis: string;
    fuel_price_per_ton: number;
    logistics_cost_per_ton: number;
    supply_chain_emission_kg_co2e_per_ton: number;
  }>;
  plant_samples: Record<string, {
    rated_capacity_kw: number;
    min_load_fraction: number;
    overhaul_interval_operating_hours: number;
  }>;
  diesel_defaults?: Record<string, unknown>;
  dispatch_strategies: Array<{
    id: DispatchStrategyId;
    name_id: string;
    name_en: string;
    description_id: string;
    description_en: string;
    default_params: Record<string, unknown>;
  }>;
  ems_rule_presets?: HybridEmsRulePreset[];
  location_presets: Array<{
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    elevation_m: number;
    timezone: string;
  }>;
  sample_config: Record<string, unknown>;
}

export interface HybridMonthlyRow {
  month: number;
  load_kwh: number;
  pv_generation_kwh: number;
  biomass_generation_kwh: number;
  diesel_generation_kwh?: number;
  bess_charge_kwh: number;
  bess_discharge_kwh: number;
  grid_import_kwh: number;
  grid_export_kwh: number;
  served_load_kwh: number;
  unmet_load_kwh: number;
  curtailment_kwh: number;
}

export interface HybridCashFlowRow {
  year: number;
  served_load_kwh: number;
  pv_generation_kwh: number;
  biomass_generation_kwh: number;
  diesel_generation_kwh?: number;
  grid_import_kwh: number;
  capex_outflow: number;
  gross_revenue_or_savings: number;
  export_revenue: number;
  om_cost: number;
  fuel_and_logistics_cost: number;
  grid_import_cost: number;
  unmet_load_penalty: number;
  replacement_and_overhaul_cost: number;
  salvage_inflow: number;
  tax_outflow: number;
  net_cash_flow: number;
  discounted_cash_flow: number;
  cumulative_cash_flow: number;
  cumulative_discounted_cash_flow: number;
}

export interface ProjectFinanceCapexBreakdown {
  pv: number;
  bess: number;
  biomass: number;
  diesel: number;
  land_and_site: number;
  development_and_consultancy: number;
  bos_and_other: number;
  contingency: number;
  non_recoverable_vat: number;
  idc: number;
  electrical?: number;
}

export interface ProjectFinanceSummary {
  finance_mode: FinanceMode;
  currency_code: string;
  construction_years: number;
  operation_years: number;
  total_project_years: number;
  total_capex_excl_idc: number;
  total_idc: number;
  total_capex_incl_idc: number;
  working_capital_amount: number;
  jcm_grant_amount: number;
  debt_amount: number;
  equity_capex_amount: number;
  total_equity_commitment: number;
  wacc_nominal: number;
  wacc_real: number;
  cost_of_equity_nominal: number;
  cost_of_equity_real: number;
  project_irr: number | null;
  project_irr_status: IrrStatus;
  project_npv_at_wacc: number;
  project_payback_years: number | null;
  equity_irr: number | null;
  equity_irr_status: IrrStatus;
  equity_npv_at_coe: number;
  equity_payback_years: number | null;
  average_roe_operation_years: number;
  min_dscr: number | null;
  avg_dscr: number | null;
  lcoe_project_finance: number;
  capex_breakdown: ProjectFinanceCapexBreakdown;
}

export interface IncomeStatementRow {
  year: number;
  period_type: "construction" | "operation";
  operation_year: number | null;
  net_generation_kwh: number;
  revenue: number;
  fuel_expense: number;
  fixed_om_expense: number;
  variable_om_expense: number;
  insurance_expense: number;
  non_recoverable_om_vat: number;
  total_opex: number;
  ebitda: number;
  depreciation_main: number;
  depreciation_other: number;
  total_depreciation: number;
  ebit: number;
  interest_expense: number;
  ebt: number;
  effective_tax_rate: number;
  income_tax: number;
  net_income_eat: number;
  roe: number;
}

export interface DebtScheduleRow {
  year: number;
  period_type: "construction" | "operation";
  operation_year: number | null;
  drawdown: number;
  opening_balance: number;
  idc: number;
  interest_expense: number;
  principal_repayment: number;
  closing_balance: number;
  debt_service: number;
  dscr: number | null;
}

export interface EquityCashflowRow {
  year: number;
  period_type: "construction" | "operation";
  operation_year: number | null;
  capex_excl_idc_outflow: number;
  nopat: number;
  depreciation_addback: number;
  working_capital_outflow: number;
  fcff: number;
  cumulative_fcff: number;
  equity_capex_and_idc: number;
  net_income_eat: number;
  principal_repayment: number;
  fcfe: number;
  cumulative_fcfe: number;
}

export interface SubsidySensitivityScenario {
  label: string;
  subsidy_ratio: number;
  debt_ratio: number;
  equity_ratio: number;
  project_irr: number | null;
  project_npv_at_wacc: number;
  equity_irr: number | null;
  equity_npv_at_coe: number;
  min_dscr: number | null;
  avg_dscr: number | null;
  equity_payback_years: number | null;
}

export interface HybridSimulateResponse {
  engine_version: string;
  contract_version: string;
  config_hash: string;
  calculated_at: string;
  project_name: string;
  dispatch_strategy: string | null;
  weather_source: HybridWeatherPreviewResponse["weather_source"];
  summary: {
    steps_count: number;
    step_minutes: number;
    total_load_kwh: number;
    pv_generation_kwh: number;
    biomass_generation_kwh: number;
    diesel_generation_kwh?: number;
    served_load_kwh: number;
    unmet_load_kwh: number;
    curtailment_kwh: number;
    renewable_fraction: number;
    pv_capacity_factor: number;
    pv_specific_yield_kwh_per_kwp: number;
    max_balance_error_kw: number;
    pv_potential_kwh?: number;
    pv_utilized_kwh?: number;
    pv_curtailed_kwh?: number;
    curtailment_pct?: number;
    curtailment_hours?: number;
    monthly_curtailment_kwh?: number[];
  };
  pv_loss_breakdown_kwh: Record<string, number>;
  monthly: HybridMonthlyRow[];
  bess_summary: {
    total_charge_kwh: number;
    total_discharge_kwh: number;
    conversion_losses_kwh: number;
    aux_load_kwh: number;
    equivalent_full_cycles: number;
    final_soc_fraction: number;
    final_effective_capacity_kwh: number;
    replacement_count: number;
  } | null;
  biomass_summary: {
    fuel_name: string;
    fuel_preset: string | null;
    total_generation_kwh: number;
    total_operating_hours: number;
    startup_count: number;
    overhaul_count: number;
    total_fuel_tons: number;
    total_fuel_cost: number;
    total_logistics_cost: number;
    total_variable_om_cost: number;
    total_fixed_om_cost: number;
    total_startup_cost: number;
    total_co2e_kg: number;
    total_thermal_output_kwh_th: number;
    is_renewable: boolean;
  } | null;
  diesel_summary?: {
    total_generation_kwh: number;
    total_operating_hours: number;
    startup_count: number;
    overhaul_count: number;
    total_fuel_liters: number;
    total_fuel_cost: number;
    total_variable_om_cost: number;
    total_fixed_om_cost: number;
    total_startup_cost: number;
    total_co2e_kg: number;
    is_renewable: boolean;
  } | null;
  lifetime_summary: {
    project_lifetime_years: number;
    multi_year_mode: MultiYearMode;
    total_load_kwh: number;
    total_pv_generation_kwh: number;
    total_biomass_generation_kwh: number;
    total_diesel_generation_kwh?: number;
    total_served_load_kwh: number;
    total_unmet_load_kwh: number;
    total_curtailment_kwh: number;
    total_grid_import_kwh: number;
    total_grid_export_kwh: number;
    total_bess_replacements: number;
    total_biomass_overhauls: number;
    total_diesel_overhauls?: number;
    max_balance_error_kw: number;
    lifecycle_events: Array<{
      year: number;
      event_type: string;
      description: string;
      cost_amount: number;
    }>;
    yearly?: Array<{
      year: number;
      pv_degradation_factor: number;
      total_load_kwh: number;
      pv_generation_kwh: number;
      biomass_generation_kwh: number;
      diesel_generation_kwh?: number;
      served_load_kwh: number;
      unmet_load_kwh: number;
      curtailment_kwh: number;
      grid_import_kwh: number;
      grid_export_kwh: number;
      renewable_fraction: number;
      bess_yearly_efc: number;
      bess_final_effective_capacity_kwh: number;
      bess_replacement_count: number;
      biomass_fuel_tons: number;
      biomass_overhaul_count: number;
      diesel_fuel_liters?: number;
      diesel_overhaul_count?: number;
    }>;
  };
  finance_summary: {
    currency_code: string;
    tax_model: "pre_tax" | "after_tax";
    revenue_mode: "avoided_cost" | "ppa_generation";
    project_lifetime_years: number;
    discount_rate: number;
    gross_capex: number;
    capital_grant: number;
    net_capex: number;
    total_npc: number;
    lcoe: number;
    npv: number;
    irr: number | null;
    irr_status: "ok" | "no_sign_change" | "ambiguous" | "not_found";
    simple_payback_years: number | null;
    simple_payback_status: "recovered" | "not_recovered";
    discounted_payback_years: number | null;
    discounted_payback_status: "recovered" | "not_recovered";
    viability_status: "viable" | "marginal" | "unviable";
    total_discounted_energy_kwh: number;
    total_undiscounted_revenue: number;
    total_undiscounted_opex_and_fuel: number;
    total_undiscounted_replacements: number;
    total_salvage_value: number;
    electrical_capex_panel?: number;
    electrical_capex_transformer?: number;
    electrical_capex_cable?: number;
    total_electrical_capex?: number;
    total_electrical_om_annual?: number;
  } | null;
  lcoe_breakdown: Record<string, number> | null;
  tariff_breakdown?: {
    tariff_mode: "flat" | "pln_tou";
    lwbp_tariff_idr_per_kwh: number;
    wbp_tariff_idr_per_kwh: number;
    wbp_multiplier_k: number;
    wbp_start_hour: number;
    wbp_end_hour: number;
    apply_minimum_charge: boolean;
    contracted_power_kva: number | null;
    minimum_charge_hours: number;
    baseline_wbp_cost_idr: number;
    baseline_lwbp_cost_idr: number;
    baseline_total_cost_idr: number;
    hybrid_wbp_cost_idr: number;
    hybrid_lwbp_cost_idr: number;
    hybrid_rm_penalty_idr: number;
    hybrid_total_cost_idr: number;
    wbp_savings_idr: number;
    lwbp_savings_idr: number;
    total_annual_savings_idr: number;
    wbp_import_reduction_pct: number;
  } | null;
  emissions_summary: {
    grid_emission_factor_kg_co2e_per_kwh: number;
    baseline_grid_emissions_kg_co2e: number;
    project_emissions_kg_co2e: number;
    avoided_emissions_kg_co2e: number;
    avoided_emissions_tons_co2e: number;
    grid_emission_region?: string;
    baseline_emissions_tco2?: number;
    project_emissions_tco2?: number;
    annual_co2_avoided_tco2_yr1?: number;
    lifetime_co2_avoided_tco2?: number;
    emissions_reduction_pct?: number;
    equivalent_trees_per_year?: number;
    carbon_value_idr?: number;
  } | null;
  cashflow_schedule: HybridCashFlowRow[];
  yearly_projection?: YearlyProjectionRow[];
  project_finance_summary?: ProjectFinanceSummary | null;
  income_statement_schedule?: IncomeStatementRow[] | null;
  debt_schedule?: DebtScheduleRow[] | null;
  equity_cashflow_schedule?: EquityCashflowRow[] | null;
  subsidy_sensitivity?: SubsidySensitivityScenario[] | null;
  hourly_year_1?: {
    steps_count: number;
    step_minutes: number;
    local_time: string[];
    load_kw: number[];
    pv_generation_kw: number[];
    biomass_generation_kw: number[];
    diesel_generation_kw?: number[];
    diesel_fuel_liters?: number[];
    bess_charge_kw: number[];
    bess_discharge_kw: number[];
    grid_import_kw: number[];
    grid_export_kw: number[];
    served_load_kw: number[];
    unmet_load_kw: number[];
    curtailment_kw: number[];
    losses_kw: number[];
    bess_soc_fraction: number[] | null;
    biomass_status: string[] | null;
    diesel_status?: string[] | null;
    trace_reason: string[] | null;
    trace_reasons?: string[] | null;
  };
  warnings: string[];
  warning_codes: string[];
  electrical_summary?: ElectricalSummary | null;
  energy_audit?: EnergyAuditReport | null;
  ems_summary?: HybridEmsSummary | null;
}

export type AuditFilterMode = "all" | "wbp" | "curtailment" | "diesel_active" | "unmet";

export interface HybridValidateIssue {
  code: string;
  step: number;
  sub_tab: string | null;
  field: string | null;
  msg: string;
  suggested_multiplier?: number | null;
}

export interface HybridValidateResponse {
  engine_version: string;
  contract_version: string;
  status: "ready" | "warning" | "blocked";
  effective_mode: {
    topology_mode: "simple" | "sld_detail";
    capex_input_mode: string;
    finance_mode: string;
    load_mode: string;
    horizon_mode: "single_year" | "multi_year";
  };
  active_components: Array<{
    id: "pv" | "bess" | "biomass" | "diesel" | "grid";
    capacity: number | null;
    unit: string;
  }>;
  errors: HybridValidateIssue[];
  warnings: HybridValidateIssue[];
}

export interface EnergyAuditHourlyRow {
  hour_index: number;
  day_of_year: number;
  month: number;
  timestamp: string;
  tariff_period: "WBP" | "LWBP";
  pv_potential_kw: number;
  pv_output_kw: number;
  biomass_kw: number;
  diesel_kw: number;
  bess_discharge_kw: number;
  grid_import_kw: number;
  load_demand_kw: number;
  load_served_kw: number;
  bess_charge_kw: number;
  grid_export_kw: number;
  pv_curtailed_kw: number;
  system_losses_kw: number;
  unmet_load_kw: number;
  bess_soc_pct: number;
  bus_in_kw: number;
  bus_out_kw: number;
  balance_check_kw: number;
  ems_reason: string;
}

export interface EnergyAuditCriticalMoment {
  id:
    | "peak_load"
    | "max_curtailment"
    | "min_soc"
    | "max_wbp_saving"
    | "lowest_pv_day"
    | "max_unmet_load";
  hour_index: number;
  day_of_year: number;
  month: number;
  timestamp: string;
  tariff_period: "WBP" | "LWBP";
  metric_value: number;
  metric_unit: string;
  ems_reason: string;
  hourly_proof: EnergyAuditHourlyRow;
}

export interface EnergyAuditMonthlyRow {
  month: number;
  pv_ac_kwh: number;
  biomass_kwh: number;
  diesel_kwh: number;
  bess_discharge_kwh: number;
  grid_import_kwh: number;
  total_in_kwh: number;
  load_served_kwh: number;
  bess_charge_kwh: number;
  grid_export_kwh: number;
  system_losses_kwh: number;
  total_out_kwh: number;
  pv_curtailed_kwh: number;
  unmet_load_kwh: number;
  wbp_re_share_pct: number;
  balance_diff_kwh: number;
}

export interface EnergyAuditReport {
  integrity: {
    closure_status: "pass" | "check";
    max_hourly_error_kw: number;
    annual_balance_error_kwh: number;
    zero_export_policy: boolean;
    zero_export_verified: boolean;
    grid_export_kwh: number;
    soc_min_pct: number;
    soc_max_pct: number;
    unmet_load_kwh: number;
    unmet_hours: number;
    engine_version: string;
    config_hash: string;
    weather_source: string;
  };
  bus_balance: {
    inputs: {
      pv_ac_kwh: number;
      biomass_kwh: number;
      diesel_kwh: number;
      bess_discharge_kwh: number;
      grid_import_kwh: number;
      total_in_kwh: number;
    };
    outputs: {
      load_served_kwh: number;
      bess_charge_kwh: number;
      grid_export_kwh: number;
      system_losses_kwh: number;
      total_out_kwh: number;
    };
    balance_diff_kwh: number;
  };
  primary_audit: {
    pv_potential_kwh: number;
    pv_output_kwh: number;
    pv_curtailed_kwh: number;
    pv_utilization_pct: number;
    renewable_fraction_pct: number;
    bess_charge_kwh: number;
    bess_discharge_kwh: number;
    bess_roundtrip_loss_kwh: number;
    bess_roundtrip_efficiency_pct: number;
    bess_equivalent_cycles: number;
    wbp_load_kwh: number;
    wbp_re_served_kwh: number;
    wbp_re_share_pct: number;
    wbp_grid_import_kwh: number;
    lwbp_load_kwh: number;
    lwbp_re_served_kwh: number;
    lwbp_re_share_pct: number;
    lwbp_grid_import_kwh: number;
    load_demand_kwh: number;
    load_served_kwh: number;
    unmet_load_kwh: number;
    unmet_pct: number;
  };
  lifetime_totals?: {
    project_lifetime_years: number;
    total_load_kwh: number;
    total_pv_generation_kwh: number;
    total_biomass_generation_kwh: number;
    total_diesel_generation_kwh: number;
    total_bess_charge_kwh: number;
    total_bess_discharge_kwh: number;
    total_grid_import_kwh: number;
    total_grid_export_kwh: number;
    total_served_load_kwh: number;
    total_curtailment_kwh: number;
    total_unmet_load_kwh: number;
    total_system_losses_kwh: number;
  } | null;
  sankey: {
    nodes: Array<{
      id: string;
      label_key: string;
      group: string;
      total_kwh: number;
    }>;
    links: Array<{
      source: string;
      target: string;
      value_kwh: number;
      share_pct: number;
    }>;
  };
  monthly_matrix: EnergyAuditMonthlyRow[];
  critical_moments: EnergyAuditCriticalMoment[];
}

export interface HybridAuditHourlyResponse {
  selected_day_of_year: number;
  day_profile_24h: EnergyAuditHourlyRow[];
  rows: EnergyAuditHourlyRow[];
  total_matching_hours: number;
}

export interface YearlyProjectionRow {
  year: number;
  pv_factor_pct: number;
  bess_soh_pct: number;
  pv_generation_kwh: number;
  curtailed_kwh: number;
  grid_import_kwh: number;
  renewable_fraction_pct: number;
  electricity_savings_idr: number;
  om_cost_idr: number;
  fuel_cost_idr: number;
  replacement_capex_idr: number;
  net_cashflow_idr: number;
  cumulative_cashflow_idr: number;
  co2_avoided_tco2: number;
}

export interface HybridJobStatusResponse {
  job_id: string;
  status: "queued" | "running" | "completed" | "failed";
  progress_percent: number;
  current_step_label: string;
  created_at?: string;
  result?: HybridSimulateResponse | null;
  error?: { code: string; msg: string } | null;
}

export type SweepSortBy =
  | "lcoe_asc"
  | "total_npc_asc"
  | "npv_desc"
  | "irr_desc"
  | "renewable_fraction_desc";

export interface HybridSweepCombination {
  rank: number;
  combination_id: string;
  feasible: boolean;
  infeasible_reasons: string[];
  sizing: {
    pv_capacity_kwp: number;
    pv_inverter_ac_kw: number;
    bess_enabled: boolean;
    bess_nominal_capacity_kwh: number;
    bess_max_charge_kw: number;
    bess_max_discharge_kw: number;
    biomass_enabled: boolean;
    biomass_rated_capacity_kw: number;
    diesel_enabled?: boolean;
    diesel_rated_capacity_kw?: number;
  };
  technical: {
    pv_generation_kwh: number;
    biomass_generation_kwh: number;
    diesel_generation_kwh?: number;
    served_load_kwh: number;
    unmet_load_kwh: number;
    unmet_load_fraction: number;
    curtailment_kwh: number;
    renewable_fraction: number;
    bess_equivalent_full_cycles: number;
    biomass_fuel_tons: number;
    diesel_fuel_liters?: number;
    avoided_emissions_tons_co2e: number;
  };
  finance: {
    currency_code: string;
    gross_capex: number;
    net_capex: number;
    total_npc: number;
    lcoe: number;
    npv: number;
    irr: number | null;
    irr_status: "ok" | "no_sign_change" | "ambiguous" | "not_found";
    simple_payback_years: number | null;
    discounted_payback_years: number | null;
    viability_status: "viable" | "marginal" | "unviable";
  };
}

export interface HybridSweepResult {
  sort_by: SweepSortBy;
  feasible_count: number;
  total_combinations: number;
  best_combination_id: string | null;
  weather_source: HybridWeatherPreviewResponse["weather_source"];
  combinations: HybridSweepCombination[];
}

export interface HybridSweepJobResponse {
  job_id: string;
  engine_version?: string;
  contract_version?: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress_percent: number;
  completed_combinations: number;
  total_combinations: number;
  current_step_label: string;
  created_at?: string;
  result?: HybridSweepResult | null;
  error?: { code: string; msg: string } | null;
}

export interface HybridSweepRequestInput {
  pv_capacity_kwp_values: number[];
  bess_capacity_kwh_values: number[];
  biomass_capacity_kw_values: number[];
  diesel_capacity_kw_values?: number[];
  pv_inverter_sizing_mode: "keep_dc_ac_ratio" | "fixed";
  scale_replacement_costs: boolean;
  max_unmet_load_fraction: number | null;
  min_renewable_fraction: number | null;
  sort_by: SweepSortBy;
  feasible_first: boolean;
}

export type HybridSensitivityVariableId =
  | "capex_total"
  | "electricity_tariff"
  | "discount_rate"
  | "biomass_fuel_price"
  | "diesel_fuel_price"
  | "om_total"
  | "pv_degradation_rate"
  | "load_scale"
  | "pv_capacity";

export interface HybridSensitivityCase {
  shift_fraction: number;
  input_value: number;
  npv: number;
  npv_delta: number;
  lcoe: number;
  lcoe_delta: number;
  irr: number | null;
  irr_status: "ok" | "no_sign_change" | "ambiguous" | "not_found";
  simple_payback_years: number | null;
  discounted_payback_years: number | null;
  viability_status: "viable" | "marginal" | "unviable";
}

export interface HybridSensitivityVariableResult {
  variable: HybridSensitivityVariableId;
  category: "finance_only" | "technical";
  base_value: number;
  unit: string;
  skipped: boolean;
  skip_reason: string | null;
  zero_base: boolean;
  max_abs_npv_delta: number;
  max_abs_lcoe_delta: number;
  cases: HybridSensitivityCase[];
}

export interface HybridSensitivityMatrixCell {
  x_index: number;
  y_index: number;
  x_shift: number;
  y_shift: number;
  npv: number;
  npv_delta: number;
  lcoe: number;
  lcoe_delta: number;
  irr: number | null;
  viability_status: "viable" | "marginal" | "unviable";
}

export interface HybridSensitivityResponse {
  engine_version: string;
  contract_version: string;
  calculated_at: string;
  currency_code: string;
  base: {
    npv: number;
    lcoe: number;
    total_npc: number;
    irr: number | null;
    irr_status: string;
    simple_payback_years: number | null;
    discounted_payback_years: number | null;
    viability_status: "viable" | "marginal" | "unviable";
  };
  variables: HybridSensitivityVariableResult[];
  matrix_result: {
    x_variable: HybridSensitivityVariableId;
    x_shifts: number[];
    y_variable: HybridSensitivityVariableId;
    y_shifts: number[];
    cells: HybridSensitivityMatrixCell[];
  } | null;
}

export interface UncertaintyExceedanceMetrics {
  p50: number;
  p75: number;
  p90: number;
  p99: number;
  mean: number;
  std_dev: number;
}

export interface UncertaintyHistogramBin {
  bin_start: number;
  bin_end: number;
  count: number;
}

export interface UncertaintyAnchorScenario {
  z_score: number;
  irradiance_factor: number;
  pv_energy_year_1_kwh: number;
  renewable_fraction_pct: number;
  npv: number;
  lcoe: number;
  irr_pct: number | null;
}

export interface HybridUncertaintyResponse {
  engine_version: string;
  contract_version: string;
  calculated_at: string;
  methodology: string;
  uncertainty_params: {
    interannual_irradiance_cv: number;
    model_uncertainty_cv: number;
    availability_uncertainty_cv: number;
    combined_sigma_total: number;
    n_samples: number;
    seed: number;
  };
  summary_percentiles: {
    pv_energy_year_1_kwh: UncertaintyExceedanceMetrics;
    renewable_fraction_pct: UncertaintyExceedanceMetrics;
    npv: UncertaintyExceedanceMetrics;
    lcoe: UncertaintyExceedanceMetrics;
    irr_pct: UncertaintyExceedanceMetrics | null;
    prob_positive_npv_pct: number;
  };
  histograms: {
    pv_energy_year_1_kwh: UncertaintyHistogramBin[];
    npv: UncertaintyHistogramBin[];
  };
  anchor_scenarios: UncertaintyAnchorScenario[];
}

export type AutoSizeObjective =
  | "max_npv"
  | "min_lcoe"
  | "min_npc"
  | "max_irr"
  | "max_renewable_fraction";

export interface AutoSizeCandidateRow {
  combination_id: string;
  pv_kwp: number;
  bess_kwh: number;
  gross_capex: number;
  total_npc: number;
  npv: number;
  lcoe: number;
  irr: number | null;
  simple_payback_years: number | null;
  viability_status: "viable" | "marginal" | "unviable";
  renewable_fraction_pct: number;
  unmet_load_pct: number;
  pv_generation_kwh: number;
  feasible: boolean;
  infeasible_reasons: string[];
  is_pareto: boolean;
}

export interface HybridAutoSizeResponse {
  engine_version: string;
  contract_version: string;
  calculated_at: string;
  status: "optimal_found" | "no_feasible_solution";
  objective: AutoSizeObjective;
  constraints: {
    min_renewable_fraction_pct: number;
    max_unmet_load_pct: number;
    max_capex_budget: number | null;
  };
  search_grid: {
    pv_candidates_kwp: number[];
    bess_candidates_kwh: number[];
    total_evaluated: number;
    feasible_count: number;
  };
  recommended: AutoSizeCandidateRow | null;
  pareto_frontier: AutoSizeCandidateRow[];
  all_candidates: AutoSizeCandidateRow[];
}
