import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
}

export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Biarkan nilai asli jika bukan URL lengkap agar tetap terdeteksi.
  }
  return trimmed;
}

export function getSupabaseEnvConfig(override?: Partial<SupabaseEnvConfig>): SupabaseEnvConfig {
  const url = normalizeSupabaseUrl(override?.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const anonKey = (override?.anonKey ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  return { url, anonKey };
}

export function isSupabaseConfigured(override?: Partial<SupabaseEnvConfig>): boolean {
  const { url, anonKey } = getSupabaseEnvConfig(override);
  return url.length > 0 && anonKey.length > 0;
}

let cachedClient: SupabaseClient | null = null;

/**
 * Mengembalikan singleton SupabaseClient bila NEXT_PUBLIC_SUPABASE_URL dan
 * NEXT_PUBLIC_SUPABASE_ANON_KEY tersedia, atau null untuk mode fallback localStorage.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    const { url, anonKey } = getSupabaseEnvConfig();
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}
