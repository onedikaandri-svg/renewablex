"use client";

import { useEffect, useRef, useState } from "react";
import AuditSankeySvg from "@/components/hybrid/energy-audit/AuditSankeySvg";
import ClientDesktopStudyReport, {
  type ClientReportSections,
} from "@/components/hybrid/report/ClientDesktopStudyReport";
import InternalDesktopStudyReport, {
  type InternalReportSections,
} from "@/components/hybrid/report/InternalDesktopStudyReport";
import ReportCoverPage from "@/components/hybrid/report/ReportCoverPage";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { serializeSchematicSvgWithLightTheme } from "@/lib/hybrid-topology";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "@/lib/hybrid-types";
import type { ReportEdition } from "@/lib/report-charts";
import type { ReportProposalMeta } from "@/lib/report-narrative";
import { tr, usePreferences } from "@/lib/preferences";

export type { ClientReportSections, InternalReportSections };

export default function PrintReportPreview({
  project,
  result,
  sweepResult,
  sensitivityResult,
  edition,
  meta,
  includeClientCapex,
  clientSections,
  internalSections,
  orgLogoUrl,
  orgLegalName,
}: {
  project: HybridProjectConfig;
  result: HybridSimulateResponse;
  sweepResult: HybridSweepResult | null;
  sensitivityResult: HybridSensitivityResponse | null;
  edition: ReportEdition;
  meta: ReportProposalMeta;
  includeClientCapex: boolean;
  clientSections: ClientReportSections;
  internalSections: InternalReportSections;
  orgLogoUrl?: string | null;
  orgLegalName?: string | null;
}) {
  const { lang } = usePreferences();
  const schematicHostRef = useRef<HTMLDivElement | null>(null);
  const sankeyHostRef = useRef<HTMLDivElement | null>(null);
  const [lightSchematicSvg, setLightSchematicSvg] = useState<string>("");
  const [lightSankeySvg, setLightSankeySvg] = useState<string>("");

  const needSchematic =
    (edition === "client" && clientSections.locationAndSystem) ||
    (edition === "internal" && internalSections.systemAndElectrical);
  const needSankey =
    Boolean(result.energy_audit?.sankey?.links?.length) &&
    ((edition === "client" && clientSections.energyAndOperations) ||
      (edition === "internal" && internalSections.energyAndAudit));

  // Bangun salinan SVG bertema cetak terang agar tajam saat dicetak meskipun UI aktif memakai Mode Gelap.
  useEffect(() => {
    if (!needSchematic || !schematicHostRef.current) {
      setLightSchematicSvg("");
      return;
    }
    const svgEl = schematicHostRef.current.querySelector("svg");
    if (svgEl) {
      setLightSchematicSvg(serializeSchematicSvgWithLightTheme(svgEl));
    }
  }, [needSchematic, project, result]);

  useEffect(() => {
    if (!needSankey || !sankeyHostRef.current) {
      setLightSankeySvg("");
      return;
    }
    const svgEl = sankeyHostRef.current.querySelector("svg");
    if (svgEl) {
      setLightSankeySvg(serializeSchematicSvgWithLightTheme(svgEl));
    }
  }, [needSankey, result]);

  return (
    <div className="print-report-sheet" aria-label="Pratinjau laporan studi kelayakan A4">
      {/* Elemen tersembunyi untuk menyalin SVG murni bertema terang */}
      <div
        ref={schematicHostRef}
        className="no-print"
        style={{ position: "absolute", left: "-9999px", width: "680px", pointerEvents: "none" }}
        aria-hidden="true"
      >
        <SystemSchematicSvg config={project} result={result} />
      </div>

      {result.energy_audit?.sankey ? (
        <div
          ref={sankeyHostRef}
          className="no-print"
          style={{ position: "absolute", left: "-9999px", width: "680px", pointerEvents: "none" }}
          aria-hidden="true"
        >
          <AuditSankeySvg
            sankey={result.energy_audit.sankey}
            unit="mwh"
            denominatorKwh={result.summary.total_load_kwh || 1}
            projectSlug="report"
          />
        </div>
      ) : null}

      <ReportCoverPage
        project={project}
        result={result}
        edition={edition}
        meta={meta}
        lang={lang}
        orgLogoUrl={orgLogoUrl}
        orgLegalName={orgLegalName}
      />

      {edition === "client" ? (
        <ClientDesktopStudyReport
          project={project}
          result={result}
          meta={meta}
          sections={clientSections}
          includeClientCapex={includeClientCapex}
          lightSchematicSvg={lightSchematicSvg}
          lightSankeySvg={lightSankeySvg}
          lang={lang}
        />
      ) : (
        <InternalDesktopStudyReport
          project={project}
          result={result}
          meta={meta}
          sweepResult={sweepResult}
          sensitivityResult={sensitivityResult}
          sections={internalSections}
          lightSchematicSvg={lightSchematicSvg}
          lightSankeySvg={lightSankeySvg}
          lang={lang}
        />
      )}

      <footer className="print-footer-disclaimer">
        <span>RenewableX Hybrid Energy Studio | Initial Desktop Study</span>
        <span>
          {tr(
            lang,
            "Indicative screening output. Subject to site survey and final engineering verification.",
            "Hasil penyaringan awal bersifat indikatif dan memerlukan verifikasi survei lapangan.",
            "初期概算結果であり、現地調査・詳細設計による検証が必要です。",
          )}
        </span>
      </footer>
    </div>
  );
}
