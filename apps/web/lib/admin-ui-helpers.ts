import type { PlatformRole } from "@/lib/admin-client";
import type { FeedbackCategory, FeedbackStatus } from "@/lib/feedback-service";

export type AdminTabKey = "overview" | "users" | "organizations" | "feedback" | "team" | "audit";

export const ADMIN_TAB_LABELS: Record<AdminTabKey, string> = {
  overview: "Ringkasan",
  users: "Pengguna",
  organizations: "Organisasi",
  feedback: "Feedback",
  team: "Tim Admin",
  audit: "Audit Log",
};

const ROLE_LABELS: Record<PlatformRole, string> = {
  platform_owner: "Owner Platform",
  platform_admin: "Admin Platform",
  platform_support: "Support Platform",
};

export function getPlatformRoleLabel(role: PlatformRole | null | undefined): string {
  if (!role) return "Tidak ada peran";
  return ROLE_LABELS[role] ?? "Tidak ada peran";
}

export function getVisibleAdminTabs(role: PlatformRole | null | undefined): AdminTabKey[] {
  if (!role) return [];
  if (role === "platform_support") {
    return ["overview", "users", "organizations", "feedback"];
  }
  if (role === "platform_admin") {
    return ["overview", "users", "organizations", "feedback", "audit"];
  }
  return ["overview", "users", "organizations", "feedback", "team", "audit"];
}

const FEEDBACK_CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  bug: "Laporan Bug",
  feature: "Usulan Fitur",
  question: "Pertanyaan",
  other: "Lainnya",
};

const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  new: "Baru",
  in_review: "Ditinjau",
  resolved: "Selesai",
  dismissed: "Ditutup",
};

export function getFeedbackCategoryLabel(
  category: FeedbackCategory | string | null | undefined,
): string {
  if (!category) return "Lainnya";
  return FEEDBACK_CATEGORY_LABELS[category as FeedbackCategory] ?? "Lainnya";
}

export function getFeedbackStatusLabel(
  status: FeedbackStatus | string | null | undefined,
): string {
  if (!status) return "Baru";
  return FEEDBACK_STATUS_LABELS[status as FeedbackStatus] ?? "Baru";
}

export function formatAdminDateTime(iso: string | null | undefined): string {
  if (!iso || iso.trim().length === 0) {
    return "Belum pernah";
  }

  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return "Tanggal tidak valid";
  }

  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}
