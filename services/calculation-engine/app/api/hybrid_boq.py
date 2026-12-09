"""Helper endpoint BoQ template, parser BoQ, dan pratinjau CAPEX 9 kategori EPC."""

from email import policy as email_policy
from email.parser import BytesParser
import json
from typing import Any

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, Response

from app.api.hybrid_builders import _raise_engine_error
from app.api.hybrid_schemas import HybridCapexPreviewRequest
from app.errors import EngineError
from app.hybrid.capex_boq import (
    BoqLineItemData,
    BoqPackageData,
    ComponentCapexBreakdownData,
    build_boq_template_csv_bytes,
    build_boq_template_xlsx_bytes,
    calculate_capex,
    parse_boq_text,
    parse_boq_xlsx_bytes,
)


def build_boq_template_response(
    format: str,
    fx_idr_per_usd: float,
    fx_idr_per_jpy: float,
) -> Response:
    """Mengunduh template BoQ 6 kolom dalam format .xlsx (3 sheet) atau .csv."""
    fmt = format.strip().lower()
    if fmt == "xlsx":
        content = build_boq_template_xlsx_bytes(
            fx_idr_per_usd=fx_idr_per_usd,
            fx_jpy_to_idr=fx_idr_per_jpy,
        )
        return Response(
            content=content,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="renewablex-boq-template.xlsx"'},
        )
    if fmt == "csv":
        content = build_boq_template_csv_bytes()
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="renewablex-boq-template.csv"'},
        )
    raise HTTPException(
        status_code=422,
        detail=[{
            "type": "value_error",
            "code": "invalid_template_format",
            "loc": ["query", "format"],
            "msg": f"Format template '{format}' tidak didukung (gunakan xlsx atau csv).",
        }],
    )


async def parse_boq_request(request: Request) -> JSONResponse:
    """Mem-parsing file BoQ (.xlsx/.csv) atau teks copy-paste tabel (TSV/CSV) beserta validasi baris."""
    raw_ct = request.headers.get("content-type", "")
    fx_usd = 17_500.0
    fx_jpy = 107.58
    file_bytes: bytes | None = None
    filename = ""
    raw_text: str | None = None

    if "multipart/form-data" in raw_ct.lower():
        body_bytes = await request.body()
        msg = BytesParser(policy=email_policy.default).parsebytes(
            f"Content-Type: {raw_ct}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + body_bytes
        )
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            part_filename = part.get_filename()
            payload = part.get_payload(decode=True) or b""
            if name == "file" or part_filename:
                file_bytes = payload
                filename = part_filename or ""
            elif name == "raw_text":
                raw_text = payload.decode("utf-8", errors="replace")
            elif name == "fx_idr_per_usd":
                try:
                    fx_usd = float(payload.decode("utf-8").strip())
                except ValueError:
                    pass
            elif name in ("fx_idr_per_jpy", "fx_jpy_to_idr"):
                try:
                    fx_jpy = float(payload.decode("utf-8").strip())
                except ValueError:
                    pass
    else:
        try:
            body_json = json.loads((await request.body()).decode("utf-8") or "{}")
        except Exception as exc:
            raise HTTPException(
                status_code=422,
                detail=[{"type": "json_invalid", "code": "invalid_json", "loc": ["body"], "msg": str(exc)}],
            ) from exc
        if not isinstance(body_json, dict):
            raise HTTPException(
                status_code=422,
                detail=[{"type": "value_error", "code": "invalid_boq_payload", "loc": ["body"], "msg": "Body JSON harus berupa objek."}],
            )
        raw_text = body_json.get("raw_text")
        if body_json.get("fx_idr_per_usd") is not None:
            fx_usd = float(body_json["fx_idr_per_usd"])
        if body_json.get("fx_idr_per_jpy") is not None:
            fx_jpy = float(body_json["fx_idr_per_jpy"])
        elif body_json.get("fx_jpy_to_idr") is not None:
            fx_jpy = float(body_json["fx_jpy_to_idr"])

    try:
        if file_bytes is not None:
            is_xlsx = filename.lower().endswith(".xlsx") or file_bytes[:2] == b"PK"
            if is_xlsx:
                parsed = parse_boq_xlsx_bytes(
                    file_bytes,
                    fx_idr_per_usd=fx_usd,
                    fx_jpy_to_idr=fx_jpy,
                )
            else:
                text_decoded = file_bytes.decode("utf-8-sig", errors="replace")
                parsed = parse_boq_text(
                    text_decoded,
                    fx_idr_per_usd=fx_usd,
                    fx_jpy_to_idr=fx_jpy,
                    strict_category=True,
                )
        elif raw_text is not None:
            parsed = parse_boq_text(
                raw_text,
                fx_idr_per_usd=fx_usd,
                fx_jpy_to_idr=fx_jpy,
                strict_category=False,
            )
        else:
            raise EngineError("boq_empty_input", "Unggah file .xlsx/.csv atau kirim raw_text untuk diparse.")
    except EngineError as exc:
        _raise_engine_error(exc)

    if parsed["row_errors"]:
        return JSONResponse(
            status_code=422,
            content={
                "code": "boq_validation_error",
                "message": "Terdapat kesalahan validasi pada baris BoQ.",
                "row_errors": parsed["row_errors"],
                "detail": [
                    {
                        "type": "value_error",
                        "code": "boq_validation_error",
                        "loc": ["body"],
                        "msg": "Terdapat kesalahan validasi pada baris BoQ.",
                        "row_errors": parsed["row_errors"],
                    }
                ],
            },
        )

    if not parsed["items"]:
        return JSONResponse(
            status_code=422,
            content={
                "code": "boq_empty_input",
                "message": "Tidak ada baris item BoQ yang valid untuk diproses.",
                "row_errors": [],
                "detail": [
                    {
                        "type": "value_error",
                        "code": "boq_empty_input",
                        "loc": ["body"],
                        "msg": "Tidak ada baris item BoQ yang valid untuk diproses.",
                    }
                ],
            },
        )

    return JSONResponse(
        status_code=200,
        content={
            "fx_idr_per_usd": fx_usd,
            "fx_idr_per_jpy": fx_jpy,
            "items": parsed["items"],
            "category_subtotals_idr": parsed["category_subtotals_idr"],
            "total_idr": parsed["total_idr"],
            "audit_warnings": parsed["audit_warnings"],
        },
    )


def build_capex_preview_payload(req: HybridCapexPreviewRequest) -> dict[str, Any]:
    """Menghitung pratinjau CAPEX 9 kategori EPC, effective unit rates, dan ringkasan per paket."""
    bd_data = (
        ComponentCapexBreakdownData(**req.component_capex_breakdown.model_dump())
        if req.component_capex_breakdown is not None
        else None
    )
    pkgs_data = (
        tuple(
            BoqPackageData(
                package_id=pkg.package_id,
                package_name=pkg.package_name,
                vendor_name=pkg.vendor_name,
                profit_overhead_pct=pkg.profit_overhead_pct,
                prices_include_vat=pkg.prices_include_vat,
                items=tuple(BoqLineItemData(**it.model_dump()) for it in pkg.items),
            )
            for pkg in req.boq_packages
        )
        if req.boq_packages is not None
        else None
    )
    try:
        res = calculate_capex(
            capex_input_mode=req.capex_input_mode,
            pv_kwp=req.pv_kwp,
            bess_kwh=req.bess_kwh,
            bess_kw=req.bess_kw,
            biomass_kwe=req.biomass_kwe,
            diesel_kwe=req.diesel_kwe,
            pv_capex=req.pv_capex,
            pv_capex_per_kwp=req.pv_capex_per_kwp,
            bess_capex=req.bess_capex,
            bess_capex_per_kwh=req.bess_capex_per_kwh,
            biomass_capex=req.biomass_capex,
            biomass_capex_per_kw=req.biomass_capex_per_kw,
            diesel_capex=req.diesel_capex,
            diesel_capex_per_kw=req.diesel_capex_per_kw,
            electrical_bos_capex=req.electrical_bos_capex,
            bos_and_other_capex=req.bos_and_other_capex,
            land_and_site_capex=req.land_and_site_capex,
            development_and_consultancy_capex=req.development_and_consultancy_capex,
            fx_idr_per_usd=req.fx_idr_per_usd,
            fx_jpy_to_idr=req.fx_jpy_to_idr,
            contingency_fraction_of_epc=req.contingency_fraction_of_epc,
            vat_rate=req.vat_rate,
            capex_vat_creditable_fraction=req.capex_vat_creditable_fraction,
            component_breakdown=bd_data,
            boq_packages=pkgs_data,
        )
    except EngineError as exc:
        _raise_engine_error(exc)

    return {
        "capex_input_mode": res.capex_input_mode,
        "category_totals_idr": {k: round(v, 2) for k, v in res.category_totals_idr.items()},
        "effective_unit_rates": {k: round(v, 2) for k, v in res.effective_unit_rates.items()},
        "epc_subtotal_idr": round(res.epc_subtotal_idr, 2),
        "non_epc_subtotal_idr": round(res.non_epc_subtotal_idr, 2),
        "profit_overhead_total_idr": round(res.profit_overhead_total_idr, 2),
        "contingency_idr": round(res.contingency_idr, 2),
        "vat_idr": round(res.vat_idr, 2),
        "non_recoverable_vat_idr": round(res.non_recoverable_vat_idr, 2),
        "total_capex_pre_idc_idr": round(res.total_capex_pre_idc_idr, 2),
        "total_capex_incl_vat_idr": round(res.total_capex_incl_vat_idr, 2),
        "package_summaries": [
            {
                "package_id": p.package_id,
                "package_name": p.package_name,
                "vendor_name": p.vendor_name,
                "direct_subtotal_idr": round(p.direct_subtotal_idr, 2),
                "profit_overhead_pct": p.profit_overhead_pct,
                "profit_overhead_idr": round(p.profit_overhead_idr, 2),
                "gross_incl_oh_idr": round(p.gross_incl_oh_idr, 2),
                "prices_include_vat": p.prices_include_vat,
                "extracted_vat_idr": round(p.extracted_vat_idr, 2),
                "ex_vat_subtotal_idr": round(p.ex_vat_subtotal_idr, 2),
                "item_count": p.item_count,
            }
            for p in res.package_summaries
        ],
        "warnings": [
            {
                "code": w.code,
                "severity": w.severity,
                "component": w.component,
                "current_value_idr": w.current_value_idr,
                "suggested_min_idr": w.suggested_min_idr,
                "suggested_multiplier": w.suggested_multiplier,
            }
            for w in res.warnings
        ],
    }
