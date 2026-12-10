import type { SupabaseClient } from "@supabase/supabase-js";

export interface SimulationErrorRow {
  id: string;
  userId: string | null;
  userEmail: string | null;
  projectId: string | null;
  projectName: string | null;
  endpoint: string;
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string;
  contextJson: Record<string, unknown>;
  createdAt: string;
}

export interface ValidatedSimulationErrorInput {
  projectId: string | null;
  projectName: string | null;
  endpoint: string;
  httpStatus: number | null;
  errorCode: string | null;
  errorMessage: string;
  contextJson: Record<string, unknown>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function stripControlChars(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, "");
}

function sanitizeEndpoint(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const withoutQueryOrHash = raw.trim().split(/[?#]/, 1)[0] ?? "";
  return stripControlChars(withoutQueryOrHash).trim().slice(0, 160);
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = stripControlChars(raw).trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

function sanitizeProjectId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return UUID_REGEX.test(trimmed) ? trimmed.toLowerCase() : null;
}

function sanitizeHttpStatus(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const intVal = Math.trunc(raw);
  return intVal >= 100 && intVal <= 599 ? intVal : null;
}

function sanitizeContextJson(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const source = raw as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const key of ["topologyMode", "financeMode", "multiYearMode"] as const) {
    const val = sanitizeOptionalText(source[key], 64);
    if (val) {
      result[key] = val;
    }
  }

  if (Array.isArray(source.activeComponents)) {
    const components = source.activeComponents
      .map((item) => sanitizeOptionalText(item, 40))
      .filter((item): item is string => item !== null)
      .slice(0, 12);
    if (components.length > 0) {
      result.activeComponents = components;
    }
  }

  return result;
}

export function validateSimulationErrorInput(
  input: unknown,
):
  | { ok: true; data: ValidatedSimulationErrorInput }
  | { ok: false; code: string; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {
      ok: false,
      code: "invalid_payload",
      message: "Payload log error harus berupa objek JSON.",
    };
  }

  const body = input as Record<string, unknown>;
  const endpoint = sanitizeEndpoint(body.endpoint);
  if (!endpoint) {
    return {
      ok: false,
      code: "invalid_endpoint",
      message: "Endpoint wajib diisi (1 hingga 160 karakter).",
    };
  }

  const rawErrorMessage =
    typeof body.errorMessage === "string"
      ? stripControlChars(body.errorMessage).trim()
      : "";
  if (!rawErrorMessage) {
    return {
      ok: false,
      code: "invalid_error_message",
      message: "Pesan error wajib diisi.",
    };
  }

  return {
    ok: true,
    data: {
      projectId: sanitizeProjectId(body.projectId),
      projectName: sanitizeOptionalText(body.projectName, 160),
      endpoint,
      httpStatus: sanitizeHttpStatus(body.httpStatus),
      errorCode: sanitizeOptionalText(body.errorCode, 120),
      errorMessage: rawErrorMessage.slice(0, 2000),
      contextJson: sanitizeContextJson(body.contextJson),
    },
  };
}

function mapSimulationErrorRow(raw: Record<string, unknown>): SimulationErrorRow {
  const context =
    raw.context_json &&
    typeof raw.context_json === "object" &&
    !Array.isArray(raw.context_json)
      ? (raw.context_json as Record<string, unknown>)
      : {};

  return {
    id: String(raw.id ?? ""),
    userId: typeof raw.user_id === "string" ? raw.user_id : null,
    userEmail: typeof raw.user_email === "string" ? raw.user_email : null,
    projectId: typeof raw.project_id === "string" ? raw.project_id : null,
    projectName: typeof raw.project_name === "string" ? raw.project_name : null,
    endpoint: String(raw.endpoint ?? ""),
    httpStatus: typeof raw.http_status === "number" ? raw.http_status : null,
    errorCode: typeof raw.error_code === "string" ? raw.error_code : null,
    errorMessage: String(raw.error_message ?? ""),
    contextJson: context,
    createdAt: String(raw.created_at ?? ""),
  };
}

async function resolveAccessibleProjectId(
  adminClient: SupabaseClient,
  userId: string,
  projectId: string | null,
): Promise<string | null> {
  if (!projectId || !userId) {
    return null;
  }

  const { data: projectRow, error: projectError } = await adminClient
    .from("hybrid_projects")
    .select("id, owner_id, organization_id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !projectRow) {
    return null;
  }

  const project = projectRow as {
    id: string;
    owner_id: string;
    organization_id: string | null;
  };

  if (project.owner_id === userId) {
    return project.id;
  }

  if (project.organization_id) {
    const { data: orgMember, error: orgError } = await adminClient
      .from("organization_members")
      .select("organization_id")
      .eq("organization_id", project.organization_id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!orgError && orgMember) {
      return project.id;
    }
  }

  const { data: projectMember, error: memberError } = await adminClient
    .from("hybrid_project_members")
    .select("project_id")
    .eq("project_id", project.id)
    .eq("user_id", userId)
    .maybeSingle();

  if (!memberError && projectMember) {
    return project.id;
  }

  return null;
}

export async function recordSimulationError(
  adminClient: SupabaseClient,
  user: { id: string; email?: string | null },
  input: ValidatedSimulationErrorInput,
): Promise<SimulationErrorRow> {
  const normalizedEmail =
    typeof user.email === "string" && user.email.trim()
      ? user.email.trim().toLowerCase()
      : null;

  const resolvedProjectId = await resolveAccessibleProjectId(
    adminClient,
    user.id,
    input.projectId,
  );

  const { data, error } = await adminClient
    .from("platform_simulation_errors")
    .insert({
      user_id: user.id || null,
      user_email: normalizedEmail,
      project_id: resolvedProjectId,
      project_name: input.projectName,
      endpoint: input.endpoint,
      http_status: input.httpStatus,
      error_code: input.errorCode,
      error_message: input.errorMessage,
      context_json: input.contextJson,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Gagal menyimpan log error simulasi.");
  }

  return mapSimulationErrorRow(data as Record<string, unknown>);
}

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

function sanitizeSearchTerm(raw: string | undefined): string {
  if (typeof raw !== "string") return "";
  return stripControlChars(raw)
    .replace(/[%_,()]/g, " ")
    .trim()
    .slice(0, 120);
}

export async function listSimulationErrors(
  adminClient: SupabaseClient,
  filter: {
    errorCode?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  },
): Promise<{
  items: SimulationErrorRow[];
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
    .from("platform_simulation_errors")
    .select("*", { count: "exact" });

  const errorCode = sanitizeOptionalText(filter.errorCode, 120);
  if (errorCode) {
    query = query.eq("error_code", errorCode);
  }

  const searchTerm = sanitizeSearchTerm(filter.q);
  if (searchTerm) {
    const pattern = `%${searchTerm}%`;
    query = query.or(
      `project_name.ilike.${pattern},user_email.ilike.${pattern},error_code.ilike.${pattern},error_message.ilike.${pattern},endpoint.ilike.${pattern}`,
    );
  }

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(error.message || "Gagal memuat log error simulasi.");
  }

  const items = ((data ?? []) as Array<Record<string, unknown>>).map(
    mapSimulationErrorRow,
  );

  return {
    items,
    total: typeof count === "number" ? count : items.length,
    page,
    pageSize,
  };
}
