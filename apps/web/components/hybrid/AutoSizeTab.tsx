"use client";

import { useState, type FormEvent } from "react";
import { IconCheckCircle, IconSliders, IconZap } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { formatCurrency, formatNumber, slowEngineNoteFor } from "@/lib/format";
import { runHybridAutoSize } from "@/lib/hybrid-api";
import type {
  AutoSizeCandidateRow,
  AutoSizeObjective,
  HybridAutoSizeResponse,
  HybridProjectConfig,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

function objectiveLabel(obj: AutoSizeObjective, lang: "en" | "id" | "ja"): string {
  switch (obj) {
    case "max_npv":
      return tr(lang, "Maximize NPV", "Maksimalkan NPV", "NPV最大化");
    case "min_lcoe":
      return tr(lang, "Minimize LCOE", "Minimalkan LCOE", "LCOE最小化");
    case "min_npc":
      return tr(lang, "Minimize Total NPC", "Minimalkan Total NPC", "総NPC最小化");
    case "max_irr":
      return tr(lang, "Maximize Project IRR", "Maksimalkan IRR Proyek", "IRR最大化");
    case "max_renewable_fraction":
      return tr(lang, "Maximize Renewable Share", "Maksimalkan Porsi Terbarukan", "再エネ比率最大化");
  }
}

function ParetoScatterSvg({
  candidates,
  pareto,
  recommendedId,
  currency,
  lang,
}: {
  candidates: AutoSizeCandidateRow[];
  pareto: AutoSizeCandidateRow[];
  recommendedId: string | null;
  currency: string;
  lang: "en" | "id" | "ja";
}) {
  const feasible = candidates.filter((c) => c.feasible);
  if (feasible.length === 0) return null;

  const w = 640;
  const h = 240;
  const padL = 72;
  const padR = 24;
  const padT = 20;
  const padB = 36;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const npcs = feasible.map((c) => c.total_npc);
  const rfs = feasible.map((c) => c.renewable_fraction_pct);
  const minNpc = Math.min(...npcs);
  const maxNpc = Math.max(...npcs);
  const minRf = Math.min(...rfs);
  const maxRf = Math.max(...rfs);

  const xPos = (npc: number) =>
    maxNpc - minNpc <= 1e-6 ? padL + plotW / 2 : padL + ((npc - minNpc) / (maxNpc - minNpc)) * plotW;
  const yPos = (rf: number) =>
    maxRf - minRf <= 1e-6 ? padT + plotH / 2 : padT + plotH - ((rf - minRf) / (maxRf - minRf)) * plotH;

  const paretoPoints = pareto.map((p) => `${xPos(p.total_npc).toFixed(1)},${yPos(p.renewable_fraction_pct).toFixed(1)}`).join(" ");

  return (
    <div className="card" style={{ padding: "1rem" }}>
      <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.95rem" }}>
        {tr(
          lang,
          "Pareto Frontier: Total NPC vs Renewable Share",
          "Kurva Pareto: Total NPC vs Porsi Energi Terbarukan",
          "パレートフロンティア: 総NPC 対 再エネ比率",
        )}
      </h3>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={tr(lang, "Pareto frontier scatter plot", "Grafik sebar kurva Pareto", "パレート最適散布図")}
        style={{ width: "100%", height: "auto", maxHeight: "260px", display: "block" }}
      >
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="var(--field)" strokeWidth={1} />
        <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke="var(--field)" strokeWidth={1} />

        {pareto.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            points={paretoPoints}
          />
        )}

        {feasible.map((c) => {
          const cx = xPos(c.total_npc);
          const cy = yPos(c.renewable_fraction_pct);
          const isRec = c.combination_id === recommendedId;
          return (
            <circle
              key={c.combination_id}
              cx={cx}
              cy={cy}
              r={isRec ? 6.5 : c.is_pareto ? 4.5 : 3.5}
              fill={isRec ? "var(--success)" : c.is_pareto ? "var(--accent)" : "var(--muted)"}
              stroke="var(--surface)"
              strokeWidth={1.25}
            >
              <title>
                {`PV ${c.pv_kwp} kWp | BESS ${c.bess_kwh} kWh | RF ${c.renewable_fraction_pct}% | NPC ${formatCurrency(c.total_npc, currency, lang)}`}
              </title>
            </circle>
          );
        })}

        <text x={padL + plotW / 2} y={h - 6} textAnchor="middle" fill="var(--muted)" fontSize="11">
          {tr(lang, `Total NPC (${currency})`, `Total NPC (${currency})`, `総NPC (${currency})`)}
        </text>
        <text x={14} y={padT + plotH / 2} textAnchor="middle" fill="var(--muted)" fontSize="11" transform={`rotate(-90 14 ${padT + plotH / 2})`}>
          {tr(lang, "Renewable (%)", "Terbarukan (%)", "再エネ比率 (%)")}
        </text>
      </svg>
      <p className="note" style={{ margin: "0.4rem 0 0", fontSize: "0.75rem" }}>
        {tr(
          lang,
          "Green: Recommended optimum | Violet line: Pareto-optimal frontier | Gray: Dominated candidates",
          "Hijau: Rekomendasi optimal | Garis violet: Frontier Pareto-optimal | Abu: Kandidat terdominasi",
          "緑: 推奨最適解 | 紫線: パレート最適フロンティア | 灰: 非最適候補",
        )}
      </p>
    </div>
  );
}

export default function AutoSizeTab({
  project,
  updateProject,
  isReadOnly = false,
}: {
  project: HybridProjectConfig;
  updateProject: (updater: (prev: HybridProjectConfig) => HybridProjectConfig) => void;
  isReadOnly?: boolean;
}) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();

  const [objective, setObjective] = useState<AutoSizeObjective>("max_npv");
  const [gridSteps, setGridSteps] = useState(5);
  const [minRfPct, setMinRfPct] = useState(0);
  const [maxUnmetPct, setMaxUnmetPct] = useState(100);
  const [maxCapexInput, setMaxCapexInput] = useState("");

  const [loading, setLoading] = useState(false);
  const [slowNote, setSlowNote] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [data, setData] = useState<HybridAutoSizeResponse | null>(null);

  const pvEnabled = Boolean(project.components.pv.enabled);
  const currency = project.project.currency_code;

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    if (!pvEnabled) return;

    setLoading(true);
    setSlowNote(false);
    setErrorText(null);
    const slowTimer = window.setTimeout(() => setSlowNote(true), 2500);

    try {
      const parsedCapex = maxCapexInput.trim() ? Number(maxCapexInput) : null;
      const res = await runHybridAutoSize(project, {
        objective,
        grid_steps: gridSteps,
        min_renewable_fraction_pct: minRfPct,
        max_unmet_load_pct: maxUnmetPct,
        max_capex_budget: parsedCapex && Number.isFinite(parsedCapex) && parsedCapex > 0 ? parsedCapex : null,
      });
      setData(res);
      pushToast(
        res.status === "optimal_found"
          ? tr(lang, "Auto-sizing optimization completed.", "Optimasi ukuran otomatis selesai.", "自動最適容量探索が完了しました。")
          : tr(lang, "No candidate meets all constraints.", "Tidak ada kandidat yang memenuhi seluruh batasan.", "制約条件を満たす構成が見つかりませんでした。"),
        res.status === "optimal_found" ? "success" : "info",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      window.clearTimeout(slowTimer);
      setSlowNote(false);
      setLoading(false);
    }
  }

  function handleApplySizing(row: AutoSizeCandidateRow) {
    if (isReadOnly) return;
    updateProject((prev) => ({
      ...prev,
      components: {
        ...prev.components,
        pv: {
          ...prev.components.pv,
          enabled: true,
          capacity_kwp: row.pv_kwp,
          inverter_ac_kw: Math.round((row.pv_kwp / 1.19) * 10) / 10,
        },
        bess: {
          ...prev.components.bess,
          enabled: row.bess_kwh > 0,
          nominal_capacity_kwh: row.bess_kwh,
          max_charge_kw: Math.round(row.bess_kwh * 0.5 * 10) / 10,
          max_discharge_kw: Math.round(row.bess_kwh * 0.5 * 10) / 10,
        },
      },
    }));
    pushToast(
      tr(
        lang,
        `Applied PV ${row.pv_kwp} kWp and BESS ${row.bess_kwh} kWh to draft. Save in Step 4 or Step 7.`,
        `Ukuran PV ${row.pv_kwp} kWp & BESS ${row.bess_kwh} kWh diterapkan ke draft. Jangan lupa simpan di Langkah 4/7.`,
        `PV ${row.pv_kwp} kWp・蓄電池 ${row.bess_kwh} kWh を下書きに反映しました。`,
      ),
      "success",
    );
  }

  if (!pvEnabled) {
    return (
      <div className="state">
        <p style={{ margin: 0 }}>
          {tr(
            lang,
            "Auto-Sizing requires Solar PV to be enabled in Step 4 (System Design).",
            "Auto-Sizing memerlukan komponen Solar PV aktif di Langkah 4 (Desain Sistem).",
            "自動最適容量探索を実行するには、ステップ4で太陽光 (PV) を有効にしてください。",
          )}
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <form className="card" style={{ padding: "1rem", display: "grid", gap: "0.75rem" }} onSubmit={(e) => void handleRun(e)}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
            {tr(lang, "Auto-Sizing & Pareto Optimizer (PV + BESS)", "Optimasi Ukuran Otomatis & Kurva Pareto (PV + BESS)", "自動最適容量探索 & パレート最適化 (PV + 蓄電池)")}
          </h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            {tr(
              lang,
              "Automatically searches PV and BESS sizing around your peak load, filters by constraints, and identifies the Pareto-optimal trade-off.",
              "Mencari kombinasi kapasitas PV dan BESS otomatis di sekitar beban puncak proyek, menyaring sesuai batasan, lalu mengekstrak solusi optimal Pareto.",
              "ピーク負荷周辺でPVと蓄電池容量を自動探索し、制約条件で絞り込んでパレート最適解を抽出します。",
            )}
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(12rem, 1fr))", gap: "0.75rem" }}>
          <div>
            <label htmlFor="autosize-objective" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Optimization Objective", "Objektif Optimasi", "最適化目標")}
            </label>
            <select
              id="autosize-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value as AutoSizeObjective)}
              style={{ width: "100%", minHeight: "44px" }}
            >
              <option value="max_npv">{objectiveLabel("max_npv", lang)}</option>
              <option value="min_lcoe">{objectiveLabel("min_lcoe", lang)}</option>
              <option value="min_npc">{objectiveLabel("min_npc", lang)}</option>
              <option value="max_irr">{objectiveLabel("max_irr", lang)}</option>
              <option value="max_renewable_fraction">{objectiveLabel("max_renewable_fraction", lang)}</option>
            </select>
          </div>

          <div>
            <label htmlFor="autosize-grid-steps" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Grid Resolution", "Resolusi Grid", "探索グリッド数")}
            </label>
            <select
              id="autosize-grid-steps"
              value={gridSteps}
              onChange={(e) => setGridSteps(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            >
              <option value={3}>3 x 3 (9)</option>
              <option value={4}>4 x 4 (16)</option>
              <option value={5}>5 x 5 (25)</option>
              <option value={6}>6 x 6 (36)</option>
            </select>
          </div>

          <div>
            <label htmlFor="autosize-min-rf" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Min Renewable Share (%)", "Min Porsi Terbarukan (%)", "最小再エネ比率 (%)")}
            </label>
            <input
              id="autosize-min-rf"
              type="number"
              className="tabular-nums"
              min={0}
              max={100}
              step={5}
              value={minRfPct}
              onChange={(e) => setMinRfPct(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label htmlFor="autosize-max-unmet" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Max Unmet Load (%)", "Maks Beban Tak Terpenuhi (%)", "最大未充足負荷 (%)")}
            </label>
            <input
              id="autosize-max-unmet"
              type="number"
              className="tabular-nums"
              min={0}
              max={100}
              step={1}
              value={maxUnmetPct}
              onChange={(e) => setMaxUnmetPct(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label htmlFor="autosize-max-capex" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, `Max CAPEX Budget (${currency}, opt.)`, `Batas CAPEX (${currency}, opsional)`, `CAPEX上限 (${currency}, 任意)`)}
            </label>
            <input
              id="autosize-max-capex"
              type="number"
              className="tabular-nums"
              min={0}
              value={maxCapexInput}
              onChange={(e) => setMaxCapexInput(e.target.value)}
              placeholder={tr(lang, "No limit", "Tanpa batas", "上限なし")}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>
        </div>

        <div className="actions-inline" style={{ justifyContent: "flex-end" }}>
          <button type="submit" className="btn primary" disabled={loading} style={{ minHeight: "44px" }}>
            <IconZap size={15} />
            {loading
              ? tr(lang, "Optimizing Sizing...", "Mencari Ukuran Optimal...", "最適化実行中...")
              : tr(lang, "Run Auto-Sizing Optimizer", "Cari Ukuran Optimal", "自動最適化を実行")}
          </button>
        </div>

        {slowNote && <p className="note" style={{ margin: 0 }}>{slowEngineNoteFor(lang)}</p>}
      </form>

      {errorText && (
        <div className="state bad" role="alert">
          <p style={{ margin: 0 }}>{errorText}</p>
        </div>
      )}

      {data && (
        <>
          {data.recommended ? (
            <div className="card" style={{ padding: "1rem", borderColor: "var(--success)" }}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.25rem" }}>
                    <IconCheckCircle size={16} />
                    <strong>
                      {tr(lang, "Recommended Configuration", "Rekomendasi Konfigurasi Optimal", "推奨最適構成")}
                    </strong>
                    <span className="chip chip-viable">{objectiveLabel(data.objective, lang)}</span>
                  </div>
                  <p className="tabular-nums" style={{ margin: 0, fontSize: "1.05rem", fontWeight: 600 }}>
                    PV {formatNumber(data.recommended.pv_kwp, lang, 1)} kWp | BESS{" "}
                    {formatNumber(data.recommended.bess_kwh, lang, 1)} kWh | NPV{" "}
                    {formatCurrency(data.recommended.npv, currency, lang)} | LCOE{" "}
                    {formatCurrency(data.recommended.lcoe, currency, lang)}/kWh |{" "}
                    {formatNumber(data.recommended.renewable_fraction_pct, lang, 1)}%{" "}
                    {tr(lang, "Renewable", "Terbarukan", "再エネ")}
                  </p>
                </div>

                {!isReadOnly && (
                  <button
                    type="button"
                    className="btn primary"
                    style={{ minHeight: "44px" }}
                    onClick={() => handleApplySizing(data.recommended!)}
                  >
                    <IconSliders size={14} />
                    {tr(lang, "Apply to Project", "Terapkan ke Proyek", "案件へ反映")}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="warn" role="status">
              <p style={{ margin: 0 }}>
                {tr(
                  lang,
                  "No candidate satisfied all constraints. Relax the minimum renewable share, unmet load, or CAPEX budget and retry.",
                  "Tidak ada kombinasi yang memenuhi seluruh batasan. Longgarkan batas minimum energi terbarukan atau anggaran CAPEX lalu coba lagi.",
                  "すべての制約を満たす候補がありませんでした。制約を緩和して再実行してください。",
                )}
              </p>
            </div>
          )}

          <ParetoScatterSvg
            candidates={data.all_candidates}
            pareto={data.pareto_frontier}
            recommendedId={data.recommended?.combination_id ?? null}
            currency={currency}
            lang={lang}
          />

          <div className="card" style={{ padding: "1rem", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <caption>
                {tr(
                  lang,
                  `Evaluated Candidates (${data.search_grid.feasible_count} of ${data.search_grid.total_evaluated} feasible)`,
                  `Kandidat Dievaluasi (${data.search_grid.feasible_count} dari ${data.search_grid.total_evaluated} memenuhi syarat)`,
                  `評価済み候補 (${data.search_grid.total_evaluated}件中 ${data.search_grid.feasible_count}件が適合)`,
                )}
              </caption>
              <thead>
                <tr>
                  <th>PV (kWp)</th>
                  <th>BESS (kWh)</th>
                  <th>{tr(lang, "Renewable (%)", "Terbarukan (%)", "再エネ (%)")}</th>
                  <th>{tr(lang, `NPV (${currency})`, `NPV (${currency})`, `NPV (${currency})`)}</th>
                  <th>{tr(lang, `LCOE (${currency}/kWh)`, `LCOE (${currency}/kWh)`, `LCOE (${currency}/kWh)`)}</th>
                  <th>{tr(lang, "Status", "Status", "状態")}</th>
                </tr>
              </thead>
              <tbody>
                {data.all_candidates.slice(0, 25).map((row) => (
                  <tr key={row.combination_id}>
                    <td className="tabular-nums">{formatNumber(row.pv_kwp, lang, 1)}</td>
                    <td className="tabular-nums">{formatNumber(row.bess_kwh, lang, 1)}</td>
                    <td className="tabular-nums">{formatNumber(row.renewable_fraction_pct, lang, 1)}%</td>
                    <td className="tabular-nums">{formatCurrency(row.npv, currency, lang)}</td>
                    <td className="tabular-nums">{formatCurrency(row.lcoe, currency, lang)}</td>
                    <td>
                      {row.combination_id === data.recommended?.combination_id ? (
                        <span className="chip chip-viable">{tr(lang, "Optimal", "Optimal", "最適")}</span>
                      ) : row.is_pareto ? (
                        <span className="chip">{tr(lang, "Pareto", "Pareto", "パレート")}</span>
                      ) : row.feasible ? (
                        <span className="note">{tr(lang, "Feasible", "Layak Syarat", "適合")}</span>
                      ) : (
                        <span className="chip chip-marginal">{tr(lang, "Filtered", "Tidak Lolos", "除外")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
