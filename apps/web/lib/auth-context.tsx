"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useToast } from "@/components/Toast";
import { translateAuthError } from "@/lib/auth-helpers";
import { CLOUD_SYNC_ERROR_EVENT, type CloudSyncErrorDetail } from "@/lib/cloud-sync-bridge";
import { HYBRID_PROJECT_UPDATED_EVENT } from "@/lib/hybrid-storage";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase-client";
import {
  claimPendingInvites,
  clearOrganizationRoles,
  clearProjectCollabMeta,
  clearProjectRoles,
  getLocalProjectsPendingCloudSync,
  migrateLocalProjectsToCloud,
  syncCloudProjectsToLocalCache,
  type MigrationSummary,
  type SupabaseAuthUser,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";
import {
  claimPendingOrgInvites,
  listMyOrganizations,
  loadActiveWorkspaceId,
  PERSONAL_WORKSPACE_ID,
  saveActiveWorkspaceId,
  type OrganizationWithRole,
} from "@/lib/supabase-organizations";

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  configured: boolean;
  authReady: boolean;
  user: SupabaseAuthUser | null;
  organizations: OrganizationWithRole[];
  activeWorkspaceId: string;
  setActiveWorkspaceId: (workspaceId: string) => void;
  refreshOrganizations: () => Promise<OrganizationWithRole[]>;
  pendingLocalCount: number;
  syncing: boolean;
  migrating: boolean;
  lastSyncedAt: string | null;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (email: string, password: string) => Promise<AuthActionResult>;
  requestPasswordReset: (email: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  syncNow: () => Promise<boolean>;
  migrateLocalProjects: () => Promise<MigrationSummary | null>;
  refreshPendingCount: () => void;
}

export function formatCloudSyncErrorToast(
  detail: Partial<CloudSyncErrorDetail> | null | undefined,
  lang: LangCode,
): string {
  const code = detail?.code;
  const rawMessage = typeof detail?.message === "string" ? detail.message.trim() : "";

  if (detail?.operation === "delete_project") {
    if (code === "SESSION_EXPIRED") {
      return tr(
        lang,
        "Deleted locally, but cloud deletion failed because your login session expired. Sign in again to remove the cloud copy.",
        "Proyek dihapus di perangkat ini (lokal), tetapi hapus di cloud gagal karena sesi login berakhir. Login ulang lalu hapus lagi jika diperlukan.",
        "ローカルでは削除されましたが、セッション期限切れのためクラウド削除に失敗しました。再ログインしてください。",
      );
    }
    return (
      rawMessage ||
      tr(
        lang,
        "Deleted locally, but cloud deletion failed.",
        "Proyek dihapus lokal, tetapi hapus di cloud gagal.",
        "ローカルでは削除されましたが、クラウド削除に失敗しました。",
      )
    );
  }

  if (code === "OWNER_MISMATCH") {
    return tr(
      lang,
      "Saved locally on this device, but cloud sync failed because this cloud project belongs to another account. Duplicate the project as a new copy, or sign in with the owner account.",
      "Data tersimpan aman di perangkat ini (lokal), tetapi sinkronisasi cloud gagal karena proyek cloud ini milik akun lain. Duplikat proyek sebagai salinan baru, atau login dengan akun pemiliknya.",
      "この端末にローカル保存されましたが、クラウドプロジェクトが別アカウント所有のためクラウド同期に失敗しました。プロジェクトを複製して新規保存するか、所有者アカウントでログインしてください。",
    );
  }

  if (code === "VIEWER_ROLE") {
    return tr(
      lang,
      "Saved locally on this device, but cloud sync failed because your role is viewer (read-only). Ask an admin or owner to upgrade your role, or duplicate the project to Personal.",
      "Data tersimpan aman di perangkat ini (lokal), tetapi sinkronisasi cloud gagal karena peran Anda hanya lihat (viewer). Minta admin atau pemilik menaikkan peran, atau duplikat proyek ke Personal.",
      "この端末にローカル保存されましたが、閲覧専用（viewer）権限のためクラウド同期に失敗しました。管理者または所有者に権限変更を依頼するか、Personalへ複製してください。",
    );
  }

  if (code === "SESSION_EXPIRED") {
    return tr(
      lang,
      "Saved locally on this device, but cloud sync failed because your login session expired. Sign in again and save.",
      "Data tersimpan aman di perangkat ini (lokal), tetapi sinkronisasi cloud gagal karena sesi login telah berakhir. Silakan login ulang lalu simpan kembali.",
      "この端末にローカル保存されましたが、ログインセッションの期限切れによりクラウド同期に失敗しました。再ログインしてから保存してください。",
    );
  }

  if (rawMessage) {
    if (rawMessage.toLowerCase().includes("lokal") || rawMessage.toLowerCase().includes("locally")) {
      return rawMessage;
    }
    return tr(
      lang,
      `Saved locally, but cloud sync failed: ${rawMessage}`,
      `Data tersimpan lokal, tetapi sinkronisasi cloud gagal: ${rawMessage}`,
      `ローカル保存済みですが、クラウド同期に失敗しました: ${rawMessage}`,
    );
  }

  return tr(
    lang,
    "Saved locally, but cloud sync failed. Try syncing again later.",
    "Data tersimpan lokal, tetapi sinkronisasi cloud gagal. Coba sinkronkan lagi nanti.",
    "ローカル保存済みですが、クラウド同期に失敗しました。後ほど再試行してください。",
  );
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const configured = isSupabaseConfigured();

  const [user, setUser] = useState<SupabaseAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(!configured);
  const [organizations, setOrganizations] = useState<OrganizationWithRole[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string>(() => loadActiveWorkspaceId());
  const [pendingLocalCount, setPendingLocalCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const langRef = useRef(lang);
  const suspensionCheckInFlightRef = useRef<Map<string, Promise<boolean>>>(new Map());

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const setActiveWorkspaceId = useCallback((workspaceId: string) => {
    const next = workspaceId && workspaceId.trim().length > 0 ? workspaceId.trim() : PERSONAL_WORKSPACE_ID;
    saveActiveWorkspaceId(next);
    setActiveWorkspaceIdState(next);
  }, []);

  const refreshOrganizations = useCallback(async (): Promise<OrganizationWithRole[]> => {
    const rawClient = getSupabaseClient();
    if (!rawClient) return [];
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      const orgs = await listMyOrganizations(client);
      setOrganizations(orgs);
      setActiveWorkspaceIdState((prev) => {
        if (prev !== PERSONAL_WORKSPACE_ID && !orgs.some((o) => o.id === prev)) {
          saveActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
          return PERSONAL_WORKSPACE_ID;
        }
        return prev;
      });
      return orgs;
    } catch {
      return [];
    }
  }, []);

  const refreshPendingCount = useCallback(() => {
    setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
  }, []);

  useEffect(() => {
    refreshPendingCount();
    function handleProjectUpdate() {
      refreshPendingCount();
    }
    window.addEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleProjectUpdate);
    return () => window.removeEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleProjectUpdate);
  }, [refreshPendingCount]);

  useEffect(() => {
    function handleSyncError(e: Event) {
      const detail = (e as CustomEvent<Partial<CloudSyncErrorDetail>>).detail;
      if (detail?.message || detail?.code) {
        pushToast(formatCloudSyncErrorToast(detail, langRef.current), "error");
      }
    }
    window.addEventListener(CLOUD_SYNC_ERROR_EVENT, handleSyncError);
    return () => window.removeEventListener(CLOUD_SYNC_ERROR_EVENT, handleSyncError);
  }, [pushToast]);

  const runCloudSync = useCallback(
    async (client: SupabaseLikeClient): Promise<boolean> => {
      setSyncing(true);
      try {
        await claimPendingInvites(client);
        await claimPendingOrgInvites(client);
        try {
          const orgs = await listMyOrganizations(client);
          setOrganizations(orgs);
          setActiveWorkspaceIdState((prev) => {
            if (prev !== PERSONAL_WORKSPACE_ID && !orgs.some((o) => o.id === prev)) {
              saveActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
              return PERSONAL_WORKSPACE_ID;
            }
            return prev;
          });
        } catch {
          // Abaikan jika tabel organisasi belum tersedia.
        }
        await syncCloudProjectsToLocalCache(client);
        setLastSyncedAt(new Date().toISOString());
        refreshPendingCount();
        return true;
      } catch {
        return false;
      } finally {
        setSyncing(false);
      }
    },
    [refreshPendingCount],
  );

  const signOut = useCallback(async () => {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await client.auth.signOut();
    } finally {
      clearProjectRoles();
      clearOrganizationRoles();
      clearProjectCollabMeta();
      setOrganizations([]);
      setActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
      setUser(null);
      setLastSyncedAt(null);
    }
  }, [setActiveWorkspaceId]);

  const checkSuspendedAndSignOut = useCallback(
    (userId: string): Promise<boolean> => {
      const existingCheck = suspensionCheckInFlightRef.current.get(userId);
      if (existingCheck) {
        return existingCheck;
      }

      const checkPromise = (async () => {
        const rawClient = getSupabaseClient();
        if (!rawClient) return false;
        try {
          const { data, error } = await rawClient
            .from("user_account_status")
            .select("is_suspended, reason")
            .eq("user_id", userId)
            .maybeSingle();
          if (error || !data || data.is_suspended !== true) {
            return false;
          }
          const currentLang = langRef.current;
          const reason = typeof data.reason === "string" ? data.reason.trim() : "";
          pushToast(
            reason
              ? tr(
                  currentLang,
                  `Account suspended: ${reason}`,
                  `Akun Anda ditangguhkan: ${reason}`,
                  `アカウントが停止されています: ${reason}`,
                )
              : tr(
                  currentLang,
                  "Your account has been suspended by a platform administrator.",
                  "Akun Anda ditangguhkan oleh administrator platform.",
                  "このアカウントはプラットフォーム管理者によって停止されています。",
                ),
            "error",
          );
          await signOut();
          return true;
        } catch {
          return false;
        } finally {
          suspensionCheckInFlightRef.current.delete(userId);
        }
      })();

      suspensionCheckInFlightRef.current.set(userId, checkPromise);
      return checkPromise;
    },
    [pushToast, signOut],
  );

  useEffect(() => {
    if (!configured) {
      setAuthReady(true);
      return;
    }
    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setAuthReady(true);
      return;
    }
    const client = rawClient as unknown as SupabaseLikeClient;
    let active = true;

    void (async () => {
      try {
        const { data } = await client.auth.getUser();
        if (!active) return;
        const currentUser = data?.user ?? null;
        if (currentUser) {
          const isSuspended = await checkSuspendedAndSignOut(currentUser.id);
          if (!active) return;
          if (isSuspended) {
            setUser(null);
            setAuthReady(true);
            return;
          }
          setUser(currentUser);
          setAuthReady(true);
          await runCloudSync(client);
        } else {
          setUser(null);
          setAuthReady(true);
        }
      } catch {
        if (active) setAuthReady(true);
      }
    })();

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      if (!nextUser) {
        setUser(null);
        setAuthReady(true);
        return;
      }
      void (async () => {
        const isSuspended = await checkSuspendedAndSignOut(nextUser.id);
        if (!active) return;
        if (isSuspended) {
          setUser(null);
          setAuthReady(true);
          return;
        }
        setUser(nextUser);
        setAuthReady(true);
        await runCloudSync(client);
      })();
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [checkSuspendedAndSignOut, configured, runCloudSync]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const rawClient = getSupabaseClient();
      if (!rawClient) {
        return {
          ok: false,
          error: tr(lang, "Supabase is not configured.", "Supabase belum dikonfigurasi.", "Supabaseが設定されていません。"),
        };
      }
      const client = rawClient as unknown as SupabaseLikeClient;
      try {
        const { data, error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          return { ok: false, error: translateAuthError(error.message, lang) };
        }
        if (data.user) {
          const isSuspended = await checkSuspendedAndSignOut(data.user.id);
          if (isSuspended) {
            return {
              ok: false,
              error: tr(
                lang,
                "Your account has been suspended by a platform administrator. Contact support for assistance.",
                "Akun Anda sedang ditangguhkan oleh administrator platform. Hubungi dukungan jika memerlukan bantuan.",
                "このアカウントはプラットフォーム管理者によって停止されています。サポートまでお問い合わせください。",
              ),
            };
          }
        }
        setUser(data.user);
        await runCloudSync(client);
        return { ok: true };
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        return { ok: false, error: translateAuthError(raw, lang) };
      }
    },
    [checkSuspendedAndSignOut, lang, runCloudSync],
  );

  const signUp = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const rawClient = getSupabaseClient();
      if (!rawClient) {
        return {
          ok: false,
          error: tr(lang, "Supabase is not configured.", "Supabase belum dikonfigurasi.", "Supabaseが設定されていません。"),
        };
      }
      const client = rawClient as unknown as SupabaseLikeClient;
      try {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) {
          return { ok: false, error: translateAuthError(error.message, lang) };
        }
        if (data.session && data.user) {
          setUser(data.user);
          await runCloudSync(client);
          return { ok: true, needsEmailConfirmation: false };
        }
        return { ok: true, needsEmailConfirmation: true };
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        return { ok: false, error: translateAuthError(raw, lang) };
      }
    },
    [lang, runCloudSync],
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      const rawClient = getSupabaseClient();
      if (!rawClient) {
        return {
          ok: false,
          error: tr(lang, "Supabase is not configured.", "Supabase belum dikonfigurasi.", "Supabaseが設定されていません。"),
        };
      }
      const client = rawClient as unknown as SupabaseLikeClient;
      if (typeof client.auth.resetPasswordForEmail !== "function") {
        return {
          ok: false,
          error: tr(lang, "Password reset is unavailable.", "Reset kata sandi tidak tersedia.", "パスワード再設定が利用できません。"),
        };
      }
      try {
        const redirectTo =
          typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
        const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (error) {
          return { ok: false, error: translateAuthError(error.message, lang) };
        }
        return { ok: true };
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        return { ok: false, error: translateAuthError(raw, lang) };
      }
    },
    [lang],
  );

  const syncNow = useCallback(async (): Promise<boolean> => {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return false;
    const client = rawClient as unknown as SupabaseLikeClient;
    const ok = await runCloudSync(client);
    if (ok) {
      pushToast(
        tr(lang, "Cloud projects synchronized.", "Proyek cloud berhasil disinkronkan.", "クラウドプロジェクトを同期しました。"),
        "success",
      );
    } else {
      pushToast(
        tr(lang, "Cloud sync failed. Please try again.", "Sinkronisasi cloud gagal. Coba lagi.", "クラウド同期に失敗しました。再試行してください。"),
        "error",
      );
    }
    return ok;
  }, [lang, pushToast, runCloudSync, user]);

  const migrateLocalProjects = useCallback(async (): Promise<MigrationSummary | null> => {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return null;
    const client = rawClient as unknown as SupabaseLikeClient;
    setMigrating(true);
    try {
      const summary = await migrateLocalProjectsToCloud(client, user.id);
      refreshPendingCount();
      if (summary.failedCount > 0) {
        pushToast(
          tr(
            lang,
            `Migrated ${summary.migratedCount} project(s), ${summary.failedCount} failed. Local data kept intact.`,
            `${summary.migratedCount} proyek berhasil diimpor, ${summary.failedCount} gagal. Data lokal tetap aman.`,
            `${summary.migratedCount}件を移行、${summary.failedCount}件が失敗しました。ローカルデータは保持されています。`,
          ),
          "error",
        );
      } else {
        pushToast(
          tr(
            lang,
            `Imported ${summary.migratedCount} local project(s) to your cloud account.`,
            `${summary.migratedCount} proyek lokal berhasil diimpor ke akun cloud.`,
            `${summary.migratedCount}件のローカルプロジェクトをクラウドへ移行しました。`,
          ),
          "success",
        );
      }
      return summary;
    } finally {
      setMigrating(false);
    }
  }, [lang, pushToast, refreshPendingCount, user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      authReady,
      user,
      organizations,
      activeWorkspaceId,
      setActiveWorkspaceId,
      refreshOrganizations,
      pendingLocalCount,
      syncing,
      migrating,
      lastSyncedAt,
      signIn,
      signUp,
      requestPasswordReset,
      signOut,
      syncNow,
      migrateLocalProjects,
      refreshPendingCount,
    }),
    [
      configured,
      authReady,
      user,
      organizations,
      activeWorkspaceId,
      setActiveWorkspaceId,
      refreshOrganizations,
      pendingLocalCount,
      syncing,
      migrating,
      lastSyncedAt,
      signIn,
      signUp,
      requestPasswordReset,
      signOut,
      syncNow,
      migrateLocalProjects,
      refreshPendingCount,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
