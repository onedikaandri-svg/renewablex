import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlatformActor } from "./admin-auth";
import type {
  FeedbackCategory,
  FeedbackStatus,
  UserFeedbackRow,
} from "./feedback-service";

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

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_ADMIN_NOTE_LENGTH = 2000;

function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
  max?: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  const floored = Math.floor(value);
  return max !== undefined ? Math.min(floored, max) : floored;
}

function isValidStatus(value: unknown): value is FeedbackStatus {
  return typeof value === "string" && VALID_STATUSES.has(value as FeedbackStatus);
}

function isValidCategory(value: unknown): value is FeedbackCategory {
  return typeof value === "string" && VALID_CATEGORIES.has(value as FeedbackCategory);
}

function mapFeedbackRow(raw: Record<string, unknown>): UserFeedbackRow {
  const category = isValidCategory(raw.category) ? raw.category : "other";
  const status = isValidStatus(raw.status) ? raw.status : "new";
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

export async function listAdminFeedback(
  adminClient: SupabaseClient,
  filter: {
    status?: string;
    category?: string;
    page?: number;
    pageSize?: number;
  },
): Promise<{
  items: UserFeedbackRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = normalizePositiveInt(filter.page, DEFAULT_PAGE);
  const pageSize = normalizePositiveInt(
    filter.pageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = adminClient
    .from("user_feedback")
    .select("*", { count: "exact" });

  if (isValidStatus(filter.status)) {
    query = query.eq("status", filter.status);
  }
  if (isValidCategory(filter.category)) {
    query = query.eq("category", filter.category);
  }

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(error.message || "Gagal memuat daftar umpan balik admin.");
  }

  const items = ((data ?? []) as Array<Record<string, unknown>>).map(
    mapFeedbackRow,
  );

  return {
    items,
    total: typeof count === "number" ? count : items.length,
    page,
    pageSize,
  };
}

export async function updateAdminFeedback(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  feedbackId: string,
  input: { status: FeedbackStatus; adminNote?: string | null },
): Promise<
  | { ok: true; item: UserFeedbackRow }
  | { ok: false; status: 400 | 404; code: string; message: string }
> {
  const normalizedId = typeof feedbackId === "string" ? feedbackId.trim() : "";
  if (!normalizedId) {
    return {
      ok: false,
      status: 400,
      code: "invalid_feedback_id",
      message: "ID umpan balik tidak valid.",
    };
  }

  if (!isValidStatus(input.status)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_status",
      message:
        "Status umpan balik harus salah satu dari new, in_review, resolved, atau dismissed.",
    };
  }

  let normalizedAdminNote: string | null | undefined;
  if (input.adminNote !== undefined) {
    if (input.adminNote === null) {
      normalizedAdminNote = null;
    } else if (typeof input.adminNote === "string") {
      const trimmed = input.adminNote.trim();
      if (trimmed.length > MAX_ADMIN_NOTE_LENGTH) {
        return {
          ok: false,
          status: 400,
          code: "invalid_admin_note",
          message: "Catatan admin maksimal 2000 karakter.",
        };
      }
      normalizedAdminNote = trimmed.length > 0 ? trimmed : null;
    } else {
      return {
        ok: false,
        status: 400,
        code: "invalid_admin_note",
        message: "Catatan admin harus berupa teks.",
      };
    }
  }

  const { data: existing, error: selectError } = await adminClient
    .from("user_feedback")
    .select("*")
    .eq("id", normalizedId)
    .maybeSingle();

  if (selectError) {
    if (selectError.code === "22P02") {
      return {
        ok: false,
        status: 400,
        code: "invalid_feedback_id",
        message: "ID umpan balik tidak valid.",
      };
    }
    throw new Error(
      selectError.message || "Gagal memeriksa data umpan balik.",
    );
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "feedback_not_found",
      message: "Umpan balik tidak ditemukan.",
    };
  }

  const existingRow = existing as Record<string, unknown>;
  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: input.status,
    handled_by: actor.userId,
    handled_at: nowIso,
    updated_at: nowIso,
  };

  if (normalizedAdminNote !== undefined) {
    updatePayload.admin_note = normalizedAdminNote;
  }

  const { data: updated, error: updateError } = await adminClient
    .from("user_feedback")
    .update(updatePayload)
    .eq("id", normalizedId)
    .select("*")
    .single();

  if (updateError || !updated) {
    throw new Error(
      updateError?.message || "Gagal memperbarui status umpan balik.",
    );
  }

  const mappedItem = mapFeedbackRow(updated as Record<string, unknown>);

  const { error: auditError } = await adminClient
    .from("platform_audit_logs")
    .insert({
      actor_id: actor.userId,
      actor_email: actor.email,
      actor_role: actor.role,
      action: "feedback_updated",
      target_type: "feedback",
      target_id: normalizedId,
      reason: null,
      metadata_json: {
        previousStatus: String(existingRow.status ?? "new"),
        newStatus: input.status,
        adminNote: mappedItem.adminNote,
      },
    });

  if (auditError) {
    throw new Error(
      auditError.message || "Gagal menulis log audit pembaruan umpan balik.",
    );
  }

  return {
    ok: true,
    item: mappedItem,
  };
}
