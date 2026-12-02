"use client";

import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type {
  DebtScheduleRow,
  EquityCashflowRow,
  HybridSimulateResponse,
  IncomeStatementRow,
  ProjectFinanceSummary,
  SubsidySensitivityScenario,
} from "@/lib/hybrid-types";
import { tr, type LangCode } from "@/lib/preferences";

function moneyCell(value: number, curr: string, lang: LangCode): string {
  return formatCurrency(value, curr, lang, 0);
}

function irrCell(value: number | null, lang: LangCode): string {
  return value === null ? tr(lang, "Not available", "Tidak tersedia", "該当なし") : formatPercent(value, lang, 2);
}

function paybackCell(value: number | null, lang: LangCode): string {
  return value === null
    ? tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")
    : `${formatNumber(value, lang, 2)} ${tr(lang, "yrs", "thn", "年")}`;
}

function dscrCell(value: number | null, lang: LangCode): string {
  return value === null ? tr(lang, "Not available", "Tidak tersedia", "該当なし") : `${formatNumber(value, lang, 2)}x`;
}

export function ProjectFinanceKpiStrip({
  summary,
  curr,
  lang,
}: {
  summary: ProjectFinanceSummary;
  curr: string;
  lang: LangCode;
}) {
  return (
    <div className="kpis" aria-label={tr(lang, "Project Finance metrics", "Metrik Project Finance", "プロジェクトファイナンス指標")}>
      <div className="kpi">
        <span>Project IRR / NPV / Payback</span>
        <b className="accent">{irrCell(summary.project_irr, lang)}</b>
        <span>
          NPV {formatCompactCurrency(summary.project_npv_at_wacc, curr, lang)}, Payback {paybackCell(summary.project_payback_years, lang)}
        </span>
        <span>{summary.project_irr_status}</span>
      </div>
      <div className="kpi">
        <span>Equity IRR / NPV / Payback</span>
        <b className="accent">{irrCell(summary.equity_irr, lang)}</b>
        <span>
          NPV {formatCompactCurrency(summary.equity_npv_at_coe, curr, lang)}, Payback {paybackCell(summary.equity_payback_years, lang)}
        </span>
        <span>{summary.equity_irr_status}</span>
      </div>
      <div className="kpi">
        <span>Average ROE</span>
        <b>{formatPercent(summary.average_roe_operation_years, lang, 2)}</b>
        <span>
          {tr(lang, "Operation years average", "Rata-rata tahun operasi", "運転年平均")}
        </span>
      </div>
      <div className="kpi">
        <span>Min & Avg DSCR</span>
        <b>
          {dscrCell(summary.min_dscr, lang)} / {dscrCell(summary.avg_dscr, lang)}
        </b>
        <span>WACC {formatPercent(summary.wacc_nominal, lang, 2)}, CoE {formatPercent(summary.cost_of_equity_nominal, lang, 2)}</span>
      </div>
      <div className="kpi">
        <span>Total CAPEX incl. IDC</span>
        <b>{formatCompactCurrency(summary.total_capex_incl_idc, curr, lang)}</b>
        <span>
          IDC {formatCompactCurrency(summary.total_idc, curr, lang)}
          {(summary.capex_breakdown.electrical ?? 0) > 0
            ? `, ${tr(lang, "Electrical", "Kelistrikan", "電気設備")} ${formatCompactCurrency(summary.capex_breakdown.electrical ?? 0, curr, lang)}`
            : ""}
        </span>
      </div>
      <div className="kpi">
        <span>Equity Commitment</span>
        <b>{formatCompactCurrency(summary.total_equity_commitment, curr, lang)}</b>
        <span>
          {tr(lang, "Debt", "Utang", "債務")} {formatCompactCurrency(summary.debt_amount, curr, lang)}, JCM{" "}
          {formatCompactCurrency(summary.jcm_grant_amount, curr, lang)}
        </span>
      </div>
    </div>
  );
}

function IncomeTable({ rows, curr, lang }: { rows: IncomeStatementRow[]; curr: string; lang: LangCode }) {
  if (rows.length === 0) {
    return (
      <div className="state" role="status">
        <p>{tr(lang, "No income statement rows from the backend yet.", "Belum ada baris laporan laba rugi dari backend.", "バックエンドからの損益計算書はまだありません。")}</p>
      </div>
    );
  }
  return (
    <div className="tw" tabIndex={0} role="region" aria-label="Income Statement">
      <table className="sens-main">
        <caption>Income Statement ({curr})</caption>
        <thead>
          <tr>
            <th scope="col">{tr(lang, "Year", "Tahun", "年")}</th>
            <th scope="col">Revenue</th>
            <th scope="col">Fuel</th>
            <th scope="col">Total OPEX</th>
            <th scope="col">Insurance</th>
            <th scope="col">EBITDA</th>
            <th scope="col">Depreciation</th>
            <th scope="col">EBIT</th>
            <th scope="col">Interest</th>
            <th scope="col">Tax</th>
            <th scope="col">Net Income (EAT)</th>
            <th scope="col">ROE</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.year}>
              <th scope="row">{r.year}</th>
              <td>{moneyCell(r.revenue, curr, lang)}</td>
              <td>{moneyCell(r.fuel_expense, curr, lang)}</td>
              <td>{moneyCell(r.total_opex, curr, lang)}</td>
              <td>{moneyCell(r.insurance_expense, curr, lang)}</td>
              <td>{moneyCell(r.ebitda, curr, lang)}</td>
              <td>{moneyCell(r.total_depreciation, curr, lang)}</td>
              <td>{moneyCell(r.ebit, curr, lang)}</td>
              <td>{moneyCell(r.interest_expense, curr, lang)}</td>
              <td>{moneyCell(r.income_tax, curr, lang)}</td>
              <td>{moneyCell(r.net_income_eat, curr, lang)}</td>
              <td>{formatPercent(r.roe, lang, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DebtEquityTable({
  debtRows,
  equityRows,
  curr,
  lang,
}: {
  debtRows: DebtScheduleRow[];
  equityRows: EquityCashflowRow[];
  curr: string;
  lang: LangCode;
}) {
  const equityByYear = new Map(equityRows.map((r) => [r.year, r]));
  if (debtRows.length === 0 && equityRows.length === 0) {
    return (
      <div className="state" role="status">
        <p>{tr(lang, "No debt or equity cash flow rows from the backend yet.", "Belum ada baris arus kas utang dan ekuitas dari backend.", "バックエンドからの債務・資本キャッシュフローはまだありません。")}</p>
      </div>
    );
  }
  return (
    <div className="tw" tabIndex={0} role="region" aria-label="Debt and Equity Cash Flow">
      <table className="sens-main">
        <caption>Debt & Equity Cash Flow ({curr})</caption>
        <thead>
          <tr>
            <th scope="col">{tr(lang, "Year", "Tahun", "年")}</th>
            <th scope="col">Drawdown</th>
            <th scope="col">IDC</th>
            <th scope="col">Interest</th>
            <th scope="col">Principal</th>
            <th scope="col">DSCR</th>
            <th scope="col">FCFF</th>
            <th scope="col">FCFE</th>
          </tr>
        </thead>
        <tbody>
          {debtRows.map((r) => {
            const eq = equityByYear.get(r.year);
            return (
              <tr key={r.year}>
                <th scope="row">{r.year}</th>
                <td>{moneyCell(r.drawdown, curr, lang)}</td>
                <td>{moneyCell(r.idc, curr, lang)}</td>
                <td>{moneyCell(r.interest_expense, curr, lang)}</td>
                <td>{moneyCell(r.principal_repayment, curr, lang)}</td>
                <td>{dscrCell(r.dscr, lang)}</td>
                <td>{eq ? moneyCell(eq.fcff, curr, lang) : tr(lang, "Not available", "Tidak tersedia", "該当なし")}</td>
                <td>{eq ? moneyCell(eq.fcfe, curr, lang) : tr(lang, "Not available", "Tidak tersedia", "該当なし")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SubsidyTable({ rows, curr, lang }: { rows: SubsidySensitivityScenario[]; curr: string; lang: LangCode }) {
  if (rows.length === 0) {
    return (
      <div className="state" role="status">
        <p>{tr(lang, "No subsidy sensitivity scenarios from the backend yet.", "Belum ada skenario sensitivitas subsidi dari backend.", "バックエンドからの補助金感度シナリオはまだありません。")}</p>
      </div>
    );
  }
  return (
    <div className="tw" tabIndex={0} role="region" aria-label="Subsidy Sensitivity">
      <table className="sens-main">
        <caption>Subsidy Sensitivity ({curr})</caption>
        <thead>
          <tr>
            <th scope="col">{tr(lang, "Scenario", "Skenario", "シナリオ")}</th>
            <th scope="col">JCM</th>
            <th scope="col">{tr(lang, "Debt", "Utang", "債務")}</th>
            <th scope="col">{tr(lang, "Equity", "Ekuitas", "資本")}</th>
            <th scope="col">Project IRR</th>
            <th scope="col">Equity IRR</th>
            <th scope="col">Min DSCR</th>
            <th scope="col">Equity Payback</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td>{formatPercent(r.subsidy_ratio, lang, 1)}</td>
              <td>{formatPercent(r.debt_ratio, lang, 1)}</td>
              <td>{formatPercent(r.equity_ratio, lang, 1)}</td>
              <td>{irrCell(r.project_irr, lang)}</td>
              <td>{irrCell(r.equity_irr, lang)}</td>
              <td>{dscrCell(r.min_dscr, lang)}</td>
              <td>{paybackCell(r.equity_payback_years, lang)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ProjectFinancePanel({
  result,
  curr,
  lang,
}: {
  result: HybridSimulateResponse;
  curr: string;
  lang: LangCode;
}) {
  const summary = result.project_finance_summary;
  if (!summary) return null;
  return (
    <div className="sec">
      <h3>{tr(lang, "Project Finance Report", "Laporan Project Finance", "プロジェクトファイナンス報告")}</h3>
      <p className="note">
        {tr(
          lang,
          "All values below come from the backend response. The frontend does not recalculate IDC, DSCR, tax, FCFF, or FCFE.",
          "Seluruh angka di bawah berasal dari respons backend. Frontend tidak menghitung ulang IDC, DSCR, pajak, FCFF, atau FCFE.",
          "以下の数値はすべてバックエンド応答に基づきます。フロントエンドはIDC、DSCR、税金、FCFF、FCFEを再計算しません。",
        )}
      </p>
      <div className="sec">
        <h3>Income Statement</h3>
        <IncomeTable rows={result.income_statement_schedule ?? []} curr={summary.currency_code || curr} lang={lang} />
      </div>
      <div className="sec">
        <h3>Debt & Equity Cash Flow</h3>
        <DebtEquityTable
          debtRows={result.debt_schedule ?? []}
          equityRows={result.equity_cashflow_schedule ?? []}
          curr={summary.currency_code || curr}
          lang={lang}
        />
      </div>
      <div className="sec">
        <h3>Subsidy Sensitivity</h3>
        <SubsidyTable rows={result.subsidy_sensitivity ?? []} curr={summary.currency_code || curr} lang={lang} />
      </div>
    </div>
  );
}
