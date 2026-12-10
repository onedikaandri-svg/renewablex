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
import AppWorkspaceShell from "@/components/hybrid/AppWorkspaceShell";
import CloudWorkspaceBar from "@/components/hybrid/CloudWorkspaceBar";
import OrganizationSettingsModal from "@/components/hybrid/OrganizationSettingsModal";
import PageHeader from "@/components/hybrid/PageHeader";
import PillTabs from "@/components/hybrid/PillTabs";
import UnifiedKpiCard from "@/components/hybrid/UnifiedKpiCard";
import WorkspaceSwitcher from "@/components/hybrid/WorkspaceSwitcher";
import { stripRealDataTag } from "@/lib/system-design-helpers";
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
    <AppWorkspaceShell>
      <PageHeader
        showDivider
        title={tr(lang, "Projects", "Proyek", "プロジェクト")}
        infoLabel={tr(lang, "Workspace info and guide", "Info workspace dan panduan", "ワークスペース情報とガイド")}
        infoContent={
          <>
            <strong style={{ fontSize: "0.875rem", fontWeight: 600 }}>
              {tr(lang, "Hybrid Energy System Studio", "Studio Sistem Energi Hybrid", "ハイブリッドエネルギーシステム")}
            </strong>
            <p className="note" style={{ fontSize: "0.75rem" }}>
              {tr(
                lang,
                "Compose, simulate, and analyze hybrid energy systems (PV, BESS, Biomass, Diesel, and EMS) across a 25-year lifetime. Projects can be exported or imported as JSON.",
                "Rancang, simulasikan, dan analisis sistem energi hybrid (PV, BESS, Biomass, Diesel, dan EMS) dari skala per jam sampai 25 tahun. Proyek dapat diekspor atau diimpor dalam format JSON.",
                "太陽光 (PV)、蓄電池 (BESS)、バイオマス、ディーゼル、EMSを組み合わせたシステムを25年間シミュレーションします。",
              )}
            </p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <Link href="/hybrid/guide" className="wm-btn-outlined">
                <IconBookOpen size={14} />
                <span>{tr(lang, "Open Guide", "Buka Panduan", "利用ガイド")}</span>
              </Link>
              {orgTemplates.length > 0 && canCreateInWorkspace && (
                <select
                  aria-label={tr(lang, "Create from organization template", "Buat dari template organisasi", "組織テンプレートから作成")}
                  className="wm-select"
                  style={{ width: "auto" }}
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleCreateFromTemplate(e.target.value);
                      e.target.value = "";
                    }
                  }}
                >
                  <option value="">{tr(lang, "New from Template...", "Buat dari Template...", "テンプレートから作成...")}</option>
                  {orgTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {stripRealDataTag(tpl.project.project_name)}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <CloudWorkspaceBar onSynced={refresh} />
          </>
        }
        leftExtra={
          <WorkspaceSwitcher
            onWorkspaceChanged={refresh}
            onOpenSettings={() => setOrgSettingsOpen(true)}
          />
        }
        secondaryActions={
          <>
            <button
              type="button"
              className="wm-btn-outlined"
              disabled={!canCreateInWorkspace}
              onClick={handleCreateSample}
            >
              {tr(lang, "Load Sample", "Muat Contoh", "サンプル読込")}
            </button>
            <button
              type="button"
              className="wm-btn-outlined"
              disabled={!canCreateInWorkspace}
              onClick={() => fileInputRef.current?.click()}
            >
              <IconUpload size={14} />
              <span>{tr(lang, "Import JSON", "Impor JSON", "JSON読込")}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              aria-label={tr(lang, "Choose project JSON file", "Pilih file JSON proyek", "プロジェクトJSONファイルを選択")}
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </>
        }
        primaryAction={
          <button
            type="button"
            className="wm-btn-charcoal"
            disabled={!canCreateInWorkspace}
            onClick={handleCreateBlank}
          >
            <IconPlus size={14} />
            <span>{tr(lang, "New Project", "Proyek Baru", "新規プロジェクト")}</span>
          </button>
        }
      />

      {portfolioSummary && activeOrg && portfolioSummary.totalProjects > 0 && (
        <UnifiedKpiCard
          ariaLabel={tr(lang, "Organization Portfolio Summary", "Ringkasan Portofolio Organisasi", "組織ポートフォリオ概要")}
          items={[
            {
              label: tr(lang, "Total Projects", "Total Proyek", "総案件数"),
              value: `${portfolioSummary.totalProjects}`,
              sub: `${portfolioSummary.inReviewCount} ${tr(lang, "pending ACC", "menunggu ACC", "承認待ち")}`,
            },
            {
              label: tr(lang, "Pipeline PV", "Total PV", "PV合計容量"),
              value: `${formatNumber(portfolioSummary.totalPvKwp, lang, 0)} kWp`,
            },
            {
              label: tr(lang, "Pipeline BESS", "Total BESS", "蓄電池合計"),
              value: `${formatNumber(portfolioSummary.totalBessKwh, lang, 0)} kWh`,
            },
            {
              label: tr(lang, "Viable Projects", "Proyek Layak", "採算性あり"),
              value: `${portfolioSummary.viableCount}`,
              badge: { label: tr(lang, "Active Portfolio", "Portofolio Aktif", "稼働中"), tone: "viable" },
            },
          ]}
        />
      )}

      {isOrgViewer && (
        <div className="warn" role="status" style={{ borderRadius: "16px", marginBottom: "16px" }}>
          <p style={{ margin: 0 }}>
            {tr(
              lang,
              "Read-only mode (Organization Viewer): You can inspect projects and results, but creating, editing, or deleting is disabled.",
              "Mode Baca-Saja (Viewer Organisasi): Anda dapat melihat proyek dan hasil di organisasi ini, namun tombol buat, ubah, dan hapus dinonaktifkan.",
              "閲覧専用モード (組織Viewer): 閲覧のみ可能で、作成・編集・削除は無効です。",
            )}
          </p>
        </div>
      )}

      {!ready ? (
        <div className="state" role="status" style={{ borderRadius: "16px" }}>
          <p>{tr(lang, "Loading projects...", "Memuat daftar proyek...", "プロジェクトを読み込み中...")}</p>
        </div>
      ) : workspaceProjects.length === 0 ? (
        <div className="state" style={{ borderRadius: "16px" }}>
          <h2 className="wm-h2" style={{ marginBottom: "0.35rem" }}>
            {tr(lang, "No saved hybrid projects yet", "Belum ada proyek hybrid tersimpan", "保存されたプロジェクトがありません")}
          </h2>
          <p>
            {tr(
              lang,
              "Start quickly by loading the sample hybrid project (500 kWp PV + 600 kWh BESS + 250 kW Biomass), or create a blank project.",
              "Mulai cepat dengan memuat contoh proyek hybrid lengkap (PV 500 kWp + BESS 600 kWh + Biomass 250 kW), atau buat proyek baru dari nol.",
              "サンプルプロジェクト（PV 500 kWp + 蓄電池 600 kWh + バイオマス 250 kW）を読み込むか、新規作成してください。",
            )}
          </p>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.875rem", flexWrap: "wrap" }}>
            <button type="button" className="wm-btn-charcoal" disabled={!canCreateInWorkspace} onClick={handleCreateSample}>
              {tr(lang, "Load Sample Project", "Muat Proyek Contoh", "サンプル読込")}
            </button>
            <button type="button" className="wm-btn-outlined" disabled={!canCreateInWorkspace} onClick={handleCreateBlank}>
              <IconPlus size={14} />
              <span>{tr(lang, "New Project", "Proyek Baru", "新規プロジェクト")}</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="wm-proj-toolbar">
            {isPersonalWorkspace ? (
              <PillTabs<ProjectFilterTab>
                ariaLabel={tr(lang, "Filter projects", "Filter daftar proyek", "プロジェクト絞り込み")}
                value={filterTab}
                onChange={setFilterTab}
                items={[
                  { key: "all", label: tr(lang, `All (${workspaceProjects.length})`, `Semua (${workspaceProjects.length})`, `すべて (${workspaceProjects.length})`) },
                  { key: "mine", label: tr(lang, `My Projects (${myCount})`, `Proyek Saya (${myCount})`, `マイプロジェクト (${myCount})`) },
                  { key: "shared", label: tr(lang, `Shared (${sharedCount})`, `Dibagikan (${sharedCount})`, `共有 (${sharedCount})`) },
                ]}
              />
            ) : (
              <PillTabs<OrgReviewFilterTab>
                ariaLabel={tr(lang, "Review queue filter", "Filter antrean review", "承認キュー絞り込み")}
                value={orgReviewTab}
                onChange={setOrgReviewTab}
                items={[
                  { key: "all", label: tr(lang, `All (${workspaceProjects.length})`, `Semua (${workspaceProjects.length})`, `すべて (${workspaceProjects.length})`) },
                  { key: "in_review", label: tr(lang, `In Review (${inReviewCount})`, `Perlu Review (${inReviewCount})`, `レビュー待ち (${inReviewCount})`) },
                  { key: "approved", label: tr(lang, `Approved (${approvedCount})`, `Disetujui (${approvedCount})`, `承認済み (${approvedCount})`) },
                ]}
              />
            )}

            <div className="wm-proj-controls">
              <input
                id="project-org-search"
                type="search"
                className="wm-input"
                style={{ width: "13.5rem" }}
                aria-label={tr(lang, "Search projects", "Cari proyek", "プロジェクト検索")}
                value={orgFilter.query}
                onChange={(e) => setOrgFilter((prev) => ({ ...prev, query: e.target.value }))}
                placeholder={tr(lang, "Search projects...", "Cari proyek...", "案件を検索...")}
              />

              <select
                id="project-org-viability"
                className="wm-select"
                style={{ width: "auto" }}
                aria-label={tr(lang, "Status", "Status kelayakan", "ステータス")}
                value={orgFilter.viability}
                onChange={(e) => setOrgFilter((prev) => ({ ...prev, viability: e.target.value as ProjectViabilityFilter }))}
              >
                <option value="all">{tr(lang, "All statuses", "Semua status", "すべての状態")}</option>
                <option value="viable">{tr(lang, "Viable", "Layak", "採算性あり")}</option>
                <option value="marginal">{tr(lang, "Marginal", "Marjinal", "境界水準")}</option>
                <option value="unviable">{tr(lang, "Unviable", "Belum Layak", "採算性なし")}</option>
                <option value="not_simulated">{tr(lang, "Not simulated", "Belum disimulasikan", "未計算")}</option>
              </select>

              {folders.length > 0 && (
                <select
                  id="project-org-folder"
                  className="wm-select"
                  style={{ width: "auto" }}
                  aria-label="Folder"
                  value={orgFilter.folder}
                  onChange={(e) => setOrgFilter((prev) => ({ ...prev, folder: e.target.value }))}
                >
                  <option value="all">{tr(lang, "All folders", "Semua folder", "すべて")}</option>
                  {folders.map((folder) => (
                    <option key={folder} value={folder}>{folder}</option>
                  ))}
                </select>
              )}

              {tags.length > 0 && (
                <select
                  id="project-org-tag"
                  className="wm-select"
                  style={{ width: "auto" }}
                  aria-label="Tag"
                  value={orgFilter.tag}
                  onChange={(e) => setOrgFilter((prev) => ({ ...prev, tag: e.target.value }))}
                >
                  <option value="all">{tr(lang, "All tags", "Semua tag", "すべて")}</option>
                  {tags.map((tag) => (
                    <option key={tag} value={tag}>{tag}</option>
                  ))}
                </select>
              )}

              <select
                id="project-org-sort"
                className="wm-select"
                style={{ width: "auto" }}
                aria-label={tr(lang, "Sort by", "Urutkan", "並び替え")}
                value={orgFilter.sortBy}
                onChange={(e) => setOrgFilter((prev) => ({ ...prev, sortBy: e.target.value as ProjectSortOption }))}
              >
                <option value="updated_desc">{tr(lang, "Recently updated", "Terbaru diubah", "更新が新しい順")}</option>
                <option value="updated_asc">{tr(lang, "Oldest updated", "Terlama diubah", "更新が古い順")}</option>
                <option value="name_asc">{tr(lang, "Name (A-Z)", "Nama (A-Z)", "名前順 (昇順)")}</option>
                <option value="name_desc">{tr(lang, "Name (Z-A)", "Nama (Z-A)", "名前順 (降順)")}</option>
              </select>

              {filterIsActive && (
                <button
                  type="button"
                  className="wm-btn-outlined"
                  onClick={() => setOrgFilter(DEFAULT_PROJECT_FILTER_STATE)}
                >
                  {tr(lang, "Reset", "Reset", "リセット")}
                </button>
              )}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="state" style={{ borderRadius: "16px" }}>
              <p style={{ margin: 0 }}>
                {filterIsActive
                  ? tr(lang, "No projects match the active search or filters.", "Tidak ada proyek yang cocok dengan pencarian atau filter.", "条件に一致するプロジェクトがありません。")
                  : filterTab === "shared"
                    ? tr(lang, "No projects have been shared with your account yet.", "Belum ada proyek yang dibagikan ke akun Anda.", "共有されたプロジェクトはありません。")
                    : tr(lang, "No projects match this filter.", "Belum ada proyek pada filter ini.", "該当するプロジェクトはありません。")}
              </p>
            </div>
          ) : (
            <>
              <div className="wm-proj-grid">
                {filteredProjects.map((p) => {
                  const res = resultsMap[p.id];
                  const isStale = Boolean(res && isSimulationResultStale(p, res));
                  const isConfirmingDelete = confirmDeleteId === p.id;
                  const role = rolesMap[p.id] ?? "owner";
                  const collab = collabMap[p.id];
                  const isCardLocked = collab ? isProjectLockedStatus(collab.status) : false;
                  const isOwner = role === "owner";
                  const cleanTitle = stripRealDataTag(p.project.project_name);
                  const roleLabel =
                    role === "owner" ? "Owner" : role === "editor" ? "Editor" : "Viewer";

                  const status = res?.finance_summary?.viability_status ?? null;
                  const statusTone = !status
                    ? "neutral"
                    : isStale
                      ? "marginal"
                      : status === "viable"
                        ? "viable"
                        : status === "marginal"
                          ? "marginal"
                          : "unviable";
                  const statusLabel = !status
                    ? tr(lang, "Not simulated", "Belum disimulasikan", "未計算")
                    : isStale
                      ? tr(lang, "Needs Re-run", "Perlu Hitung Ulang", "再計算が必要")
                      : status === "viable"
                        ? tr(lang, "Viable", "Layak", "採算性あり")
                        : status === "marginal"
                          ? tr(lang, "Marginal", "Marjinal", "境界水準")
                          : tr(lang, "Unviable", "Belum Layak", "採算性なし");

                  return (
                    <article key={p.id} className="wm-proj-card">
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                            <span className="wm-status-pill wm-pill-neutral">{p.project.currency_code}</span>
                            <span className="wm-status-pill wm-pill-neutral">{roleLabel}</span>
                            {collab && collab.status !== "draft" && (
                              <span className={`wm-status-pill ${collab.status === "approved" ? "wm-pill-viable" : "wm-pill-marginal"}`}>
                                {collab.status === "approved" ? "ACC" : collab.status === "in_review" ? "Review" : "Revisi"}
                              </span>
                            )}
                            {collab?.isOrgTemplate && (
                              <span className="wm-status-pill wm-pill-viable">Template</span>
                            )}
                          </div>
                          <span className={`wm-status-pill wm-pill-${statusTone}`}>{statusLabel}</span>
                        </div>

                        <h2 className="wm-h2" style={{ marginTop: "0.15rem" }}>
                          <Link href={`/hybrid/${p.id}/location`} style={{ color: "inherit", textDecoration: "none" }}>
                            {cleanTitle}
                          </Link>
                        </h2>

                        <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                          <p className="wm-mono" style={{ margin: 0 }}>
                            Koordinat: {p.project.latitude.toFixed(2)}, {p.project.longitude.toFixed(2)} ({p.project.timezone})
                          </p>
                          <p className="wm-mono" style={{ margin: 0 }}>
                            PV {formatNumber(p.components.pv.capacity_kwp, lang, 0)} kWp
                            {p.components.bess.enabled ? ` | BESS ${formatNumber(p.components.bess.nominal_capacity_kwh, lang, 0)} kWh` : ""}
                            {p.components.biomass.enabled ? ` | Biomass ${formatNumber(p.components.biomass.rated_capacity_kw, lang, 0)} kW` : ""}
                            {p.components.diesel?.enabled ? ` | Diesel ${formatNumber(p.components.diesel.rated_capacity_kw, lang, 0)} kW` : ""}
                          </p>
                          <p className="wm-caption">
                            {tr(lang, "Updated", "Diperbarui", "最終更新")}: {new Date(p.updatedAt).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                          </p>
                        </div>

                        {(p.project.client_name || p.project.folder_label || (p.project.tags && p.project.tags.length > 0)) && (
                          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.15rem" }}>
                            {p.project.client_name && <span className="wm-status-pill wm-pill-neutral">{p.project.client_name}</span>}
                            {p.project.folder_label && <span className="wm-status-pill wm-pill-neutral">{p.project.folder_label}</span>}
                            {p.project.tags?.map((tag) => (
                              <span key={tag} className="wm-status-pill wm-pill-neutral">#{tag}</span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="wm-proj-card-foot">
                        <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                          <Link href={`/hybrid/${p.id}/location`} className="wm-btn-outlined" style={{ height: "30px", padding: "0 0.7rem" }}>
                            <IconSliders size={13} />
                            <span>{role === "viewer" || isCardLocked ? tr(lang, "View", "Lihat", "閲覧") : tr(lang, "Open", "Buka", "開く")}</span>
                          </Link>
                          {res && (
                            <Link href={`/hybrid/${p.id}/results`} className="wm-btn-outlined" style={{ height: "30px", padding: "0 0.7rem" }}>
                              <IconBarChart size={13} />
                              <span>{tr(lang, "Results", "Hasil", "結果")}</span>
                            </Link>
                          )}
                          {isOwner && configured && user && !isPersonalWorkspace && !isCardLocked && (
                            <button
                              type="button"
                              className="wm-btn-outlined"
                              style={{ height: "30px", padding: "0 0.6rem" }}
                              onClick={() => void handleToggleTemplate(p.id, !collab?.isOrgTemplate)}
                            >
                              {collab?.isOrgTemplate ? "Hapus Template" : "Template"}
                            </button>
                          )}
                          {isOwner && configured && user && writableOrgs.length > 0 && (
                            <select
                              className="wm-select"
                              style={{ height: "30px", width: "auto", fontSize: "0.75rem", padding: "0 0.45rem" }}
                              aria-label={`Workspace untuk ${cleanTitle}`}
                              value={getProjectOrganizationId(p.id) ?? PERSONAL_WORKSPACE_ID}
                              onChange={(e) => void handleMoveWorkspace(p.id, e.target.value)}
                            >
                              <option value={PERSONAL_WORKSPACE_ID}>Personal</option>
                              {writableOrgs.map((org) => (
                                <option key={org.id} value={org.id}>{org.name}</option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: "2px" }}>
                          <button
                            type="button"
                            className="wm-icon-btn-sm"
                            disabled={!canCreateInWorkspace}
                            aria-label={`Duplikat proyek ${cleanTitle}`}
                            title={tr(lang, "Duplicate", "Duplikat", "複製")}
                            onClick={() => handleDuplicate(p.id)}
                          >
                            <IconCopy size={14} />
                          </button>
                          <button
                            type="button"
                            className="wm-icon-btn-sm"
                            aria-label={`Ekspor JSON proyek ${cleanTitle}`}
                            title={tr(lang, "Export JSON", "Ekspor JSON", "JSON出力")}
                            onClick={() => handleExport(p)}
                          >
                            <IconDownload size={14} />
                          </button>
                          {isOwner && (
                            isConfirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  className="wm-btn-outlined"
                                  style={{ height: "28px", padding: "0 0.5rem", borderColor: "var(--errtext)", color: "var(--errtext)" }}
                                  onClick={() => handleConfirmDelete(p.id, cleanTitle)}
                                >
                                  Hapus
                                </button>
                                <button
                                  type="button"
                                  className="wm-btn-outlined"
                                  style={{ height: "28px", padding: "0 0.5rem" }}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Batal
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="wm-icon-btn-sm is-danger"
                                aria-label={`Hapus proyek ${cleanTitle}`}
                                title={tr(lang, "Delete", "Hapus", "削除")}
                                onClick={() => setConfirmDeleteId(p.id)}
                              >
                                <IconTrash size={14} />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              <p className="wm-proj-footer-count">
                {tr(
                  lang,
                  `Showing ${filteredProjects.length} of ${tabFilteredProjects.length} project(s)`,
                  `Menampilkan ${filteredProjects.length} dari ${tabFilteredProjects.length} proyek`,
                  `${tabFilteredProjects.length} 件中 ${filteredProjects.length} 件を表示`,
                )}
              </p>
            </>
          )}
        </>
      )}

      <OrganizationSettingsModal
        open={orgSettingsOpen}
        organization={activeOrg}
        onClose={() => setOrgSettingsOpen(false)}
      />
    </AppWorkspaceShell>
  );
}
