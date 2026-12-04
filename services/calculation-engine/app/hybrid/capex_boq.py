"""Kalkulator CAPEX multi-mode (unit_rate, component_breakdown, boq_upload), generator template BoQ, dan parser."""

from __future__ import annotations

import csv
from dataclasses import dataclass, field
from io import BytesIO, StringIO
import math
import re
from typing import Any, Literal

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from app.errors import EngineError

CapexInputMode = Literal["unit_rate", "component_breakdown", "boq_upload"]
CapexCategory = Literal[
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
BoqCurrency = Literal["IDR", "USD", "JPY"]

CAPEX_CATEGORIES: tuple[CapexCategory, ...] = (
    "pv",
    "bess",
    "biomass",
    "diesel",
    "electrical_bos",
    "ems_scada",
    "civil_work",
    "indirect_epc",
    "non_epc",
)

EPC_CATEGORIES: tuple[CapexCategory, ...] = (
    "pv",
    "bess",
    "biomass",
    "diesel",
    "electrical_bos",
    "ems_scada",
    "civil_work",
    "indirect_epc",
)

SUPPORTED_CURRENCIES: tuple[BoqCurrency, ...] = ("IDR", "USD", "JPY")

CATEGORY_LABELS_ID: dict[str, str] = {
    "pv": "Sistem PLTS (Modul, Inverter, Mounting, Kabel PV)",
    "bess": "Sistem BESS (Battery Rack, PCS Inverter, Kabel BESS)",
    "biomass": "Pembangkit Biomassa (Boiler/Gasifier, Turbin-Gen, Fuel Handling)",
    "diesel": "Genset / Diesel",
    "electrical_bos": "Jaringan MV/SUTM, Switchgear, Transformator, LV Powerhouse, Grounding",
    "ems_scada": "EMS/PPC, SCADA, Jaringan Komunikasi/FO, Weather Station",
    "civil_work": "Pekerjaan Sipil (Persiapan Lahan, Pondasi, Beton, Baja, Bangunan)",
    "indirect_epc": "Manajemen EPC, Fasilitas Sementara, Logistik, Pengujian & SLO",
    "non_epc": "Non-EPC (Lahan & Tapak, Pengembangan, Perizinan, Konsultasi)",
}

_THIN_SIDE = Side(style="thin", color="D8E2EE")
_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)
_BANNER_FILL = PatternFill("solid", fgColor="1E293B")
_HEADER_FILL = PatternFill("solid", fgColor="F1F5F9")
_TOTAL_FILL = PatternFill("solid", fgColor="E2E8F0")
_BANNER_FONT = Font(name="Calibri", size=12, bold=True, color="FFFFFF")
_HEADER_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")
_BODY_FONT = Font(name="Calibri", size=10, bold=False, color="0F172A")
_TOTAL_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")


@dataclass(frozen=True)
class ComponentCapexBreakdownData:
    """Rincian biaya CAPEX bottom-up per komponen energi dan pos lintas-komponen."""

    # PV (kapasitas acuan: pv_kwp)
    module_idr_per_kwp: float = 0.0
    inverter_idr_per_kwp: float = 0.0
    mounting_idr_per_kwp: float = 0.0
    bos_install_idr_per_kwp: float = 0.0
    other_fixed_idr: float = 0.0

    # BESS (kapasitas acuan: bess_kwh, bess_kw)
    battery_pack_idr_per_kwh: float = 0.0
    pcs_idr_per_kw: float = 0.0
    ems_bms_fixed_idr: float = 0.0
    install_civil_fixed_idr: float = 0.0

    # Biomass (kapasitas acuan: biomass_kwe)
    boiler_gasifier_idr_per_kwe: float = 0.0
    turbine_gen_idr_per_kwe: float = 0.0
    fuel_handling_fixed_idr: float = 0.0
    civil_mechanical_fixed_idr: float = 0.0
    electrical_interconnection_fixed_idr: float = 0.0

    # Diesel (kapasitas acuan: diesel_kwe)
    genset_idr_per_kwe: float = 0.0
    fuel_system_fixed_idr: float = 0.0
    install_sync_fixed_idr: float = 0.0

    # Lintas-komponen (lump-sum)
    electrical_bos_fixed_idr: float = 0.0
    ems_scada_fixed_idr: float = 0.0
    civil_work_fixed_idr: float = 0.0
    indirect_epc_fixed_idr: float = 0.0


@dataclass(frozen=True)
class BoqLineItemData:
    """Satu baris item pada paket BoQ."""

    category: CapexCategory
    item_name: str
    qty: float
    unit: str
    unit_price: float
    currency: BoqCurrency = "IDR"


@dataclass(frozen=True)
class BoqPackageData:
    """Satu paket kontrak/penawaran dalam BoQ multi-paket."""

    package_id: str
    package_name: str
    vendor_name: str | None = None
    profit_overhead_pct: float = 0.0
    prices_include_vat: bool = False
    items: tuple[BoqLineItemData, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class PackageSummaryData:
    """Ringkasan hasil hitung satu paket BoQ dalam IDR."""

    package_id: str
    package_name: str
    vendor_name: str | None
    direct_subtotal_idr: float
    profit_overhead_pct: float
    profit_overhead_idr: float
    gross_incl_oh_idr: float
    prices_include_vat: bool
    extracted_vat_idr: float
    ex_vat_subtotal_idr: float
    item_count: int


@dataclass(frozen=True)
class CapexWarning:
    """Peringatan lembut non-blocking untuk anomali nilai CAPEX (mis. 0 atau salah skala)."""

    code: Literal["zero_capex_active_component", "low_unit_rate_warning"]
    severity: Literal["warning"]
    component: Literal["pv", "bess", "biomass", "diesel"]
    current_value_idr: float
    suggested_min_idr: float | None = None
    suggested_multiplier: int | None = None


@dataclass(frozen=True)
class CapexCalculationResult:
    """Hasil terpadu perhitungan CAPEX multi-mode."""

    capex_input_mode: CapexInputMode
    category_totals_idr: dict[str, float]
    effective_unit_rates: dict[str, float]
    epc_subtotal_idr: float
    non_epc_subtotal_idr: float
    profit_overhead_total_idr: float
    contingency_idr: float
    vat_idr: float
    non_recoverable_vat_idr: float
    total_capex_pre_idc_idr: float
    total_capex_incl_vat_idr: float
    package_summaries: tuple[PackageSummaryData, ...] = field(default_factory=tuple)
    warnings: tuple[CapexWarning, ...] = field(default_factory=tuple)


def convert_to_idr(amount: float, currency: str, fx_idr_per_usd: float, fx_jpy_to_idr: float) -> float:
    """Mengonversi nilai mata uang (IDR/USD/JPY) ke IDR."""
    cur = currency.strip().upper()
    if cur == "IDR":
        return float(amount)
    if cur == "USD":
        return float(amount) * float(fx_idr_per_usd)
    if cur == "JPY":
        return float(amount) * float(fx_jpy_to_idr)
    raise EngineError("invalid_currency", f"Mata uang '{currency}' tidak didukung (gunakan IDR, USD, atau JPY).")


def calculate_capex(
    *,
    capex_input_mode: CapexInputMode = "unit_rate",
    pv_kwp: float = 0.0,
    bess_kwh: float = 0.0,
    bess_kw: float = 0.0,
    biomass_kwe: float = 0.0,
    diesel_kwe: float = 0.0,
    # unit_rate inputs
    pv_capex: float | None = None,
    pv_capex_per_kwp: float = 0.0,
    bess_capex: float | None = None,
    bess_capex_per_kwh: float = 0.0,
    biomass_capex: float | None = None,
    biomass_capex_per_kw: float = 0.0,
    diesel_capex: float | None = None,
    diesel_capex_per_kw: float = 0.0,
    electrical_bos_capex: float = 0.0,
    bos_and_other_capex: float = 0.0,
    land_and_site_capex: float = 0.0,
    development_and_consultancy_capex: float = 0.0,
    # FX & tax/contingency
    fx_idr_per_usd: float = 17_500.0,
    fx_jpy_to_idr: float = 107.58,
    contingency_fraction_of_epc: float = 0.0,
    vat_rate: float = 0.0,
    capex_vat_creditable_fraction: float = 1.0,
    # mode-specific inputs
    component_breakdown: ComponentCapexBreakdownData | None = None,
    boq_packages: tuple[BoqPackageData, ...] | list[BoqPackageData] | None = None,
) -> CapexCalculationResult:
    """Menghitung rincian CAPEX 9 kategori EPC, PPN (anti double-counting), dan effective unit rates."""
    if fx_idr_per_usd <= 0.0 or not math.isfinite(fx_idr_per_usd):
        raise EngineError("invalid_finance_config", "fx_idr_per_usd harus > 0.")
    if fx_jpy_to_idr <= 0.0 or not math.isfinite(fx_jpy_to_idr):
        raise EngineError("invalid_finance_config", "fx_jpy_to_idr harus > 0.")

    cat_totals: dict[str, float] = {cat: 0.0 for cat in CAPEX_CATEGORIES}
    profit_overhead_total = 0.0
    package_summaries: list[PackageSummaryData] = []

    if capex_input_mode == "unit_rate":
        cat_totals["pv"] = (
            (float(pv_capex) if pv_capex is not None else float(pv_kwp) * float(pv_capex_per_kwp))
            if pv_kwp > 0.0
            else 0.0
        )
        cat_totals["bess"] = (
            (float(bess_capex) if bess_capex is not None else float(bess_kwh) * float(bess_capex_per_kwh))
            if bess_kwh > 0.0
            else 0.0
        )
        cat_totals["biomass"] = (
            (float(biomass_capex) if biomass_capex is not None else float(biomass_kwe) * float(biomass_capex_per_kw))
            if biomass_kwe > 0.0
            else 0.0
        )
        cat_totals["diesel"] = (
            (float(diesel_capex) if diesel_capex is not None else float(diesel_kwe) * float(diesel_capex_per_kw))
            if diesel_kwe > 0.0
            else 0.0
        )
        cat_totals["electrical_bos"] = float(electrical_bos_capex) + float(bos_and_other_capex)
        cat_totals["non_epc"] = float(land_and_site_capex) + float(development_and_consultancy_capex)

    elif capex_input_mode == "component_breakdown":
        bd = component_breakdown or ComponentCapexBreakdownData()
        cat_totals["pv"] = (
            float(pv_kwp)
            * (
                float(bd.module_idr_per_kwp)
                + float(bd.inverter_idr_per_kwp)
                + float(bd.mounting_idr_per_kwp)
                + float(bd.bos_install_idr_per_kwp)
            )
            + float(bd.other_fixed_idr)
            if pv_kwp > 0.0
            else 0.0
        )
        cat_totals["bess"] = (
            float(bess_kwh) * float(bd.battery_pack_idr_per_kwh)
            + float(bess_kw) * float(bd.pcs_idr_per_kw)
            + float(bd.ems_bms_fixed_idr)
            + float(bd.install_civil_fixed_idr)
            if (bess_kwh > 0.0 or bess_kw > 0.0)
            else 0.0
        )
        cat_totals["biomass"] = (
            float(biomass_kwe) * (float(bd.boiler_gasifier_idr_per_kwe) + float(bd.turbine_gen_idr_per_kwe))
            + float(bd.fuel_handling_fixed_idr)
            + float(bd.civil_mechanical_fixed_idr)
            + float(bd.electrical_interconnection_fixed_idr)
            if biomass_kwe > 0.0
            else 0.0
        )
        cat_totals["diesel"] = (
            float(diesel_kwe) * float(bd.genset_idr_per_kwe)
            + float(bd.fuel_system_fixed_idr)
            + float(bd.install_sync_fixed_idr)
            if diesel_kwe > 0.0
            else 0.0
        )
        cat_totals["electrical_bos"] = (
            float(bd.electrical_bos_fixed_idr) + float(electrical_bos_capex) + float(bos_and_other_capex)
        )
        cat_totals["ems_scada"] = float(bd.ems_scada_fixed_idr)
        cat_totals["civil_work"] = float(bd.civil_work_fixed_idr)
        cat_totals["indirect_epc"] = float(bd.indirect_epc_fixed_idr)
        cat_totals["non_epc"] = float(land_and_site_capex) + float(development_and_consultancy_capex)

    elif capex_input_mode == "boq_upload":
        pkgs = list(boq_packages or [])
        vat_div = (1.0 + float(vat_rate)) if float(vat_rate) > 0.0 else 1.0
        for pkg in pkgs:
            if pkg.profit_overhead_pct < 0.0 or not math.isfinite(pkg.profit_overhead_pct):
                raise EngineError(
                    "invalid_boq_package",
                    f"profit_overhead_pct pada paket '{pkg.package_name}' harus >= 0.",
                )
            oh_mult = 1.0 + (float(pkg.profit_overhead_pct) / 100.0)
            pkg_direct_idr = 0.0
            pkg_ex_vat_idr = 0.0
            pkg_gross_incl_oh_idr = 0.0

            for item in pkg.items:
                if item.category not in CAPEX_CATEGORIES:
                    raise EngineError("invalid_boq_category", f"Kategori BoQ tidak valid: '{item.category}'.")
                if item.qty < 0.0 or item.unit_price < 0.0:
                    raise EngineError(
                        "invalid_boq_item",
                        f"Qty dan harga satuan item '{item.item_name}' harus >= 0.",
                    )
                line_idr = float(item.qty) * convert_to_idr(
                    float(item.unit_price),
                    item.currency,
                    fx_idr_per_usd,
                    fx_jpy_to_idr,
                )
                line_with_oh = line_idr * oh_mult
                line_ex_vat = (line_with_oh / vat_div) if pkg.prices_include_vat else line_with_oh

                pkg_direct_idr += line_idr
                pkg_gross_incl_oh_idr += line_with_oh
                pkg_ex_vat_idr += line_ex_vat
                cat_totals[item.category] += line_ex_vat

            pkg_oh_idr = pkg_gross_incl_oh_idr - pkg_direct_idr
            pkg_extracted_vat = pkg_gross_incl_oh_idr - pkg_ex_vat_idr
            profit_overhead_total += pkg_oh_idr
            package_summaries.append(
                PackageSummaryData(
                    package_id=pkg.package_id,
                    package_name=pkg.package_name,
                    vendor_name=pkg.vendor_name,
                    direct_subtotal_idr=pkg_direct_idr,
                    profit_overhead_pct=float(pkg.profit_overhead_pct),
                    profit_overhead_idr=pkg_oh_idr,
                    gross_incl_oh_idr=pkg_gross_incl_oh_idr,
                    prices_include_vat=bool(pkg.prices_include_vat),
                    extracted_vat_idr=pkg_extracted_vat,
                    ex_vat_subtotal_idr=pkg_ex_vat_idr,
                    item_count=len(pkg.items),
                )
            )
    else:
        raise EngineError("invalid_capex_input_mode", f"Mode input CAPEX tidak dikenal: '{capex_input_mode}'.")

    # Sanitasi kategori komponen non-aktif pada mode boq_upload agar item draf sisa tidak ikut terhitung
    if pv_kwp <= 0.0:
        cat_totals["pv"] = 0.0
    if bess_kwh <= 0.0 and bess_kw <= 0.0:
        cat_totals["bess"] = 0.0
    if biomass_kwe <= 0.0:
        cat_totals["biomass"] = 0.0
    if diesel_kwe <= 0.0:
        cat_totals["diesel"] = 0.0

    epc_subtotal = sum(cat_totals[c] for c in EPC_CATEGORIES)
    non_epc_subtotal = cat_totals["non_epc"]
    contingency_idr = epc_subtotal * float(contingency_fraction_of_epc)
    subtotal_pre_vat = epc_subtotal + non_epc_subtotal + contingency_idr
    vat_idr = subtotal_pre_vat * float(vat_rate)
    non_recoverable_vat_idr = vat_idr * (1.0 - float(capex_vat_creditable_fraction))
    total_capex_pre_idc = subtotal_pre_vat + non_recoverable_vat_idr
    total_capex_incl_vat = subtotal_pre_vat + vat_idr

    effective_rates = {
        "pv_idr_per_kwp": (cat_totals["pv"] / pv_kwp) if pv_kwp > 0.0 else 0.0,
        "bess_idr_per_kwh": (cat_totals["bess"] / bess_kwh) if bess_kwh > 0.0 else 0.0,
        "biomass_idr_per_kwe": (cat_totals["biomass"] / biomass_kwe) if biomass_kwe > 0.0 else 0.0,
        "diesel_idr_per_kwe": (cat_totals["diesel"] / diesel_kwe) if diesel_kwe > 0.0 else 0.0,
    }

    warnings: list[CapexWarning] = []
    min_rate_thresholds: tuple[tuple[Literal["pv", "bess", "biomass", "diesel"], float, float, float], ...] = (
        ("pv", float(pv_kwp), effective_rates["pv_idr_per_kwp"], 3_000_000.0),
        ("bess", float(bess_kwh), effective_rates["bess_idr_per_kwh"], 1_000_000.0),
        ("biomass", float(biomass_kwe), effective_rates["biomass_idr_per_kwe"], 10_000_000.0),
        ("diesel", float(diesel_kwe), effective_rates["diesel_idr_per_kwe"], 1_000_000.0),
    )
    for comp, cap_val, rate_val, min_thresh in min_rate_thresholds:
        if cap_val <= 0.0:
            continue
        if rate_val <= 0.0:
            warnings.append(
                CapexWarning(
                    code="zero_capex_active_component",
                    severity="warning",
                    component=comp,
                    current_value_idr=0.0,
                    suggested_min_idr=min_thresh,
                    suggested_multiplier=None,
                )
            )
        elif rate_val < min_thresh:
            mult = 100 if (rate_val * 100.0 >= min_thresh and rate_val < (min_thresh / 10.0)) else None
            warnings.append(
                CapexWarning(
                    code="low_unit_rate_warning",
                    severity="warning",
                    component=comp,
                    current_value_idr=round(rate_val, 2),
                    suggested_min_idr=min_thresh,
                    suggested_multiplier=mult,
                )
            )

    return CapexCalculationResult(
        capex_input_mode=capex_input_mode,
        category_totals_idr=cat_totals,
        effective_unit_rates=effective_rates,
        epc_subtotal_idr=epc_subtotal,
        non_epc_subtotal_idr=non_epc_subtotal,
        profit_overhead_total_idr=profit_overhead_total,
        contingency_idr=contingency_idr,
        vat_idr=vat_idr,
        non_recoverable_vat_idr=non_recoverable_vat_idr,
        total_capex_pre_idc_idr=total_capex_pre_idc,
        total_capex_incl_vat_idr=total_capex_incl_vat,
        package_summaries=tuple(package_summaries),
        warnings=tuple(warnings),
    )


_GENERIC_TEMPLATE_ROWS: tuple[tuple[str, str, float, str, float, str], ...] = (
    ("pv", "Paket 1 - Modul & Inverter PLTS", 1.0, "LOT", 3_200_000_000.0, "IDR"),
    ("bess", "Paket 1 - Sistem BESS & PCS", 1.0, "LOT", 1_600_000_000.0, "IDR"),
    ("biomass", "Paket 1 - Pembangkit Biomassa", 0.0, "LOT", 0.0, "IDR"),
    ("diesel", "Paket 1 - Genset Diesel", 0.0, "LOT", 0.0, "IDR"),
    ("electrical_bos", "Paket 1 - Jaringan MV, Trafo & Proteksi", 1.0, "LOT", 450_000_000.0, "IDR"),
    ("ems_scada", "Paket 1 - Sistem EMS, SCADA & Weather Station", 1.0, "SET", 180_000_000.0, "IDR"),
    ("civil_work", "Paket 2 - Pekerjaan Sipil & Pondasi", 1.0, "LOT", 350_000_000.0, "IDR"),
    ("indirect_epc", "Paket 2 - Manajemen EPC, Logistik & SLO", 1.0, "LOT", 220_000_000.0, "IDR"),
    ("non_epc", "Paket 3 - Lahan, Perizinan & Konsultasi", 1.0, "LS", 300_000_000.0, "IDR"),
)


def build_boq_template_csv_bytes() -> bytes:
    """Membuat template BoQ 6 kolom dalam format CSV UTF-8 dengan contoh baris generik."""
    buf = StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["Kategori", "Paket / Item", "Qty", "Satuan", "Harga Satuan", "Mata Uang"])
    for row in _GENERIC_TEMPLATE_ROWS:
        writer.writerow([row[0], row[1], row[2], row[3], row[4], row[5]])
    return buf.getvalue().encode("utf-8")


def build_boq_template_xlsx_bytes(
    *,
    fx_idr_per_usd: float = 17_500.0,
    fx_jpy_to_idr: float = 107.58,
) -> bytes:
    """Membuat workbook template BoQ 3 sheet (.xlsx) dengan dropdown Data Validation dan rumus otomatis."""
    wb = Workbook()

    # Sheet 1: BoQ_Template
    ws = wb.active
    ws.title = "BoQ_Template"

    ws.merge_cells("A1:H1")
    banner = ws.cell(row=1, column=1, value="Template BoQ Rekap Paket EPC RenewableX")
    banner.fill = _BANNER_FILL
    banner.font = _BANNER_FONT
    banner.alignment = Alignment(vertical="center", horizontal="left")
    ws.row_dimensions[1].height = 26

    ws.cell(row=2, column=1, value="Kurs Acuan USD ke IDR").font = _HEADER_FONT
    c_usd = ws.cell(row=2, column=2, value=float(fx_idr_per_usd))
    c_usd.number_format = "#,##0.00"
    ws.cell(row=3, column=1, value="Kurs Acuan JPY ke IDR").font = _HEADER_FONT
    c_jpy = ws.cell(row=3, column=2, value=float(fx_jpy_to_idr))
    c_jpy.number_format = "#,##0.00"

    headers = [
        "Kategori",
        "Paket / Item",
        "Qty",
        "Satuan",
        "Harga Satuan",
        "Mata Uang",
        "Subtotal (Mata Uang Asli)",
        "Subtotal Setara (IDR)",
    ]
    header_row = 5
    for col_idx, label in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_idx, value=label)
        cell.fill = _HEADER_FILL
        cell.font = _HEADER_FONT
        cell.border = _BORDER
        cell.alignment = Alignment(vertical="center", horizontal="left" if col_idx in (1, 2, 4, 6) else "right")
    ws.row_dimensions[header_row].height = 22

    start_data_row = 6
    end_data_row = 50
    for idx in range(end_data_row - start_data_row + 1):
        r = start_data_row + idx
        if idx < len(_GENERIC_TEMPLATE_ROWS):
            cat, name, qty, unit, price, curr = _GENERIC_TEMPLATE_ROWS[idx]
            vals = [cat, name, qty, unit, price, curr]
        else:
            vals = [None, None, None, None, None, "IDR"]
        for col_idx, val in enumerate(vals, start=1):
            c = ws.cell(row=r, column=col_idx, value=val)
            c.font = _BODY_FONT
            c.border = _BORDER
            if col_idx in (3, 5):
                c.number_format = "#,##0.00"
                c.alignment = Alignment(vertical="center", horizontal="right")
            else:
                c.alignment = Alignment(vertical="center", horizontal="left")

        c_sub = ws.cell(row=r, column=7, value=f'=IF(OR(C{r}="",E{r}=""),0,C{r}*E{r})')
        c_sub.font = _BODY_FONT
        c_sub.border = _BORDER
        c_sub.number_format = "#,##0.00"
        c_sub.alignment = Alignment(vertical="center", horizontal="right")

        c_idr = ws.cell(
            row=r,
            column=8,
            value=f'=IF(F{r}="USD",G{r}*$B$2,IF(F{r}="JPY",G{r}*$B$3,G{r}))',
        )
        c_idr.font = _BODY_FONT
        c_idr.border = _BORDER
        c_idr.number_format = "#,##0"
        c_idr.alignment = Alignment(vertical="center", horizontal="right")

    total_row = end_data_row + 1
    ws.cell(row=total_row, column=1, value="TOTAL").font = _TOTAL_FONT
    ws.cell(row=total_row, column=2, value="Total Rekap BoQ (Setara IDR)").font = _TOTAL_FONT
    for col_idx in range(1, 9):
        c = ws.cell(row=total_row, column=col_idx)
        c.fill = _TOTAL_FILL
        c.border = _BORDER
        if col_idx == 8:
            c.value = f"=SUM(H{start_data_row}:H{end_data_row})"
            c.font = _TOTAL_FONT
            c.number_format = "#,##0"
            c.alignment = Alignment(vertical="center", horizontal="right")

    dv_cat = DataValidation(
        type="list",
        formula1=f'"{",".join(CAPEX_CATEGORIES)}"',
        allow_blank=True,
    )
    ws.add_data_validation(dv_cat)
    dv_cat.add(f"A{start_data_row}:A{end_data_row}")

    dv_curr = DataValidation(
        type="list",
        formula1=f'"{",".join(SUPPORTED_CURRENCIES)}"',
        allow_blank=True,
    )
    ws.add_data_validation(dv_curr)
    dv_curr.add(f"F{start_data_row}:F{end_data_row}")

    widths = {1: 18, 2: 44, 3: 10, 4: 10, 5: 18, 6: 12, 7: 24, 8: 24}
    for col_idx, w in widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = w

    # Sheet 2: Ringkasan_Kategori
    ws_sum = wb.create_sheet("Ringkasan_Kategori")
    ws_sum.merge_cells("A1:D1")
    b2 = ws_sum.cell(row=1, column=1, value="Ringkasan CAPEX per Kategori EPC (9 Kategori)")
    b2.fill = _BANNER_FILL
    b2.font = _BANNER_FONT
    b2.alignment = Alignment(vertical="center", horizontal="left")
    ws_sum.row_dimensions[1].height = 24

    sum_headers = ["Kode Kategori", "Deskripsi Kategori", "Jumlah Item", "Total (IDR)"]
    for col_idx, label in enumerate(sum_headers, start=1):
        c = ws_sum.cell(row=3, column=col_idx, value=label)
        c.fill = _HEADER_FILL
        c.font = _HEADER_FONT
        c.border = _BORDER
        c.alignment = Alignment(vertical="center", horizontal="left" if col_idx <= 2 else "right")

    for idx, cat in enumerate(CAPEX_CATEGORIES, start=4):
        c1 = ws_sum.cell(row=idx, column=1, value=cat)
        c2 = ws_sum.cell(row=idx, column=2, value=CATEGORY_LABELS_ID[cat])
        c3 = ws_sum.cell(row=idx, column=3, value=f"=COUNTIF(BoQ_Template!$A${start_data_row}:$A${end_data_row}, A{idx})")
        c4 = ws_sum.cell(
            row=idx,
            column=4,
            value=f"=SUMIF(BoQ_Template!$A${start_data_row}:$A${end_data_row}, A{idx}, BoQ_Template!$H${start_data_row}:$H${end_data_row})",
        )
        for c in (c1, c2, c3, c4):
            c.font = _BODY_FONT
            c.border = _BORDER
        c3.number_format = "#,##0"
        c3.alignment = Alignment(vertical="center", horizontal="right")
        c4.number_format = "#,##0"
        c4.alignment = Alignment(vertical="center", horizontal="right")

    sum_total_row = 4 + len(CAPEX_CATEGORIES)
    ws_sum.cell(row=sum_total_row, column=1, value="TOTAL").font = _TOTAL_FONT
    ws_sum.cell(row=sum_total_row, column=2, value="Total Seluruh Kategori").font = _TOTAL_FONT
    ws_sum.cell(row=sum_total_row, column=3, value=f"=SUM(C4:C{sum_total_row - 1})").number_format = "#,##0"
    ws_sum.cell(row=sum_total_row, column=4, value=f"=SUM(D4:D{sum_total_row - 1})").number_format = "#,##0"
    for col_idx in range(1, 5):
        c = ws_sum.cell(row=sum_total_row, column=col_idx)
        c.fill = _TOTAL_FILL
        c.font = _TOTAL_FONT
        c.border = _BORDER

    ws_sum.column_dimensions["A"].width = 18
    ws_sum.column_dimensions["B"].width = 58
    ws_sum.column_dimensions["C"].width = 14
    ws_sum.column_dimensions["D"].width = 22

    # Sheet 3: Panduan_Singkat
    ws_guide = wb.create_sheet("Panduan_Singkat")
    ws_guide.merge_cells("A1:B1")
    b3 = ws_guide.cell(row=1, column=1, value="Panduan Pengisian Template BoQ RenewableX")
    b3.fill = _BANNER_FILL
    b3.font = _BANNER_FONT
    ws_guide.row_dimensions[1].height = 24

    guide_lines = [
        ("1. Level Rekap Paket", "Isi pada level rekap paket atau komponen utama (mis. LOT, SET, UNIT). Tidak perlu merinci komponen kecil seperti baut atau aksesoris kabel."),
        ("2. 9 Kategori EPC Baku", "Gunakan dropdown Kategori: pv, bess, biomass, diesel, electrical_bos, ems_scada, civil_work, indirect_epc, dan non_epc."),
        ("3. Multi-Mata Uang", "Kolom Mata Uang mendukung IDR, USD, dan JPY. Konversi kurs dihitung otomatis pada sheet BoQ_Template maupun saat diunggah ke mesin."),
        ("4. Anti Double-Counting PPN", "Jika harga kontrak pada suatu paket sudah termasuk PPN, aktifkan opsi 'Harga termasuk PPN' pada paket tersebut di aplikasi agar sistem mengekstrak DPP secara otomatis."),
        ("5. Multi-Paket Vendor", "Anda dapat memisahkan file/tabel per paket (mis. Paket 1 Elektrikal, Paket 2 Sipil) beserta persentase Profit/Overhead masing-masing paket."),
    ]
    for idx, (title, desc) in enumerate(guide_lines, start=3):
        c1 = ws_guide.cell(row=idx, column=1, value=title)
        c2 = ws_guide.cell(row=idx, column=2, value=desc)
        c1.font = _HEADER_FONT
        c2.font = _BODY_FONT
        c1.border = _BORDER
        c2.border = _BORDER
        c2.alignment = Alignment(wrap_text=True, vertical="top")
    ws_guide.column_dimensions["A"].width = 28
    ws_guide.column_dimensions["B"].width = 86

    out = BytesIO()
    wb.save(out)
    return out.getvalue()


def _parse_numeric_cell(raw: Any) -> float | None:
    """Mengubah nilai sel angka (numerik atau string berformat ribuan) menjadi float."""
    if raw is None:
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val if math.isfinite(val) else None
    text = str(raw).strip()
    if not text:
        return None
    text = re.sub(r"^(rp|idr|usd|jpy|\$|¥)\s*", "", text, flags=re.IGNORECASE).strip()
    if not text:
        return None
    # Tangani format ribuan koma atau titik secara aman
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        parts = text.split(",")
        if len(parts) > 1 and all(len(p) == 3 for p in parts[1:]):
            text = "".join(parts)
        else:
            text = text.replace(",", ".")
    elif "." in text:
        parts = text.split(".")
        if len(parts) > 2 and all(len(p) == 3 for p in parts[1:]):
            text = "".join(parts)
    try:
        val = float(text)
    except ValueError:
        return None
    return val if math.isfinite(val) else None


def infer_boq_category(item_name: str) -> CapexCategory:
    """Menebak kategori CAPEX EPC awal dari nama item hasil copy-paste."""
    low = item_name.lower()
    if any(k in low for k in ("lahan", "land", "izin", "permit", "konsultasi", "consultancy")):
        return "non_epc"
    if any(k in low for k in ("bess", "baterai", "battery", "pcs", "rack")):
        return "bess"
    if any(k in low for k in ("pv", "modul", "module", "surya", "solar", "inverter")):
        return "pv"
    if any(k in low for k in ("biomass", "biomassa", "boiler", "gasifier", "turbin", "turbine")):
        return "biomass"
    if any(k in low for k in ("genset", "diesel")):
        return "diesel"
    if any(k in low for k in ("trafo", "transformer", "mv", "sutm", "switchgear", "kabel", "cable", "grounding", "petir")):
        return "electrical_bos"
    if any(k in low for k in ("ems", "ppc", "scada", "weather")):
        return "ems_scada"
    if any(k in low for k in ("sipil", "civil", "beton", "concrete", "baja", "steel", "atap", "roof", "pondasi")):
        return "civil_work"
    if any(k in low for k in ("logistik", "logistic", "manajemen", "prelim", "slo", "sertifikasi")):
        return "indirect_epc"
    return "electrical_bos"


def _is_total_or_meta_row(cells: list[Any]) -> bool:
    non_empty = [str(c).strip() for c in cells if c is not None and str(c).strip() != ""]
    if not non_empty:
        return True
    first = non_empty[0].upper()
    second = non_empty[1].upper() if len(non_empty) > 1 else ""
    if first in ("TOTAL", "GRAND TOTAL", "SUBTOTAL") or second.startswith("TOTAL "):
        return True
    if first.startswith("KURS ACUAN") or first.startswith("TEMPLATE BOQ"):
        return True
    return False


def _detect_header_mapping(row_cells: list[Any]) -> dict[str, int] | None:
    lowered = [str(c or "").strip().lower() for c in row_cells]
    mapping: dict[str, int] = {}
    for idx, h in enumerate(lowered):
        if not h:
            continue
        if h in ("kategori", "category", "kode kategori"):
            mapping["category"] = idx
        elif any(k in h for k in ("paket / item", "item", "uraian", "deskripsi", "description")):
            mapping.setdefault("item_name", idx)
        elif h in ("qty", "jumlah", "volume", "kuantitas"):
            mapping["qty"] = idx
        elif h in ("satuan", "unit", "uom"):
            mapping["unit"] = idx
        elif any(k in h for k in ("harga satuan", "unit price", "harga")):
            mapping.setdefault("unit_price", idx)
        elif any(k in h for k in ("mata uang", "currency", "kurs")):
            mapping.setdefault("currency", idx)
        elif "subtotal setara" in h or "total (idr)" in h or "total idr" in h:
            mapping["total_idr"] = idx
        elif h in ("total", "subtotal", "jumlah harga") or "subtotal (mata uang" in h:
            mapping.setdefault("total_orig", idx)
    if "item_name" in mapping and ("qty" in mapping or "unit_price" in mapping):
        return mapping
    return None


def parse_boq_rows(
    rows: list[tuple[int, list[Any]]],
    *,
    fx_idr_per_usd: float = 17_500.0,
    fx_jpy_to_idr: float = 107.58,
    strict_category: bool = True,
) -> dict[str, Any]:
    """Mem-parsing baris tabel BoQ menjadi item ternormalisasi, ringkasan kategori, audit warnings, dan row errors."""
    if fx_idr_per_usd <= 0.0 or fx_jpy_to_idr <= 0.0:
        raise EngineError("invalid_fx_rate", "Kurs USD dan JPY harus > 0.")

    header_map: dict[str, int] | None = None
    data_start_idx = 0
    for idx, (_, cells) in enumerate(rows[:15]):
        detected = _detect_header_mapping(cells)
        if detected is not None:
            header_map = detected
            data_start_idx = idx + 1
            break

    has_category_col = header_map is not None and "category" in header_map
    if header_map is None:
        # Fallback tanpa baris header (mis. paste langsung 4..6 kolom)
        sample_cells = next((c for _, c in rows if not _is_total_or_meta_row(c)), [])
        if len(sample_cells) >= 6 and str(sample_cells[0] or "").strip().lower() in CAPEX_CATEGORIES:
            header_map = {"category": 0, "item_name": 1, "qty": 2, "unit": 3, "unit_price": 4, "currency": 5}
            has_category_col = True
        else:
            header_map = {"item_name": 0, "qty": 1, "unit": 2, "unit_price": 3, "currency": 4, "total_orig": 5}
            has_category_col = False

    items: list[dict[str, Any]] = []
    row_errors: list[dict[str, Any]] = []
    audit_warnings: list[dict[str, Any]] = []
    category_subtotals_idr: dict[str, float] = {c: 0.0 for c in CAPEX_CATEGORIES}

    for row_num, cells in rows[data_start_idx:]:
        if _is_total_or_meta_row(cells):
            continue

        def _get(key: str) -> Any:
            col = header_map.get(key)  # type: ignore[union-attr]
            if col is None or col >= len(cells):
                return None
            return cells[col]

        item_name = str(_get("item_name") or "").strip()
        qty_raw = _get("qty")
        unit_raw = str(_get("unit") or "LOT").strip() or "LOT"
        price_raw = _get("unit_price")
        curr_raw = str(_get("currency") or "IDR").strip().upper() or "IDR"
        cat_raw = str(_get("category") or "").strip().lower() if has_category_col else ""

        # Abaikan baris kosong template yang hanya punya mata uang default
        if not item_name and qty_raw is None and price_raw is None and not cat_raw:
            continue

        if not item_name:
            row_errors.append({"row": row_num, "reason": "Nama paket/item tidak boleh kosong."})
            continue

        qty = _parse_numeric_cell(qty_raw)
        if qty is None or qty < 0.0:
            row_errors.append({"row": row_num, "reason": f"Qty tidak valid atau negatif: '{qty_raw}'."})
            continue

        unit_price = _parse_numeric_cell(price_raw)
        if unit_price is None or unit_price < 0.0:
            row_errors.append({"row": row_num, "reason": f"Harga satuan tidak valid atau negatif: '{price_raw}'."})
            continue

        if curr_raw not in SUPPORTED_CURRENCIES:
            row_errors.append(
                {"row": row_num, "reason": f"Mata uang tidak dikenal: '{curr_raw}' (gunakan IDR, USD, atau JPY)."}
            )
            continue

        category_inferred = False
        if has_category_col:
            if cat_raw not in CAPEX_CATEGORIES:
                if strict_category:
                    row_errors.append(
                        {"row": row_num, "reason": f"Kategori '{cat_raw}' tidak termasuk dalam 9 kategori EPC baku."}
                    )
                    continue
                category = infer_boq_category(item_name)
                category_inferred = True
            else:
                category = cat_raw  # type: ignore[assignment]
        else:
            category = infer_boq_category(item_name)
            category_inferred = True

        subtotal_orig = qty * unit_price
        subtotal_idr = convert_to_idr(subtotal_orig, curr_raw, fx_idr_per_usd, fx_jpy_to_idr)

        # Audit selisih terhadap kolom total opsional dari sumber (> Rp 1)
        total_idr_cell = _parse_numeric_cell(_get("total_idr"))
        total_orig_cell = _parse_numeric_cell(_get("total_orig"))
        if total_idr_cell is not None:
            diff_idr = abs(total_idr_cell - subtotal_idr)
            if diff_idr > 1.0:
                audit_warnings.append(
                    {
                        "row": row_num,
                        "item_name": item_name,
                        "expected_idr": round(subtotal_idr, 2),
                        "reported_idr": round(total_idr_cell, 2),
                        "diff_idr": round(diff_idr, 2),
                        "message": f"Baris {row_num} ({item_name}): selisih total Rp {diff_idr:,.2f} dibanding hitung ulang qty * harga satuan.",
                    }
                )
        elif total_orig_cell is not None:
            reported_idr = convert_to_idr(total_orig_cell, curr_raw, fx_idr_per_usd, fx_jpy_to_idr)
            diff_idr = abs(reported_idr - subtotal_idr)
            if diff_idr > 1.0:
                audit_warnings.append(
                    {
                        "row": row_num,
                        "item_name": item_name,
                        "expected_idr": round(subtotal_idr, 2),
                        "reported_idr": round(reported_idr, 2),
                        "diff_idr": round(diff_idr, 2),
                        "message": f"Baris {row_num} ({item_name}): selisih total Rp {diff_idr:,.2f} dibanding hitung ulang qty * harga satuan.",
                    }
                )

        category_subtotals_idr[category] += subtotal_idr
        items.append(
            {
                "category": category,
                "item_name": item_name,
                "qty": qty,
                "unit": unit_raw,
                "unit_price": unit_price,
                "currency": curr_raw,
                "subtotal_orig": round(subtotal_orig, 2),
                "subtotal_idr": round(subtotal_idr, 2),
                "category_inferred": category_inferred,
            }
        )

    return {
        "items": items,
        "category_subtotals_idr": {k: round(v, 2) for k, v in category_subtotals_idr.items()},
        "total_idr": round(sum(category_subtotals_idr.values()), 2),
        "audit_warnings": audit_warnings,
        "row_errors": row_errors,
    }


def parse_boq_xlsx_bytes(
    data: bytes,
    *,
    fx_idr_per_usd: float = 17_500.0,
    fx_jpy_to_idr: float = 107.58,
) -> dict[str, Any]:
    """Mem-parsing file BoQ .xlsx (sheet BoQ_Template atau sheet pertama)."""
    try:
        wb = load_workbook(BytesIO(data), data_only=True)
    except Exception as exc:
        raise EngineError("invalid_boq_file", f"Gagal membaca file .xlsx: {exc}") from exc

    ws = wb["BoQ_Template"] if "BoQ_Template" in wb.sheetnames else wb.active
    rows: list[tuple[int, list[Any]]] = []
    for row_idx, row_vals in enumerate(ws.iter_rows(values_only=True), start=1):
        rows.append((row_idx, list(row_vals)))
    return parse_boq_rows(
        rows,
        fx_idr_per_usd=fx_idr_per_usd,
        fx_jpy_to_idr=fx_jpy_to_idr,
        strict_category=True,
    )


def parse_boq_text(
    text: str,
    *,
    fx_idr_per_usd: float = 17_500.0,
    fx_jpy_to_idr: float = 107.58,
    strict_category: bool = False,
) -> dict[str, Any]:
    """Mem-parsing teks BoQ dari file CSV maupun hasil copy-paste tabel (TSV/CSV)."""
    cleaned = text.lstrip("\ufeff")
    lines = [ln for ln in cleaned.splitlines() if ln.strip()]
    if not lines:
        return {
            "items": [],
            "category_subtotals_idr": {c: 0.0 for c in CAPEX_CATEGORIES},
            "total_idr": 0.0,
            "audit_warnings": [],
            "row_errors": [],
        }

    rows: list[tuple[int, list[Any]]] = []
    if "\t" in lines[0] or any("\t" in ln for ln in lines[:5]):
        for row_idx, ln in enumerate(lines, start=1):
            rows.append((row_idx, [cell.strip() for cell in ln.split("\t")]))
    else:
        delimiter = ";" if lines[0].count(";") > lines[0].count(",") else ","
        reader = csv.reader(StringIO("\n".join(lines)), delimiter=delimiter)
        for row_idx, row_vals in enumerate(reader, start=1):
            rows.append((row_idx, list(row_vals)))

    return parse_boq_rows(
        rows,
        fx_idr_per_usd=fx_idr_per_usd,
        fx_jpy_to_idr=fx_jpy_to_idr,
        strict_category=strict_category,
    )
