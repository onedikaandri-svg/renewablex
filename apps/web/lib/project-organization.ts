import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";

export type ProjectViabilityFilter = "all" | "viable" | "marginal" | "unviable" | "not_simulated";
export type ProjectSortOption = "updated_desc" | "updated_asc" | "name_asc" | "name_desc";

export interface ProjectFilterState {
  query: string;
  viability: ProjectViabilityFilter;
  folder: string;
  tag: string;
  sortBy: ProjectSortOption;
}

export const DEFAULT_PROJECT_FILTER_STATE: ProjectFilterState = {
  query: "",
  viability: "all",
  folder: "all",
  tag: "all",
  sortBy: "updated_desc",
};

function normalizeLabel(value: string | undefined | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeTags(tags: string[] | undefined | null): string[] {
  if (!Array.isArray(tags)) return [];
  return tags.map((t) => normalizeLabel(t)).filter((t) => t.length > 0);
}

/**
 * Mengambil daftar label folder unik yang terurut secara alfabetis.
 * Aman untuk proyek lama yang belum memiliki field `folder_label`.
 */
export function extractProjectFolders(projects: HybridProjectConfig[]): string[] {
  const seen = new Map<string, string>();
  for (const p of projects) {
    const raw = normalizeLabel(p.project?.folder_label);
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, raw);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "id"));
}

/**
 * Mengambil daftar tag unik yang terurut secara alfabetis.
 * Aman untuk proyek lama yang belum memiliki field `tags`.
 */
export function extractProjectTags(projects: HybridProjectConfig[]): string[] {
  const seen = new Map<string, string>();
  for (const p of projects) {
    for (const tag of normalizeTags(p.project?.tags)) {
      const key = tag.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, tag);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "id"));
}

/**
 * Menyaring dan mengurutkan daftar proyek hybrid secara murni dan deterministik.
 */
export function filterAndSortProjects(
  projects: HybridProjectConfig[],
  resultsMap: Record<string, HybridSimulateResponse | null>,
  filter: ProjectFilterState,
): HybridProjectConfig[] {
  const query = filter.query.trim().toLowerCase();
  const folderFilter = filter.folder.trim().toLowerCase();
  const tagFilter = filter.tag.trim().toLowerCase();

  const filtered = projects.filter((p) => {
    if (query) {
      const name = normalizeLabel(p.project?.project_name).toLowerCase();
      const client = normalizeLabel(p.project?.client_name).toLowerCase();
      const folder = normalizeLabel(p.project?.folder_label).toLowerCase();
      const tagsText = normalizeTags(p.project?.tags).join(" ").toLowerCase();
      const tz = normalizeLabel(p.project?.timezone).toLowerCase();
      const matchesQuery =
        name.includes(query) ||
        client.includes(query) ||
        folder.includes(query) ||
        tagsText.includes(query) ||
        tz.includes(query);
      if (!matchesQuery) return false;
    }

    if (filter.viability !== "all") {
      const status = resultsMap[p.id]?.finance_summary?.viability_status ?? null;
      if (filter.viability === "not_simulated") {
        if (status !== null) return false;
      } else if (status !== filter.viability) {
        return false;
      }
    }

    if (folderFilter && folderFilter !== "all") {
      const folder = normalizeLabel(p.project?.folder_label).toLowerCase();
      if (folder !== folderFilter) return false;
    }

    if (tagFilter && tagFilter !== "all") {
      const tags = normalizeTags(p.project?.tags).map((t) => t.toLowerCase());
      if (!tags.includes(tagFilter)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filter.sortBy) {
      case "updated_asc":
        return (a.updatedAt ?? "").localeCompare(b.updatedAt ?? "");
      case "name_asc":
        return normalizeLabel(a.project?.project_name).localeCompare(
          normalizeLabel(b.project?.project_name),
          "id",
        );
      case "name_desc":
        return normalizeLabel(b.project?.project_name).localeCompare(
          normalizeLabel(a.project?.project_name),
          "id",
        );
      case "updated_desc":
      default:
        return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
    }
  });
}

export function hasActiveProjectFilter(filter: ProjectFilterState): boolean {
  return (
    filter.query.trim().length > 0 ||
    filter.viability !== "all" ||
    filter.folder !== "all" ||
    filter.tag !== "all" ||
    filter.sortBy !== "updated_desc"
  );
}
