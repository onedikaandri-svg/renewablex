"use client";

import { useEffect, useState } from "react";
import AuditIntegrityStrip from "@/components/hybrid/energy-audit/AuditIntegrityStrip";
import AuditSankeySvg from "@/components/hybrid/energy-audit/AuditSankeySvg";
import EnergyBalanceTable from "@/components/hybrid/energy-audit/EnergyBalanceTable";
import HourlyForensicInspector from "@/components/hybrid/energy-audit/HourlyForensicInspector";
import MonthlyMatrixAndMoments from "@/components/hybrid/energy-audit/MonthlyMatrixAndMoments";
import type { AuditDisplayUnit, AuditTimeScope } from "@/lib/energy-audit-utils";
import { downloadHybridAuditExport, fetchHybridAuditHourly } from "@/lib/hybrid-api";
import { buildExportFilenameSlug } from "@/lib/hybrid-export";
import type {
  AuditFilterMode,
  EnergyAuditCriticalMoment,
  EnergyAuditHourlyRow,
  EnergyAuditReport,
  HybridAuditHourlyResponse,
  HybridProjectConfig,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function EnergyAuditTab({
  config,
  audit,
  projectName,
}: {
  config: HybridProjectConfig;
  audit: EnergyAuditReport | null | undefined;
  projectName: string;
}) {
  const { lang } = usePreferences();
  const [unit, setUnit] = useState<AuditDisplayUnit>("kwh");
  const [scope, setScope] = useState<AuditTimeScope>("year1");

  const [exportingFormat, setExportingFormat] = useState<"xlsx" | "csv" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [selectedDay, setSelectedDay] = useState<number>(
    audit?.critical_moments[0]?.day_of_year ?? 1,
  );
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [filterMode, setFilterMode] = useState<AuditFilterMode>("all");
  const [offset, setOffset] = useState<number>(0);
  const limit = 100;

  const [selectedMomentId, setSelectedMomentId] = useState<string | null>(
    audit?.critical_moments[0]?.id ?? null,
  );
  const [selectedHourProof, setSelectedHourProof] = useState<EnergyAuditHourlyRow | null>(
    audit?.critical_moments[0]?.hourly_proof ?? null,
  );

  const [inspectorData, setInspectorData] = useState<HybridAuditHourlyResponse | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState<boolean>(false);
  const [inspectorError, setInspectorError] = useState<string | null>(null);

  useEffect(() => {
    if (!audit) return;
    const ac = new AbortController();
    setInspectorLoading(true);
    setInspectorError(null);
    fetchHybridAuditHourly(
      config,
      {
        day_of_year: selectedDay,
        month: selectedMonth,
        filter_mode: filterMode,
        offset,
        limit,
      },
      ac.signal,
    )
      .then((res) => {
        setInspectorData(res);
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setInspectorError(
          err instanceof Error
            ? err.message
            : tr(lang, "Failed to load hourly audit data.", "Gagal memuat data audit per jam.", "時間別データの読込に失敗しました。"),
        );
      })
      .finally(() => {
        setInspectorLoading(false);
      });
    return () => ac.abort();
  }, [audit, config, selectedDay, selectedMonth, filterMode, offset, lang]);

  if (!audit) {
    return (
      <div className="state" style={{ padding: "24px", textAlign: "center", color: "var(--muted)" }}>
        {tr(
          lang,
          "Energy audit contract is not available for this simulation result. Re-run the simulation to generate the 8,760-hour audit.",
          "Data kontrak audit energi belum tersedia untuk hasil simulasi ini. Jalankan ulang simulasi untuk menghasilkan audit 8.760 jam.",
          "このシミュレーション結果にはエネルギー監査データが含まれていません。再計算を実行してください。",
        )}
      </div>
    );
  }

  async function handleExport(format: "xlsx" | "csv") {
    setExportingFormat(format);
    setExportError(null);
    try {
      const { blob, filename } = await downloadHybridAuditExport(config, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : tr(lang, "Audit Pack export failed.", "Gagal mengunduh Audit Pack.", "監査パックの出力に失敗しました。"),
      );
    } finally {
      setExportingFormat(null);
    }
  }

  function handleSelectMoment(moment: EnergyAuditCriticalMoment) {
    setSelectedMomentId(moment.id);
    setSelectedDay(moment.day_of_year);
    setSelectedHourProof(moment.hourly_proof);
  }

  function handleSelectMonth(month: number, dayOfYear: number) {
    setSelectedMomentId(null);
    setSelectedMonth(month);
    setSelectedDay(dayOfYear);
    setOffset(0);
    setSelectedHourProof(null);
  }

  const slug = buildExportFilenameSlug(projectName || "proyek-hybrid");
  const bb = audit.bus_balance;
  const pa = audit.primary_audit;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <AuditIntegrityStrip
        integrity={audit.integrity}
        exportingFormat={exportingFormat}
        exportError={exportError}
        onExport={handleExport}
      />

      <div className="grid-2">
        <AuditSankeySvg
          sankey={audit.sankey}
          unit={unit}
          denominatorKwh={bb.inputs.total_in_kwh}
          projectSlug={slug}
        />
        <EnergyBalanceTable
          audit={audit}
          unit={unit}
          onUnitChange={setUnit}
          scope={scope}
          onScopeChange={setScope}
        />
      </div>

      <MonthlyMatrixAndMoments
        monthlyMatrix={audit.monthly_matrix}
        criticalMoments={audit.critical_moments}
        busTotals={{
          totalInKwh: bb.inputs.total_in_kwh,
          pvAcKwh: bb.inputs.pv_ac_kwh,
          biomassKwh: bb.inputs.biomass_kwh,
          dieselKwh: bb.inputs.diesel_kwh,
          bessDisKwh: bb.inputs.bess_discharge_kwh,
          gridImpKwh: bb.inputs.grid_import_kwh,
          loadServedKwh: bb.outputs.load_served_kwh,
          bessChgKwh: bb.outputs.bess_charge_kwh,
          gridExpKwh: bb.outputs.grid_export_kwh,
          lossesKwh: bb.outputs.system_losses_kwh,
          curtailedKwh: pa.pv_curtailed_kwh,
          unmetKwh: pa.unmet_load_kwh,
        }}
        unit={unit}
        selectedMomentId={selectedMomentId}
        onSelectMonth={handleSelectMonth}
        onSelectMoment={handleSelectMoment}
      />

      <HourlyForensicInspector
        inspectorData={inspectorData}
        loading={inspectorLoading}
        error={inspectorError}
        selectedDayOfYear={selectedDay}
        selectedMonth={selectedMonth}
        filterMode={filterMode}
        offset={offset}
        limit={limit}
        selectedHourProof={selectedHourProof}
        onChangeDay={(day) => {
          setSelectedMomentId(null);
          setSelectedDay(day);
          setSelectedHourProof(null);
        }}
        onChangeMonth={(m) => {
          setSelectedMonth(m);
          setOffset(0);
        }}
        onChangeFilter={(mode) => {
          setFilterMode(mode);
          setOffset(0);
        }}
        onChangeOffset={setOffset}
        onSelectHourRow={(row) => {
          setSelectedDay(row.day_of_year);
          setSelectedHourProof(row);
        }}
      />
    </div>
  );
}
