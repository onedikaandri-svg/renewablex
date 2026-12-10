import type { SupabaseClient } from "@supabase/supabase-js";

export type FeedbackCategory = "bug" | "feature" | "question" | "other";
export type FeedbackStatus = "new" | "in_review" | "resolved" | "dismissed";

export interface UserFeedbackRow {
  id: string;
  userId: string;
  userEmail: string;
  category: FeedbackCategory;
  subject: string;
  message: string;
  pagePath: string;
  appContextJson: Record<string, unknown>;
  status: FeedbackStatus;
  adminNote: string | null;
  handledBy: string | null;
  handledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ValidatedFeedbackInput {
  category: FeedbackCategory;
  subject: string;
  message: string;
  pagePath: string;
  appContextJson: Record<string, unknown>;
}

const VALID_CATEGORIES = new Set<FeedbackCategory>([
  "bug",
  "feature",
  "question",
  "other",
]);

const VALID_STATUSES = new Set<FeedbackStatus>([
  "new",
  "in_review",
  "resolved",
  "dismissed",
]);

const SAFE_CONTEXT_MAX_LENGTH: Record<string, number> = {
  appVersion: 64,
  activeWorkspaceId: 120,
  projectName: 160,
  userAgent: 300,
};

function sanitizePagePath(raw: unknown): string {
  if (typeof raw !== "string") {
    return "/";
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0] ?? "/";
  const cleaned = withoutQueryOrHash.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned.startsWith("/")) {
    return "/";
  }
  return cleaned.slice(0, 240);
}

function sanitizeAppContext(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const record = raw as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};

  for (const [key, maxLen] of Object.entries(SAFE_CONTEXT_MAX_LENGTH)) {
    const val = record[key];
    if (typeof val !== "string") continue;
    const cleaned = val.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!cleaned) continue;
    sanitized[key] = cleaned.slice(0, maxLen);
  }

  return sanitized;
}

export function validateFeedbackInput(
  input: unknown,
): { ok: true; data: ValidatedFeedbackInput } | { ok: false; code: string; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {
      ok: false,
      code: "invalid_payload",
      message: "Payload umpan balik harus berupa objek JSON.",
    };
  }

  const body = input as Record<string, unknown>;
  const category = body.category;
  if (typeof category !== "string" || !VALID_CATEGORIES.has(category as FeedbackCategory)) {
    return {
      ok: false,
      code: "invalid_category",
      message: "Kategori umpan balik harus salah satu dari bug, feature, question, atau other.",
    };
  }

  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  if (subject.length < 3 || subject.length > 160) {
    return {
      ok: false,
      code: "invalid_subject",
      message: "Subjek umpan balik harus antara 3 hingga 160 karakter.",
    };
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message.length < 5 || message.length > 4000) {
    return {
      ok: false,
      code: "invalid_message",
      message: "Pesan umpan balik harus antara 5 hingga 4000 karakter.",
    };
  }

  return {
    ok: true,
    data: {
      category: category as FeedbackCategory,
      subject,
      message,
      pagePath: sanitizePagePath(body.pagePath),
      appContextJson: sanitizeAppContext(body.appContextJson),
    },
  };
}

function mapFeedbackRow(raw: Record<string, unknown>): UserFeedbackRow {
  const rawCategory = String(raw.category ?? "other");
  const category: FeedbackCategory = VALID_CATEGORIES.has(rawCategory as FeedbackCategory)
    ? (rawCategory as FeedbackCategory)
    : "other";

  const rawStatus = String(raw.status ?? "new");
  const status: FeedbackStatus = VALID_STATUSES.has(rawStatus as FeedbackStatus)
    ? (rawStatus as FeedbackStatus)
    : "new";

  const appContext =
    raw.app_context_json &&
    typeof raw.app_context_json === "object" &&
    !Array.isArray(raw.app_context_json)
      ? (raw.app_context_json as Record<string, unknown>)
      : {};

  return {
    id: String(raw.id ?? ""),
    userId: String(raw.user_id ?? ""),
    userEmail: String(raw.user_email ?? ""),
    category,
    subject: String(raw.subject ?? ""),
    message: String(raw.message ?? ""),
    pagePath: String(raw.page_path ?? "/"),
    appContextJson: appContext,
    status,
    adminNote: typeof raw.admin_note === "string" ? raw.admin_note : null,
    handledBy: typeof raw.handled_by === "string" ? raw.handled_by : null,
    handledAt: typeof raw.handled_at === "string" ? raw.handled_at : null,
    createdAt: String(raw.created_at ?? ""),
    updatedAt: String(raw.updated_at ?? ""),
  };
}

export async function submitUserFeedback(
  adminClient: SupabaseClient,
  user: { id: string; email: string },
  input: ValidatedFeedbackInput,
): Promise<UserFeedbackRow> {
  const normalizedEmail = user.email.trim().toLowerCase();
  const { data, error } = await adminClient
    .from("user_feedback")
    .insert({
      user_id: user.id,
      user_email: normalizedEmail,
      category: input.category,
      subject: input.subject,
      message: input.message,
      page_path: input.pagePath,
      app_context_json: input.appContextJson,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Gagal menyimpan umpan balik pengguna.");
  }

  return mapFeedbackRow(data as Record<string, unknown>);
}

export async function listOwnFeedback(
  adminClient: SupabaseClient,
  userId: string,
): Promise<UserFeedbackRow[]> {
  const { data, error } = await adminClient
    .from("user_feedback")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(error.message || "Gagal memuat riwayat umpan balik pengguna.");
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map(mapFeedbackRow);
}
