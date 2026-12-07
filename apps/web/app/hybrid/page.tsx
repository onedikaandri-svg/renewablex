"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconBarChart,
  IconBookOpen,
  IconCopy,
  IconDownload,
  IconPlus,
  IconSliders,
  IconTrash,
  IconUpload,
} from "@/components/Icons";
import CloudWorkspaceBar from "@/components/hybrid/CloudWorkspaceBar";
import { ViabilityChip } from "@/components/hybrid/HybridShell";
import OrganizationSettingsModal from "@/components/hybrid/OrganizationSettingsModal";
import WorkspaceSwitcher from "@/components/hybrid/WorkspaceSwitcher";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { syncProjectDeleteInBackground, syncProjectSaveInBackground } from "@/lib/cloud-sync-bridge";
import { downloadFile, formatNumber } from "@/lib/format";
import {
  createBlankProject,
  createSampleProject,
  deleteProject,
  duplicateProject,
  exportProjectJson,
  getSimulationResult,
  importProjectJson,
  isSimulationResultStale,
  listProjects,
} from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import {
  cloneProjectFromTemplate,
  computeOrganizationPortfolioSummary,
  toggleProjectOrgTemplate,
} from "@/lib/org-portfolio";
import {
  DEFAULT_PROJECT_FILTER_STATE,
  extractProjectFolders,
  extractProjectTags,
  filterAndSortProjects,
  hasActiveProjectFilter,
  type ProjectFilterState,
  type ProjectSortOption,
  type ProjectViabilityFilter,
} from "@/lib/project-organization";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  getProjectCollabMeta,
  isProjectLockedStatus,
  type ProjectCollaborationMeta,
} from "@/lib/supabase-collaboration";
import {
  getProjectOrganizationId,
  getProjectRole,
  setLocalProjectOrganizationId,
  type ProjectRole,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";
import {
  canWriteOrganizationProjects,
  PERSONAL_WORKSPACE_ID,
  setProjectOrganization,
} from "@/lib/supabase-organizations";

type ProjectFilterTab = "all" | "mine" | "shared";
type OrgReviewFilterTab = "all" | "in_review" | "approved";

export default function HybridProjectsPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const { lang } = usePreferences();
  const { configured, user, organizations, activeWorkspaceId } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [projects, setProjects] = useState<HybridProjectConfig[]>([]);
  const [resultsMap, setResultsMap] = useState<Record<string, HybridSimulateResponse | null>>({});
  const [rolesMap, setRolesMap] = useState<Record<string, ProjectRole>>({});
  const [collabMap, setCollabMap] = useState<Record<string, ProjectCollaborationMeta>>({});
  const [filterTab, setFilterTab] = useState<ProjectFilterTab>("all");
  const [orgReviewTab, setOrgReviewTab] = useState<OrgReviewFilterTab>("all");
  const [orgFilter, setOrgFilter] = useState<ProjectFilterState>(DEFAULT_PROJECT_FILTER_STATE);
  const [orgSettingsOpen, setOrgSettingsOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const isPersonalWorkspace = !configured || !user || activeWorkspaceId === PERSONAL_WORKSPACE_ID;
  const activeOrg = isPersonalWorkspace
    ? null
    : organizations.find((o) => o.id === activeWorkspaceId) ?? null;
  const isOrgViewer = Boolean(activeOrg && activeOrg.role === "viewer");
  const canCreateInWorkspace = !isOrgViewer;

  const refresh = useCallback(() => {
    const items = listProjects();
    setProjects(items);
    const map: Record<string, HybridSimulateResponse | null> = {};
    const rMap: Record<string, ProjectRole> = {};
    const cMap: Record<string, ProjectCollaborationMeta> = {};
    for (const p of items) {
      map[p.id] = getSimulationResult(p.id);
      rMap[p.id] = getProjectRole(p.id);
      cMap[p.id] = getProjectCollabMeta(p.id);
    }
    setResultsMap(map);
    setRolesMap(rMap);
    setCollabMap(cMap);
    setReady(true);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!confirmDeleteId) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setConfirmDeleteId(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmDeleteId]);

  function attachToActiveWorkspace(created: HybridProjectConfig) {
    if (!isPersonalWorkspace && activeOrg) {
      setLocalProjectOrganizationId(created.id, activeOrg.id);
      if (configured && user) {
        syncProjectSaveInBackground(created);
      }
    } else {
      setLocalProjectOrganizationId(created.id, null);
    }
  }

  function handleCreateSample() {
    if (!canCreateInWorkspace) return;
    const created = createSampleProject();
    attachToActiveWorkspace(created);
    pushToast(
      tr(
        lang,
        "Sample hybrid project [REAL DATA] loaded.",
        "Mantap! Contoh proyek hybrid [REAL DATA] sudah siap.",
        "サンプルハイブリッドプロジェクト [REAL DATA] を読み込みました。",
      ),
      "success",
    );
    router.push(`/hybrid/${created.id}/location`);
  }

  function handleCreateBlank() {
    if (!canCreateInWorkspace) return;
    const created = createBlankProject(
      tr(lang, "New Hybrid Project", "Proyek Hybrid Baru", "新規ハイブリッドプロジェクト"),
    );
    attachToActiveWorkspace(created);
    pushToast(
      tr(
        lang,
        "New hybrid project created.",
        "Sip! Proyek hybrid baru berhasil dibuat.",
        "新しいハイブリッドプロジェクトを作成しました。",
      ),
      "success",
    );
    router.push(`/hybrid/${created.id}/location`);
  }

  function handleDuplicate(id: string) {
    if (!canCreateInWorkspace) return;
    const copy = duplicateProject(id);
    if (copy) {
      attachToActiveWorkspace(copy);
      refresh();
      pushToast(
        tr(
          lang,
          `Project "${copy.project.project_name}" duplicated.`,
          `Beres! Proyek "${copy.project.project_name}" sudah diduplikat.`,
          `プロジェクト「${copy.project.project_name}」を複製しました。`,
        ),
        "success",
      );
    }
  }

  function handleConfirmDelete(id: string, name: string) {
    deleteProject(id);
    syncProjectDeleteInBackground(id);
    setConfirmDeleteId(null);
    refresh();
    pushToast(
      tr(
        lang,
        `Project "${name}" deleted from browser storage.`,
        `Proyek "${name}" sudah dihapus dari browser.`,
        `プロジェクト「${name}」をブラウザの保存領域から削除しました。`,
      ),
      "info",
    );
  }

  function handleExport(p: HybridProjectConfig) {
    const filename = `${p.project.project_name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.hybrid.json`;
    downloadFile(filename, exportProjectJson(p), "application/json");
    pushToast(
      tr(
        lang,
        "Project JSON file downloaded.",
        "Sip, file JSON proyek sudah terunduh.",
        "プロジェクトのJSONファイルをダウンロードしました。",
      ),
      "success",
    );
  }

  async function handleImportFile(file: File | undefined) {
    if (!file || !canCreateInWorkspace) return;
    try {
      const text = await file.text();
      const imported = importProjectJson(text);
      attachToActiveWorkspace(imported);
      refresh();
      pushToast(
        tr(
          lang,
          `Project "${imported.project.project_name}" imported.`,
          `Mantap! Proyek "${imported.project.project_name}" berhasil diimpor.`,
          `プロジェクト「${imported.project.project_name}」をインポートしました。`,
        ),
        "success",
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : tr(
              lang,
              "Failed to import project JSON.",
              "Gagal mengimpor file JSON proyek.",
              "プロジェクトJSONのインポートに失敗しました。",
            ),
        "error",
      );
    }
  }

  async function handleMoveWorkspace(projectId: string, targetWorkspaceId: string) {
    const nextOrgId = targetWorkspaceId === PERSONAL_WORKSPACE_ID ? null : targetWorkspaceId;
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await setProjectOrganization(client, projectId, nextOrgId);
      refresh();
      pushToast(
        tr(
          lang,
          "Project workspace updated.",
          "Proyek berhasil dipindahkan ke workspace tujuan.",
          "プロジェクトのワークスペースを変更しました。",
        ),
        "success",
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  }

  const workspaceProjects = useMemo(
    () =>
      projects.filter((p) => {
        const orgId = getProjectOrganizationId(p.id);
        if (isPersonalWorkspace) {
          return orgId === null;
        }
        return orgId === activeWorkspaceId;
      }),
    [activeWorkspaceId, isPersonalWorkspace, projects],
  );

  const myCount = workspaceProjects.filter((p) => (rolesMap[p.id] ?? "owner") === "owner").length;
  const sharedCount = workspaceProjects.length - myCount;
  const inReviewCount = workspaceProjects.filter((p) => collabMap[p.id]?.status === "in_review").length;
  const approvedCount = workspaceProjects.filter((p) => collabMap[p.id]?.status === "approved").length;

  const folders = useMemo(() => extractProjectFolders(workspaceProjects), [workspaceProjects]);
  const tags = useMemo(() => extractProjectTags(workspaceProjects), [workspaceProjects]);
  const filterIsActive = hasActiveProjectFilter(orgFilter);

  const tabFilteredProjects = useMemo(
    () =>
      workspaceProjects.filter((p) => {
        if (!isPersonalWorkspace) {
          const st = collabMap[p.id]?.status ?? "draft";
          if (orgReviewTab === "in_review") return st === "in_review";
          if (orgReviewTab === "approved") return st === "approved";
          return true;
        }
        const r = rolesMap[p.id] ?? "owner";
        if (filterTab === "mine") return r === "owner";
        if (filterTab === "shared") return r !== "owner";
        return true;
      }),
    [collabMap, filterTab, isPersonalWorkspace, orgReviewTab, rolesMap, workspaceProjects],
  );

  const filteredProjects = useMemo(
    () => filterAndSortProjects(tabFilteredProjects, resultsMap, orgFilter),
    [orgFilter, resultsMap, tabFilteredProjects],
  );

  const writableOrgs = organizations.filter((o) => canWriteOrganizationProjects(o.role));
  const portfolioSummary = useMemo(
    () =>
      !isPersonalWorkspace
        ? computeOrganizationPortfolioSummary(workspaceProjects, resultsMap, collabMap)
        : null,
    [collabMap, isPersonalWorkspace, resultsMap, workspaceProjects],
  );
  const orgTemplates = useMemo(
    () =>
      !isPersonalWorkspace
        ? workspaceProjects.filter((p) => collabMap[p.id]?.isOrgTemplate)
        : [],
    [collabMap, isPersonalWorkspace, workspaceProjects],
  );

  function handleCreateFromTemplate(templateId: string) {
    if (!canCreateInWorkspace || !templateId) return;
    const tpl = orgTemplates.find((p) => p.id === templateId);
    if (!tpl) return;
    const created = cloneProjectFromTemplate(tpl);
    attachToActiveWorkspace(created);
    pushToast(
      tr(
        lang,
        `Created project from template "${tpl.project.project_name}".`,
        `Proyek baru dibuat dari template "${tpl.project.project_name}".`,
        `テンプレート「${tpl.project.project_name}」から新規作成しました。`,
      ),
      "success",
    );
    router.push(`/hybrid/${created.id}/location`);
  }

  async function handleToggleTemplate(projectId: string, nextVal: boolean) {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await toggleProjectOrgTemplate(client, projectId, nextVal);
      refresh();
      pushToast(
        nextVal
          ? tr(lang, "Saved as organization template.", "Ditandai sebagai template organisasi.", "組織テンプレートに設定しました。")
          : tr(lang, "Removed from organization templates.", "Dihapus dari template organisasi.", "組織テンプレートから解除しました。"),
        "success",
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">{tr(lang, "Step 1 of 10", "Langkah 1 dari 10", "ステップ 1 / 10")}</p>
          <h1>
            {tr(
              lang,
              "Hybrid Energy System Projects",
              "Proyek Sistem Energi Hybrid",
              "ハイブリッドエネルギーシステム・プロジェクト一覧",
            )}
          </h1>
          <p className="lead">
            {tr(
              lang,
              "Compose, simulate, and analyze hybrid energy systems (PV, BESS, Biomass, Diesel, and EMS) from hourly steps to a 25-year project lifetime. Projects are saved locally in your browser and can be exported or imported as JSON.",
              "Rancang, simulasikan, dan analisis sistem energi hybrid (PV, BESS, Biomass, Diesel, dan EMS) dari skala per jam sampai 25 tahun. Semua proyek tersimpan aman di browser kamu dan bisa diekspor/impor lewat file JSON.",
              "太陽光 (PV)、蓄電池 (BESS)、バイオマス、ディーゼル発電、およびEMSを組み合わせたハイブリッド電源システムを、1時間単位から25年間の事業期間まで設計・シミュレーションします。",
            )}
          </p>
        </div>
        <div className="actions-inline">
          <button
            type="button"
            className="btn primary"
            disabled={!canCreateInWorkspace}
            onClick={handleCreateSample}
          >
            {tr(
              lang,
              "Load Sample Project [REAL DATA]",
              "Muat Proyek Contoh [REAL DATA]",
              "サンプルプロジェクト読込 [REAL DATA]",
            )}
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!canCreateInWorkspace}
            onClick={handleCreateBlank}
          >
            <IconPlus size={15} />
            {tr(lang, "Create New Project", "Buat Proyek Baru", "新規プロジェクト作成")}
          </button>
          <button
            type="button"
            className="btn ghost"
            disabled={!canCreateInWorkspace}
            onClick={() => fileInputRef.current?.click()}
          >
            <IconUpload size={15} />
            {tr(lang, "Import JSON", "Impor JSON", "JSONインポート")}
          </button>
          {orgTemplates.length > 0 && canCreateInWorkspace && (
            <select
              aria-label={tr(lang, "Create from organization template", "Buat dari template organisasi", "組織テンプレートから作成")}
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  handleCreateFromTemplate(e.target.value);
                  e.target.value = "";
                }
              }}
              style={{ minHeight: "44px" }}
            >
              <option value="">
                {tr(lang, "New from Template...", "Buat dari Template...", "テンプレートから作成...")}
              </option>
              {orgTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.project.project_name}
                </option>
              ))}
            </select>
          )}
          <Link href="/hybrid/guide" className="btn ghost">
            <IconBookOpen size={15} />
            {tr(lang, "Open Guide", "Buka Panduan", "利用ガイド")}
          </Link>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            aria-label={tr(
              lang,
              "Choose project JSON file",
              "Pilih file JSON proyek",
              "プロジェクトJSONファイルを選択",
            )}
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <WorkspaceSwitcher
        onWorkspaceChanged={refresh}
        onOpenSettings={() => setOrgSettingsOpen(true)}
      />

      {portfolioSummary && activeOrg && portfolioSummary.totalProjects > 0 && (
        <section
          className="card"
          aria-label={tr(lang, "Organization Portfolio Summary", "Ringkasan Portofolio Organisasi", "組織ポートフォリオ概要")}
          style={{
            marginBottom: "1rem",
            padding: "0.75rem 1rem",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(8.5rem, 1fr))",
            gap: "0.75rem",
          }}
        >
          <div>
            <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
              {tr(lang, "Total Projects", "Total Proyek", "総案件数")}
            </span>
            <strong className="tabular-nums" style={{ fontSize: "1.1rem" }}>
              {portfolioSummary.totalProjects}
            </strong>
          </div>
          <div>
            <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
              {tr(lang, "Pipeline PV", "Total PV", "PV合計容量")}
            </span>
            <strong className="tabular-nums" style={{ fontSize: "1.1rem" }}>
              {formatNumber(portfolioSummary.totalPvKwp, lang, 0)} kWp
            </strong>
          </div>
          <div>
            <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
              {tr(lang, "Pipeline BESS", "Total BESS", "蓄電池合計")}
            </span>
            <strong className="tabular-nums" style={{ fontSize: "1.1rem" }}>
              {formatNumber(portfolioSummary.totalBessKwh, lang, 0)} kWh
            </strong>
          </div>
          <div>
            <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
              {tr(lang, "Viable", "Layak", "採算性あり")}
            </span>
            <strong className="tabular-nums" style={{ fontSize: "1.1rem" }}>
              {portfolioSummary.viableCount}
            </strong>
          </div>
          <div>
            <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
              {tr(lang, "Pending ACC", "Menunggu ACC", "承認待ち")}
            </span>
            <strong className="tabular-nums" style={{ fontSize: "1.1rem" }}>
              {portfolioSummary.inReviewCount}
            </strong>
          </div>
        </section>
      )}

      {isOrgViewer && (
        <div className="warn" role="status" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0 }}>
            {tr(
              lang,
              "Read-only mode (Organization Viewer): You can inspect projects and results in this organization, but creating, editing, or deleting projects is disabled.",
              "Mode Baca-Saja (Viewer Organisasi): Anda dapat melihat proyek dan hasil di organisasi ini, namun tombol buat, ubah, dan hapus dinonaktifkan.",
              "閲覧専用モード (組織Viewer): この組織のプロジェクトと結果の閲覧のみ可能で、作成・編集・削除は無効化されています。",
            )}
          </p>
        </div>
      )}

      <CloudWorkspaceBar onSynced={refresh} />

      {!ready ? (
        <div className="state" role="status">
          <p>
            {tr(
              lang,
              "Loading projects from local storage...",
              "Lagi memuat daftar proyek dari browser...",
              "ローカルストレージからプロジェクトを読み込み中...",
            )}
          </p>
        </div>
      ) : workspaceProjects.length === 0 ? (
        <div className="state">
          <h2>
            {tr(
              lang,
              "No saved hybrid projects yet",
              "Belum ada proyek hybrid tersimpan nih",
              "保存されたハイブリッドプロジェクトがありません",
            )}
          </h2>
          <p>
            {tr(
              lang,
              <>
                Get started quickly by loading the complete sample hybrid project (500 kWp PV + 600 kWh BESS + 250 kW Biomass labeled{" "}
                <code>[REAL DATA]</code>), or create a blank project from scratch.
              </>,
              <>
                Yuk mulai cepat dengan memuat contoh proyek hybrid lengkap (PV 500 kWp + BESS 600 kWh + Biomass 250 kW berlabel{" "}
                <code>[REAL DATA]</code>), atau langsung bikin proyek baru dari nol!
              </>,
              <>
                <code>[REAL DATA]</code> 付きサンプルプロジェクト（PV 500 kWp + 蓄電池 600 kWh + バイオマス 250 kW）を読み込んで今すぐ始めるか、新規プロジェクトを作成してください。
              </>,
            )}
          </p>
          <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
            <button
              type="button"
              className="btn primary"
              disabled={!canCreateInWorkspace}
              onClick={handleCreateSample}
            >
              {tr(
                lang,
                "Load Sample Project [REAL DATA]",
                "Muat Proyek Contoh [REAL DATA]",
                "サンプルプロジェクト読込 [REAL DATA]",
              )}
            </button>
            <button
              type="button"
              className="btn ghost"
              disabled={!canCreateInWorkspace}
              onClick={handleCreateBlank}
            >
              {tr(lang, "Create New Project", "Buat Proyek Baru", "新規プロジェクト作成")}
            </button>
          </div>
        </div>
      ) : (
        <>
          {isPersonalWorkspace ? (
            <div
              role="tablist"
              aria-label={tr(lang, "Filter projects", "Filter daftar proyek", "プロジェクトの絞り込み")}
              className="seg"
              style={{ marginBottom: "1rem", flexWrap: "wrap" }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={filterTab === "all"}
                className={filterTab === "all" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setFilterTab("all")}
              >
                {tr(lang, `All (${workspaceProjects.length})`, `Semua (${workspaceProjects.length})`, `すべて (${workspaceProjects.length})`)}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterTab === "mine"}
                className={filterTab === "mine" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setFilterTab("mine")}
              >
                {tr(lang, `My Projects (${myCount})`, `Proyek Saya (${myCount})`, `マイプロジェクト (${myCount})`)}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterTab === "shared"}
                className={filterTab === "shared" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setFilterTab("shared")}
              >
                {tr(lang, `Shared with Me (${sharedCount})`, `Dibagikan ke Saya (${sharedCount})`, `共有されたプロジェクト (${sharedCount})`)}
              </button>
            </div>
          ) : (
            <div
              role="tablist"
              aria-label={tr(lang, "Review queue filter", "Filter antrean review", "承認キュー絞り込み")}
              className="seg"
              style={{ marginBottom: "1rem", flexWrap: "wrap" }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={orgReviewTab === "all"}
                className={orgReviewTab === "all" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setOrgReviewTab("all")}
              >
                {tr(lang, `All (${workspaceProjects.length})`, `Semua (${workspaceProjects.length})`, `すべて (${workspaceProjects.length})`)}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={orgReviewTab === "in_review"}
                className={orgReviewTab === "in_review" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setOrgReviewTab("in_review")}
              >
                {tr(lang, `In Review (${inReviewCount})`, `Perlu Review (${inReviewCount})`, `レビュー待ち (${inReviewCount})`)}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={orgReviewTab === "approved"}
                className={orgReviewTab === "approved" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                style={{ minHeight: "44px" }}
                onClick={() => setOrgReviewTab("approved")}
              >
                {tr(lang, `Approved (${approvedCount})`, `Disetujui (${approvedCount})`, `承認済み (${approvedCount})`)}
              </button>
            </div>
          )}

          <section
            className="project-org-toolbar"
            aria-label={tr(lang, "Search and filter projects", "Cari dan saring proyek", "プロジェクト検索と絞り込み")}
          >
            <div className="project-org-controls">
              <div className="project-org-field is-search">
                <label htmlFor="project-org-search">
                  {tr(lang, "Search projects", "Cari proyek", "プロジェクト検索")}
                </label>
                <input
                  id="project-org-search"
                  type="search"
                  value={orgFilter.query}
                  onChange={(e) => setOrgFilter((prev) => ({ ...prev, query: e.target.value }))}
                  placeholder={tr(
                    lang,
                    "Name, client, folder, tag, timezone...",
                    "Nama, klien, folder, tag, zona waktu...",
                    "案件名、顧客、フォルダ、タグ...",
                  )}
                />
              </div>

              <div className="project-org-field">
                <label htmlFor="project-org-viability">
                  {tr(lang, "Status", "Status Kelayakan", "採算性ステータス")}
                </label>
                <select
                  id="project-org-viability"
                  value={orgFilter.viability}
                  onChange={(e) =>
                    setOrgFilter((prev) => ({
                      ...prev,
                      viability: e.target.value as ProjectViabilityFilter,
                    }))
                  }
                >
                  <option value="all">{tr(lang, "All statuses", "Semua status", "すべて")}</option>
                  <option value="viable">{tr(lang, "Viable", "Layak", "採算性あり")}</option>
                  <option value="marginal">{tr(lang, "Marginal", "Marjinal", "境界水準")}</option>
                  <option value="unviable">{tr(lang, "Unviable", "Belum Layak", "採算性なし")}</option>
                  <option value="not_simulated">{tr(lang, "Not simulated", "Belum disimulasikan", "未計算")}</option>
                </select>
              </div>

              {folders.length > 0 && (
                <div className="project-org-field">
                  <label htmlFor="project-org-folder">
                    {tr(lang, "Folder", "Folder", "フォルダ")}
                  </label>
                  <select
                    id="project-org-folder"
                    value={orgFilter.folder}
                    onChange={(e) => setOrgFilter((prev) => ({ ...prev, folder: e.target.value }))}
                  >
                    <option value="all">{tr(lang, "All folders", "Semua folder", "すべて")}</option>
                    {folders.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {tags.length > 0 && (
                <div className="project-org-field">
                  <label htmlFor="project-org-tag">
                    {tr(lang, "Tag", "Tag", "タグ")}
                  </label>
                  <select
                    id="project-org-tag"
                    value={orgFilter.tag}
                    onChange={(e) => setOrgFilter((prev) => ({ ...prev, tag: e.target.value }))}
                  >
                    <option value="all">{tr(lang, "All tags", "Semua tag", "すべて")}</option>
                    {tags.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="project-org-field">
                <label htmlFor="project-org-sort">
                  {tr(lang, "Sort by", "Urutkan", "並び替え")}
                </label>
                <select
                  id="project-org-sort"
                  value={orgFilter.sortBy}
                  onChange={(e) =>
                    setOrgFilter((prev) => ({
                      ...prev,
                      sortBy: e.target.value as ProjectSortOption,
                    }))
                  }
                >
                  <option value="updated_desc">{tr(lang, "Recently updated", "Terbaru diubah", "更新が新しい順")}</option>
                  <option value="updated_asc">{tr(lang, "Oldest updated", "Terlama diubah", "更新が古い順")}</option>
                  <option value="name_asc">{tr(lang, "Name (A to Z)", "Nama (A ke Z)", "名前順 (昇順)")}</option>
                  <option value="name_desc">{tr(lang, "Name (Z to A)", "Nama (Z ke A)", "名前順 (降順)")}</option>
                </select>
              </div>
            </div>

            <div className="project-org-meta">
              <span className="tabular-nums">
                {tr(
                  lang,
                  `Showing ${filteredProjects.length} of ${tabFilteredProjects.length} project(s)`,
                  `Menampilkan ${filteredProjects.length} dari ${tabFilteredProjects.length} proyek`,
                  `${tabFilteredProjects.length} 件中 ${filteredProjects.length} 件を表示`,
                )}
              </span>
              {filterIsActive && (
                <button
                  type="button"
                  className="btn btn-sm ghost"
                  onClick={() => setOrgFilter(DEFAULT_PROJECT_FILTER_STATE)}
                >
                  {tr(lang, "Reset Filter", "Reset Filter", "フィルターをリセット")}
                </button>
              )}
            </div>
          </section>

          {filteredProjects.length === 0 ? (
            <div className="state">
              <p style={{ margin: 0 }}>
                {filterIsActive
                  ? tr(
                      lang,
                      "No projects match the active search or filters.",
                      "Tidak ada proyek yang cocok dengan pencarian atau filter.",
                      "検索条件またはフィルターに一致するプロジェクトがありません。",
                    )
                  : filterTab === "shared"
                    ? tr(
                        lang,
                        "No projects have been shared with your account yet.",
                        "Belum ada proyek yang dibagikan ke akun Anda.",
                        "アカウントに共有されたプロジェクトはまだありません。",
                      )
                    : tr(
                        lang,
                        "No personal projects match this filter.",
                        "Belum ada proyek pribadi pada filter ini.",
                        "このフィルターに一致するマイプロジェクトはありません。",
                      )}
              </p>
              {filterIsActive && (
                <div className="actions-inline" style={{ marginTop: "0.75rem" }}>
                  <button
                    type="button"
                    className="btn btn-sm ghost"
                    onClick={() => setOrgFilter(DEFAULT_PROJECT_FILTER_STATE)}
                  >
                    {tr(lang, "Reset Filter", "Reset Filter", "フィルターをリセット")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid-3">
              {filteredProjects.map((p) => {
                const res = resultsMap[p.id];
                const isStale = Boolean(res && isSimulationResultStale(p, res));
                const isConfirmingDelete = confirmDeleteId === p.id;
                const role = rolesMap[p.id] ?? "owner";
                const collab = collabMap[p.id];
                const isCardLocked = collab ? isProjectLockedStatus(collab.status) : false;
                const isOwner = role === "owner";
                const roleLabel =
                  role === "owner"
                    ? tr(lang, "Owner", "Owner", "オーナー")
                    : role === "editor"
                      ? tr(lang, "Editor", "Editor", "編集者")
                      : tr(lang, "Viewer", "Viewer", "閲覧者");

                return (
                  <article key={p.id} className="project-card">
                    <div>
                      <div className="actions-inline" style={{ justifyContent: "space-between", marginBottom: "0.5rem" }}>
                        <div className="actions-inline" style={{ gap: "0.35rem", flexWrap: "wrap" }}>
                          <span className="chip">{p.project.currency_code}</span>
                          <span className={role === "viewer" ? "chip chip-marginal" : "chip"}>
                            {roleLabel}
                          </span>
                          {collab && collab.status !== "draft" && (
                            <span className={collab.status === "approved" ? "chip chip-viable" : "chip chip-marginal"}>
                              {collab.status === "approved"
                                ? tr(lang, "Approved", "ACC", "承認済")
                                : collab.status === "in_review"
                                  ? tr(lang, "In Review", "Review", "レビュー中")
                                  : tr(lang, "Revision", "Revisi", "修正依頼")}
                            </span>
                          )}
                          {collab && (collab.revision > 1 || collab.status !== "draft") && (
                            <span className="chip tabular-nums">Rev {collab.revision}</span>
                          )}
                          {collab?.isOrgTemplate && (
                            <span className="chip chip-viable">
                              {tr(lang, "Template", "Template", "テンプレート")}
                            </span>
                          )}
                        </div>
                        <ViabilityChip status={res?.finance_summary?.viability_status ?? null} stale={isStale} />
                      </div>
                      <h3>{p.project.project_name}</h3>
                      <p className="note tabular-nums">
                        {tr(lang, "Coordinates", "Koordinat", "座標")}: {p.project.latitude.toFixed(2)}, {p.project.longitude.toFixed(2)} ({p.project.timezone})
                      </p>
                      <p className="note tabular-nums">
                        PV {formatNumber(p.components.pv.capacity_kwp, lang, 0)} kWp
                        {p.components.bess.enabled ? ` | BESS ${formatNumber(p.components.bess.nominal_capacity_kwh, lang, 0)} kWh` : ""}
                        {p.components.biomass.enabled ? ` | Biomass ${formatNumber(p.components.biomass.rated_capacity_kw, lang, 0)} kW` : ""}
                        {p.components.diesel?.enabled ? ` | Diesel ${formatNumber(p.components.diesel.rated_capacity_kw, lang, 0)} kW` : ""}
                      </p>
                      <p className="note">
                        {tr(lang, "Updated", "Diperbarui", "最終更新")}:{" "}
                        {new Date(p.updatedAt).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                      </p>
                      {(p.project.client_name || p.project.folder_label || (p.project.tags && p.project.tags.length > 0)) && (
                        <div className="project-meta-chips">
                          {p.project.client_name && (
                            <span className="project-meta-chip">
                              {tr(lang, "Client", "Klien", "顧客")}: {p.project.client_name}
                            </span>
                          )}
                          {p.project.folder_label && (
                            <span className="project-meta-chip">{p.project.folder_label}</span>
                          )}
                          {p.project.tags?.map((tag) => (
                            <span key={tag} className="project-meta-chip">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="actions-inline">
                      <Link href={`/hybrid/${p.id}/location`} className="btn btn-sm primary">
                        <IconSliders size={14} />
                        {role === "viewer" || isCardLocked
                          ? tr(lang, "View Project", "Lihat Proyek", "プロジェクトを見る")
                          : tr(lang, "Open Configuration", "Atur Proyek", "設定を開く")}
                      </Link>
                      {res && (
                        <Link href={`/hybrid/${p.id}/results`} className="btn btn-sm ghost">
                          <IconBarChart size={14} />
                          {tr(lang, "View Results", "Lihat Hasil", "結果を見る")}
                        </Link>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-icon ghost"
                        disabled={!canCreateInWorkspace}
                        aria-label={tr(
                          lang,
                          `Duplicate project ${p.project.project_name}`,
                          `Duplikat proyek ${p.project.project_name}`,
                          `プロジェクト ${p.project.project_name} を複製`,
                        )}
                        title={tr(lang, "Duplicate project", "Duplikat proyek", "プロジェクトを複製")}
                        onClick={() => handleDuplicate(p.id)}
                      >
                        <IconCopy size={15} />
                      </button>
                      {isOwner && configured && user && !isPersonalWorkspace && !isCardLocked && (
                        <button
                          type="button"
                          className="btn btn-sm ghost"
                          onClick={() => void handleToggleTemplate(p.id, !collab?.isOrgTemplate)}
                        >
                          {collab?.isOrgTemplate
                            ? tr(lang, "Unset Template", "Hapus Template", "テンプレート解除")
                            : tr(lang, "Set Template", "Jadikan Template", "テンプレート化")}
                        </button>
                      )}
                      {isOwner && configured && user && writableOrgs.length > 0 && (
                        <select
                          aria-label={tr(
                            lang,
                            `Workspace for ${p.project.project_name}`,
                            `Workspace untuk ${p.project.project_name}`,
                            `${p.project.project_name} のワークスペース`,
                          )}
                          value={getProjectOrganizationId(p.id) ?? PERSONAL_WORKSPACE_ID}
                          onChange={(e) => void handleMoveWorkspace(p.id, e.target.value)}
                          style={{ minHeight: "36px", fontSize: "0.8125rem", maxWidth: "10rem" }}
                        >
                          <option value={PERSONAL_WORKSPACE_ID}>
                            {tr(lang, "Personal", "Personal", "個人")}
                          </option>
                          {writableOrgs.map((org) => (
                            <option key={org.id} value={org.id}>
                              {org.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-icon ghost"
                        aria-label={tr(
                          lang,
                          `Export JSON for project ${p.project.project_name}`,
                          `Ekspor JSON proyek ${p.project.project_name}`,
                          `プロジェクト ${p.project.project_name} のJSONを出力`,
                        )}
                        title={tr(lang, "Export JSON", "Ekspor JSON", "JSON出力")}
                        onClick={() => handleExport(p)}
                      >
                        <IconDownload size={15} />
                      </button>

                      {isOwner && (
                        isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm danger-ghost"
                              aria-label={tr(
                                lang,
                                `Confirm delete project ${p.project.project_name}`,
                                `Yakin hapus proyek ${p.project.project_name}`,
                                `プロジェクト ${p.project.project_name} の削除を確定`,
                              )}
                              onClick={() => handleConfirmDelete(p.id, p.project.project_name)}
                            >
                              {tr(lang, "Confirm Delete", "Yakin Hapus", "削除を確定")}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm ghost"
                              aria-label={tr(
                                lang,
                                `Cancel delete project ${p.project.project_name}`,
                                `Batal hapus proyek ${p.project.project_name}`,
                                `プロジェクト ${p.project.project_name} の削除をキャンセル`,
                              )}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {tr(lang, "Cancel", "Batal", "キャンセル")}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm btn-icon danger-ghost"
                            aria-label={tr(
                              lang,
                              `Delete project ${p.project.project_name}`,
                              `Hapus proyek ${p.project.project_name}`,
                              `プロジェクト ${p.project.project_name} を削除`,
                            )}
                            title={tr(lang, "Delete project", "Hapus proyek", "プロジェクトを削除")}
                            onClick={() => setConfirmDeleteId(p.id)}
                          >
                            <IconTrash size={15} />
                          </button>
                        )
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
      <OrganizationSettingsModal
        open={orgSettingsOpen}
        organization={activeOrg}
        onClose={() => setOrgSettingsOpen(false)}
      />
    </>
  );
}
