"""Resolver terpusat Otoritas Mode Tunggal dan validasi pre-flight terstruktur."""

from dataclasses import asdict, dataclass
from typing import Any, Literal

from app.errors import EngineError
from app.hybrid.capex_boq import (
    BoqLineItemData,
    BoqPackageData,
    ComponentCapexBreakdownData,
    calculate_capex,
)
from app.hybrid.components import ActiveComponents, resolve_active_components
from app.hybrid.electrical_network import evaluate_electrical_network


@dataclass(frozen=True)
class EffectiveModeSummary:
    topology_mode: Literal["simple", "sld_detail"]
    capex_input_mode: str
    finance_mode: str
    load_mode: str
    horizon_mode: Literal["single_year", "multi_year"]


@dataclass(frozen=True)
class ValidationIssueItem:
    code: str
    step: int
    sub_tab: str | None
    field: str | None
    msg: str
    suggested_multiplier: int | None = None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "code": self.code,
            "step": self.step,
            "sub_tab": self.sub_tab,
            "field": self.field,
            "msg": self.msg,
        }
        if self.suggested_multiplier is not None:
            out["suggested_multiplier"] = self.suggested_multiplier
        return out


@dataclass(frozen=True)
class EffectiveSystemResult:
    active: ActiveComponents
    effective_mode: EffectiveModeSummary
    effective_ppa_tariff_idr_per_kwh: float | None
    errors: tuple[ValidationIssueItem, ...]
    warnings: tuple[ValidationIssueItem, ...]

    @property
    def status(self) -> Literal["ready", "warning", "blocked"]:
        if self.errors:
            return "blocked"
        if self.warnings:
            return "warning"
        return "ready"


def _resolve_active_from_sld(req: Any) -> tuple[ActiveComponents, list[ValidationIssueItem]]:
    """Menurunkan himpunan komponen aktif 100% dari graf SLD Detail."""
    errors: list[ValidationIssueItem] = []
    net = req.simulation.electrical_network
    if net is None:
        errors.append(
            ValidationIssueItem(
                code="missing_electrical_network",
                step=4,
                sub_tab=None,
                field="simulation.electrical_network",
                msg="electrical_network wajib diisi saat topology_mode adalah sld_detail.",
            )
        )
        return (
            ActiveComponents(
                pv=False,
                bess=False,
                biomass=False,
                diesel=False,
                grid=False,
                pv_kwp=0.0,
                bess_kwh=0.0,
                bess_kw=0.0,
                biomass_kwe=0.0,
                diesel_kwe=0.0,
            ),
            errors,
        )

    net_dict = net.model_dump() if hasattr(net, "model_dump") else dict(net)
    source_nodes = list(net_dict.get("source_nodes") or [])
    cables_list = list(net_dict.get("cables") or [])
    main_id = str(net_dict.get("main_outgoing_node_id") or "")

    from app.hybrid.electrical_network import _find_path_to_target

    def _is_connected_to_main(node_id: str, kind: str) -> bool:
        if not main_id or node_id == main_id:
            return bool(main_id and node_id == main_id)
        if _find_path_to_target(node_id, main_id, cables_list) is not None:
            return True
        if kind in ("load", "grid") and _find_path_to_target(main_id, node_id, cables_list) is not None:
            return True
        return False

    by_kind: dict[str, list[dict[str, Any]]] = {}
    for sn in source_nodes:
        by_kind.setdefault(str(sn.get("kind", "")), []).append(sn)

    def _resolve_sld_kind(kind: str, comp_enabled: bool, comp_cap: float) -> tuple[bool, float]:
        nodes = by_kind.get(kind, [])
        if not nodes:
            return False, 0.0
        connected_nodes = [n for n in nodes if _is_connected_to_main(str(n.get("id", "")), kind)]
        if not connected_nodes:
            # Jika node tidak terhubung dan komponen non-aktif di form, abaikan node non-aktif tsb
            if not comp_enabled:
                return False, 0.0
            # Jika komponen diaktifkan tapi kabel terputus, biarkan SLD validator melaporkan disconnected_node
            explicit = [float(n["rated_kw"]) for n in nodes if n.get("rated_kw") is not None]
            cap = comp_cap if comp_cap > 0.0 else (sum(explicit) if explicit else 0.0)
            return cap > 0.0, max(cap, 0.0)
        explicit = [float(n["rated_kw"]) for n in connected_nodes if n.get("rated_kw") is not None]
        if kind == "pv" and comp_cap > 0.0:
            return True, comp_cap
        if explicit:
            total = sum(explicit)
            if total > 0.0:
                return True, total
        return comp_cap > 0.0, max(comp_cap, 0.0)

    pv_comp_enabled = bool(req.components.pv is not None and req.components.pv.enabled)
    pv_comp_cap = float(req.components.pv.capacity_kwp) if req.components.pv is not None else 0.0
    pv_active, pv_kwp = _resolve_sld_kind("pv", pv_comp_enabled, pv_comp_cap)

    bess_nodes = by_kind.get("bess", [])
    bess_comp_enabled = bool(req.components.bess is not None and req.components.bess.enabled)
    bess_connected = [n for n in bess_nodes if _is_connected_to_main(str(n.get("id", "")), "bess")]
    if bess_connected or (bess_nodes and bess_comp_enabled):
        bess_kwh = float(req.components.bess.nominal_capacity_kwh) if req.components.bess is not None else 0.0
        explicit_bess_kw = [float(n["rated_kw"]) for n in (bess_connected or bess_nodes) if n.get("rated_kw") is not None]
        bess_kw = sum(explicit_bess_kw) if explicit_bess_kw else (
            max(
                float(req.components.bess.max_charge_kw or 0.0),
                float(req.components.bess.max_discharge_kw or 0.0),
            )
            if req.components.bess is not None
            else 0.0
        )
        if bess_kwh <= 0.0 and bess_kw > 0.0:
            bess_kwh = bess_kw * 2.0
        bess_active = bess_kwh > 0.0
    else:
        bess_active = False
        bess_kwh = 0.0
        bess_kw = 0.0

    bio_comp_enabled = bool(req.components.biomass is not None and req.components.biomass.enabled)
    bio_comp_cap = float(req.components.biomass.rated_capacity_kw or 0.0) if req.components.biomass is not None else 0.0
    bio_active, bio_kw = _resolve_sld_kind("biomass", bio_comp_enabled, bio_comp_cap)

    dsl_comp_enabled = bool(req.components.diesel is not None and req.components.diesel.enabled)
    dsl_comp_cap = float(req.components.diesel.rated_capacity_kw or 0.0) if req.components.diesel is not None else 0.0
    dsl_active, dsl_kw = _resolve_sld_kind("diesel", dsl_comp_enabled, dsl_comp_cap)

    grid_nodes = by_kind.get("grid", [])
    grid_connected = [n for n in grid_nodes if _is_connected_to_main(str(n.get("id", "")), "grid")]
    grid_active = bool(grid_connected) and bool(req.simulation.dispatch_params.allow_grid_import)

    active = ActiveComponents(
        pv=pv_active,
        bess=bess_active,
        biomass=bio_active,
        diesel=dsl_active,
        grid=grid_active,
        pv_kwp=pv_kwp if pv_active else 0.0,
        bess_kwh=bess_kwh if bess_active else 0.0,
        bess_kw=bess_kw if bess_active else 0.0,
        biomass_kwe=bio_kw if bio_active else 0.0,
        diesel_kwe=dsl_kw if dsl_active else 0.0,
    )

    peak_map: dict[str, float] = {}
    if active.pv:
        peak_map["pv"] = active.pv_kwp
    if active.bess:
        peak_map["bess"] = active.bess_kw
    if active.biomass:
        peak_map["biomass"] = active.biomass_kwe
    if active.diesel:
        peak_map["diesel"] = active.diesel_kwe
    peak_load = float(req.load_profile.peak_load_kw or 0.0)
    if peak_load > 0.0:
        peak_map["load"] = peak_load

    active_sld = set(active.active_all) | {"load"}
    elec_eval = evaluate_electrical_network(
        net_dict,
        component_peak_kw=peak_map,
        active_components=active_sld,
    )
    structural_sld_codes = {
        "missing_main_outgoing_node",
        "invalid_edge_reference",
        "self_loop_edge",
        "network_cycle_detected",
        "disconnected_node",
        "voltage_mismatch",
        "invalid_component_mapping",
    }
    for err in elec_eval["summary"]["validation"]["errors"]:
        if str(err["code"]) in structural_sld_codes:
            errors.append(
                ValidationIssueItem(
                    code=str(err["code"]),
                    step=4,
                    sub_tab=None,
                    field="simulation.electrical_network",
                    msg=str(err["message"]),
                )
            )

    return active, errors


def resolve_effective_system(req: Any) -> EffectiveSystemResult:
    """Menentukan mode aktif tunggal, komponen efektif, serta daftar error dan warning pre-flight."""
    errors: list[ValidationIssueItem] = []
    warnings: list[ValidationIssueItem] = []

    topology_mode: Literal["simple", "sld_detail"] = req.simulation.topology_mode
    if topology_mode == "sld_detail":
        active, sld_errors = _resolve_active_from_sld(req)
        errors.extend(sld_errors)
    else:
        active = resolve_active_components(
            req.components,
            allow_grid_import=req.simulation.dispatch_params.allow_grid_import,
        )

    if not active.has_active_source:
        errors.append(
            ValidationIssueItem(
                code="no_active_component",
                step=4,
                sub_tab=None,
                field="components",
                msg="Minimal satu sumber energi (PV, Biomass, Diesel, atau Grid Import) harus aktif dengan kapasitas > 0.",
            )
        )

    # Validasi mode beban aktif saja
    lp = req.load_profile
    if lp.mode == "csv":
        if not lp.csv_text or not lp.csv_text.strip():
            errors.append(
                ValidationIssueItem(
                    code="load_csv_required",
                    step=3,
                    sub_tab=None,
                    field="load_profile.csv_text",
                    msg="Isi berkas CSV beban wajib disediakan untuk mode csv.",
                )
            )
    else:
        if lp.base_load_kw is not None and lp.base_load_kw < 0.0:
            errors.append(
                ValidationIssueItem(
                    code="invalid_load_profile",
                    step=3,
                    sub_tab=None,
                    field="load_profile.base_load_kw",
                    msg="base_load_kw tidak boleh negatif.",
                )
            )
        if lp.peak_load_kw is not None and lp.peak_load_kw <= 0.0:
            errors.append(
                ValidationIssueItem(
                    code="invalid_load_profile",
                    step=3,
                    sub_tab=None,
                    field="load_profile.peak_load_kw",
                    msg="peak_load_kw harus lebih besar dari 0.",
                )
            )
        if (
            lp.base_load_kw is not None
            and lp.peak_load_kw is not None
            and lp.base_load_kw > lp.peak_load_kw
        ):
            errors.append(
                ValidationIssueItem(
                    code="invalid_load_profile",
                    step=3,
                    sub_tab=None,
                    field="load_profile.base_load_kw",
                    msg="base_load_kw tidak boleh melebihi peak_load_kw.",
                )
            )

    fin = req.finance
    capex_mode = fin.capex_input_mode if fin is not None else "unit_rate"
    finance_mode = fin.finance_mode if fin is not None else "simple"
    horizon_mode: Literal["single_year", "multi_year"] = (
        "multi_year"
        if (req.simulation.project_lifetime_years > 1 or (fin is not None and fin.enable_multi_year_degradation))
        else "single_year"
    )

    effective_ppa_tariff: float | None = None
    if fin is not None:
        # Aturan wajib Off-Grid: tarif jual listrik / PPA wajib > 0
        if not active.grid:
            effective_ppa_tariff = (
                float(fin.ppa_tariff_idr_per_kwh)
                if fin.ppa_tariff_idr_per_kwh is not None
                else float(fin.electricity_tariff_per_kwh)
            )
            if effective_ppa_tariff <= 0.0:
                errors.append(
                    ValidationIssueItem(
                        code="offgrid_ppa_tariff_required",
                        step=6,
                        sub_tab="tarif_om",
                        field="ppa_tariff_idr_per_kwh",
                        msg="Mode Off-Grid aktif: Tarif Jual Listrik (PPA) wajib diisi (> 0) agar perhitungan kelayakan finansial dapat dijalankan.",
                    )
                )

        # Validasi Project Finance hanya jika finance_mode == "project_finance" dan debt_ratio > 0
        if finance_mode == "project_finance":
            jcm_r = float(fin.jcm_grant_ratio)
            eq_r = float(fin.equity_ratio)
            debt_r = (1.0 - jcm_r - eq_r) if fin.debt_ratio is None else float(fin.debt_ratio)
            if abs((jcm_r + eq_r + debt_r) - 1.0) > 1e-6:
                errors.append(
                    ValidationIssueItem(
                        code="invalid_finance_config",
                        step=6,
                        sub_tab="pembiayaan",
                        field="finance.debt_ratio",
                        msg="Total rasio pendanaan (JCM/Grant + Debt + Equity) harus tepat 100%.",
                    )
                )
            if debt_r > 1e-9 and int(fin.loan_tenor_years) <= 0:
                errors.append(
                    ValidationIssueItem(
                        code="invalid_finance_config",
                        step=6,
                        sub_tab="pembiayaan",
                        field="finance.loan_tenor_years",
                        msg="loan_tenor_years wajib >= 1 jika porsi utang (debt_ratio) lebih besar dari 0.",
                    )
                )

        # Soft warnings CAPEX (hanya untuk mode CAPEX aktif & komponen aktif)
        bd_data = (
            ComponentCapexBreakdownData(**fin.component_capex_breakdown.model_dump())
            if fin.component_capex_breakdown is not None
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
                for pkg in fin.boq_packages
            )
            if fin.boq_packages is not None
            else None
        )
        try:
            capex_res = calculate_capex(
                capex_input_mode=capex_mode,
                pv_kwp=active.pv_kwp,
                bess_kwh=active.bess_kwh,
                bess_kw=active.bess_kw,
                biomass_kwe=active.biomass_kwe,
                diesel_kwe=active.diesel_kwe,
                pv_capex=fin.pv_capex if active.pv else 0.0,
                pv_capex_per_kwp=fin.pv_capex_per_kwp if active.pv else 0.0,
                bess_capex=fin.bess_capex if active.bess else 0.0,
                bess_capex_per_kwh=fin.bess_capex_per_kwh if active.bess else 0.0,
                biomass_capex=fin.biomass_capex if active.biomass else 0.0,
                biomass_capex_per_kw=fin.biomass_capex_per_kw if active.biomass else 0.0,
                diesel_capex=fin.diesel_capex if active.diesel else 0.0,
                diesel_capex_per_kw=fin.diesel_capex_per_kw if active.diesel else 0.0,
                bos_and_other_capex=fin.bos_and_other_capex,
                land_and_site_capex=fin.land_and_site_capex,
                development_and_consultancy_capex=fin.development_and_consultancy_capex,
                fx_idr_per_usd=fin.fx_idr_per_usd,
                fx_jpy_to_idr=fin.fx_jpy_to_idr,
                contingency_fraction_of_epc=fin.contingency_fraction_of_epc,
                vat_rate=fin.vat_rate,
                capex_vat_creditable_fraction=fin.capex_vat_creditable_fraction,
                component_breakdown=bd_data,
                boq_packages=pkgs_data,
            )
            for w in capex_res.warnings:
                if w.code == "zero_capex_active_component":
                    w_msg = f"CAPEX {w.component.upper()} bernilai Rp 0 (aset eksisting / hibah). Simulasi tetap dapat dijalankan."
                else:
                    w_msg = (
                        f"Unit rate {w.component.upper()} ({w.current_value_idr:,.0f} IDR) terdeteksi di bawah kisaran wajar. "
                        f"Periksa apakah perlu dikalikan {w.suggested_multiplier or 100}x."
                    )
                warnings.append(
                    ValidationIssueItem(
                        code=w.code,
                        step=6,
                        sub_tab="capex_ppn",
                        field=f"finance.{w.component}_capex_per_kw" if w.component in ("biomass", "diesel") else f"finance.{w.component}_capex",
                        msg=w_msg,
                        suggested_multiplier=w.suggested_multiplier,
                    )
                )
        except EngineError as exc:
            errors.append(
                ValidationIssueItem(
                    code=exc.code,
                    step=6,
                    sub_tab="capex_ppn",
                    field="finance",
                    msg=str(exc),
                )
            )

    return EffectiveSystemResult(
        active=active,
        effective_mode=EffectiveModeSummary(
            topology_mode=topology_mode,
            capex_input_mode=capex_mode,
            finance_mode=finance_mode,
            load_mode=lp.mode,
            horizon_mode=horizon_mode,
        ),
        effective_ppa_tariff_idr_per_kwh=effective_ppa_tariff,
        errors=tuple(errors),
        warnings=tuple(warnings),
    )
