"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { IconChevronLeft, IconChevronRight } from "@/components/Icons";
import ProjectReviewBar from "@/components/hybrid/ProjectReviewBar";
import UnsavedChangesDialog from "@/components/hybrid/UnsavedChangesDialog";
import WarmStatusIcon from "@/components/hybrid/WarmStatusIcon";
import { isSimulationResultStale } from "@/lib/hybrid-storage";
import { HYBRID_STEPS, registerHybridNavGuard, type HybridStepKey } from "@/lib/hybrid-steps";
import { tr, usePreferences } from "@/lib/preferences";
import { getProjectCollabMeta, isProjectLockedStatus } from "@/lib/supabase-collaboration";
import { getProjectRole } from "@/lib/supabase-hybrid-sync";
import { stripRealDataTag } from "@/lib/system-design-helpers";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";

export type { HybridStepKey };

export function ViabilityChip({
  status,
  stale = false,
}: {
  status?: "viable" | "marginal" | "unviable" | null;
  stale?: boolean;
}) {
  const { lang } = usePreferences();
  if (!status) {
    return (
      <WarmStatusIcon
        variant="neutral"
        label={tr(lang, "Not simulated", "Belum disimulasikan", "未計算")}
      />
    );
  }
  const labels = {
    viable: tr(lang, "Viable", "Layak", "採算性あり"),
    marginal: tr(lang, "Marginal", "Marjinal", "境界水準"),
    unviable: tr(lang, "Unviable", "Belum Layak", "採算性なし"),
  };
  const label = stale
    ? tr(
        lang,
        `${labels[status]} (Needs Re-run)`,
        `${labels[status]} (Perlu Hitung Ulang)`,
        `${labels[status]} (再計算が必要)`,
      )
    : labels[status];
  const variant = stale || status === "marginal" ? "unsaved" : status === "viable" ? "valid" : "neutral";
  return <WarmStatusIcon variant={variant} label={label} />;
}

export default function HybridShell({
  project,
  savedProject,
  activeStep,
  title,
  subtitle,
  result,
  isDirty = false,
  saveControl,
  onSaveAndContinue,
  onDiscardAndContinue,
  nextVariant = "primary",
  children,
}: {
  project: HybridProjectConfig;
  savedProject?: HybridProjectConfig | null;
  activeStep: HybridStepKey;
  title: string;
  subtitle: string;
  result?: HybridSimulateResponse | null;
  isDirty?: boolean;
  saveControl?: ReactNode;
  onSaveAndContinue?: () => void;
  onDiscardAndContinue?: () => void;
  nextVariant?: "primary" | "ghost";
  children: ReactNode;
}) {
  const { lang } = usePreferences();
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const currentIdx = HYBRID_STEPS.findIndex((s) => s.key === activeStep);
  const prevStep = currentIdx > 0 ? HYBRID_STEPS[currentIdx - 1] : null;
  const nextStep = currentIdx >= 0 && currentIdx < HYBRID_STEPS.length - 1 ? HYBRID_STEPS[currentIdx + 1] : null;
  const staleSource = savedProject ?? project;
  const isStale = Boolean(result && isSimulationResultStale(staleSource, result));
  const isViewer = getProjectRole(project.id) === "viewer";
  const collabMeta = getProjectCollabMeta(project.id);
  const isLocked = isProjectLockedStatus(collabMeta.status);
  const isReadOnly = isViewer || isLocked;

  useEffect(() => {
    return registerHybridNavGuard((href: string) => {
      if (!isDirty || isReadOnly) return false;
      setPendingHref(href);
      return true;
    });
  }, [isDirty, isReadOnly]);

  function handleNavClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    if (!isDirty || isReadOnly) return;
    e.preventDefault();
    setPendingHref(href);
  }

  return (
    <>
      <div className="page-head no-print">
        <div>
          <p className="eyebrow">
            {stripRealDataTag(project.project.project_name)} ({project.project.currency_code})
          </p>
          <h1>{title}</h1>
          <p className="lead">{subtitle}</p>
        </div>
        <div className="actions-inline" style={{ justifyContent: "flex-end" }}>
          <ViabilityChip status={result?.finance_summary?.viability_status ?? null} stale={isStale} />
          {!isReadOnly && saveControl}
        </div>
      </div>

      <ProjectReviewBar project={project} activeStep={activeStep} />

      {isViewer ? (
        <div className="warn no-print" role="status" style={{ marginBottom: "0.75rem" }}>
          <p style={{ margin: 0 }}>
            {tr(
              lang,
              "Read-only mode (Viewer): You can inspect project configuration and results, but changes cannot be saved.",
              "Mode Baca-Saja (Viewer): Anda hanya dapat melihat konfigurasi dan hasil proyek ini. Perubahan tidak dapat disimpan.",
              "閲覧専用モード (Viewer): 設定と計算結果の閲覧のみ可能で、変更は保存できません。",
            )}
          </p>
        </div>
      ) : isLocked ? (
        <div className="warn no-print" role="status" style={{ marginBottom: "0.75rem" }}>
          <p style={{ margin: 0 }}>
            {collabMeta.status === "approved"
              ? tr(
                  lang,
                  "This project is Approved (ACC) and locked. Click Open New Revision above to make changes.",
                  "Proyek ini sudah Disetujui (ACC) dan terkunci. Klik Buka Revisi Baru di atas untuk mengubahnya.",
                  "このプロジェクトは承認済み (ACC) のためロックされています。変更するには「新リビジョンを開く」をクリックしてください。",
                )
              : tr(
                  lang,
                  "This project is In Review and locked for editing. Click Open New Revision or wait for review decision.",
                  "Proyek ini sedang Menunggu Review dan dikunci sementara. Klik Buka Revisi Baru atau tunggu keputusan review.",
                  "このプロジェクトはレビュー中のため編集がロックされています。",
                )}
          </p>
        </div>
      ) : null}

      {isStale && (
        <div className="warn no-print" role="status">
          <div className="actions-inline" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <p style={{ margin: 0 }}>
              {tr(
                lang,
                "Project configuration has changed since the last simulation run. Re-run the simulation to refresh dashboard charts and export reports.",
                "Settingan proyek berubah sejak simulasi terakhir. Yuk gas jalankan ulang simulasi biar angka grafik dan laporan ekspor ikut ter-update!",
                "前回のシミュレーション実行後にプロジェクト設定が変更されました。ダッシュボードのグラフや出力レポートを最新の状態にするため、再計算を実行してください。",
              )}
            </p>
            {activeStep !== "run" && (
              <Link
                href={`/hybrid/${project.id}/run`}
                className="btn btn-sm primary"
                onClick={(e) => handleNavClick(e, `/hybrid/${project.id}/run`)}
              >
                {tr(
                  lang,
                  "Go to Step 7: Re-run Simulation",
                  "Ke Halaman 7: Hitung Ulang",
                  "ステップ7へ: 再計算を実行",
                )}
              </Link>
            )}
          </div>
        </div>
      )}

      {children}

      <div className="row no-print" style={{ justifyContent: "space-between", marginTop: "2rem" }}>
        <div>
          {prevStep && (
            <Link
              href={prevStep.href(project.id)}
              className="btn ghost"
              onClick={(e) => handleNavClick(e, prevStep.href(project.id))}
            >
              <IconChevronLeft size={15} />
              {tr(
                lang,
                `Previous: ${prevStep.en}`,
                `Sebelumnya: ${prevStep.id}`,
                `前へ: ${prevStep.ja}`,
              )}
            </Link>
          )}
        </div>
        <div>
          {nextStep && (
            <Link
              href={nextStep.href(project.id)}
              className={`btn ${nextVariant}`}
              onClick={(e) => handleNavClick(e, nextStep.href(project.id))}
            >
              {tr(
                lang,
                `Next: ${nextStep.en}`,
                `Lanjut: ${nextStep.id}`,
                `次へ: ${nextStep.ja}`,
              )}
              <IconChevronRight size={15} />
            </Link>
          )}
        </div>
      </div>

      <UnsavedChangesDialog
        open={pendingHref !== null}
        onSaveAndContinue={() => {
          const target = pendingHref;
          onSaveAndContinue?.();
          setPendingHref(null);
          if (target) router.push(target);
        }}
        onDiscardAndContinue={() => {
          const target = pendingHref;
          onDiscardAndContinue?.();
          setPendingHref(null);
          if (target) router.push(target);
        }}
        onStay={() => setPendingHref(null)}
      />
    </>
  );
}
