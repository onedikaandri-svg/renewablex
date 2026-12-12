"""Pengujian ekspor Excel (.xlsx) untuk 8 sheet audit Project Finance dan Operasi."""

from __future__ import annotations

import copy
from io import BytesIO
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.hybrid.excel_export import build_hybrid_excel_bytes
from app.main import app
from tests.test_hybrid_api import _make_synthetic_weather, _sample_simulate_payload

client = TestClient(app)

PF_AUDIT_SHEETS = [
    "Operations",
    "Income_Statement",
    "Debt_Schedule",
    "Project_CF",
    "Equity_CF",
    "LCOE_PF",
    "Sensitivitas_PF",
    "Asumsi_Keuangan",
]


def _run_pf_simulation() -> tuple[dict, dict]:
    payload = _sample_simulate_payload()
    payload["contract_version"] = "0.8"
    payload["simulation"]["project_lifetime_years"] = 5
    payload["finance"]["inverter_replacement_year"] = None
    payload["finance"].update(
        {
            "finance_mode": "project_finance",
            "construction_years": 2,
            "operation_years": 5,
            "year_1_ramp_up_fraction": 0.9,
            "land_and_site_capex": 500_000_000.0,
            "development_and_consultancy_capex": 250_000_000.0,
            "contingency_fraction_of_epc": 0.05,
            "vat_rate": 0.11,
            "capex_vat_creditable_fraction": 1.0,
            "working_capital_months_of_yr1_opex": 1.0,
            "jcm_grant_ratio": 0.2,
            "equity_ratio": 0.3,
            "debt_interest_rate": 0.07,
            "loan_tenor_years": 4,
            "cost_of_equity": 0.14,
            "tax_model": "after_tax",
            "tax_exempt_years": 1,
            "reduced_tax_years": 2,
            "reduced_tax_rate": 0.10,
            "corporate_tax_rate": 0.22,
        }
    )
    with patch("app.api.hybrid._weather_provider.get_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=payload)
    assert res.status_code == 200
    return payload, res.json()


def _collect_all_cell_values(wb) -> list[tuple[str, int, int, object]]:
    items: list[tuple[str, int, int, object]] = []
    for name in wb.sheetnames:
        ws = wb[name]
        for r in range(1, ws.max_row + 1):
            for c in range(1, ws.max_column + 1):
                val = ws.cell(row=r, column=c).value
                if val is not None:
                    items.append((name, r, c, val))
    return items


def test_excel_export_includes_8_pf_audit_sheets() -> None:
    payload, sim_data = _run_pf_simulation()
    pf_sum = sim_data["project_finance_summary"]
    assert pf_sum is not None

    xlsx_bytes = build_hybrid_excel_bytes(
        project_config=payload,
        simulation_result=sim_data,
        language="id",
    )
    wb = load_workbook(BytesIO(xlsx_bytes), data_only=False)

    for sheet_name in PF_AUDIT_SHEETS:
        assert sheet_name in wb.sheetnames, f"Sheet {sheet_name} tidak ditemukan"

    all_cells = _collect_all_cell_values(wb)
    for sheet_name, r, c, val in all_cells:
        if isinstance(val, str):
            assert not val.startswith("="), f"Rumus hidup ditemukan di {sheet_name}!R{r}C{c}: {val}"
            assert "\u2014" not in val, f"Em dash ditemukan di {sheet_name}!R{r}C{c}"
            assert "\u2013" not in val, f"En dash ditemukan di {sheet_name}!R{r}C{c}"
            assert "bankable" not in val.lower(), f"Kata terlarang ditemukan di {sheet_name}!R{r}C{c}: {val}"

    # Verifikasi nilai ringkasan cocok dengan simulation_result
    def _sheet_numbers(sheet_name: str) -> list[float]:
        ws = wb[sheet_name]
        nums: list[float] = []
        for r in range(1, ws.max_row + 1):
            for c in range(1, ws.max_column + 1):
                v = ws.cell(row=r, column=c).value
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    nums.append(float(v))
        return nums

    proj_cf_nums = _sheet_numbers("Project_CF")
    assert any(abs(v - pf_sum["project_npv_at_wacc"]) < 1.0 for v in proj_cf_nums)

    eq_cf_nums = _sheet_numbers("Equity_CF")
    assert any(abs(v - pf_sum["equity_npv_at_coe"]) < 1.0 for v in eq_cf_nums)

    lcoe_nums = _sheet_numbers("LCOE_PF")
    assert any(abs(v - pf_sum["lcoe_project_finance"]) < 1e-2 for v in lcoe_nums)

    if pf_sum.get("min_dscr") is not None:
        debt_nums = _sheet_numbers("Debt_Schedule")
        assert any(abs(v - pf_sum["min_dscr"]) < 1e-4 for v in debt_nums)

    # Pastikan driver_sensitivity dikirim oleh /v1/hybrid/simulate dan dirender di Sensitivitas_PF
    drv_sens = sim_data.get("driver_sensitivity")
    assert isinstance(drv_sens, list) and len(drv_sens) > 0
    sens_ws = wb["Sensitivitas_PF"]
    sens_texts = [
        str(sens_ws.cell(row=r, column=c).value)
        for r in range(1, sens_ws.max_row + 1)
        for c in range(1, sens_ws.max_column + 1)
        if sens_ws.cell(row=r, column=c).value is not None
    ]
    assert not any("belum tersedia" in t.lower() or "not available" in t.lower() for t in sens_texts)
    assert any(str(drv_sens[0]["variable"]) in t for t in sens_texts)


def test_excel_export_pf_operations_aux_and_assumptions_grant_biomass() -> None:
    payload = _sample_simulate_payload()
    payload["contract_version"] = "0.8"
    payload["simulation"]["project_lifetime_years"] = 5
    payload["components"]["biomass"].update(
        {
            "enabled": True,
            "rated_capacity_kw": 500.0,
            "auxiliary_consumption_fraction": 0.08,
            "overhaul_schedule_mode": "fixed_years",
            "overhaul_interval_years": 3,
        }
    )
    payload["finance"]["inverter_replacement_year"] = None
    payload["finance"].update(
        {
            "finance_mode": "project_finance",
            "construction_years": 1,
            "operation_years": 5,
            "equity_ratio": 0.3,
            "debt_interest_rate": 0.07,
            "loan_tenor_years": 4,
            "cost_of_equity": 0.14,
            "grant": {
                "program": "jcm",
                "target_ratio": 0.25,
                "eligible_share": 1.0,
                "max_rate": 0.5,
                "cap_amount": 0.0,
                "timing": "reimbursement",
                "reimbursement_years_after_cod": 1,
                "advance_fraction": 0.2,
                "bridge_loan_interest_rate": 0.06,
                "accounting_mode": "deferred_income",
            },
        }
    )
    with patch("app.api.hybrid._weather_provider.get_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=payload)
    assert res.status_code == 200
    sim_data = res.json()

    xlsx_bytes = build_hybrid_excel_bytes(
        project_config=payload,
        simulation_result=sim_data,
        language="id",
    )
    wb = load_workbook(BytesIO(xlsx_bytes), data_only=False)

    # Operations: bio_net_kw < bio_gross_kw saat auxiliary_consumption_fraction > 0
    ops_ws = wb["Operations"]
    # Baris 4 adalah Konstruksi (0), Baris 5 adalah Operasi Thn 1
    gross_kw = float(ops_ws.cell(row=5, column=3).value)
    aux_frac = float(ops_ws.cell(row=5, column=5).value)
    net_kw = float(ops_ws.cell(row=5, column=7).value)
    assert gross_kw == 500.0
    assert abs(aux_frac - 0.08) < 1e-6
    assert net_kw < gross_kw
    assert abs(net_kw - 460.0) < 1e-4

    # Asumsi_Keuangan: grant & biomass menggunakan key model aktual dan bukan "-"
    assump_ws = wb["Asumsi_Keuangan"]
    param_map = {
        str(assump_ws.cell(row=r, column=1).value): (
            assump_ws.cell(row=r, column=2).value,
            assump_ws.cell(row=r, column=4).value,
        )
        for r in range(4, assump_ws.max_row + 1)
        if assump_ws.cell(row=r, column=1).value is not None
    }
    assert param_map["finance.grant.target_ratio"][0] == 0.25
    assert param_map["finance.grant.timing"][0] == "reimbursement"
    assert param_map["finance.grant.bridge_loan_interest_rate"][0] == 0.06
    assert param_map["finance.grant.accounting_mode"][0] == "deferred_income"
    assert param_map["components.biomass.auxiliary_consumption_fraction"][0] == 0.08
    assert param_map["components.biomass.overhaul_schedule_mode"][0] == "fixed_years"

    # Baris disclaimer tidak boleh mengisi Sumber Nilai dengan "Default Sistem"
    last_row = assump_ws.max_row
    assert "indikatif" in str(assump_ws.cell(row=last_row, column=1).value).lower()
    assert assump_ws.cell(row=last_row, column=4).value in (None, "")


def test_excel_export_pf_handles_legacy_simulation_result_safely() -> None:
    payload, sim_data = _run_pf_simulation()
    legacy_data = copy.deepcopy(sim_data)
    legacy_data.pop("driver_sensitivity", None)
    if isinstance(legacy_data.get("finance"), dict):
        legacy_data["finance"].pop("driver_sensitivity", None)

    legacy_fields = (
        "scheduled_outage_hours",
        "overhaul_downtime_hours",
        "unplanned_outage_hours",
        "biomass_operating_hours",
        "biomass_gross_generation_kwh",
        "effective_heat_rate_kj_per_kwh",
        "effective_lhv_mj_per_kg",
    )
    for y_row in legacy_data.get("lifetime_summary", {}).get("yearly", []):
        for field_name in legacy_fields:
            y_row.pop(field_name, None)

    xlsx_bytes = build_hybrid_excel_bytes(
        project_config=payload,
        simulation_result=legacy_data,
        language="en",
    )
    wb = load_workbook(BytesIO(xlsx_bytes), data_only=False)
    for sheet_name in PF_AUDIT_SHEETS:
        assert sheet_name in wb.sheetnames


def test_excel_export_simple_mode_unchanged() -> None:
    payload = _sample_simulate_payload()
    payload["finance"]["finance_mode"] = "simple"
    with patch("app.api.hybrid._weather_provider.get_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=payload)
    assert res.status_code == 200
    sim_data = res.json()
    assert sim_data.get("project_finance_summary") is None

    xlsx_bytes = build_hybrid_excel_bytes(
        project_config=payload,
        simulation_result=sim_data,
        language="id",
    )
    wb = load_workbook(BytesIO(xlsx_bytes), data_only=False)
    assert wb.sheetnames == [
        "Ringkasan",
        "Energi_Bulanan",
        "Arus_Kas_Tahunan",
        "Asumsi_Konfigurasi",
    ]
    for sheet_name in PF_AUDIT_SHEETS:
        assert sheet_name not in wb.sheetnames
