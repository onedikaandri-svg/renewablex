"use client";

import { useEffect, useRef, useState } from "react";
import Chart from "@/components/Chart";
import Sensitivity from "@/components/Sensitivity";
import AppWorkspaceShell from "@/components/hybrid/AppWorkspaceShell";
import PageHeader from "@/components/hybrid/PageHeader";
import ParameterProvenanceIcon from "@/components/hybrid/ParameterProvenanceIcon";
import UnifiedKpiCard, { type UnifiedKpiItem } from "@/components/hybrid/UnifiedKpiCard";
import { IconChevronDown, IconDownload } from "@/components/Icons";
import { ApiError, runPreliminary, type IrrStatus, type PVResponse } from "@/lib/api";
import { buildRequest, byVisualOrder, DEFAULTS, EMPTY, GROUPS, idOf, isVisible, labelOf, type Values } from "@/lib/form";
import { disclaimerId, fmt, money, slowEngineNoteFor } from "@/lib/format";
import { translateDetailText, translateWarning } from "@/lib/errors-id";
import { tr, usePreferences } from "@/lib/preferences";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "invalid"; messages: string[] }
  | { kind: "failed"; message: string }
  | { kind: "done"; res: PVResponse; body: unknown };

const IRR_NOTE: Record<IrrStatus, string> = {
  ok: "sebelum pajak, tanpa pendanaan",
  no_sign_change: "Tidak ada IRR: arus kas tidak berganti tanda",
  ambiguous: "IRR ambigu: berganti tanda lebih dari sekali",
  not_found: "IRR di luar rentang -99% sampai 10.000%",
};

function focusFirst(...ids: string[]) {
  requestAnimationFrame(() => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        return;
      }
    }
  });
}

export default function Page() {
  const { lang } = usePreferences();
  const [values, setValues] = useState<Values>(DEFAULTS);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<State>({ kind: "idle" });
  const [notice, setNotice] = useState("");
  const [slow, setSlow] = useState(false);
  const [assumptionsOpen, setAssumptionsOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (state.kind !== "loading") {
      setSlow(false);
      return;
    }
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [state.kind]);

  function reject(fields: Record<string, string>, general: string[]) {
    const keys = byVisualOrder(Object.keys(fields));
    setNotice("");
    setErrors(fields);
    setState({ kind: "invalid", messages: [...keys.map((k) => `${labelOf(k)}: ${fields[k]}`), ...general] });
    setAssumptionsOpen(true);
    focusFirst(...keys.map(idOf), "invalid-box");
  }

  async function submit() {
    const { body, errors: local } = buildRequest(values);
    if (Object.keys(local).length) return reject(local, []);
    setErrors({});
    setNotice("");
    setState({ kind: "loading" });
    try {
      setState({ kind: "done", res: await runPreliminary(body), body });
      focusFirst("h-out");
    } catch (err) {
      if (err instanceof ApiError) reject(err.problems.fields, err.problems.general);
      else {
        setState({
          kind: "failed",
          message: err instanceof Error ? err.message : tr(lang, "An error occurred.", "Ada kendala saat menghitung.", "エラーが発生しました。"),
        });
      }
    }
  }

  function handleReset() {
    setValues(EMPTY);
    setErrors({});
    setState({ kind: "idle" });
    setNotice(tr(lang, "Form cleared.", "Form sudah dikosongkan.", "フォームをクリアしました。"));
    focusFirst("project-project_name");
  }

  const sidebarForm = (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (state.kind !== "loading") void submit();
      }}
      style={{ display: "flex", flexDirection: "column", gap: "0.875rem" }}
    >
      {GROUPS.map((g) => (
        <div key={g.title} className="wm-drawer-section" style={{ paddingBottom: "0.75rem" }}>
          <h3 className="wm-h3" style={{ marginBottom: "0.5rem" }}>{g.title}</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {g.fields.filter((f) => isVisible(f, values)).map((f) => {
              const id = idOf(f.key);
              const err = errors[f.key];
              const common = {
                id,
                name: id,
                value: values[f.key] ?? "",
                "aria-required": true,
                "aria-invalid": Boolean(err),
                "aria-describedby": `e-${id}`,
              };
              return (
                <div className="wm-field" key={f.key}>
                  <div className="wm-field-label-row">
                    <label htmlFor={id}>
                      {f.label}
                      {f.unit && <span className="wm-caption"> ({f.unit})</span>}
                    </label>
                    <ParameterProvenanceIcon
                      source={values[f.key] === DEFAULTS[f.key] ? "default" : "user"}
                      note={values[f.key] === DEFAULTS[f.key] ? "Contoh dari examples/sample-pv-project.json" : "Input pengguna"}
                    />
                  </div>
                  {f.kind === "select" ? (
                    <select
                      {...common}
                      className="wm-select"
                      onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
                    >
                      {f.options?.map(([v, l]) => (
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...common}
                      className="wm-input"
                      type={f.kind}
                      inputMode={f.kind === "number" ? "decimal" : undefined}
                      step={f.kind === "number" ? "any" : undefined}
                      onChange={(e) => setValues((p) => ({ ...p, [f.key]: e.target.value }))}
                    />
                  )}
                  {err && <p className="err" id={`e-${id}`} style={{ margin: 0, fontSize: "0.75rem" }}>{err}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <button
        type="button"
        className="wm-btn-outlined"
        disabled={state.kind === "loading"}
        onClick={handleReset}
      >
        {tr(lang, "Clear Form", "Kosongkan Form", "フォームをクリア")}
      </button>
    </form>
  );

  const res = state.kind === "done" ? state.res : null;
  const life = res ? res.annual_results.length - 1 : 25;
  const isViable = res ? res.npv_amount >= 0 : false;

  const displayWarnings = res
    ? res.warning_codes && res.warning_codes.length > 0
      ? res.warning_codes.map((code) => translateWarning(code))
      : res.warnings.map((msg) => translateDetailText(msg))
    : [];

  const kpiItems: UnifiedKpiItem[] = res
    ? [
        {
          label: tr(lang, "Year 1 Generation", "Produksi Tahun 1", "初年度発電量"),
          value: `${fmt(res.year_1_energy_kwh / 1000, 0)} MWh`,
          sub: `${fmt(res.year_1_energy_kwh)} kWh/thn`,
        },
        {
          label: `NPV (${life} thn)`,
          value: money(res.npv_amount, res.currency_code),
          sub: `${life} tahun masa pakai`,
        },
        {
          label: "IRR",
          value: res.project_irr_fraction === null ? "Tidak tersedia" : `${fmt(res.project_irr_fraction * 100, 1)}%`,
          sub: IRR_NOTE[res.irr_status],
        },
        {
          label: tr(lang, "Simple Payback", "Balik Modal", "回収期間"),
          value: res.simple_payback_years === null ? "Belum kembali" : `${fmt(res.simple_payback_years, 1)} thn`,
          badge: {
            label: isViable ? tr(lang, "Viable", "Layak", "採算性あり") : tr(lang, "Unviable", "Belum Layak", "採算性なし"),
            tone: isViable ? "viable" : "unviable",
          },
        },
      ]
    : [];

  return (
    <AppWorkspaceShell
      isParameterOpen={assumptionsOpen}
      sidebar={sidebarForm}
      sidebarTitle={tr(lang, "Project Assumptions", "Asumsi Proyek", "プロジェクト前提条件")}
      sidebarSubtitle={tr(lang, "Input parameters for quick PV screening", "Input parameter untuk screening cepat PLTS", "太陽光簡易試算の入力パラメータ")}
      sidebarApplyLabel={
        state.kind === "loading"
          ? tr(lang, "Calculating...", "Menghitung...", "計算中...")
          : tr(lang, "Calculate Estimate", "Hitung Estimasi", "試算を実行")
      }
      sidebarApplyDisabled={state.kind === "loading"}
      onCloseSidebar={() => setAssumptionsOpen(false)}
      onApplySidebar={() => void submit()}
      triggerRef={triggerRef}
    >
      <PageHeader
        title={tr(lang, "Quick PV Screening", "Screening Cepat PLTS", "太陽光簡易試算")}
        infoLabel={tr(lang, "Methodology and assumptions info", "Info metodologi dan asumsi", "計算手法と前提条件")}
        infoContent={
          <>
            <strong style={{ fontSize: "0.875rem", fontWeight: 600 }}>
              {tr(lang, "Preliminary Pre-Tax Screening", "Estimasi Awal Sebelum Pajak", "税引前初期試算")}
            </strong>
            <p className="note" style={{ fontSize: "0.75rem" }}>
              {tr(
                lang,
                "Pre-filled with illustrative sample values from examples/sample-pv-project.json. Formulas follow docs/calculation-methodology.md on the RenewableX backend engine.",
                "Form diisi angka contoh dari examples/sample-pv-project.json. Rumus mengacu ke docs/calculation-methodology.md dan dihitung oleh mesin backend RenewableX.",
                "examples/sample-pv-project.json のサンプル値が初期入力されています。計算式は docs/calculation-methodology.md に準拠します。",
              )}
            </p>
            {res && (
              <p className="wm-mono" style={{ margin: 0 }}>
                v{res.engine_version} | metodologi v{res.methodology_version}
              </p>
            )}
          </>
        }
        statusSlot={
          res ? (
            <span className={`wm-status-pill ${isViable ? "wm-pill-viable" : "wm-pill-unviable"}`}>
              {isViable ? tr(lang, "Viable", "Layak", "採算性あり") : tr(lang, "Unviable", "Belum Layak", "採算性なし")}
            </span>
          ) : undefined
        }
        parameterOpen={assumptionsOpen}
        parameterLabel={tr(lang, "Assumptions", "Asumsi", "前提条件")}
        parameterTriggerRef={triggerRef}
        onToggleParameter={() => setAssumptionsOpen((prev) => !prev)}
        primaryAction={
          <button
            type="button"
            className="wm-btn-charcoal"
            disabled={!res}
            onClick={() => window.print()}
          >
            <IconDownload size={14} />
            <span>{tr(lang, "Export PDF", "Ekspor PDF", "PDF出力")}</span>
          </button>
        }
      />

      <div id="h-out" tabIndex={-1}>
        {state.kind === "loading" && (
          <div className="state" role="status" style={{ borderRadius: "16px", marginBottom: "16px" }}>
            <p>{tr(lang, "Calculating cash flows...", "Menghitung arus kas...", "キャッシュフローを計算中...")}</p>
            {slow && <p className="note" style={{ marginTop: "0.5rem" }}>{slowEngineNoteFor(lang)}</p>}
          </div>
        )}

        {state.kind !== "loading" && notice && (
          <p className="note" style={{ marginBottom: "12px" }}>{notice}</p>
        )}

        {state.kind === "idle" && (
          <div className="state" style={{ borderRadius: "16px" }}>
            <h2 className="wm-h2" style={{ marginBottom: "0.35rem" }}>
              {tr(lang, "No results yet", "Belum ada hasil hitungan", "まだ試算結果がありません")}
            </h2>
            <p>
              {tr(
                lang,
                'Check the assumptions in the left panel and press "Calculate Estimate" to view NPV, IRR, payback, and lifetime cash flows.',
                'Periksa asumsi di panel kiri lalu klik "Hitung Estimasi" untuk menampilkan NPV, IRR, balik modal, dan grafik arus kas.',
                '左パネルの前提条件を確認し、「試算を実行」を押すと結果が表示されます。',
              )}
            </p>
            <div style={{ marginTop: "0.875rem" }}>
              <button type="button" className="wm-btn-charcoal" onClick={() => void submit()}>
                {tr(lang, "Calculate Estimate", "Hitung Estimasi", "試算を実行")}
              </button>
            </div>
          </div>
        )}

        {state.kind === "invalid" && (
          <div className="state bad" role="alert" id="invalid-box" tabIndex={-1} style={{ borderRadius: "16px", marginBottom: "16px" }}>
            <h3 className="wm-h3">{tr(lang, "Invalid input values", "Ada isian yang belum valid", "入力内容にエラーがあります")}</h3>
            <ul>{state.messages.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}

        {state.kind === "failed" && (
          <div className="state bad" role="alert" style={{ borderRadius: "16px", marginBottom: "16px" }}>
            <h3 className="wm-h3">{tr(lang, "Calculation engine unreachable", "Mesin hitung belum bisa dihubungi", "計算エンジンに接続できません")}</h3>
            <p>{state.message}</p>
          </div>
        )}

        {res && state.kind === "done" && (
          <>
            {displayWarnings.length > 0 && (
              <div className="warn" role="note" style={{ borderRadius: "16px", marginBottom: "16px" }}>
                <h3 className="wm-h3">{tr(lang, "Attention", "Perhatian", "注意")}</h3>
                <ul>{displayWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}

            <UnifiedKpiCard
              items={kpiItems}
              ariaLabel={tr(lang, "Quick PV summary metrics", "Ringkasan metrik screening PLTS", "太陽光簡易試算サマリー")}
            />

            <section className="wm-chart-card" aria-labelledby="wm-pv-chart-title">
              <div className="wm-chart-head">
                <h2 id="wm-pv-chart-title" className="wm-h2">
                  {tr(lang, `Cumulative Cash Flow (${life} Years)`, `Arus Kas Kumulatif (${life} Tahun)`, `累積キャッシュフロー (${life}年間)`)}
                </h2>
                <span className="wm-status-pill wm-pill-neutral wm-mono">
                  {res.currency_code} | Miliar
                </span>
              </div>
              <Chart rows={res.annual_results} currency={res.currency_code} />
            </section>

            <section className="wm-accordion">
              <button
                type="button"
                className="wm-accordion-trigger"
                aria-expanded={detailsOpen}
                aria-controls="wm-pv-details-panel"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span className="wm-accordion-left">
                  <IconChevronDown size={15} />
                  <span className="wm-h3">
                    {tr(lang, "Detailed Analysis & Annual Cash Flow", "Rincian Analisis & Arus Kas Tahunan", "詳細分析・年次キャッシュフロー")}
                  </span>
                </span>
                <span className="wm-accordion-summary wm-mono">
                  {tr(lang, `Show ${life} years`, `Tampilkan ${life} tahun`, `${life}年分を表示`)}
                </span>
              </button>

              {detailsOpen && (
                <div id="wm-pv-details-panel" className="wm-accordion-body" style={{ paddingTop: "1rem", display: "flex", flexDirection: "column", gap: "1.25rem" }}>
                  <div className="tw" tabIndex={0} role="region" aria-label="Tabel hasil per tahun, bisa digulir">
                    <table>
                      <caption>Hasil per tahun, dalam {res.currency_code} dan kWh</caption>
                      <thead>
                        <tr>
                          <th scope="col">Tahun</th>
                          <th scope="col">Energi (kWh)</th>
                          <th scope="col">Pendapatan ({res.currency_code})</th>
                          <th scope="col">OPEX ({res.currency_code})</th>
                          <th scope="col">Arus kas ({res.currency_code})</th>
                          <th scope="col">Kumulatif ({res.currency_code})</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {res.annual_results.map((r) => (
                          <tr key={r.year}>
                            <th scope="row">{r.year}</th>
                            <td>{fmt(r.energy_kwh)}</td>
                            <td>{fmt(r.revenue)}</td>
                            <td>{fmt(r.opex)}</td>
                            <td className={r.cash_flow >= 0 ? "num-pos" : "num-neg"}>{fmt(r.cash_flow)}</td>
                            <td className={r.cumulative_cash_flow >= 0 ? "num-pos" : "num-neg"}>{fmt(r.cumulative_cash_flow)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <Sensitivity request={state.body} />

                  <p className="wm-caption">
                    {disclaimerId(res.scope)} Mesin v{res.engine_version}, metodologi v{res.methodology_version}, dihitung {res.calculated_at}.
                  </p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppWorkspaceShell>
  );
}
