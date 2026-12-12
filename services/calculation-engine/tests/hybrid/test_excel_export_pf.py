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
