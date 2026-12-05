"use client";

import { InfoPopoverButton } from "@/components/hybrid/InfoPopoverButton";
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
  screeningFinance,
  curr,
  lang,
  activeInfoId = null,
  onToggleInfo,
  onOpenFinanceTab,
}: {
  summary: ProjectFinanceSummary;
  screeningFinance?: HybridSimulateResponse["finance_summary"];
  curr: string;
  lang: LangCode;
  activeInfoId?: string | null;
  onToggleInfo?: (id: string) => void;
  onOpenFinanceTab?: () => void;
}) {
  const handleToggle = onToggleInfo ?? (() => {});

  return (
    <section
      className="card"
      style={{ marginTop: "1rem" }}
      aria-labelledby="h-finance-structure"
    >
      <div className="card-header">
        <div>
          <h2 id="h-finance-structure">
            {tr(
              lang,
              "Financing Structure & Debt Service",
              "Struktur Pembiayaan & Kelayakan Kredit",
              "資金調達構造・返済能力",
            )}
          </h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            {tr(
              lang,
              "Capital mix, debt service capacity, and equity returns for finance review.",
              "Komposisi modal, kemampuan bayar utang, dan imbal hasil ekuitas untuk tinjauan tim keuangan.",
              "財務レビュー向けの資本構成、債務返済能力、自己資本利回り。",
            )}
          </p>
        </div>
        {onOpenFinanceTab && (
          <button
            type="button"
            className="btn secondary btn-sm"
            onClick={onOpenFinanceTab}
          >
            {tr(
              lang,
              "View Cash Flow & Debt Tables",
              "Lihat Tabel Arus Kas & Utang",
              "キャッシュフロー・債務表を見る",
            )}
          </button>
        )}
      </div>

      <div
        className="kpis"
        aria-label={tr(
          lang,
          "Project Finance metrics",
          "Metrik Struktur Pembiayaan",
          "プロジェクトファイナンス指標",
        )}
      >
        <div className="kpi">
          <span>{tr(lang, "Equity Commitment", "Komitmen Ekuitas", "自己資本拠出額")}</span>
          <b className="tabular-nums">{formatCompactCurrency(summary.total_equity_commitment, curr, lang)}</b>
          <span className="tabular-nums">
            {tr(lang, "JCM Grant", "Hibah JCM", "JCM補助金")}: {formatCompactCurrency(summary.jcm_grant_amount, curr, lang)}
          </span>
        </div>

        <div className="kpi">
          <span>{tr(lang, "Debt & IDC", "Pinjaman & IDC", "借入金・建設中利息")}</span>
          <b className="tabular-nums">{formatCompactCurrency(summary.debt_amount, curr, lang)}</b>
          <span className="tabular-nums">
            IDC: {formatCompactCurrency(summary.total_idc, curr, lang)}
            {(summary.capex_breakdown.electrical ?? 0) > 0
              ? `, ${tr(lang, "Electrical", "Kelistrikan", "電気設備")}: ${formatCompactCurrency(summary.capex_breakdown.electrical ?? 0, curr, lang)}`
              : ""}
          </span>
        </div>

        <div className="kpi">
          <div className="kpi-head-row">
            <span>Min & Avg DSCR</span>
            <InfoPopoverButton
              id="pf-dscr"
              label={tr(
                lang,
                "Explanation of Min and Avg DSCR",
                "Penjelasan metrik Min dan Avg DSCR",
                "最小・平均DSCRの説明",
              )}
              title="DSCR (Debt Service Coverage Ratio)"
              description={tr(
                lang,
                "Ratio of annual operating cash flow (EBITDA) to principal plus interest payments. Lenders typically use minimum and average DSCR to assess loan repayment safety.",
                "Rasio kas operasi tahunan (EBITDA) terhadap kewajiban cicilan pokok dan bunga utang. Kreditur memakai nilai minimum dan rata-rata DSCR untuk menilai keamanan pembayaran pinjaman.",
                "年間営業キャッシュフロー（EBITDA）に対する元利返済額の比率。レンダーが返済安全性を評価する主要指標です。",
              )}
              isOpen={activeInfoId === "pf-dscr"}
              onToggle={handleToggle}
            />
          </div>
          <b className="tabular-nums">
            {dscrCell(summary.min_dscr, lang)} / {dscrCell(summary.avg_dscr, lang)}
          </b>
          <span className="tabular-nums">
            WACC {formatPercent(summary.wacc_nominal, lang, 2)}, CoE {formatPercent(summary.cost_of_equity_nominal, lang, 2)}
          </span>
        </div>

        <div className="kpi">
          <div className="kpi-head-row">
            <span>{tr(lang, "Average ROE", "Rata-rata ROE", "平均ROE")}</span>
            <InfoPopoverButton
              id="pf-roe"
              label={tr(
                lang,
                "Explanation of Average ROE",
                "Penjelasan metrik Rata-rata ROE",
                "平均ROEの説明",
              )}
              title={tr(lang, "Average ROE (Return on Equity)", "Rata-rata ROE (Return on Equity)", "平均ROE（自己資本利益率）")}
              description={tr(
                lang,
                "Average annual net income after tax (EAT) divided by total equity commitment across operation years.",
                "Rata-rata laba bersih tahunan setelah pajak (EAT) dibagi total komitmen modal ekuitas selama tahun operasi.",
                "運転期間中の税引後当期純利益（EAT）を総自己資本拠出額で割った年平均利回りです。",
              )}
              isOpen={activeInfoId === "pf-roe"}
              onToggle={handleToggle}
            />
          </div>
          <b className="tabular-nums">{formatPercent(summary.average_roe_operation_years, lang, 2)}</b>
          <span>
            {tr(lang, "Operation years average", "Rata-rata tahun operasi", "運転年平均")}
          </span>
        </div>
      </div>

      {screeningFinance && (
        <details className="more screening-compare-details">
          <summary>
            {tr(
              lang,
              "Compare Initial Technical Screening (Pre-Construction & Unlevered)",
              "Lihat Pembanding Skrining Teknis Awal (Pra-Konstruksi & Tanpa Utang)",
              "初期技術スクリーニング比較（建設前・無借入ベース）",
            )}
          </summary>
          <div className="screening-compare-body">
            <div className="screening-compare-grid">
              <div className="screening-compare-item">
                <span>
                  {tr(lang, "Screening NPV", "NPV Skrining", "スクリーニングNPV")} ({screeningFinance.project_lifetime_years} {tr(lang, "yrs", "thn", "年")})
                </span>
                <strong className="tabular-nums">{formatCompactCurrency(screeningFinance.npv, curr, lang)}</strong>
              </div>
              <div className="screening-compare-item">
                <span>{tr(lang, "Screening Project IRR", "IRR Proyek Skrining", "スクリーニングIRR")}</span>
                <strong className="tabular-nums">
                  {screeningFinance.irr !== null
                    ? formatPercent(screeningFinance.irr, lang, 2)
                    : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
                </strong>
              </div>
              <div className="screening-compare-item">
                <span>{tr(lang, "Simple Payback", "Balik Modal Sederhana", "単純投資回収")}</span>
                <strong className="tabular-nums">
                  {screeningFinance.simple_payback_years !== null
                    ? `${formatNumber(screeningFinance.simple_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                    : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
                </strong>
              </div>
              <div className="screening-compare-item">
                <span>{tr(lang, "Discounted Payback", "Balik Modal Terdiskonto", "割引投資回収")}</span>
                <strong className="tabular-nums">
                  {screeningFinance.discounted_payback_years !== null
                    ? `${formatNumber(screeningFinance.discounted_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                    : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
                </strong>
              </div>
            </div>
            <p className="note" style={{ margin: "0.65rem 0 0" }}>
              {tr(
                lang,
                "Technical screening assumes Year-0 CAPEX without construction period, corporate income tax, insurance, non-recoverable OPEX VAT, or initial working capital. Use the Project Finance metrics above as the main decision basis.",
                "Skrining teknis awal mengasumsikan CAPEX keluar sekaligus di Tahun 0 tanpa masa konstruksi, pajak penghasilan badan, asuransi, PPN OPEX tidak dikreditkan, maupun modal kerja awal. Gunakan metrik Project Finance di atas sebagai acuan utama keputusan.",
                "技術スクリーニングは建設期間・法人税・保険・控除対象外OPEX消費税・初期運転資本を含まない単純モデルです。意思決定の主基準には上記のプロジェクトファイナンス指標をご使用ください。",
              )}
            </p>
          </div>
        </details>
      )}
    </section>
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
