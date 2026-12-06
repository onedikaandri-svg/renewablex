"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { hydrateCloudProjectIfLoggedIn } from "@/lib/cloud-sync-bridge";
import { HYBRID_PROJECT_UPDATED_EVENT } from "@/lib/hybrid-storage";
import {
  discardTabChanges,
  isTabDirty,
  projectStorageAdapter,
  type HybridConfigTabKey,
} from "@/lib/project-persistence";
import { tr, usePreferences } from "@/lib/preferences";
import { getProjectRole } from "@/lib/supabase-hybrid-sync";
import { getProjectCollabMeta, isProjectLockedStatus } from "@/lib/supabase-collaboration";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";

const CONFIG_TABS: HybridConfigTabKey[] = ["project", "location", "load", "system", "ems", "economics"];

export function useHybridProject(projectId: string) {
  const [savedProject, setSavedProject] = useState<HybridProjectConfig | null>(null);
  const [project, setProject] = useState<HybridProjectConfig | null>(null);
  const [result, setResult] = useState<HybridSimulateResponse | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const loaded = projectStorageAdapter.load(projectId);
    setSavedProject(loaded);
    setProject(loaded);
    setLastSavedAt(loaded?.updatedAt ?? null);
    setResult(loaded ? projectStorageAdapter.loadSimulationResult(projectId) : null);
    setReady(true);

    void hydrateCloudProjectIfLoggedIn(projectId);

    function handleExternalUpdate(e: Event) {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== projectId) return;
      const refreshed = projectStorageAdapter.load(projectId);
      setSavedProject(refreshed);
      setProject(refreshed);
      setLastSavedAt(refreshed?.updatedAt ?? null);
      setResult(refreshed ? projectStorageAdapter.loadSimulationResult(projectId) : null);
    }

    window.addEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleExternalUpdate);
    return () => {
      window.removeEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleExternalUpdate);
    };
  }, [projectId]);

  const dirtyTabs = useMemo(() => {
    const set = new Set<HybridConfigTabKey>();
    for (const tab of CONFIG_TABS) {
      if (isTabDirty(project, savedProject, tab)) {
        set.add(tab);
      }
    }
    return set;
  }, [project, savedProject]);

  const isAnyDirty = dirtyTabs.size > 0;

  useEffect(() => {
    if (!isAnyDirty) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isAnyDirty]);

  const role = useMemo(() => {
    void ready;
    void savedProject;
    return getProjectRole(projectId);
  }, [projectId, ready, savedProject]);
  const collabMeta = useMemo(() => {
    void ready;
    void savedProject;
    return getProjectCollabMeta(projectId);
  }, [projectId, ready, savedProject]);
  const isViewer = role === "viewer";
  const isLocked = isProjectLockedStatus(collabMeta.status);
  const isReadOnly = isViewer || isLocked;

  const updateProject = useCallback((updater: (prev: HybridProjectConfig) => HybridProjectConfig) => {
    setProject((prev) => (prev ? updater(prev) : prev));
  }, []);

  const saveDraft = useCallback((): HybridProjectConfig | null => {
    if (!project || isReadOnly) return null;
    const { project: saved, lastSavedAt: savedTime } = projectStorageAdapter.save(projectId, project);
    setSavedProject(saved);
    setProject(saved);
    setLastSavedAt(savedTime);
    return saved;
  }, [isReadOnly, project, projectId]);

  const updateAndSaveProject = useCallback(
    (updater: (prev: HybridProjectConfig) => HybridProjectConfig): HybridProjectConfig | null => {
      if (!project || isReadOnly) return null;
      const next = updater(project);
      const { project: saved, lastSavedAt: savedTime } = projectStorageAdapter.save(projectId, next);
      setSavedProject(saved);
      setProject(saved);
      setLastSavedAt(savedTime);
      return saved;
    },
    [isReadOnly, project, projectId],
  );

  const discardTab = useCallback(
    (tabKey: HybridConfigTabKey) => {
      if (!project || !savedProject) return;
      setProject(discardTabChanges(project, savedProject, tabKey));
    },
    [project, savedProject],
  );

  const checkTabDirty = useCallback(
    (tabKey: HybridConfigTabKey) => dirtyTabs.has(tabKey),
    [dirtyTabs],
  );

  return {
    project,
    savedProject,
    result,
    setResult,
    ready,
    lastSavedAt,
    dirtyTabs,
    isAnyDirty,
    isTabDirty: checkTabDirty,
    updateProject,
    saveDraft,
    updateAndSaveProject,
    discardTab,
    isViewer,
    isLocked,
    isReadOnly,
  };
}

export function MissingProjectState() {
  const { lang } = usePreferences();
  return (
    <div className="sec state bad" role="alert">
      <h2>{tr(lang, "Project not found", "Proyek tidak ketemu", "プロジェクトが見つかりません")}</h2>
      <p>
        {tr(
          lang,
          "This project does not exist in this browser's storage or has been deleted.",
          "Proyek ini belum ada di penyimpanan browser ini atau sudah dihapus.",
          "このブラウザのローカルストレージにプロジェクトが存在しないか、すでに削除されています。",
        )}
      </p>
      <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
        <Link href="/hybrid" className="btn primary">
          {tr(lang, "Back to Projects List", "Balik ke Daftar Proyek", "プロジェクト一覧へ戻る")}
        </Link>
      </div>
    </div>
  );
}
