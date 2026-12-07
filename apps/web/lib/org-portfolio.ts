import { saveProject } from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import {
  getProjectCollabMeta,
  setLocalProjectCollabMeta,
  type ProjectCollaborationMeta,
} from "@/lib/supabase-collaboration";
import {
  generateUuidV4,
  resolveCloudProjectId,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

export interface OrganizationPortfolioSummary {
  totalProjects: number;
  templateCount: number;
  totalPvKwp: number;
  totalBessKwh: number;
  viableCount: number;
  inReviewCount: number;
  approvedCount: number;
}

export function computeOrganizationPortfolioSummary(
  projects: HybridProjectConfig[],
  resultsMap: Record<string, HybridSimulateResponse | null>,
  collabMap: Record<string, ProjectCollaborationMeta>,
): OrganizationPortfolioSummary {
  let templateCount = 0;
  let totalPvKwp = 0;
  let totalBessKwh = 0;
  let viableCount = 0;
  let inReviewCount = 0;
  let approvedCount = 0;

  for (const p of projects) {
    const collab = collabMap[p.id];
    if (collab?.isOrgTemplate) {
      templateCount += 1;
    }
    if (collab?.status === "in_review") {
      inReviewCount += 1;
    } else if (collab?.status === "approved") {
      approvedCount += 1;
    }

    if (p.components.pv.enabled) {
      totalPvKwp += Number.isFinite(p.components.pv.capacity_kwp) ? p.components.pv.capacity_kwp : 0;
    }
    if (p.components.bess.enabled) {
      totalBessKwh += Number.isFinite(p.components.bess.nominal_capacity_kwh)
        ? p.components.bess.nominal_capacity_kwh
        : 0;
    }

    const res = resultsMap[p.id];
    if (res?.finance_summary?.viability_status === "viable") {
      viableCount += 1;
    }
  }

  return {
    totalProjects: projects.length,
    templateCount,
    totalPvKwp,
    totalBessKwh,
    viableCount,
    inReviewCount,
    approvedCount,
  };
}

export async function toggleProjectOrgTemplate(
  client: SupabaseLikeClient,
  projectId: string,
  isTemplate: boolean,
): Promise<ProjectCollaborationMeta> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { error } = await client
    .from("hybrid_projects")
    .update({ is_org_template: isTemplate })
    .eq("id", cloudProjectId);

  if (error) {
    throw new Error(
      `Ubah status template organisasi gagal: ${
        typeof error === "object" && "message" in error ? String(error.message) : "Galat"
      }`,
    );
  }

  const next = setLocalProjectCollabMeta(projectId, { isOrgTemplate: isTemplate });
  if (cloudProjectId !== projectId) {
    setLocalProjectCollabMeta(cloudProjectId, { isOrgTemplate: isTemplate });
  }
  return next;
}

export function cloneProjectFromTemplate(
  template: HybridProjectConfig,
  newName?: string,
): HybridProjectConfig {
  const nextId = generateUuidV4();
  const cloned: HybridProjectConfig = {
    ...JSON.parse(JSON.stringify(template)),
    id: nextId,
    updatedAt: new Date().toISOString(),
    project: {
      ...template.project,
      project_name: newName?.trim()
        ? newName.trim()
        : `${template.project.project_name} (Copy)`,
    },
  };
  const saved = saveProject(cloned);
  setLocalProjectCollabMeta(saved.id, {
    ...getProjectCollabMeta(saved.id),
    status: "draft",
    revision: 1,
    approvedAt: null,
    approvedRunId: null,
    submittedForReviewAt: null,
    reviewNote: null,
    isOrgTemplate: false,
  });
  return saved;
}
