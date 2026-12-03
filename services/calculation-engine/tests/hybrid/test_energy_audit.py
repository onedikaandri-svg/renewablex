"""Unit dan integration test untuk fitur Neraca & Audit Energi (In/Out, Momen Kritis, Inspektor 8760, & Export Audit Pack)."""

import csv
from io import BytesIO, StringIO
from typing import Any

from fastapi.testclient import TestClient
import numpy as np
from openpyxl import load_workbook
import pytest

from app.hybrid.time_grid import TimeConfig
from app.main import app


def _make_api_payload(
    *,
    project_name: str = "Audit Energi Skala Kecil",
    pv_kwp: float = 300.0,
    bess_kwh: float | None = 500.0,
    bess_kw: float | None = 250.0,
    biomass_kw: float | None = None,
    diesel_kw: float | None = None,
    base_load_kw: float = 100.0,
    peak_load_kw: float = 180.0,
    allow_grid_import: bool = True,
    allow_grid_export: bool = False,
    export_policy: str = "zero_export",
    zero_export_min_import_pct: float = 3.0,
    enable_multi_year_degradation: bool = False,
    dispatch_strategy: str = "self_consumption",
) -> dict[str, Any]:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    ghi = [800.0 if 7 <= int(h) <= 16 else 0.0 for h in hod]

    components: dict[str, Any] = {
        "pv": {
            "enabled": True,
            "model": "pvwatts_v1",
            "capacity_kwp": pv_kwp,
            "inverter_ac_kw": pv_kwp,
        }
    }
    if bess_kwh is not None and bess_kw is not None:
        components["bess"] = {
            "enabled": True,
            "nominal_capacity_kwh": bess_kwh,
            "max_charge_kw": bess_kw,
            "max_discharge_kw": bess_kw,
            "soc_min_fraction": 0.20,
            "soc_max_fraction": 0.95,
            "initial_soc_fraction": 0.50,
        }
    if biomass_kw is not None:
        components["biomass"] = {
            "enabled": True,
            "plant_sample": "sample_gasifier_250kw",
            "rated_capacity_kw": biomass_kw,
            "ramp_up_kw_per_hour": biomass_kw * 0.5,
            "ramp_down_kw_per_hour": biomass_kw * 0.5,
            "fuel_preset": "efb",
            "supply_period": "unlimited",
        }
    if diesel_kw is not None:
        components["diesel"] = {
            "enabled": True,
            "rated_capacity_kw": diesel_kw,
            "min_load_fraction": 0.25,
        }

    return {
        "contract_version": "0.8",
        "project": {
            "project_name": project_name,
            "latitude": -6.2,
            "longitude": 106.8,
            "timezone": "Asia/Jakarta",
            "currency_code": "IDR",
        },
        "simulation": {
            "step_minutes": 60,
            "weather_source": "custom_json",
            "weather_data": {
                "hourly": {
                    "ghi_w_m2": ghi,
                    "dni_w_m2": ghi,
                    "dhi_w_m2": [0.0] * n,
                    "temp_air_c": [29.0] * n,
                    "wind_speed_m_s": [2.0] * n,
                }
            },
            "dispatch_strategy": dispatch_strategy,
            "dispatch_params": {
                "allow_grid_import": allow_grid_import,
                "allow_grid_export": allow_grid_export,
                "export_policy": export_policy,
                "zero_export_min_import_pct": zero_export_min_import_pct,
                "wbp_start_hour": 18,
                "wbp_end_hour": 22,
            },
            "project_lifetime_years": 25,
            "multi_year_mode": "scaled_year_1",
        },
        "load_profile": {
            "mode": "synthetic",
            "base_load_kw": base_load_kw,
            "peak_load_kw": peak_load_kw,
            "seed": 42,
            "noise_fraction": 0.05,
        },
        "components": components,
        "finance": {
            "electricity_tariff_per_kwh": 1445.0,
            "grid_import_tariff_per_kwh": 1445.0,
            "tariff_mode": "pln_tou",
            "lwbp_tariff_idr_per_kwh": 1100.0,
            "wbp_multiplier_k": 1.4,
            "wbp_start_hour": 18,
            "wbp_end_hour": 22,
            "enable_multi_year_degradation": enable_multi_year_degradation,
            "pv_degradation_pct_per_year": 0.5 if enable_multi_year_degradation else 0.0,
            "bess_degradation_pct_per_year": 2.0 if enable_multi_year_degradation else 0.0,
            "grid_emission_region": "sumatera",
        },
        "output_options": {
            "include_hourly": False,
            "include_daily": False,
            "include_trace_reasons": False,
        },
    }


def test_small_scale_300kw_zero_export_energy_audit_closure_and_matrix() -> None:
    client = TestClient(app)
    payload = _make_api_payload(
        project_name="Skala Kecil 300kW Zero Export",
        pv_kwp=300.0,
        bess_kwh=500.0,
        bess_kw=250.0,
        base_load_kw=80.0,
        peak_load_kw=140.0,
        allow_grid_import=True,
        allow_grid_export=False,
        export_policy="zero_export",
        zero_export_min_import_pct=3.0,
        enable_multi_year_degradation=True,
    )

    resp = client.post("/v1/hybrid/simulate", json=payload)
    assert resp.status_code == 200, resp.text
    data = resp.json()

    audit = data.get("energy_audit")
    assert isinstance(audit, dict)

    # 1. Integrity check
    integrity = audit["integrity"]
    assert integrity["closure_status"] == "pass"
    assert integrity["max_hourly_error_kw"] < 0.01
    assert abs(integrity["annual_balance_error_kwh"]) < 1.0
    assert integrity["zero_export_policy"] is True
    assert integrity["zero_export_verified"] is True
    assert integrity["grid_export_kwh"] == pytest.approx(0.0, abs=1e-6)
    assert len(integrity["config_hash"]) == 12
    assert integrity["unmet_load_kwh"] == pytest.approx(0.0, abs=1e-6)
    assert integrity["unmet_hours"] == 0

    # 2. Bus balance consistency
    bb = audit["bus_balance"]
    ins = bb["inputs"]
    outs = bb["outputs"]
    expected_in = (
        ins["pv_ac_kwh"]
        + ins["biomass_kwh"]
        + ins["diesel_kwh"]
        + ins["bess_discharge_kwh"]
        + ins["grid_import_kwh"]
    )
    expected_out = (
        outs["load_served_kwh"]
        + outs["bess_charge_kwh"]
        + outs["grid_export_kwh"]
        + outs["system_losses_kwh"]
    )
    assert ins["total_in_kwh"] == pytest.approx(expected_in, rel=1e-6, abs=0.05)
    assert outs["total_out_kwh"] == pytest.approx(expected_out, rel=1e-6, abs=0.05)
    assert abs(bb["balance_diff_kwh"]) < 1.0

    # 3. Primary audit & anti double-counting
    pa = audit["primary_audit"]
    assert pa["pv_potential_kwh"] == pytest.approx(pa["pv_output_kwh"] + pa["pv_curtailed_kwh"], abs=0.1)
    assert pa["pv_curtailed_kwh"] > 0.0
    assert pa["load_demand_kwh"] == pytest.approx(pa["load_served_kwh"] + pa["unmet_load_kwh"], abs=0.1)
    assert pa["wbp_load_kwh"] + pa["lwbp_load_kwh"] == pytest.approx(pa["load_demand_kwh"], abs=0.5)
    assert 0.0 <= pa["renewable_fraction_pct"] <= 100.0
    assert pa["bess_charge_kwh"] > 0.0

    # 4. Lifetime totals populated when multi-year degradation enabled
    lt = audit.get("lifetime_totals")
    assert isinstance(lt, dict)
    assert lt["total_load_kwh"] > pa["load_demand_kwh"] * 20.0

    # 5. Sankey pre-computed
    sankey = audit["sankey"]
    assert len(sankey["nodes"]) >= 4
    assert len(sankey["links"]) >= 2
    assert all(link["value_kwh"] > 0.0 for link in sankey["links"])

    # 6. Monthly matrix 12 months sum == bus_balance
    mm = audit["monthly_matrix"]
    assert len(mm) == 12
    assert sum(m["pv_ac_kwh"] for m in mm) == pytest.approx(ins["pv_ac_kwh"], abs=0.5)
    assert sum(m["load_served_kwh"] for m in mm) == pytest.approx(outs["load_served_kwh"], abs=0.5)
    assert sum(m["grid_import_kwh"] for m in mm) == pytest.approx(ins["grid_import_kwh"], abs=0.5)

    # 7. Critical moments valid
    cm = audit["critical_moments"]
    assert len(cm) >= 3
    ids = {item["id"] for item in cm}
    assert "peak_load" in ids
    assert "max_curtailment" in ids
    assert "min_soc" in ids
    assert "max_unmet_load" not in ids
    for item in cm:
        assert 0 <= item["hour_index"] < 8760
        assert 1 <= item["day_of_year"] <= 365
        assert 1 <= item["month"] <= 12
        assert item["tariff_period"] in ("WBP", "LWBP")
        assert abs(item["hourly_proof"]["balance_check_kw"]) < 0.01


def test_large_scale_15mw_hybrid_and_unmet_load_critical_moment() -> None:
    client = TestClient(app)
    # Skala 15 MW off-grid dengan defisit beban agar max_unmet_load muncul
    payload = _make_api_payload(
        project_name="Skala Besar 15MW Hybrid",
        pv_kwp=8_000.0,
        bess_kwh=6_000.0,
        bess_kw=3_000.0,
        biomass_kw=2_000.0,
        diesel_kw=2_000.0,
        base_load_kw=12_000.0,
        peak_load_kw=15_000.0,
        allow_grid_import=False,
        allow_grid_export=False,
        export_policy="zero_export",
        zero_export_min_import_pct=0.0,
        dispatch_strategy="wbp_peak_shaving",
    )

    resp = client.post("/v1/hybrid/simulate", json=payload)
    assert resp.status_code == 200, resp.text
    audit = resp.json()["energy_audit"]

    assert audit["integrity"]["closure_status"] == "pass"
    assert audit["integrity"]["max_hourly_error_kw"] < 0.01
    assert audit["integrity"]["unmet_load_kwh"] > 0.0
    assert audit["integrity"]["unmet_hours"] > 0

    pa = audit["primary_audit"]
    assert pa["wbp_load_kwh"] > 0.0
    assert pa["lwbp_load_kwh"] > 0.0
    assert pa["wbp_load_kwh"] + pa["lwbp_load_kwh"] == pytest.approx(pa["load_demand_kwh"], abs=1.0)

    cm_ids = {item["id"] for item in audit["critical_moments"]}
    assert "max_unmet_load" in cm_ids


def test_hourly_inspector_endpoint_filters_and_24h_profile() -> None:
    client = TestClient(app)
    base = _make_api_payload(
        project_name="Inspektor 8760",
        pv_kwp=300.0,
        bess_kwh=200.0,
        bess_kw=100.0,
        diesel_kw=100.0,
        base_load_kw=120.0,
        peak_load_kw=220.0,
        allow_grid_import=False,
        allow_grid_export=False,
        export_policy="zero_export",
    )

    # 1. Default day 1 & filter WBP
    req_wbp = {**base, "day_of_year": 15, "filter_mode": "wbp", "offset": 0, "limit": 100}
    resp = client.post("/v1/hybrid/audit/hourly", json=req_wbp)
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["selected_day_of_year"] == 15
    assert len(body["day_profile_24h"]) == 24
    for row in body["day_profile_24h"]:
        assert abs(row["balance_check_kw"]) < 0.01
        assert isinstance(row["ems_reason"], str) and len(row["ems_reason"]) > 0

    # WBP hours are 18, 19, 20, 21 => 4 hours/day * 365 days = 1460
    assert body["total_matching_hours"] == 4 * 365
    assert len(body["rows"]) == 100
    for row in body["rows"]:
        assert row["tariff_period"] == "WBP"
        hour_part = int(row["timestamp"].split(" ")[1].split(":")[0])
        assert 18 <= hour_part < 22

    # 2. Filter month & curtailment
    req_curt = {**base, "month": 1, "filter_mode": "curtailment", "offset": 0, "limit": 50}
    resp2 = client.post("/v1/hybrid/audit/hourly", json=req_curt)
    assert resp2.status_code == 200, resp2.text
    body2 = resp2.json()
    for row in body2["rows"]:
        assert row["month"] == 1
        assert row["pv_curtailed_kw"] > 0.0


def test_audit_export_xlsx_5_sheets_live_formulas_and_csv_8760() -> None:
    client = TestClient(app)
    payload = _make_api_payload(
        project_name="Audit Pack Export Test",
        pv_kwp=400.0,
        bess_kwh=400.0,
        bess_kw=200.0,
        enable_multi_year_degradation=True,
    )

    # 1. XLSX Export
    resp_xlsx = client.post("/v1/hybrid/audit/export?format=xlsx", json=payload)
    assert resp_xlsx.status_code == 200, resp_xlsx.text
    assert "spreadsheetml.sheet" in resp_xlsx.headers.get("content-type", "")

    wb = load_workbook(BytesIO(resp_xlsx.content), data_only=False)
    assert wb.sheetnames == [
        "Audit_Cover",
        "Neraca_Tahunan",
        "Neraca_Bulanan",
        "Proyeksi_25_Tahun",
        "TimeSeries_8760",
    ]

    # Cek rumus non-array di Audit_Cover
    ws_cover = wb["Audit_Cover"]
    cover_formulas = [
        str(cell.value)
        for row in ws_cover.iter_rows()
        for cell in row
        if isinstance(cell.value, str) and cell.value.startswith("=")
    ]
    assert len(cover_formulas) >= 1
    assert any("MAX(TimeSeries_8760!" in f and "MIN(TimeSeries_8760!" in f for f in cover_formulas)

    # Cek rumus SUM / SUMIF di Neraca_Tahunan
    ws_annual = wb["Neraca_Tahunan"]
    annual_formulas = [
        str(cell.value)
        for row in ws_annual.iter_rows()
        for cell in row
        if isinstance(cell.value, str) and cell.value.startswith("=")
    ]
    assert any("=SUM(TimeSeries_8760!" in f for f in annual_formulas)

    # Cek rumus SUMIFS di Neraca_Bulanan
    ws_monthly = wb["Neraca_Bulanan"]
    monthly_formulas = [
        str(cell.value)
        for row in ws_monthly.iter_rows()
        for cell in row
        if isinstance(cell.value, str) and cell.value.startswith("=")
    ]
    assert any("=SUMIFS(TimeSeries_8760!" in f for f in monthly_formulas)

    # Cek TimeSeries_8760 tepat 8760 baris data + 1 header = 8761 baris
    ws_ts = wb["TimeSeries_8760"]
    assert ws_ts.max_row == 8761
    assert ws_ts.cell(row=1, column=1).value == "Hour_Index"
    assert ws_ts.cell(row=1, column=19).value == "Balance_Check_kW"
    assert str(ws_ts.cell(row=2, column=19).value) == "=(F2+G2+H2+I2+J2)-(L2+M2+N2+P2)"
    assert str(ws_ts.cell(row=8761, column=19).value) == "=(F8761+G8761+H8761+I8761+J8761)-(L8761+M8761+N8761+P8761)"

    # 2. CSV Export
    resp_csv = client.post("/v1/hybrid/audit/export?format=csv", json=payload)
    assert resp_csv.status_code == 200, resp_csv.text
    assert "text/csv" in resp_csv.headers.get("content-type", "")
    rows = list(csv.reader(StringIO(resp_csv.content.decode("utf-8"))))
    assert len(rows) == 8761
    assert rows[0][0] == "Hour_Index"
    assert rows[0][18] == "Balance_Check_kW"
