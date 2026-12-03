"""Uji TDD untuk CAPEX multi-mode (unit_rate, component_breakdown, boq_upload) dan endpoint BoQ."""

import copy
from io import BytesIO
from unittest.mock import patch

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app

client = TestClient(app)


def _make_synthetic_weather(lat: float = -6.28, lon: float = 107.15) -> WeatherDataset:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    hours = tc.hour_of_day()
    solar_mask = np.maximum(np.sin(np.pi * (hours - 6.0) / 12.0), 0.0)
    return WeatherDataset(
        ghi_w_m2=750.0 * solar_mask,
        dni_w_m2=620.0 * solar_mask,
        dhi_w_m2=180.0 * solar_mask,
        temp_air_c=26.0 + 6.0 * solar_mask,
        wind_speed_m_s=np.full(n, 2.2, dtype=np.float64),
        time_config=tc,
        metadata=WeatherMetadata(
            provider="pvgis_tmy",
            dataset="PVGIS-ERA5",
            dataset_version="v5_3",
            period="2005-2023 TMY",
            latitude=lat,
            longitude=lon,
            elevation_m=25.0,
            timezone="Asia/Jakarta",
            timezone_offset_hours=7.0,
            retrieved_at="2026-11-26T00:00:00+00:00",
        ),
    )


def _base_simulate_payload_300kw() -> dict:
    res = client.get("/v1/hybrid/presets")
    assert res.status_code == 200, res.text
    cfg = copy.deepcopy(res.json()["sample_config"])
    cfg["components"]["pv"]["model"] = "pvwatts_v1"
    cfg["components"]["pv"]["capacity_kwp"] = 300.0
    cfg["components"]["pv"].pop("inverter_ac_kw", None)
    cfg["components"]["pv"].pop("transposition_model", None)
    cfg["components"]["pv"].pop("tracking_mode", None)
    cfg["components"]["pv"].pop("tilt_degrees", None)
    cfg["components"]["pv"].pop("azimuth_degrees", None)
    cfg["components"]["pv"].pop("cell_temp_model", None)
    cfg["components"]["pv"].pop("dc_model", None)
    cfg["components"]["pv"].pop("annual_degradation_fraction", None)
    cfg["components"]["bess"]["nominal_capacity_kwh"] = 500.0
    cfg["components"]["bess"]["max_charge_kw"] = 250.0
    cfg["components"]["bess"]["max_discharge_kw"] = 250.0
    cfg["components"]["biomass"] = {"enabled": False}
    return cfg


def test_capex_preview_component_breakdown_300kw():
    payload = {
        "pv_kwp": 300.0,
        "bess_kwh": 500.0,
        "bess_kw": 250.0,
        "biomass_kwe": 0.0,
        "diesel_kwe": 0.0,
        "capex_input_mode": "component_breakdown",
        "contingency_fraction_of_epc": 0.05,
        "vat_rate": 0.11,
        "capex_vat_creditable_fraction": 0.0,
        "land_and_site_capex": 200_000_000.0,
        "development_and_consultancy_capex": 100_000_000.0,
        "component_capex_breakdown": {
            "module_idr_per_kwp": 4_200_000.0,
            "inverter_idr_per_kwp": 1_500_000.0,
            "mounting_idr_per_kwp": 1_200_000.0,
            "bos_install_idr_per_kwp": 2_100_000.0,
            "other_fixed_idr": 50_000_000.0,
            "battery_pack_idr_per_kwh": 2_500_000.0,
            "pcs_idr_per_kw": 1_200_000.0,
            "ems_bms_fixed_idr": 80_000_000.0,
            "install_civil_fixed_idr": 70_000_000.0,
            "electrical_bos_fixed_idr": 150_000_000.0,
            "ems_scada_fixed_idr": 90_000_000.0,
            "civil_work_fixed_idr": 120_000_000.0,
            "indirect_epc_fixed_idr": 60_000_000.0,
        },
    }
    resp = client.post("/v1/hybrid/capex/preview", json=payload)
    assert resp.status_code == 200
    data = resp.json()

    expected_pv = 300.0 * (4_200_000.0 + 1_500_000.0 + 1_200_000.0 + 2_100_000.0) + 50_000_000.0
    expected_bess = 500.0 * 2_500_000.0 + 250.0 * 1_200_000.0 + 80_000_000.0 + 70_000_000.0
    expected_epc = expected_pv + expected_bess + 150_000_000.0 + 90_000_000.0 + 120_000_000.0 + 60_000_000.0
    expected_non_epc = 300_000_000.0
    expected_cont = expected_epc * 0.05
    expected_vat = (expected_epc + expected_non_epc + expected_cont) * 0.11

    assert data["category_totals_idr"]["pv"] == pytest.approx(expected_pv)
    assert data["category_totals_idr"]["bess"] == pytest.approx(expected_bess)
    assert data["category_totals_idr"]["electrical_bos"] == pytest.approx(150_000_000.0)
    assert data["category_totals_idr"]["non_epc"] == pytest.approx(expected_non_epc)
    assert data["epc_subtotal_idr"] == pytest.approx(expected_epc)
    assert data["non_epc_subtotal_idr"] == pytest.approx(expected_non_epc)
    assert data["contingency_idr"] == pytest.approx(expected_cont)
    assert data["vat_idr"] == pytest.approx(expected_vat)
    assert data["total_capex_pre_idc_idr"] == pytest.approx(expected_epc + expected_non_epc + expected_cont + expected_vat)
    assert data["effective_unit_rates"]["pv_idr_per_kwp"] == pytest.approx(expected_pv / 300.0)
    assert data["effective_unit_rates"]["bess_idr_per_kwh"] == pytest.approx(expected_bess / 500.0)


def test_capex_preview_boq_upload_15mw_multi_package_multi_currency():
    payload = {
        "pv_kwp": 10_000.0,
        "bess_kwh": 5_000.0,
        "bess_kw": 2_500.0,
        "biomass_kwe": 2_500.0,
        "diesel_kwe": 0.0,
        "capex_input_mode": "boq_upload",
        "fx_idr_per_usd": 17_500.0,
        "fx_jpy_to_idr": 107.58,
        "contingency_fraction_of_epc": 0.0,
        "vat_rate": 0.11,
        "capex_vat_creditable_fraction": 0.0,
        "boq_packages": [
            {
                "package_id": "pkg-1",
                "package_name": "Paket 1 - Elektrikal & Pembangkit",
                "vendor_name": "Vendor A",
                "profit_overhead_pct": 0.0,
                "prices_include_vat": False,
                "items": [
                    {"category": "pv", "item_name": "Modul & Inverter PLTS 10 MWp", "qty": 1.0, "unit": "LOT", "unit_price": 4_500_000.0, "currency": "USD"},
                    {"category": "bess", "item_name": "BESS 5 MWh", "qty": 1.0, "unit": "LOT", "unit_price": 120_000_000.0, "currency": "JPY"},
                    {"category": "biomass", "item_name": "Paket Boiler & Turbin 2.5 MW", "qty": 1.0, "unit": "LOT", "unit_price": 40_000_000_000.0, "currency": "IDR"},
                    {"category": "electrical_bos", "item_name": "Jaringan MV 20 kV & Trafo", "qty": 1.0, "unit": "LOT", "unit_price": 6_000_000_000.0, "currency": "IDR"},
                    {"category": "ems_scada", "item_name": "Sistem EMS & SCADA", "qty": 1.0, "unit": "SET", "unit_price": 1_200_000_000.0, "currency": "IDR"},
                ],
            },
            {
                "package_id": "pkg-2",
                "package_name": "Paket 2 - Pekerjaan Sipil",
                "vendor_name": "Vendor B",
                "profit_overhead_pct": 5.0,
                "prices_include_vat": True,
                "items": [
                    {"category": "civil_work", "item_name": "Pondasi & Bangunan Powerhouse", "qty": 1.0, "unit": "LOT", "unit_price": 10_000_000_000.0, "currency": "IDR"},
                    {"category": "indirect_epc", "item_name": "Manajemen EPC & SLO", "qty": 1.0, "unit": "LOT", "unit_price": 2_000_000_000.0, "currency": "IDR"},
                    {"category": "non_epc", "item_name": "Lahan & Perizinan", "qty": 1.0, "unit": "LOT", "unit_price": 3_000_000_000.0, "currency": "IDR"},
                ],
            },
        ],
    }
    resp = client.post("/v1/hybrid/capex/preview", json=payload)
    assert resp.status_code == 200
    data = resp.json()

    pv_idr = 4_500_000.0 * 17_500.0
    bess_idr = 120_000_000.0 * 107.58
    bio_idr = 40_000_000_000.0
    ebos_idr = 6_000_000_000.0
    ems_idr = 1_200_000_000.0

    # Paket 2: profit/OH 5% lalu ekstrak DPP dari harga inklusif PPN 11%
    civil_dpp = (10_000_000_000.0 * 1.05) / 1.11
    indirect_dpp = (2_000_000_000.0 * 1.05) / 1.11
    non_epc_dpp = (3_000_000_000.0 * 1.05) / 1.11
    expected_oh_pkg2 = (10_000_000_000.0 + 2_000_000_000.0 + 3_000_000_000.0) * 0.05

    assert data["category_totals_idr"]["pv"] == pytest.approx(pv_idr)
    assert data["category_totals_idr"]["bess"] == pytest.approx(bess_idr)
    assert data["category_totals_idr"]["biomass"] == pytest.approx(bio_idr)
    assert data["category_totals_idr"]["electrical_bos"] == pytest.approx(ebos_idr)
    assert data["category_totals_idr"]["ems_scada"] == pytest.approx(ems_idr)
    assert data["category_totals_idr"]["civil_work"] == pytest.approx(civil_dpp)
    assert data["category_totals_idr"]["indirect_epc"] == pytest.approx(indirect_dpp)
    assert data["category_totals_idr"]["non_epc"] == pytest.approx(non_epc_dpp)
    assert data["profit_overhead_total_idr"] == pytest.approx(expected_oh_pkg2)

    expected_epc = pv_idr + bess_idr + bio_idr + ebos_idr + ems_idr + civil_dpp + indirect_dpp
    expected_non_epc = non_epc_dpp
    expected_vat = (expected_epc + expected_non_epc) * 0.11

    assert data["epc_subtotal_idr"] == pytest.approx(expected_epc)
    assert data["non_epc_subtotal_idr"] == pytest.approx(expected_non_epc)
    assert data["vat_idr"] == pytest.approx(expected_vat)
    assert len(data["package_summaries"]) == 2
    assert data["package_summaries"][0]["profit_overhead_idr"] == pytest.approx(0.0)
    assert data["package_summaries"][1]["prices_include_vat"] is True


def test_boq_template_roundtrip_xlsx_and_csv():
    for fmt in ("xlsx", "csv"):
        res_tpl = client.get(f"/v1/hybrid/boq/template?format={fmt}")
        assert res_tpl.status_code == 200
        content = res_tpl.content
        assert b"Huawei" not in content
        assert b"Sungrow" not in content
        assert b"CATL" not in content

        filename = f"template.{fmt}"
        mime = (
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            if fmt == "xlsx"
            else "text/csv"
        )
        res_parse = client.post(
            "/v1/hybrid/boq/parse",
            files={"file": (filename, BytesIO(content), mime)},
            data={"fx_idr_per_usd": "17500", "fx_idr_per_jpy": "107.58"},
        )
        assert res_parse.status_code == 200
        parsed = res_parse.json()
        assert len(parsed["items"]) >= 9
        assert parsed["total_idr"] > 0.0
        assert parsed["audit_warnings"] == []
        categories_found = {item["category"] for item in parsed["items"]}
        assert "pv" in categories_found
        assert "non_epc" in categories_found


def test_boq_parse_paste_tsv_auto_category_and_audit_warning():
    tsv_text = (
        "Item\tQty\tSatuan\tHarga Satuan\tMata Uang\tTotal\n"
        "Modul Surya 300 kWp\t1\tLOT\t1000000000\tIDR\t1000000000\n"
        "Trafo Step Up 20 kV\t2\tUNIT\t250000000\tIDR\t500005000\n"
        "Lahan & Perizinan Proyek\t1\tLS\t300000000\tIDR\t300000000\n"
    )
    res = client.post(
        "/v1/hybrid/boq/parse",
        json={"raw_text": tsv_text, "fx_idr_per_usd": 17500.0, "fx_idr_per_jpy": 107.58},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert len(data["items"]) == 3
    assert data["items"][0]["category"] == "pv"
    assert data["items"][0]["category_inferred"] is True
    assert data["items"][1]["category"] == "electrical_bos"
    assert data["items"][2]["category"] == "non_epc"
    assert len(data["audit_warnings"]) == 1
    assert data["audit_warnings"][0]["diff_idr"] == pytest.approx(5000.0)


def test_boq_parse_validation_errors_422():
    bad_csv = (
        "Kategori,Paket / Item,Qty,Satuan,Harga Satuan,Mata Uang\n"
        "pv,Modul Surya,1,LOT,-500000,IDR\n"
        "invalid_cat,Trafo,1,UNIT,100000,EUR\n"
    )
    res = client.post(
        "/v1/hybrid/boq/parse",
        files={"file": ("bad.csv", BytesIO(bad_csv.encode("utf-8")), "text/csv")},
    )
    assert res.status_code == 422
    body = res.json()
    assert body["code"] == "boq_validation_error"
    assert len(body["row_errors"]) >= 2


def test_simulate_integration_component_breakdown_300kw():
    req = _base_simulate_payload_300kw()
    req["finance"]["capex_input_mode"] = "component_breakdown"
    req["finance"]["component_capex_breakdown"] = {
        "module_idr_per_kwp": 4_000_000.0,
        "inverter_idr_per_kwp": 1_500_000.0,
        "mounting_idr_per_kwp": 1_000_000.0,
        "bos_install_idr_per_kwp": 2_000_000.0,
        "battery_pack_idr_per_kwh": 2_500_000.0,
        "pcs_idr_per_kw": 1_000_000.0,
        "electrical_bos_fixed_idr": 100_000_000.0,
    }
    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=req)
    assert res.status_code == 200, res.text
    fin = res.json()["finance_summary"]
    expected_pv = 300.0 * 8_500_000.0
    expected_bess = 500.0 * 2_500_000.0 + 250.0 * 1_000_000.0
    expected_gross = expected_pv + expected_bess + 100_000_000.0
    assert fin["gross_capex"] == pytest.approx(expected_gross)
    assert fin["net_capex"] == pytest.approx(expected_gross)


def test_simulate_integration_boq_upload_project_finance():
    req = _base_simulate_payload_300kw()
    req["finance"]["finance_mode"] = "project_finance"
    req["finance"]["construction_years"] = 1
    req["finance"]["operation_years"] = 24
    req["finance"]["vat_rate"] = 0.11
    req["finance"]["capex_vat_creditable_fraction"] = 0.0
    req["finance"]["capex_input_mode"] = "boq_upload"
    req["finance"]["boq_packages"] = [
        {
            "package_id": "pkg-1",
            "package_name": "Paket 1 - Elektrikal & Pembangkit",
            "profit_overhead_pct": 0.0,
            "prices_include_vat": False,
            "items": [
                {"category": "pv", "item_name": "PLTS 300 kWp", "qty": 1.0, "unit": "LOT", "unit_price": 2_500_000_000.0, "currency": "IDR"},
                {"category": "bess", "item_name": "BESS 500 kWh", "qty": 1.0, "unit": "LOT", "unit_price": 1_500_000_000.0, "currency": "IDR"},
            ],
        },
        {
            "package_id": "pkg-2",
            "package_name": "Paket 2 - Pekerjaan Sipil",
            "profit_overhead_pct": 5.0,
            "prices_include_vat": True,
            "items": [
                {"category": "civil_work", "item_name": "Sipil", "qty": 1.0, "unit": "LOT", "unit_price": 500_000_000.0, "currency": "IDR"},
                {"category": "non_epc", "item_name": "Lahan", "qty": 1.0, "unit": "LOT", "unit_price": 200_000_000.0, "currency": "IDR"},
            ],
        },
    ]
    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=req)
    assert res.status_code == 200, res.text
    pf = res.json()["project_finance_summary"]

    civil_dpp = (500_000_000.0 * 1.05) / 1.11
    non_epc_dpp = (200_000_000.0 * 1.05) / 1.11
    subtotal_pre_vat = 2_500_000_000.0 + 1_500_000_000.0 + civil_dpp + non_epc_dpp
    expected_vat = subtotal_pre_vat * 0.11
    assert pf["capex_breakdown"]["non_recoverable_vat"] == pytest.approx(expected_vat)
    assert pf["total_capex_excl_idc"] == pytest.approx(subtotal_pre_vat + expected_vat)
