"""Pembuat buku kerja Excel (.xlsx) multi-sheet untuk laporan sistem hybrid Tahap 7 dan 8B."""

from io import BytesIO
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.errors import EngineError

_THIN_SIDE = Side(style="thin", color="E5EDF5")
_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)
_TITLE_FILL = PatternFill("solid", fgColor="533AFD")
_HEADER_FILL = PatternFill("solid", fgColor="F8FAFC")
_TOTAL_FILL = PatternFill("solid", fgColor="EEF2FF")

_TITLE_FONT = Font(name="Calibri", size=12, bold=True, color="FFFFFF")
_SECTION_FONT = Font(name="Calibri", size=11, bold=True, color="061B31")
_HEADER_FONT = Font(name="Calibri", size=10, bold=True, color="061B31")
_BODY_FONT = Font(name="Calibri", size=10, bold=False, color="0B1F3A")
_TOTAL_FONT = Font(name="Calibri", size=10, bold=True, color="061B31")

_MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
_MONTH_NAMES_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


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


def _style_table_header(ws: Any, row_idx: int, headers: list[str]) -> None:
    for col_idx, label in enumerate(headers, start=1):
        cell = ws.cell(row=row_idx, column=col_idx, value=label)
        cell.fill = _HEADER_FILL
        cell.font = _HEADER_FONT
        cell.border = _BORDER
        cell.alignment = Alignment(vertical="center", horizontal="left" if col_idx == 1 else "right")
    ws.row_dimensions[row_idx].height = 20


def _write_row(
    ws: Any,
    row_idx: int,
    values: list[Any],
    *,
    num_formats: dict[int, str] | None = None,
    is_total: bool = False,
) -> None:
    for col_idx, val in enumerate(values, start=1):
        cell = ws.cell(row=row_idx, column=col_idx, value=val)
        cell.font = _TOTAL_FONT if is_total else _BODY_FONT
        cell.border = _BORDER
        if is_total:
            cell.fill = _TOTAL_FILL
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            cell.alignment = Alignment(vertical="center", horizontal="right")
            if num_formats and col_idx in num_formats:
                cell.number_format = num_formats[col_idx]
            else:
                cell.number_format = "#,##0.00"
        else:
            cell.alignment = Alignment(vertical="center", horizontal="left")


def _autofit_columns(ws: Any, min_width: int = 12, max_width: int = 44) -> None:
    for col_cells in ws.columns:
        col_idx = col_cells[0].column
        max_len = 0
        for cell in col_cells:
            if cell.row == 1:
                continue
            val = "" if cell.value is None else str(cell.value)
            if len(val) > max_len:
                max_len = len(val)
        width = max(min_width, min(max_len + 4, max_width))
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def build_hybrid_excel_bytes(
    *,
    project_config: dict[str, Any],
    simulation_result: dict[str, Any],
    language: str = "id",
    sweep_result: dict[str, Any] | None = None,
    sensitivity_result: dict[str, Any] | None = None,
) -> bytes:
    """Merangkai buku kerja Excel (.xlsx) multi-sheet dari hasil simulasi hybrid nyata."""
    summary = simulation_result.get("summary")
    monthly = simulation_result.get("monthly")
    cashflows = simulation_result.get("cashflow_schedule")
    if not isinstance(summary, dict) or not isinstance(monthly, list) or not isinstance(cashflows, list):
        raise EngineError(
            "export_payload_invalid",
            "Data hasil simulasi tidak lengkap (wajib memuat summary, monthly, dan cashflow_schedule).",
        )

    is_en = language == "en"
    wb = Workbook()

    # 1. Sheet Ringkasan
    ws_sum = wb.active
    ws_sum.title = "Ringkasan"
    _style_banner(
        ws_sum,
        1,
        f"RenewableX Hybrid Report: {simulation_result.get('project_name', 'Proyek Hybrid')}"
        if is_en
        else f"Laporan Analisis Hybrid RenewableX: {simulation_result.get('project_name', 'Proyek Hybrid')}",
        3,
    )

    fin = simulation_result.get("finance_summary") or {}
    em = simulation_result.get("emissions_summary") or {}
    ws_meta = simulation_result.get("weather_source") or {}
    bess_sum = simulation_result.get("bess_summary") or {}
    bio_sum = simulation_result.get("biomass_summary") or {}
    diesel_sum = simulation_result.get("diesel_summary") or {}
    lcoe_bd = simulation_result.get("lcoe_breakdown") or {}
    curr = str(fin.get("currency_code") or (project_config.get("project") or {}).get("currency_code") or "IDR")

    r = 3
    ws_sum.cell(row=r, column=1, value="Metadata & Lokasi" if not is_en else "Metadata & Location").font = _SECTION_FONT
    r += 1
    _style_table_header(ws_sum, r, ["Parameter", "Nilai" if not is_en else "Value", "Satuan / Catatan" if not is_en else "Unit / Note"])
    r += 1
    meta_rows = [
        ("Nama Proyek" if not is_en else "Project Name", simulation_result.get("project_name", ""), ""),
        ("Versi Mesin / Kontrak" if not is_en else "Engine / Contract Version", f"{simulation_result.get('engine_version', '')} / {simulation_result.get('contract_version', '')}", ""),
        ("Strategi EMS" if not is_en else "EMS Dispatch Strategy", simulation_result.get("dispatch_strategy", ""), ""),
        ("Sumber Cuaca" if not is_en else "Weather Source", f"{ws_meta.get('provider', '')} ({ws_meta.get('dataset', '')})", str(ws_meta.get("period", ""))),
        ("Koordinat" if not is_en else "Coordinates", f"{ws_meta.get('latitude', '')}, {ws_meta.get('longitude', '')}", str(ws_meta.get("timezone", ""))),
    ]
    for label, val, unit in meta_rows:
        _write_row(ws_sum, r, [label, val, unit])
        r += 1

    sim_cfg = project_config.get("simulation") or {}
    disp_params = sim_cfg.get("dispatch_params") or {}
    ems_rules_doc = disp_params.get("ems_rules")
    if simulation_result.get("dispatch_strategy") == "custom_ems" and isinstance(ems_rules_doc, dict):
        raw_rules = ems_rules_doc.get("rules")
        rules_list = raw_rules if isinstance(raw_rules, list) else []
        enabled_rules = [item for item in rules_list if isinstance(item, dict) and item.get("enabled", True) is not False]
        r += 1
        ws_sum.cell(
            row=r,
            column=1,
            value="Ringkasan Aturan Supervisory EMS Kustom" if not is_en else "Custom Supervisory EMS Rules Summary",
        ).font = _SECTION_FONT
        r += 1
        _style_table_header(
            ws_sum,
            r,
            [
                "ID Aturan / Paket" if not is_en else "Rule ID / Rule Set",
                "Prioritas / Status" if not is_en else "Priority / Status",
                "Aksi & Cakupan Mode" if not is_en else "Actions & Mode Scope",
            ],
        )
        r += 1
        _write_row(
            ws_sum,
            r,
            [
                f"Paket: {ems_rules_doc.get('name', 'custom_ems')} (v{ems_rules_doc.get('ems_schema_version', '0.1')})",
                f"{len(enabled_rules)}/{len(rules_list)} aktif" if not is_en else f"{len(enabled_rules)}/{len(rules_list)} active",
                str(ems_rules_doc.get("description", "")),
            ],
        )
        r += 1
        sorted_rules = sorted(
            [item for item in rules_list if isinstance(item, dict)],
            key=lambda item: int(item.get("priority", 999)) if isinstance(item.get("priority"), int) else 999,
        )
        for rule_item in sorted_rules:
            actions_raw = rule_item.get("then") if isinstance(rule_item.get("then"), list) else []
            action_labels: list[str] = []
            for act in actions_raw:
                if isinstance(act, dict):
                    act_name = str(act.get("action", ""))
                    arg_val = act.get("limit") if "limit" in act else act.get("target")
                    action_labels.append(f"{act_name}({arg_val})" if arg_val is not None else act_name)
            status_label = (
                ("Aktif" if rule_item.get("enabled", True) is not False else "Nonaktif")
                if not is_en
                else ("Enabled" if rule_item.get("enabled", True) is not False else "Disabled")
            )
            _write_row(
                ws_sum,
                r,
                [
                    str(rule_item.get("id", "")),
                    f"P{rule_item.get('priority', 0)} ({status_label})",
                    ", ".join(action_labels),
                ],
            )
            r += 1


    r += 1
    ws_sum.cell(row=r, column=1, value="KPI Keuangan & Emisi" if not is_en else "Financial & Emissions KPI").font = _SECTION_FONT
    r += 1
    _style_table_header(ws_sum, r, ["Metrik" if not is_en else "Metric", "Nilai" if not is_en else "Value", "Satuan" if not is_en else "Unit"])
    r += 1
    fin_rows: list[tuple[str, Any, str, str]] = [
        ("Status Kelayakan" if not is_en else "Viability Status", fin.get("viability_status", ""), "", ""),
        ("Gross CAPEX", fin.get("gross_capex", 0.0), curr, "#,##0"),
        ("Net CAPEX", fin.get("net_capex", 0.0), curr, "#,##0"),
        ("Total NPC", fin.get("total_npc", 0.0), curr, "#,##0"),
        ("LCOE", fin.get("lcoe", 0.0), f"{curr}/kWh", "#,##0.00"),
        ("NPV", fin.get("npv", 0.0), curr, "#,##0"),
        ("IRR", fin.get("irr"), "fraksi", "0.00%"),
        ("Simple Payback", fin.get("simple_payback_years"), "tahun" if not is_en else "years", "#,##0.0"),
        ("Discounted Payback", fin.get("discounted_payback_years"), "tahun" if not is_en else "years", "#,##0.0"),
        ("Emisi Dihindari" if not is_en else "Avoided Emissions", em.get("avoided_emissions_tons_co2e", 0.0), "ton CO2e", "#,##0.0"),
    ]
    for label, val, unit, fmt in fin_rows:
        _write_row(ws_sum, r, [label, val if val is not None else "Tidak tersedia", unit], num_formats={2: fmt} if fmt else None)
        r += 1

    r += 1
    ws_sum.cell(row=r, column=1, value="Kinerja Teknis Tahun 1" if not is_en else "Year 1 Technical Performance").font = _SECTION_FONT
    r += 1
    _style_table_header(ws_sum, r, ["Metrik" if not is_en else "Metric", "Nilai" if not is_en else "Value", "Satuan" if not is_en else "Unit"])
    r += 1
    tech_rows: list[tuple[str, Any, str, str]] = [
        ("Total Beban" if not is_en else "Total Load", summary.get("total_load_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Produksi PV" if not is_en else "PV Generation", summary.get("pv_generation_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Produksi Biomass" if not is_en else "Biomass Generation", summary.get("biomass_generation_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Produksi Diesel" if not is_en else "Diesel Generation", summary.get("diesel_generation_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Beban Terpenuhi" if not is_en else "Served Load", summary.get("served_load_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Beban Tidak Terpenuhi" if not is_en else "Unmet Load", summary.get("unmet_load_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Curtailment", summary.get("curtailment_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Pangsa Energi Terbarukan" if not is_en else "Renewable Fraction", summary.get("renewable_fraction", 0.0), "fraksi", "0.0%"),
        ("Yield Spesifik PV" if not is_en else "PV Specific Yield", summary.get("pv_specific_yield_kwh_per_kwp", 0.0), "kWh/kWp/thn", "#,##0.0"),
        ("BESS Discharge", bess_sum.get("total_discharge_kwh", 0.0), "kWh/thn", "#,##0.0"),
        ("Siklus BESS (EFC)" if not is_en else "BESS Cycles (EFC)", bess_sum.get("equivalent_full_cycles", 0.0), "siklus", "#,##0.0"),
        ("Konsumsi Bahan Bakar Biomass" if not is_en else "Biomass Fuel Consumed", bio_sum.get("total_fuel_tons", 0.0), "ton/thn", "#,##0.0"),
        ("Konsumsi Solar Diesel" if not is_en else "Diesel Fuel Consumed", diesel_sum.get("total_fuel_liters", 0.0), "liter/thn", "#,##0.0"),
        ("Jam Operasi Diesel" if not is_en else "Diesel Operating Hours", diesel_sum.get("total_operating_hours", 0.0), "jam/thn", "#,##0.0"),
        ("Emisi CO2e Diesel" if not is_en else "Diesel CO2e Emissions", diesel_sum.get("total_co2e_kg", 0.0), "kg CO2e/thn", "#,##0.0"),
        ("Galat Neraca Maks" if not is_en else "Max Balance Error", summary.get("max_balance_error_kw", 0.0), "kW", "0.00E+00"),
    ]
    for label, val, unit, fmt in tech_rows:
        _write_row(ws_sum, r, [label, val, unit], num_formats={2: fmt})
        r += 1

    if lcoe_bd:
        r += 1
        ws_sum.cell(row=r, column=1, value="Rincian Komponen LCOE" if not is_en else "LCOE Breakdown").font = _SECTION_FONT
        r += 1
        _style_table_header(ws_sum, r, ["Komponen", "Kontribusi", "Satuan"])
        r += 1
        for k, v in lcoe_bd.items():
            _write_row(ws_sum, r, [str(k), v, f"{curr}/kWh"], num_formats={2: "#,##0.00"})
            r += 1

    ws_sum.freeze_panes = "A3"
    _autofit_columns(ws_sum)

    # 2. Sheet Energi_Bulanan
    ws_mon = wb.create_sheet("Energi_Bulanan")
    _style_banner(ws_mon, 1, "Ringkasan Energi Bulanan (Tahun 1, kWh)" if not is_en else "Monthly Energy Summary (Year 1, kWh)", 12)
    mon_headers = [
        "Bulan" if not is_en else "Month",
        "Beban (kWh)",
        "PV (kWh)",
        "Biomass (kWh)",
        "Diesel (kWh)",
        "BESS Charge (kWh)",
        "BESS Discharge (kWh)",
        "Grid Impor (kWh)",
        "Grid Ekspor (kWh)",
        "Terpenuhi (kWh)",
        "Unmet (kWh)",
        "Curtailment (kWh)",
    ]
    _style_table_header(ws_mon, 3, mon_headers)
    m_names = _MONTH_NAMES_EN if is_en else _MONTH_NAMES_ID
    mon_fmt = {c: "#,##0.0" for c in range(2, 13)}
    totals = [0.0] * 11
    row_i = 4
    for m_row in monthly:
        m_num = int(m_row.get("month", 1))
        m_label = m_names[m_num - 1] if 1 <= m_num <= 12 else str(m_num)
        vals = [
            float(m_row.get("load_kwh", 0.0)),
            float(m_row.get("pv_generation_kwh", 0.0)),
            float(m_row.get("biomass_generation_kwh", 0.0)),
            float(m_row.get("diesel_generation_kwh", 0.0)),
            float(m_row.get("bess_charge_kwh", 0.0)),
            float(m_row.get("bess_discharge_kwh", 0.0)),
            float(m_row.get("grid_import_kwh", 0.0)),
            float(m_row.get("grid_export_kwh", 0.0)),
            float(m_row.get("served_load_kwh", 0.0)),
            float(m_row.get("unmet_load_kwh", 0.0)),
            float(m_row.get("curtailment_kwh", 0.0)),
        ]
        for idx, v in enumerate(vals):
            totals[idx] += v
        _write_row(ws_mon, row_i, [m_label, *vals], num_formats=mon_fmt)
        row_i += 1
    _write_row(ws_mon, row_i, ["Total", *totals], num_formats=mon_fmt, is_total=True)
    ws_mon.freeze_panes = "A4"
    _autofit_columns(ws_mon)

    # 3. Sheet Arus_Kas_Tahunan
    ws_cf = wb.create_sheet("Arus_Kas_Tahunan")
    _style_banner(ws_cf, 1, f"Jadwal Arus Kas Tahunan ({curr})" if not is_en else f"Annual Cash Flow Schedule ({curr})", 14)
    cf_headers = [
        "Tahun" if not is_en else "Year",
        "Beban Terpenuhi (kWh)",
        "CAPEX",
        "Pendapatan / Penghematan",
        "Pendapatan Ekspor",
        "O&M",
        "Bahan Bakar & Logistik",
        "Impor Grid",
        "Penggantian & Overhaul",
        "Nilai Sisa (Salvage)",
        "Pajak",
        "Arus Kas Bersih",
        "Arus Kas Terdiskonto",
        "Kumulatif",
    ]
    _style_table_header(ws_cf, 3, cf_headers)
    cf_fmt = {2: "#,##0.0", **{c: "#,##0" for c in range(3, 15)}}
    cf_totals = [0.0] * 12
    row_i = 4
    for cf_row in cashflows:
        yr = int(cf_row.get("year", 0))
        vals = [
            float(cf_row.get("served_load_kwh", 0.0)),
            float(cf_row.get("capex_outflow", 0.0)),
            float(cf_row.get("gross_revenue_or_savings", 0.0)),
            float(cf_row.get("export_revenue", 0.0)),
            float(cf_row.get("om_cost", 0.0)),
            float(cf_row.get("fuel_and_logistics_cost", 0.0)),
            float(cf_row.get("grid_import_cost", 0.0)),
            float(cf_row.get("replacement_and_overhaul_cost", 0.0)),
            float(cf_row.get("salvage_inflow", 0.0)),
            float(cf_row.get("tax_outflow", 0.0)),
            float(cf_row.get("net_cash_flow", 0.0)),
            float(cf_row.get("discounted_cash_flow", 0.0)),
        ]
        for idx, v in enumerate(vals):
            cf_totals[idx] += v
        cum_val = float(cf_row.get("cumulative_cash_flow", 0.0))
        _write_row(ws_cf, row_i, [yr, *vals, cum_val], num_formats={1: "0", **cf_fmt})
        row_i += 1
    last_cum = float(cashflows[-1].get("cumulative_cash_flow", 0.0)) if cashflows else 0.0
    _write_row(ws_cf, row_i, ["Total", *cf_totals, last_cum], num_formats=cf_fmt, is_total=True)
    ws_cf.freeze_panes = "A4"
    _autofit_columns(ws_cf)

    # 4. Sheet Asumsi_Konfigurasi
    ws_cfg = wb.create_sheet("Asumsi_Konfigurasi")
    _style_banner(ws_cfg, 1, "Asumsi Konfigurasi & Sumber Parameter [REAL DATA]", 3)
    _style_table_header(ws_cfg, 3, ["Bagian / Parameter", "Nilai", "Sumber / Catatan"])

    def _flatten_rows(prefix: str, obj: Any, out: list[tuple[str, Any, str]]) -> None:
        if isinstance(obj, dict):
            for k, v in obj.items():
                if k in ("csv_text", "weather_data", "topology", "weatherPreview", "loadPreview"):
                    continue
                _flatten_rows(f"{prefix}.{k}" if prefix else str(k), v, out)
        elif isinstance(obj, list):
            out.append((prefix, ", ".join(str(x) for x in obj), "[REAL DATA] / input proyek"))
        else:
            if prefix == "components.diesel.emission_factor_kg_co2e_per_liter":
                note = "Rujukan IPCC 2006 / DEFRA (2,68 kg CO2e/liter); lihat docs/assumptions.md"
            elif prefix.startswith(("components", "finance")):
                note = "Lihat docs/assumptions.md [REAL DATA]"
            else:
                note = "Konfigurasi proyek"
            out.append((prefix, obj if obj is not None else "Kosong", note))

    cfg_rows: list[tuple[str, Any, str]] = []
    _flatten_rows("", project_config, cfg_rows)
    row_i = 4
    for key_path, val, note in cfg_rows:
        _write_row(ws_cfg, row_i, [key_path, val, note])
        row_i += 1
    ws_cfg.freeze_panes = "A4"
    _autofit_columns(ws_cfg)

    # 5. Sheet Hasil_Sapuan (opsional)
    if sweep_result and isinstance(sweep_result.get("combinations"), list):
        ws_sw = wb.create_sheet("Hasil_Sapuan")
        _style_banner(ws_sw, 1, "Hasil Sapuan Kombinasi Gaya HOMER", 12)
        sw_headers = [
            "Peringkat",
            "ID Kombinasi",
            "Layak Batasan",
            "PV (kWp)",
            "BESS (kWh)",
            "Biomass (kW)",
            "Diesel (kW)",
            f"LCOE ({curr}/kWh)",
            f"Total NPC ({curr})",
            f"NPV ({curr})",
            "IRR",
            "Pangsa Terbarukan",
        ]
        _style_table_header(ws_sw, 3, sw_headers)
        sw_fmt = {1: "0", 4: "#,##0.0", 5: "#,##0.0", 6: "#,##0.0", 7: "#,##0.0", 8: "#,##0.00", 9: "#,##0", 10: "#,##0", 11: "0.00%", 12: "0.0%"}
        row_i = 4
        for c in sweep_result["combinations"]:
            sz = c.get("sizing") or {}
            tc = c.get("technical") or {}
            fn = c.get("finance") or {}
            _write_row(
                ws_sw,
                row_i,
                [
                    c.get("rank", row_i - 3),
                    c.get("combination_id", ""),
                    "Ya" if c.get("feasible") else "Tidak",
                    sz.get("pv_capacity_kwp", 0.0),
                    sz.get("bess_nominal_capacity_kwh", 0.0),
                    sz.get("biomass_rated_capacity_kw", 0.0),
                    sz.get("diesel_rated_capacity_kw", 0.0),
                    fn.get("lcoe", 0.0),
                    fn.get("total_npc", 0.0),
                    fn.get("npv", 0.0),
                    fn.get("irr"),
                    tc.get("renewable_fraction", 0.0),
                ],
                num_formats=sw_fmt,
            )
            row_i += 1
        ws_sw.freeze_panes = "A4"
        _autofit_columns(ws_sw)

    # 6. Sheet Sensitivitas (opsional)
    if sensitivity_result and isinstance(sensitivity_result.get("variables"), list):
        ws_sn = wb.create_sheet("Sensitivitas")
        _style_banner(ws_sn, 1, "Analisis Sensitivitas Hybrid (Tornado)", 7)
        sn_headers = [
            "Variabel",
            "Nilai Dasar",
            "Pergeseran",
            "Nilai Uji",
            f"NPV ({curr})",
            f"Selisih NPV ({curr})",
            f"LCOE ({curr}/kWh)",
        ]
        _style_table_header(ws_sn, 3, sn_headers)
        sn_fmt = {2: "#,##0.00", 3: "0.0%", 4: "#,##0.00", 5: "#,##0", 6: "#,##0", 7: "#,##0.00"}
        row_i = 4
        for var_item in sensitivity_result["variables"]:
            if var_item.get("skipped"):
                _write_row(ws_sn, row_i, [var_item.get("variable", ""), 0.0, "Dilewati", var_item.get("skip_reason", ""), 0.0, 0.0, 0.0])
                row_i += 1
                continue
            for cs in var_item.get("cases", []):
                _write_row(
                    ws_sn,
                    row_i,
                    [
                        var_item.get("variable", ""),
                        var_item.get("base_value", 0.0),
                        cs.get("shift_fraction", 0.0),
                        cs.get("input_value", 0.0),
                        cs.get("npv", 0.0),
                        cs.get("npv_delta", 0.0),
                        cs.get("lcoe", 0.0),
                    ],
                    num_formats=sn_fmt,
                )
                row_i += 1
        ws_sn.freeze_panes = "A4"
        _autofit_columns(ws_sn)

    _append_project_finance_audit_sheets(
        wb,
        project_config=project_config,
        simulation_result=simulation_result,
        curr=curr,
        is_en=is_en,
    )

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None or isinstance(val, bool):
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def _period_label(row: dict[str, Any], is_en: bool) -> str:
    ptype = str(row.get("period_type") or "")
    op_yr = row.get("operation_year")
    if ptype == "construction":
        return "Construction" if is_en else "Konstruksi"
    if op_yr is not None:
        return f"Operation Yr {op_yr}" if is_en else f"Operasi Thn {op_yr}"
    return ptype or ("Operation" if is_en else "Operasi")


def _append_pf_operations_sheet(
    wb: Workbook,
    *,
    project_config: dict[str, Any],
    simulation_result: dict[str, Any],
    pf_sum: dict[str, Any],
    income_rows: list[dict[str, Any]],
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Operations")
    bio_cfg = ((project_config.get("components") or {}).get("biomass")) or {}
    fin_cfg = project_config.get("finance") or {}
    bio_enabled = bool(bio_cfg.get("enabled", True)) and _safe_float(bio_cfg.get("rated_capacity_kw")) > 0.0
    bio_gross_kw = _safe_float(bio_cfg.get("rated_capacity_kw")) if bio_enabled else 0.0
    raw_aux_frac = bio_cfg.get("auxiliary_consumption_fraction")
    if raw_aux_frac is None:
        raw_aux_frac = bio_cfg.get("aux_consumption_fraction")
    parasitic_frac = _safe_float(raw_aux_frac, 0.0) if bio_enabled else 0.0
    bio_net_kw = bio_gross_kw * max(0.0, 1.0 - parasitic_frac)
    ramp_yr1_frac = _safe_float(fin_cfg.get("year_1_ramp_up_fraction"), 1.0)

    yearly_tech = ((simulation_result.get("lifetime_summary") or {}).get("yearly")) or []
    tech_by_op_year = {
        int(item.get("year", idx + 1)): item
        for idx, item in enumerate(yearly_tech)
        if isinstance(item, dict)
    }

    total_years = int(pf_sum.get("total_project_years") or len(income_rows) or 0)
    construction_years = int(pf_sum.get("construction_years") or 0)

    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        "Biomass Gross (kW)" if is_en else "Kapasitas Gross Biomass (kW)",
        "Biomass Gross (MW)" if is_en else "Kapasitas Gross Biomass (MW)",
        "Parasitic (%)" if is_en else "Pemakaian Sendiri (%)",
        "Parasitic (kW)" if is_en else "Pemakaian Sendiri (kW)",
        "Biomass Net (kW)" if is_en else "Kapasitas Neto Biomass (kW)",
        "Biomass Net (MW)" if is_en else "Kapasitas Neto Biomass (MW)",
        "Calendar Hours" if is_en else "Jam Kalender",
        "Scheduled Maint (hrs)" if is_en else "Maintenance Terencana (jam)",
        "Overhaul Downtime (hrs)" if is_en else "Downtime Overhaul (jam)",
        "Unplanned Outage (hrs)" if is_en else "Gangguan Tak Terencana (jam)",
        "Effective Op Hours" if is_en else "Jam Operasi Efektif",
        "Ramp-up (%)" if is_en else "Ramp-up (%)",
        "Effective CF (%)" if is_en else "CF Efektif (%)",
        "Biomass Gross Gen (kWh)" if is_en else "Generasi Gross Biomass (kWh)",
        "Biomass Gross Gen (MWh)" if is_en else "Generasi Gross Biomass (MWh)",
        "Biomass Net Gen (kWh)" if is_en else "Generasi Neto Biomass (kWh)",
        "Biomass Net Gen (MWh)" if is_en else "Generasi Neto Biomass (MWh)",
        "Heat Rate (kcal/kWh)",
        "Heat Rate (kJ/kWh)",
        "LHV (kcal/kg)",
        "LHV (MJ/kg)",
        "Specific Fuel (kg/kWh)" if is_en else "Konsumsi Spesifik (kg/kWh)",
        "Fuel Consumed (ton/yr)" if is_en else "Konsumsi Bahan Bakar (ton/thn)",
        "Feed Rate (ton/hr)" if is_en else "Laju Umpan (ton/jam)",
        "PV Gen (kWh)",
        "Diesel Gen (kWh)",
        "Grid Import (kWh)",
        "Grid Export (kWh)",
        "Served Load (kWh)" if is_en else "Beban Terlayani (kWh)",
    ]
    _style_banner(
        ws,
        1,
        "Operations & Biomass Audit Schedule" if is_en else "Jadwal Operasi & Audit Teknis Tahunan",
        len(headers),
    )
    _style_table_header(ws, 3, headers)
    num_fmt = {
        1: "0",
        3: "#,##0.0",
        4: "#,##0.00",
        5: "0.0%",
        6: "#,##0.0",
        7: "#,##0.0",
        8: "#,##0.00",
        9: "#,##0",
        10: "#,##0.0",
        11: "#,##0.0",
        12: "#,##0.0",
        13: "#,##0.0",
        14: "0.0%",
        15: "0.0%",
        16: "#,##0.0",
        17: "#,##0.0",
        18: "#,##0.0",
        19: "#,##0.0",
        20: "#,##0.0",
        21: "#,##0.0",
        22: "#,##0.0",
        23: "#,##0.00",
        24: "#,##0.000",
        25: "#,##0.0",
        26: "#,##0.00",
        27: "#,##0.0",
        28: "#,##0.0",
        29: "#,##0.0",
        30: "#,##0.0",
        31: "#,##0.0",
    }

    row_i = 4
    for yr in range(1, total_years + 1):
        inc_row = income_rows[yr - 1] if yr - 1 < len(income_rows) else {}
        is_constr = yr <= construction_years or inc_row.get("period_type") == "construction"
        op_yr = None if is_constr else (inc_row.get("operation_year") or (yr - construction_years))
        period_str = (
            ("Construction" if is_en else "Konstruksi")
            if is_constr
            else (f"Operation Yr {op_yr}" if is_en else f"Operasi Thn {op_yr}")
        )
        t_row = tech_by_op_year.get(int(op_yr), {}) if op_yr is not None else {}

        if is_constr:
            vals = [yr, period_str] + [0.0] * (len(headers) - 2)
        else:
            cal_hrs = 8760.0 if bio_enabled else 0.0
            sched_hrs = _safe_float(t_row.get("scheduled_outage_hours"))
            oh_hrs = _safe_float(t_row.get("overhaul_downtime_hours"))
            unp_hrs = _safe_float(t_row.get("unplanned_outage_hours"))
            op_hrs = _safe_float(t_row.get("biomass_operating_hours"))
            ramp_frac = ramp_yr1_frac if op_yr == 1 else 1.0
            bio_net_kwh = _safe_float(t_row.get("biomass_generation_kwh"))
            bio_gross_kwh = _safe_float(t_row.get("biomass_gross_generation_kwh"), bio_net_kwh)
            cf_frac = (bio_net_kwh / (bio_net_kw * 8760.0)) if bio_net_kw > 0.0 else 0.0
            hr_kj = _safe_float(t_row.get("effective_heat_rate_kj_per_kwh"))
            hr_kcal = hr_kj / 4.184 if hr_kj > 0.0 else 0.0
            lhv_mj = _safe_float(t_row.get("effective_lhv_mj_per_kg"))
            lhv_kcal = (lhv_mj * 1000.0 / 4.184) if lhv_mj > 0.0 else 0.0
            fuel_tons = _safe_float(t_row.get("biomass_fuel_tons"))
            spec_fuel = (fuel_tons * 1000.0 / bio_net_kwh) if bio_net_kwh > 0.0 else 0.0
            feed_rate = (fuel_tons / op_hrs) if op_hrs > 0.0 else 0.0
            vals = [
                yr,
                period_str,
                bio_gross_kw,
                bio_gross_kw / 1000.0,
                parasitic_frac,
                bio_gross_kw * parasitic_frac,
                bio_net_kw,
                bio_net_kw / 1000.0,
                cal_hrs,
                sched_hrs,
                oh_hrs,
                unp_hrs,
                op_hrs,
                ramp_frac,
                cf_frac,
                bio_gross_kwh,
                bio_gross_kwh / 1000.0,
                bio_net_kwh,
                bio_net_kwh / 1000.0,
                hr_kcal,
                hr_kj,
                lhv_kcal,
                lhv_mj,
                spec_fuel,
                fuel_tons,
                feed_rate,
                _safe_float(t_row.get("pv_generation_kwh")),
                _safe_float(t_row.get("diesel_generation_kwh")),
                _safe_float(t_row.get("grid_import_kwh")),
                _safe_float(t_row.get("grid_export_kwh")),
                _safe_float(t_row.get("served_load_kwh")),
            ]
        _write_row(ws, row_i, vals, num_formats=num_fmt)
        row_i += 1
    ws.freeze_panes = "C4"
    _autofit_columns(ws)


def _append_pf_income_statement_sheet(
    wb: Workbook,
    *,
    income_rows: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Income_Statement")
    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        "Net Gen (kWh)" if is_en else "Generasi Neto (kWh)",
        f"Revenue ({curr})" if is_en else f"Pendapatan ({curr})",
        f"Fuel ({curr})" if is_en else f"Bahan Bakar ({curr})",
        f"Fixed O&M ({curr})" if is_en else f"O&M Tetap ({curr})",
        f"Variable O&M ({curr})" if is_en else f"O&M Variabel ({curr})",
        f"Insurance ({curr})" if is_en else f"Asuransi ({curr})",
        f"Non-Rec O&M VAT ({curr})" if is_en else f"PPN O&M Non-Kredit ({curr})",
        f"Total OPEX ({curr})",
        f"EBITDA ({curr})",
        f"Dep Main ({curr})" if is_en else f"Penyusutan Utama ({curr})",
        f"Dep Other ({curr})" if is_en else f"Penyusutan Lainnya ({curr})",
        f"Total Dep ({curr})" if is_en else f"Total Penyusutan ({curr})",
        f"EBIT ({curr})",
        f"Senior Interest ({curr})" if is_en else f"Bunga Senior ({curr})",
        f"Bridge Interest ({curr})" if is_en else f"Bunga Bridge ({curr})",
        f"Grant Income ({curr})" if is_en else f"Pendapatan Hibah ({curr})",
        f"EBT ({curr})",
        "Eff Tax Rate" if is_en else "Tarif Pajak Efektif",
        f"Income Tax ({curr})" if is_en else f"Pajak Penghasilan ({curr})",
        f"Net Income EAT ({curr})" if is_en else f"Laba Bersih EAT ({curr})",
        "ROE",
    ]
    _style_banner(
        ws,
        1,
        f"Project Finance Income Statement ({curr})" if is_en else f"Laporan Laba Rugi Project Finance ({curr})",
        len(headers),
    )
    _style_table_header(ws, 3, headers)
    num_fmt = {
        1: "0",
        3: "#,##0.0",
        **{c: "#,##0" for c in range(4, 20)},
        20: "0.00%",
        21: "#,##0",
        22: "#,##0",
        23: "0.00%",
    }
    totals = [0.0] * 19
    row_i = 4
    for r_item in income_rows:
        yr = int(r_item.get("year", 0))
        period_str = _period_label(r_item, is_en)
        money_vals = [
            _safe_float(r_item.get("net_generation_kwh")),
            _safe_float(r_item.get("revenue")),
            _safe_float(r_item.get("fuel_expense")),
            _safe_float(r_item.get("fixed_om_expense")),
            _safe_float(r_item.get("variable_om_expense")),
            _safe_float(r_item.get("insurance_expense")),
            _safe_float(r_item.get("non_recoverable_om_vat")),
            _safe_float(r_item.get("total_opex")),
            _safe_float(r_item.get("ebitda")),
            _safe_float(r_item.get("depreciation_main")),
            _safe_float(r_item.get("depreciation_other")),
            _safe_float(r_item.get("total_depreciation")),
            _safe_float(r_item.get("ebit")),
            _safe_float(r_item.get("interest_expense")),
            _safe_float(r_item.get("bridge_interest_expense")),
            _safe_float(r_item.get("grant_income_recognized")),
            _safe_float(r_item.get("ebt")),
        ]
        tax_rate = _safe_float(r_item.get("effective_tax_rate"))
        inc_tax = _safe_float(r_item.get("income_tax"))
        eat = _safe_float(r_item.get("net_income_eat"))
        roe = _safe_float(r_item.get("roe"))
        for idx, v in enumerate(money_vals):
            totals[idx] += v
        totals[17] += inc_tax
        totals[18] += eat
        _write_row(ws, row_i, [yr, period_str, *money_vals, tax_rate, inc_tax, eat, roe], num_formats=num_fmt)
        row_i += 1
    _write_row(
        ws,
        row_i,
        ["Total", "", *totals[:17], "", totals[17], totals[18], ""],
        num_formats=num_fmt,
        is_total=True,
    )
    ws.freeze_panes = "C4"
    _autofit_columns(ws)


def _append_pf_debt_schedule_sheet(
    wb: Workbook,
    *,
    pf_sum: dict[str, Any],
    debt_rows: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Debt_Schedule")
    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        f"Senior Drawdown ({curr})" if is_en else f"Penarikan Senior ({curr})",
        f"Senior Opening ({curr})" if is_en else f"Saldo Awal Senior ({curr})",
        f"Senior IDC ({curr})" if is_en else f"IDC Senior ({curr})",
        f"Senior Interest ({curr})" if is_en else f"Bunga Senior ({curr})",
        f"Senior Principal ({curr})" if is_en else f"Pokok Senior ({curr})",
        f"Senior Closing ({curr})" if is_en else f"Saldo Akhir Senior ({curr})",
        f"Debt Service ({curr})" if is_en else f"Layanan Utang ({curr})",
        "DSCR",
        f"Bridge Drawdown ({curr})" if is_en else f"Penarikan Bridge ({curr})",
        f"Bridge Opening ({curr})" if is_en else f"Saldo Awal Bridge ({curr})",
        f"Bridge IDC ({curr})" if is_en else f"IDC Bridge ({curr})",
        f"Bridge Interest ({curr})" if is_en else f"Bunga Bridge ({curr})",
        f"Bridge Principal ({curr})" if is_en else f"Pokok Bridge ({curr})",
        f"Bridge Closing ({curr})" if is_en else f"Saldo Akhir Bridge ({curr})",
    ]
    _style_banner(
        ws,
        1,
        f"Debt & Grant Bridge Schedule ({curr})" if is_en else f"Jadwal Utang Senior & Bridge Hibah ({curr})",
        len(headers),
    )
    _style_table_header(ws, 3, headers)
    num_fmt = {1: "0", **{c: "#,##0" for c in range(3, 17)}, 10: "#,##0.00"}
    row_i = 4
    for d_row in debt_rows:
        dscr_val = d_row.get("dscr")
        _write_row(
            ws,
            row_i,
            [
                int(d_row.get("year", 0)),
                _period_label(d_row, is_en),
                _safe_float(d_row.get("drawdown")),
                _safe_float(d_row.get("opening_balance")),
                _safe_float(d_row.get("idc")),
                _safe_float(d_row.get("interest_expense")),
                _safe_float(d_row.get("principal_repayment")),
                _safe_float(d_row.get("closing_balance")),
                _safe_float(d_row.get("debt_service")),
                _safe_float(dscr_val) if dscr_val is not None else None,
                _safe_float(d_row.get("bridge_drawdown")),
                _safe_float(d_row.get("bridge_opening_balance")),
                _safe_float(d_row.get("bridge_idc")),
                _safe_float(d_row.get("bridge_interest_expense")),
                _safe_float(d_row.get("bridge_principal_repayment")),
                _safe_float(d_row.get("bridge_closing_balance")),
            ],
            num_formats=num_fmt,
        )
        row_i += 1

    row_i += 1
    ws.cell(row=row_i, column=1, value="Debt Summary" if is_en else "Ringkasan Utang").font = _SECTION_FONT
    row_i += 1
    _style_table_header(ws, row_i, ["Metric" if is_en else "Metrik", "Value" if is_en else "Nilai", "Unit" if is_en else "Satuan"])
    row_i += 1
    for label, val, unit, fmt in [
        ("Senior Debt Facility" if is_en else "Fasilitas Utang Senior", _safe_float(pf_sum.get("debt_amount")), curr, "#,##0"),
        ("Senior IDC", _safe_float(pf_sum.get("senior_idc")), curr, "#,##0"),
        ("Bridge Loan Facility" if is_en else "Fasilitas Bridge Loan Hibah", _safe_float(pf_sum.get("bridge_loan_facility")), curr, "#,##0"),
        ("Bridge IDC", _safe_float(pf_sum.get("bridge_idc")), curr, "#,##0"),
        ("Min DSCR", pf_sum.get("min_dscr"), "x", "#,##0.00"),
        ("Avg DSCR", pf_sum.get("avg_dscr"), "x", "#,##0.00"),
    ]:
        _write_row(ws, row_i, [label, val if val is not None else "-", unit], num_formats={2: fmt})
        row_i += 1
    ws.freeze_panes = "C4"
    _autofit_columns(ws)


def _append_pf_project_cf_sheet(
    wb: Workbook,
    *,
    pf_sum: dict[str, Any],
    eq_rows: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Project_CF")
    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        f"CAPEX Excl IDC ({curr})",
        f"NOPAT ({curr})",
        f"Depreciation Add-back ({curr})" if is_en else f"Add-back Penyusutan ({curr})",
        f"Working Capital ({curr})" if is_en else f"Modal Kerja ({curr})",
        f"FCFF Gross CAPEX ({curr})",
        f"Cumulative FCFF ({curr})" if is_en else f"FCFF Kumulatif ({curr})",
        f"Grant Cash Received ({curr})" if is_en else f"Kas Hibah Diterima ({curr})",
        f"Grant Tax Outflow ({curr})" if is_en else f"Pajak Hibah ({curr})",
        f"FCFF Net-of-Grant ({curr})",
        f"Cumulative FCFF Net-of-Grant ({curr})" if is_en else f"Kumulatif FCFF Net-of-Grant ({curr})",
    ]
    _style_banner(
        ws,
        1,
        f"Unlevered Project Cash Flow (FCFF) ({curr})" if is_en else f"Arus Kas Proyek Unlevered (FCFF) ({curr})",
        len(headers),
    )
    _style_table_header(ws, 3, headers)
    num_fmt = {1: "0", **{c: "#,##0" for c in range(3, 13)}}
    row_i = 4
    for e_row in eq_rows:
        _write_row(
            ws,
            row_i,
            [
                int(e_row.get("year", 0)),
                _period_label(e_row, is_en),
                _safe_float(e_row.get("capex_excl_idc_outflow")),
                _safe_float(e_row.get("nopat")),
                _safe_float(e_row.get("depreciation_addback")),
                _safe_float(e_row.get("working_capital_outflow")),
                _safe_float(e_row.get("fcff")),
                _safe_float(e_row.get("cumulative_fcff")),
                _safe_float(e_row.get("grant_cash_received")),
                _safe_float(e_row.get("grant_tax_outflow")),
                _safe_float(e_row.get("fcff_net_of_grant")),
                _safe_float(e_row.get("cumulative_fcff_net_of_grant")),
            ],
            num_formats=num_fmt,
        )
        row_i += 1

    row_i += 1
    ws.cell(row=row_i, column=1, value="Project Return Summary" if is_en else "Ringkasan Return Proyek").font = _SECTION_FONT
    row_i += 1
    _style_table_header(ws, row_i, ["Metric" if is_en else "Metrik", "Value" if is_en else "Nilai", "Unit" if is_en else "Satuan"])
    row_i += 1
    for label, val, unit, fmt in [
        ("Project IRR (Gross CAPEX)", pf_sum.get("project_irr"), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Project NPV @ WACC (Gross CAPEX)", _safe_float(pf_sum.get("project_npv_at_wacc")), curr, "#,##0"),
        ("Project Payback (Gross CAPEX)", pf_sum.get("project_payback_years"), "tahun" if not is_en else "years", "#,##0.00"),
        ("Project IRR (Net-of-Grant)", pf_sum.get("project_irr_net_of_grant"), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Project NPV @ WACC (Net-of-Grant)", _safe_float(pf_sum.get("project_npv_at_wacc_net_of_grant")), curr, "#,##0"),
        ("Project Payback (Net-of-Grant)", pf_sum.get("project_payback_years_net_of_grant"), "tahun" if not is_en else "years", "#,##0.00"),
        ("IRR Uplift from Grant", pf_sum.get("project_irr_uplift_from_grant"), "fraksi" if not is_en else "fraction", "0.00%"),
        ("WACC Nominal", _safe_float(pf_sum.get("wacc_nominal")), "fraksi" if not is_en else "fraction", "0.00%"),
        ("WACC Real", _safe_float(pf_sum.get("wacc_real")), "fraksi" if not is_en else "fraction", "0.00%"),
    ]:
        _write_row(ws, row_i, [label, val if val is not None else "-", unit], num_formats={2: fmt})
        row_i += 1
    ws.freeze_panes = "C4"
    _autofit_columns(ws)


def _append_pf_equity_cf_sheet(
    wb: Workbook,
    *,
    pf_sum: dict[str, Any],
    eq_rows: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Equity_CF")
    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        f"Equity CAPEX & IDC ({curr})",
        f"Working Capital ({curr})" if is_en else f"Modal Kerja ({curr})",
        f"Net Income EAT ({curr})" if is_en else f"Laba Bersih EAT ({curr})",
        f"Depreciation Add-back ({curr})" if is_en else f"Add-back Penyusutan ({curr})",
        f"Senior Principal ({curr})" if is_en else f"Pokok Utang Senior ({curr})",
        f"Grant Cash Received ({curr})" if is_en else f"Kas Hibah Diterima ({curr})",
        f"Bridge Principal ({curr})" if is_en else f"Pokok Bridge ({curr})",
        f"Grant Non-Cash Deduction ({curr})" if is_en else f"Koreksi Non-Kas Hibah ({curr})",
        f"FCFE ({curr})",
        f"Cumulative FCFE ({curr})" if is_en else f"FCFE Kumulatif ({curr})",
    ]
    _style_banner(
        ws,
        1,
        f"Levered Equity Cash Flow (FCFE) ({curr})" if is_en else f"Arus Kas Ekuitas Levered (FCFE) ({curr})",
        len(headers),
    )
    _style_table_header(ws, 3, headers)
    num_fmt = {1: "0", **{c: "#,##0" for c in range(3, 13)}}
    row_i = 4
    for e_row in eq_rows:
        _write_row(
            ws,
            row_i,
            [
                int(e_row.get("year", 0)),
                _period_label(e_row, is_en),
                _safe_float(e_row.get("equity_capex_and_idc")),
                _safe_float(e_row.get("working_capital_outflow")),
                _safe_float(e_row.get("net_income_eat")),
                _safe_float(e_row.get("depreciation_addback")),
                _safe_float(e_row.get("principal_repayment")),
                _safe_float(e_row.get("grant_cash_received")),
                _safe_float(e_row.get("bridge_principal_repayment")),
                _safe_float(e_row.get("grant_income_non_cash_deduction")),
                _safe_float(e_row.get("fcfe")),
                _safe_float(e_row.get("cumulative_fcfe")),
            ],
            num_formats=num_fmt,
        )
        row_i += 1

    row_i += 1
    ws.cell(row=row_i, column=1, value="Equity Return Summary" if is_en else "Ringkasan Return Ekuitas").font = _SECTION_FONT
    row_i += 1
    _style_table_header(ws, row_i, ["Metric" if is_en else "Metrik", "Value" if is_en else "Nilai", "Unit" if is_en else "Satuan"])
    row_i += 1
    for label, val, unit, fmt in [
        ("Equity IRR", pf_sum.get("equity_irr"), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Equity NPV @ CoE", _safe_float(pf_sum.get("equity_npv_at_coe")), curr, "#,##0"),
        ("Equity Payback", pf_sum.get("equity_payback_years"), "tahun" if not is_en else "years", "#,##0.00"),
        ("Average ROE (Operation)" if is_en else "Rata-rata ROE (Operasi)", _safe_float(pf_sum.get("average_roe_operation_years")), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Cost of Equity Nominal", _safe_float(pf_sum.get("cost_of_equity_nominal")), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Cost of Equity Real", _safe_float(pf_sum.get("cost_of_equity_real")), "fraksi" if not is_en else "fraction", "0.00%"),
        ("Total Equity Commitment" if is_en else "Total Komitmen Ekuitas", _safe_float(pf_sum.get("total_equity_commitment")), curr, "#,##0"),
    ]:
        _write_row(ws, row_i, [label, val if val is not None else "-", unit], num_formats={2: fmt})
        row_i += 1
    ws.freeze_panes = "C4"
    _autofit_columns(ws)


def _append_pf_lcoe_sheet(
    wb: Workbook,
    *,
    pf_sum: dict[str, Any],
    income_rows: list[dict[str, Any]],
    eq_rows: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("LCOE_PF")
    wacc_nom = _safe_float(pf_sum.get("wacc_nominal"))
    headers = [
        "Year" if is_en else "Tahun",
        "Period" if is_en else "Periode",
        "Discount Factor",
        f"CAPEX Excl IDC ({curr})",
        f"Total OPEX ({curr})",
        f"Working Capital ({curr})" if is_en else f"Modal Kerja ({curr})",
        f"Total Cost ({curr})" if is_en else f"Total Biaya ({curr})",
        "Net Gen (kWh)" if is_en else "Energi Neto (kWh)",
        "Net Gen (MWh)" if is_en else "Energi Neto (MWh)",
        f"PV Cost ({curr})" if is_en else f"PV Biaya ({curr})",
        "PV Energy (kWh)" if is_en else "PV Energi (kWh)",
    ]
    _style_banner(
        ws,
        1,
        f"Project Finance LCOE Breakdown ({curr}/kWh)" if is_en else f"Perhitungan LCOE Project Finance ({curr}/kWh)",
        len(headers),
    )
    _write_row(ws, 2, ["WACC Nominal", wacc_nom, "1 / (1 + WACC)^(year - 1)"], num_formats={2: "0.00%"})
    _style_table_header(ws, 4, headers)
    num_fmt = {
        1: "0",
        3: "0.000000",
        4: "#,##0",
        5: "#,##0",
        6: "#,##0",
        7: "#,##0",
        8: "#,##0.0",
        9: "#,##0.0",
        10: "#,##0",
        11: "#,##0.0",
    }

    total_pv_cost = 0.0
    total_pv_energy = 0.0
    row_i = 5
    n_rows = max(len(income_rows), len(eq_rows))
    for idx in range(n_rows):
        inc = income_rows[idx] if idx < len(income_rows) else {}
        eq = eq_rows[idx] if idx < len(eq_rows) else {}
        yr = int(inc.get("year") or eq.get("year") or (idx + 1))
        disc = 1.0 / ((1.0 + wacc_nom) ** max(yr - 1, 0))
        capex_out = _safe_float(eq.get("capex_excl_idc_outflow"))
        opex = _safe_float(inc.get("total_opex"))
        wc = _safe_float(eq.get("working_capital_outflow"))
        total_cost = capex_out + opex + wc
        net_kwh = _safe_float(inc.get("net_generation_kwh"))
        pv_cost = total_cost * disc
        pv_energy = net_kwh * disc
        total_pv_cost += pv_cost
        total_pv_energy += pv_energy
        _write_row(
            ws,
            row_i,
            [
                yr,
                _period_label(inc or eq, is_en),
                disc,
                capex_out,
                opex,
                wc,
                total_cost,
                net_kwh,
                net_kwh / 1000.0,
                pv_cost,
                pv_energy,
            ],
            num_formats=num_fmt,
        )
        row_i += 1

    _write_row(
        ws,
        row_i,
        ["Total", "", "", "", "", "", "", "", "", total_pv_cost, total_pv_energy],
        num_formats=num_fmt,
        is_total=True,
    )
    row_i += 2
    lcoe_kwh = _safe_float(pf_sum.get("lcoe_project_finance"))
    _style_table_header(ws, row_i, ["Metric" if is_en else "Metrik", "Value" if is_en else "Nilai", "Unit" if is_en else "Satuan"])
    row_i += 1
    _write_row(ws, row_i, ["LCOE Project Finance (kWh)", lcoe_kwh, f"{curr}/kWh"], num_formats={2: "#,##0.00"})
    row_i += 1
    _write_row(ws, row_i, ["LCOE Project Finance (MWh)", lcoe_kwh * 1000.0, f"{curr}/MWh"], num_formats={2: "#,##0.00"})
    ws.freeze_panes = "C5"
    _autofit_columns(ws)


def _append_pf_sensitivity_sheet(
    wb: Workbook,
    *,
    drv_sens: list[dict[str, Any]],
    sub_sens: list[dict[str, Any]],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Sensitivitas_PF")
    drv_headers = [
        "Variable" if is_en else "Variabel",
        "Shift" if is_en else "Pergeseran",
        "Input Value" if is_en else "Nilai Input",
        "Project IRR",
        f"Project NPV ({curr})",
        "Project IRR (Net-of-Grant)",
        f"Project NPV Net-of-Grant ({curr})",
        "Equity IRR",
        f"Equity NPV ({curr})",
        "Min DSCR",
        "Avg DSCR",
        f"LCOE PF ({curr}/kWh)",
    ]
    _style_banner(
        ws,
        1,
        "Project Finance Sensitivity Analysis" if is_en else "Analisis Sensitivitas Project Finance",
        max(len(drv_headers), 13),
    )
    row_i = 3
    ws.cell(row=row_i, column=1, value="1-Way Driver Sensitivity" if is_en else "Sensitivitas Driver 1-Arah").font = _SECTION_FONT
    row_i += 1
    _style_table_header(ws, row_i, drv_headers)
    row_i += 1
    drv_fmt = {2: "0.0%", 3: "#,##0.00", 4: "0.00%", 5: "#,##0", 6: "0.00%", 7: "#,##0", 8: "0.00%", 9: "#,##0", 10: "#,##0.00", 11: "#,##0.00", 12: "#,##0.00"}
    if drv_sens:
        for d in drv_sens:
            _write_row(
                ws,
                row_i,
                [
                    str(d.get("variable", "")),
                    _safe_float(d.get("shift")),
                    _safe_float(d.get("input_value")),
                    d.get("project_irr"),
                    _safe_float(d.get("project_npv_at_wacc")),
                    d.get("project_irr_net_of_grant"),
                    _safe_float(d.get("project_npv_at_wacc_net_of_grant")),
                    d.get("equity_irr"),
                    _safe_float(d.get("equity_npv_at_coe")),
                    d.get("min_dscr"),
                    d.get("avg_dscr"),
                    _safe_float(d.get("lcoe_project_finance")),
                ],
                num_formats=drv_fmt,
            )
            row_i += 1
    else:
        _write_row(
            ws,
            row_i,
            [
                "Driver sensitivity data not available in this saved result."
                if is_en
                else "Data sensitivitas driver belum tersedia pada hasil simulasi tersimpan ini."
            ],
        )
        row_i += 1

    row_i += 1
    ws.cell(row=row_i, column=1, value="Grant / Subsidy Structure Sensitivity (5 Scenarios)" if is_en else "Sensitivitas Struktur Hibah / Subsidi (5 Skenario)").font = _SECTION_FONT
    row_i += 1
    sub_headers = [
        "Scenario" if is_en else "Skenario",
        "Subsidy Ratio" if is_en else "Rasio Hibah",
        "Debt Ratio" if is_en else "Rasio Utang",
        "Equity Ratio" if is_en else "Rasio Ekuitas",
        "Project IRR",
        f"Project NPV ({curr})",
        "Project IRR (Net-of-Grant)",
        f"Project NPV Net-of-Grant ({curr})",
        "Equity IRR",
        f"Equity NPV ({curr})",
        "Min DSCR",
        "Avg DSCR",
        "Equity Payback (yr)" if is_en else "Payback Ekuitas (thn)",
    ]
    _style_table_header(ws, row_i, sub_headers)
    row_i += 1
    sub_fmt = {2: "0.0%", 3: "0.0%", 4: "0.0%", 5: "0.00%", 6: "#,##0", 7: "0.00%", 8: "#,##0", 9: "0.00%", 10: "#,##0", 11: "#,##0.00", 12: "#,##0.00", 13: "#,##0.00"}
    for s in sub_sens:
        _write_row(
            ws,
            row_i,
            [
                str(s.get("label", "")),
                _safe_float(s.get("subsidy_ratio")),
                _safe_float(s.get("debt_ratio")),
                _safe_float(s.get("equity_ratio")),
                s.get("project_irr"),
                _safe_float(s.get("project_npv_at_wacc")),
                s.get("project_irr_net_of_grant"),
                _safe_float(s.get("project_npv_at_wacc_net_of_grant")),
                s.get("equity_irr"),
                _safe_float(s.get("equity_npv_at_coe")),
                s.get("min_dscr"),
                s.get("avg_dscr"),
                s.get("equity_payback_years"),
            ],
            num_formats=sub_fmt,
        )
        row_i += 1
    ws.freeze_panes = "B3"
    _autofit_columns(ws)


def _append_pf_assumptions_sheet(
    wb: Workbook,
    *,
    project_config: dict[str, Any],
    curr: str,
    is_en: bool,
) -> None:
    ws = wb.create_sheet("Asumsi_Keuangan")
    headers = [
        "Parameter",
        "Value" if is_en else "Nilai",
        "Unit" if is_en else "Satuan",
        "Value Source" if is_en else "Sumber Nilai",
    ]
    _style_banner(
        ws,
        1,
        "Project Finance & Technical Assumptions" if is_en else "Asumsi Keuangan & Teknis Project Finance",
        len(headers),
    )
    _style_table_header(ws, 3, headers)

    fin_cfg = project_config.get("finance") or {}
    bio_cfg = ((project_config.get("components") or {}).get("biomass")) or {}
    src_user = "User Input" if is_en else "Input Pengguna"
    src_default = "System Default" if is_en else "Default Sistem"

    def _source_of(cfg: dict[str, Any], key: str) -> str:
        return src_user if key in cfg and cfg[key] is not None else src_default

    rows: list[tuple[str, Any, str, str]] = [
        ("finance.finance_mode", fin_cfg.get("finance_mode", "project_finance"), "-", _source_of(fin_cfg, "finance_mode")),
        ("finance.construction_years", fin_cfg.get("construction_years", 0), "tahun" if not is_en else "years", _source_of(fin_cfg, "construction_years")),
        ("finance.operation_years", fin_cfg.get("operation_years", 20), "tahun" if not is_en else "years", _source_of(fin_cfg, "operation_years")),
        ("finance.equity_ratio", fin_cfg.get("equity_ratio", 0.3), "fraksi" if not is_en else "fraction", _source_of(fin_cfg, "equity_ratio")),
        ("finance.debt_interest_rate", fin_cfg.get("debt_interest_rate", 0.08), "fraksi/thn" if not is_en else "fraction/yr", _source_of(fin_cfg, "debt_interest_rate")),
        ("finance.loan_tenor_years", fin_cfg.get("loan_tenor_years", 10), "tahun" if not is_en else "years", _source_of(fin_cfg, "loan_tenor_years")),
        ("finance.cost_of_equity", fin_cfg.get("cost_of_equity", 0.14), "fraksi/thn" if not is_en else "fraction/yr", _source_of(fin_cfg, "cost_of_equity")),
        ("finance.vat_rate", fin_cfg.get("vat_rate", 0.11), "fraksi" if not is_en else "fraction", _source_of(fin_cfg, "vat_rate")),
        ("finance.corporate_tax_rate", fin_cfg.get("corporate_tax_rate", 0.22), "fraksi" if not is_en else "fraction", _source_of(fin_cfg, "corporate_tax_rate")),
        ("finance.jcm_grant_ratio", fin_cfg.get("jcm_grant_ratio", 0.0), "fraksi" if not is_en else "fraction", _source_of(fin_cfg, "jcm_grant_ratio")),
        ("finance.electricity_tariff_per_kwh", fin_cfg.get("electricity_tariff_per_kwh", 0.0), f"{curr}/kWh", _source_of(fin_cfg, "electricity_tariff_per_kwh")),
    ]

    grant_cfg = fin_cfg.get("grant")
    if isinstance(grant_cfg, dict):
        for g_key, g_unit in [
            ("program", "-"),
            ("program_label", "-"),
            ("target_ratio", "fraksi" if not is_en else "fraction"),
            ("eligible_share", "fraksi" if not is_en else "fraction"),
            ("max_rate", "fraksi" if not is_en else "fraction"),
            ("cap_amount", curr),
            ("timing", "-"),
            ("reimbursement_years_after_cod", "tahun" if not is_en else "years"),
            ("advance_fraction", "fraksi" if not is_en else "fraction"),
            ("bridge_loan_interest_rate", "fraksi/thn" if not is_en else "fraction/yr"),
            ("accounting_mode", "-"),
        ]:
            rows.append((f"finance.grant.{g_key}", grant_cfg.get(g_key, "-"), g_unit, _source_of(grant_cfg, g_key)))

    if bio_cfg:
        for b_key, b_unit in [
            ("rated_capacity_kw", "kW"),
            ("auxiliary_consumption_fraction", "fraksi" if not is_en else "fraction"),
            ("plant_heat_rate_kj_per_kwh", "kJ/kWh"),
            ("lhv_mj_per_kg", "MJ/kg"),
            ("overhaul_schedule_mode", "-"),
            ("overhaul_interval_operating_hours", "jam" if not is_en else "hrs"),
            ("overhaul_interval_years", "tahun" if not is_en else "years"),
            ("overhaul_first_year", "tahun" if not is_en else "year"),
            ("overhaul_start_day", "hari" if not is_en else "day"),
            ("overhaul_downtime_days", "hari" if not is_en else "days"),
            ("overhaul_cost", curr),
            ("scheduled_outage_windows", "-"),
            ("unplanned_outage_rate", "fraksi" if not is_en else "fraction"),
            ("mean_time_to_repair_hours", "jam" if not is_en else "hrs"),
        ]:
            rows.append((f"components.biomass.{b_key}", bio_cfg.get(b_key, "-"), b_unit, _source_of(bio_cfg, b_key)))

    row_i = 4
    for param, val, unit, src in rows:
        cell_val = str(val) if isinstance(val, (list, dict)) else (val if val is not None else "-")
        _write_row(ws, row_i, [param, cell_val, unit, src])
        row_i += 1

    row_i += 1
    disclaimer = (
        "Note: Initial Project Finance outputs are indicative only and do not constitute a final lender-grade feasibility study."
        if is_en
        else "Catatan: Hasil awal Project Finance ini bersifat indikatif dan bukan studi kelayakan final untuk keputusan pendanaan."
    )
    _write_row(ws, row_i, [disclaimer, "", "", ""])
    ws.freeze_panes = "A4"
    _autofit_columns(ws)


def _append_project_finance_audit_sheets(
    wb: Workbook,
    *,
    project_config: dict[str, Any],
    simulation_result: dict[str, Any],
    curr: str,
    is_en: bool,
) -> None:
    fin_block = simulation_result.get("finance") if isinstance(simulation_result.get("finance"), dict) else {}
    pf_sum = fin_block.get("project_finance_summary") or simulation_result.get("project_finance_summary")
    if not isinstance(pf_sum, dict):
        return

    income_rows = fin_block.get("income_statement_schedule") or simulation_result.get("income_statement_schedule") or []
    debt_rows = fin_block.get("debt_schedule") or simulation_result.get("debt_schedule") or []
    eq_rows = fin_block.get("equity_cashflow_schedule") or simulation_result.get("equity_cashflow_schedule") or []
    sub_sens = fin_block.get("subsidy_sensitivity") or simulation_result.get("subsidy_sensitivity") or []
    drv_sens = fin_block.get("driver_sensitivity") or simulation_result.get("driver_sensitivity") or []

    _append_pf_operations_sheet(
        wb,
        project_config=project_config,
        simulation_result=simulation_result,
        pf_sum=pf_sum,
        income_rows=income_rows,
        is_en=is_en,
    )
    _append_pf_income_statement_sheet(wb, income_rows=income_rows, curr=curr, is_en=is_en)
    _append_pf_debt_schedule_sheet(wb, pf_sum=pf_sum, debt_rows=debt_rows, curr=curr, is_en=is_en)
    _append_pf_project_cf_sheet(wb, pf_sum=pf_sum, eq_rows=eq_rows, curr=curr, is_en=is_en)
    _append_pf_equity_cf_sheet(wb, pf_sum=pf_sum, eq_rows=eq_rows, curr=curr, is_en=is_en)
    _append_pf_lcoe_sheet(wb, pf_sum=pf_sum, income_rows=income_rows, eq_rows=eq_rows, curr=curr, is_en=is_en)
    _append_pf_sensitivity_sheet(wb, drv_sens=drv_sens, sub_sens=sub_sens, curr=curr, is_en=is_en)
    _append_pf_assumptions_sheet(wb, project_config=project_config, curr=curr, is_en=is_en)
