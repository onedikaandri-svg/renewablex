import type { PlatformRole } from "@/lib/admin-auth";

export type { PlatformRole };

export interface AdminMeResponse {
  role: PlatformRole | null;
  isRootOwner: boolean;
  email: string;
}

export type AdminFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };

interface AdminErrorPayload {
  code?: unknown;
  message?: unknown;
}

export async function fetchAdminJson<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<AdminFetchResult<T>> {
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  if (init?.body !== undefined && init?.body !== null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      cache: init?.cache ?? "no-store",
    });
  } catch {
    return {
      ok: false,
      status: 0,
      code: "network_error",
      message: "Gagal menghubungi server admin.",
    };
  }

  if (!response.ok) {
    let payload: AdminErrorPayload | null = null;
    try {
      payload = (await response.json()) as AdminErrorPayload;
    } catch {
      payload = null;
    }

    const code =
      typeof payload?.code === "string" && payload.code.trim().length > 0
        ? payload.code
        : `http_${response.status}`;
    const message =
      typeof payload?.message === "string" && payload.message.trim().length > 0
        ? payload.message
        : response.statusText || "Permintaan admin gagal.";

    return {
      ok: false,
      status: response.status,
      code,
      message,
    };
  }

  try {
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      status: response.status,
      code: "invalid_response",
      message: "Respons server tidak valid.",
    };
  }
}
