import { describe, expect, it } from "vitest";
import type { SupabaseLikeClient } from "./supabase-hybrid-sync";
import {
  acceptOrganizationInviteLink,
  createOrganizationInviteLink,
  createProjectShareLink,
  fetchSharedProjectSnapshot,
  generateSecureToken,
  leaveOrganization,
  listUserNotifications,
  markAllNotificationsRead,
  revokeOrganizationInviteLink,
  transferOrganizationOwnership,
  upsertOrganizationProfile,
  validateOrganizationLogoDataUrl,
} from "./supabase-sharing-profile";

function makeFakeSharingSupabase() {
  const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const upserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> | undefined }> = [];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-1", email: "owner@surya.co.id" } }, error: null };
      },
      async getSession() {
        return { data: { session: null }, error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async signInWithPassword() {
        return { data: { user: null, session: null }, error: null };
      },
      async signUp() {
        return { data: { user: null, session: null }, error: null };
      },
      async signOut() {
        return { error: null };
      },
    },
    from(table: string) {
      let mode: "select" | "insert" | "update" | "upsert" = "select";
      let pendingPayload: Record<string, unknown> = {};

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        insert(payload: Record<string, unknown>) {
          mode = "insert";
          pendingPayload = payload;
          inserts.push({ table, payload });
          return chain;
        },
        update(payload: Record<string, unknown>) {
          mode = "update";
          pendingPayload = payload;
          updates.push({ table, payload });
          return chain;
        },
        upsert(payload: Record<string, unknown>) {
          mode = "upsert";
          pendingPayload = payload;
          upserts.push({ table, payload });
          return chain;
        },
        eq() {
          return chain;
        },
        is() {
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        async single() {
          return {
            data: {
              id: "row-1",
              ...pendingPayload,
              use_count: 0,
              revoked_at: null,
              created_at: "2026-12-07T01:00:00.000Z",
              updated_at: "2026-12-07T01:00:00.000Z",
            },
            error: null,
          };
        },
        then(resolve: (val: { data: unknown; error: unknown }) => void) {
          if (mode === "update") {
            resolve({ data: null, error: null });
            return;
          }
          if (table === "user_notifications") {
            resolve({
              data: [
                {
                  id: "notif-1",
                  user_id: "user-1",
                  organization_id: "org-1",
                  project_id: null,
                  kind: "review_requested",
                  title: "Proyek menunggu review",
                  body: "Pabrik Cikarang diajukan.",
                  read_at: null,
                  created_at: "2026-12-07T01:00:00.000Z",
                },
              ],
              error: null,
            });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
    async rpc(fn: string, params?: Record<string, unknown>) {
      rpcCalls.push({ fn, params });
      if (fn === "org_accept_invite_link") {
        return { data: "org-1", error: null };
      }
      if (fn === "hybrid_get_shared_project_snapshot") {
        return {
          data: {
            project_id: "11111111-1111-4111-8111-111111111111",
            project_name: "Pabrik Hybrid Cikarang",
            schema_version: "0.8",
            status: "approved",
            revision: 2,
            approved_at: "2026-12-07T01:00:00.000Z",
            proposal_meta_json: {},
            updated_at: "2026-12-07T01:00:00.000Z",
            edition: "client",
            label: "Presentasi Klien",
            organization_profile: {
              legal_name: "PT Surya Nusantara",
              address: "Jakarta",
              default_prepared_by: "Tim Engineering",
              default_footer_note: null,
            },
            simulation_run: null,
          },
          error: null,
        };
      }
      return { data: null, error: null };
    },
    storage: {
      from() {
        return {
          async upload() {
            return { data: { path: "" }, error: null };
          },
          async download() {
            return { data: null, error: null };
          },
          async list() {
            return { data: [], error: null };
          },
          async remove() {
            return { data: null, error: null };
          },
        };
      },
    },
  };

  return { client, inserts, updates, upserts, rpcCalls };
}

describe("supabase-sharing-profile", () => {
  it("generates secure URL-safe tokens of valid length", () => {
    const token = generateSecureToken(32);
    expect(token).toHaveLength(32);
    expect(/^[A-Za-z0-9]+$/.test(token)).toBe(true);
    expect(generateSecureToken(8).length).toBeGreaterThanOrEqual(24);
  });

  it("creates, revokes, and accepts invite links and client share links", async () => {
    const { client, inserts, updates, rpcCalls } = makeFakeSharingSupabase();

    const inviteLink = await createOrganizationInviteLink(client, "org-1", "engineer", 7, 5);
    expect(inviteLink.role).toBe("engineer");
    expect(inserts[0].table).toBe("organization_invite_links");

    await revokeOrganizationInviteLink(client, inviteLink.id);
    expect(updates[0].table).toBe("organization_invite_links");

    const joinedOrgId = await acceptOrganizationInviteLink(client, inviteLink.token);
    expect(joinedOrgId).toBe("org-1");

    const projectUuid = "11111111-1111-4111-8111-111111111111";
    const shareLink = await createProjectShareLink(client, projectUuid, "Presentasi Klien", 30);
    expect(shareLink.edition).toBe("client");
    expect(inserts[1].table).toBe("project_share_links");

    const snapshot = await fetchSharedProjectSnapshot(client, shareLink.token);
    expect(snapshot.project_name).toBe("Pabrik Hybrid Cikarang");
    expect(snapshot.organization_profile?.legal_name).toBe("PT Surya Nusantara");
    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "org_accept_invite_link",
      "hybrid_get_shared_project_snapshot",
    ]);
  });

  it("manages organization profile, governance RPCs, and user notifications", async () => {
    const { client, upserts, updates, rpcCalls } = makeFakeSharingSupabase();

    const savedProfile = await upsertOrganizationProfile(client, "org-1", {
      legal_name: "PT Surya Nusantara Tbk",
      logo_storage_path: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      default_currency_code: "IDR",
    });
    expect(savedProfile.legal_name).toBe("PT Surya Nusantara Tbk");
    expect(savedProfile.logo_storage_path).toBe("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB");
    expect(upserts[0].table).toBe("organization_profiles");

    expect(validateOrganizationLogoDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(validateOrganizationLogoDataUrl("javascript:alert(1)")).toBeNull();
    expect(validateOrganizationLogoDataUrl("data:image/webp;base64,UklGRg==")).toBe(
      "data:image/webp;base64,UklGRg==",
    );

    await transferOrganizationOwnership(client, "org-1", "user-2");
    await leaveOrganization(client, "org-1");
    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "org_transfer_ownership",
      "org_leave_organization",
    ]);

    const notifs = await listUserNotifications(client, 10);
    expect(notifs).toHaveLength(1);
    expect(notifs[0].kind).toBe("review_requested");

    await markAllNotificationsRead(client);
    expect(updates[0].table).toBe("user_notifications");
  });
});
