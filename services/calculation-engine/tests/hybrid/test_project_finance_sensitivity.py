"""Pengujian unit dan API untuk sensitivitas Project Finance (Tarif, Total Fuel, dan Dual-Mode CAPEX)."""

from dataclasses import replace
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

from app.hybrid.finance import run_financial_analysis_from_yearly
from app.hybrid.project_finance import run_project_finance_analysis
from app.hybrid.sensitivity import _apply_finance_shift
from app.main import app
from tests.hybrid.test_project_finance_grant import (
    _build_v14_sei_mangkei_yearly,
    _v14_base_finance_config,
)
from tests.test_hybrid_api import _make_synthetic_weather, _sample_simulate_payload
from tests.test_stage7_api import _core_objects_from_payload

client = TestClient(app)


def test_excel_v14_driver_sensitivity_parity() -> None:
    yearly = _build_v14_sei_mangkei_yearly(25)
    fc = _v14_base_finance_config()
    res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc,
        biomass_capacity_kw=12_000.0,
    )
    assert res.project_finance is not None
    pf = res.project_finance
    assert len(pf.driver_sensitivity) == 15

    by_key = {(d.variable, round(d.shift, 4)): d for d in pf.driver_sensitivity}

    t_m10 = by_key[("electricity_tariff", -0.10)]
    assert t_m10.project_irr == pytest.approx(0.1127764864, rel=1e-5)
    assert t_m10.project_npv_at_wacc == pytest.approx(159_511_967_552.96, rel=1e-5)
    assert t_m10.equity_irr == pytest.approx(0.1660632534, rel=1e-5)
    assert t_m10.equity_npv_at_coe == pytest.approx(39_762_662_854.23, rel=1e-5)

    t_p10 = by_key[("electricity_tariff", 0.10)]
    assert t_p10.project_irr == pytest.approx(0.1636595409, rel=1e-5)
    assert t_p10.equity_irr == pytest.approx(0.2645519043, rel=1e-5)

    f_m10 = by_key[("biomass_fuel_price", -0.10)]
    assert f_m10.project_irr == pytest.approx(0.1475864465, rel=1e-5)
    assert f_m10.equity_irr == pytest.approx(0.2325313973, rel=1e-5)

    f_p10 = by_key[("biomass_fuel_price", 0.10)]
    assert f_p10.project_irr == pytest.approx(0.1301165767, rel=1e-5)
    assert f_p10.equity_irr == pytest.approx(0.1981306357, rel=1e-5)

    c_m10 = by_key[("capex_total", -0.10)]
    assert c_m10.project_irr == pytest.approx(0.1541684413, rel=1e-5)
    assert c_m10.equity_irr == pytest.approx(0.2449580627, rel=1e-5)

    c_p10 = by_key[("capex_total", 0.10)]
    assert c_p10.project_irr == pytest.approx(0.1259823074, rel=1e-5)
    assert c_p10.equity_irr == pytest.approx(0.1908266965, rel=1e-5)

    summary_dict = res.to_summary_dict()
    assert "driver_sensitivity" in summary_dict
    assert len(summary_dict["driver_sensitivity"]) == 15


def test_capex_sensitivity_hold_financing_constant() -> None:
    yearly = _build_v14_sei_mangkei_yearly(25)
    fc = _v14_base_finance_config()

    pf_scale = run_project_finance_analysis(
        yearly=yearly,
        finance_config=fc,
        pv_capex=0.0,
        bess_capex=0.0,
        biomass_capex=fc.biomass_capex or 0.0,
        diesel_capex=0.0,
        pv_base_om=0.0,
        bess_base_om=0.0,
        capex_sensitivity_mode="scale_with_capex",
    )
    pf_hold = run_project_finance_analysis(
        yearly=yearly,
        finance_config=fc,
        pv_capex=0.0,
        bess_capex=0.0,
        biomass_capex=fc.biomass_capex or 0.0,
        diesel_capex=0.0,
        pv_base_om=0.0,
        bess_base_om=0.0,
        capex_sensitivity_mode="hold_financing_constant",
    )

    scale_p10 = next(
        d for d in pf_scale.driver_sensitivity if d.variable == "capex_total" and abs(d.shift - 0.10) < 1e-9
    )
    hold_p10 = next(
        d for d in pf_hold.driver_sensitivity if d.variable == "capex_total" and abs(d.shift - 0.10) < 1e-9
    )

    assert hold_p10.equity_irr is not None and scale_p10.equity_irr is not None
    assert hold_p10.equity_irr < scale_p10.equity_irr
    assert hold_p10.equity_npv_at_coe < scale_p10.equity_npv_at_coe
    # Pada mode hold_financing_constant, debt service & grant tidak ikut naik, sehingga min_dscr tetap di level base
    assert hold_p10.min_dscr == pytest.approx(pf_hold.summary.min_dscr, rel=1e-9)
    assert scale_p10.min_dscr < pf_scale.summary.min_dscr


def test_biomass_fuel_price_shifts_total_fuel_plus_logistics() -> None:
    payload = _sample_simulate_payload()
    payload["simulation"]["project_lifetime_years"] = 5
    payload["finance"]["inverter_replacement_year"] = None
    sim_cfg, _, _, _, fc = _core_objects_from_payload(payload)

    base_yearly = _build_v14_sei_mangkei_yearly(5)
    yearly_with_logistics = tuple(
        replace(row, biomass_logistics_cost=1_000_000_000.0) for row in base_yearly
    )
    _, shifted_yearly = _apply_finance_shift(
        "biomass_fuel_price",
        0.10,
        sim_cfg,
        fc,
        yearly_with_logistics,
    )
    for orig, shifted in zip(yearly_with_logistics, shifted_yearly):
        assert shifted.biomass_fuel_cost == pytest.approx(orig.biomass_fuel_cost * 1.10, rel=1e-9)
        assert shifted.biomass_logistics_cost == pytest.approx(orig.biomass_logistics_cost * 1.10, rel=1e-9)


@patch("app.api.hybrid._weather_provider.get_weather")
def test_api_sensitivity_includes_project_finance_block(mock_get_weather) -> None:
    mock_get_weather.return_value = _make_synthetic_weather()
    base = _sample_simulate_payload()
    base["simulation"]["project_lifetime_years"] = 5
    base["finance"]["inverter_replacement_year"] = None
    base["finance"]["finance_mode"] = "project_finance"
    base["finance"]["construction_years"] = 1
    base["finance"]["operation_years"] = 5
    base["finance"]["equity_ratio"] = 0.30
    base["finance"]["debt_interest_rate"] = 0.08
    base["finance"]["loan_tenor_years"] = 4
    base["finance"]["grace_period_years"] = 1
    base["output_options"] = {"include_hourly": False, "include_daily": False, "include_trace_reasons": False}

    req = {
        "contract_version": "0.7",
        "base_request": base,
        "variables": ["capex_total", "electricity_tariff"],
        "shifts": [-0.10, 0.10],
        "capex_sensitivity_mode": "hold_financing_constant",
    }
    res = client.post("/v1/hybrid/sensitivity", json=req)
    assert res.status_code == 200
    data = res.json()
    assert "base" in data
    assert "variables" in data
    assert "matrix_result" in data
    assert "project_finance_sensitivity" in data
    pf_sens = data["project_finance_sensitivity"]
    assert pf_sens["capex_sensitivity_mode"] == "hold_financing_constant"
    assert len(pf_sens["driver_sensitivity"]) > 0
    assert len(pf_sens["subsidy_sensitivity"]) > 0
