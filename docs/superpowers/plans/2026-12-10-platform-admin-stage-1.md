# Platform Owner & Admin Dashboard (Stage 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun fondasi Dasbor Khusus Owner dan Admin Platform RenewableX (Tahap 1: peran platform, audit log platform, API server `/api/admin/*`, serta halaman `/admin` untuk pemantauan pengguna, organisasi, dan manajemen tim admin).

**Architecture:** Menggunakan Opsi A dari dokumen desain: rute `/admin` di `apps/web` yang berkomunikasi dengan route handler server Next.js (`/api/admin/*`). Seluruh rute server memverifikasi JWT Supabase pengguna lewat penjaga tunggal `requirePlatformRole`, lalu mengakses `auth.users` dan tabel lintas tenant melalui klien server `supabaseAdmin` (`SUPABASE_SERVICE_ROLE_KEY`).

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase (`@supabase/supabase-js` v2), PostgreSQL (migrasi SQL idempoten), Vitest.

**Spec:** [2026-12-10-platform-owner-admin-dashboard-design.md](file:///c:/Users/Wandika/renewablex/docs/superpowers/specs/2026-12-10-platform-owner-admin-dashboard-design.md)

## Global Constraints

- `SUPABASE_SERVICE_ROLE_KEY` dan `PLATFORM_OWNER_EMAILS` hanya boleh dibaca di kode server (`app/api/**`, `lib/admin-*` server-only), tidak boleh pernah muncul di `NEXT_PUBLIC_*` atau komponen klien (`"use client"`).
- Dilarang menggunakan em dash atau en dash di kode, komentar, pesan error, dokumen, maupun teks UI. Gunakan koma, titik, atau tanda kurung.
- UI `/admin` wajib berbahasa Indonesia yang jelas, memakai `tabular-nums` untuk angka KPI/tabel, mendukung Mode Terang dan Mode Gelap (WCAG AA), serta responsif mulai lebar 360px.
- Mode fallback lokal (`localStorage`) saat Supabase belum dikonfigurasi tidak boleh rusak.
- Dilarang `push` langsung ke `main`; kerjakan di branch fitur `feat/platform-admin-stage-1`.
- Sebelum selesai, `cd apps/web && npm run typecheck && npm test && npm run build` wajib lulus tanpa error.

## Review Focus

- `PLATFORM_OWNER_EMAILS` dengan spasi, huruf kapital campuran, atau daftar kosong (`" Owner@Example.com , "`), serta pengguna yang emailnya belum terverifikasi (`email_confirmed_at == null`) tidak boleh otomatis mendapat `platform_owner`.
- Upaya mencabut atau menurunkan `platform_owner` terakhir di `platform_roles`, atau mencabut email yang masih tercantum di `PLATFORM_OWNER_EMAILS`, wajib ditolak (`400`/`403`) dan mempertahankan baris owner tetap utuh.
- Environment server tanpa `SUPABASE_SERVICE_ROLE_KEY` harus mengembalikan `503` dengan `code: "admin_not_configured"` di seluruh rute `/api/admin/*` tanpa merusak halaman pengguna biasa.
- Pencarian dan paginasi di `GET /api/admin/users` pada halaman di luar batas, query dengan spasi/karakter khusus, atau jumlah pengguna besar tidak boleh melempar error dan harus tetap mengembalikan struktur `{ items, total, page, pageSize }` yang konsisten.
- Pengguna non-admin atau tidak terautentikasi yang langsung membuka `/admin` atau menembak `/api/admin/*` wajib ditolak (`401`/`403`) tanpa membocorkan data pengguna/proyek apa pun.

---

### Task 1: Migrasi Database `0007_platform_admin_foundation.sql`

**Files:**
- Create: `supabase/migrations/0007_platform_admin_foundation.sql`

**Interfaces:**
- Produces:
  - Tabel `public.platform_roles` (`user_id` PK -> `auth.users(id)`, `email`, `role` in `('platform_owner', 'platform_admin', 'platform_support')`, `granted_by`, `created_at`, `updated_at`)
  - Tabel `public.platform_audit_logs` (`id` PK, `actor_id`, `actor_email`, `actor_role`, `action`, `target_type`, `target_id`, `reason`, `metadata_json`, `created_at`)

- [ ] **Step 1: Buat branch fitur baru**

Run: `git checkout -b feat/platform-admin-stage-1`
Expected: Switched to a new branch `feat/platform-admin-stage-1`.

- [ ] **Step 2: Tulis file migrasi `supabase/migrations/0007_platform_admin_foundation.sql`**

Ikuti pola idempoten dari `0003_hybrid_persistence.sql` dan `0005_organizations.sql`:
1. Role guards (`authenticated`, `anon`).
2. `create table if not exists public.platform_roles` dengan constraint `role in ('platform_owner', 'platform_admin', 'platform_support')`, index pada `role`, dan trigger `trg_platform_roles_updated_at` yang memanggil `public.hybrid_set_updated_at()`.
3. Aktifkan RLS pada `public.platform_roles`, `revoke all from public, anon`, `grant select on public.platform_roles to authenticated`, dan policy `platform_roles_select_own` (`user_id = (select auth.uid())`).
4. `create table if not exists public.platform_audit_logs` (append-only) dengan index `idx_platform_audit_logs_created` pada `(created_at desc)` dan `idx_platform_audit_logs_action` pada `(action, created_at desc)`.
5. Aktifkan RLS pada `public.platform_audit_logs` dan `revoke all from public, anon, authenticated` (hanya `service_role` yang dapat membaca/menulis).

- [ ] **Step 3: Verifikasi struktur SQL migrasi**

Run: `Get-Content -Raw supabase/migrations/0007_platform_admin_foundation.sql | Select-String -Pattern "create table|enable row level security|create policy"`
Expected: Terlihat 2 tabel (`platform_roles`, `platform_audit_logs`), 2 `enable row level security`, dan 1 `create policy`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0007_platform_admin_foundation.sql
git commit -m "feat(db): add platform_roles and platform_audit_logs schema"
```

---

### Task 2: Penjaga Otorisasi Server dan Klien Admin (`apps/web/lib/admin-auth.ts`)

**Files:**
- Create: `apps/web/lib/admin-auth.ts`
- Test: `apps/web/lib/admin-auth.test.ts`

**Interfaces:**
- Consumes: `@supabase/supabase-js` (`createClient`, `SupabaseClient`), `getSupabaseEnvConfig` dari `apps/web/lib/supabase-client.ts`
- Produces:
  - `export type PlatformRole = "platform_owner" | "platform_admin" | "platform_support"`
  - `export interface PlatformActor { userId: string; email: string; role: PlatformRole; isRootOwner: boolean }`
  - `export type AdminAuthResult = { ok: true; actor: PlatformActor; adminClient: SupabaseClient } | { ok: false; status: 401 | 403 | 503; code: string; message: string }`
  - `export function parseOwnerEmails(raw?: string): string[]`
  - `export function isRootOwnerEmail(email: string, ownerEmails: string[]): boolean`
  - `export function createSupabaseAdminClient(override?: { url?: string; serviceRoleKey?: string }): SupabaseClient | null`
  - `export async function resolvePlatformActor(adminClient: SupabaseClient, user: { id: string; email?: string | null; email_confirmed_at?: string | null }, ownerEmails: string[]): Promise<PlatformActor | null>`
  - `export async function requirePlatformRole(request: Request, allowedRoles: PlatformRole[], deps?: { adminClient?: SupabaseClient | null; ownerEmails?: string[] }): Promise<AdminAuthResult>`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-auth.test.ts`**

Tulis unit test yang mencakup:
1. `parseOwnerEmails(" Owner@Example.com , ADMIN@example.com , ")` mengembalikan `["owner@example.com", "admin@example.com"]`.
2. `requirePlatformRole` mengembalikan `{ ok: false, status: 503, code: "admin_not_configured" }` saat `adminClient` bernilai `null`.
3. `requirePlatformRole` mengembalikan `{ ok: false, status: 401, code: "missing_bearer_token" }` saat header `Authorization` kosong atau bukan `Bearer ...`.
4. `resolvePlatformActor` melakukan auto-bootstrap `platform_owner` + menulis `bootstrap_owner` ke `platform_audit_logs` saat email terverifikasi ada di `ownerEmails` dan belum punya baris di `platform_roles`.
5. `resolvePlatformActor` mengembalikan `null` saat email ada di `ownerEmails` tetapi `email_confirmed_at` null/kosong.
6. `requirePlatformRole` mengembalikan `{ ok: false, status: 403, code: "forbidden_platform_role" }` saat peran pengguna adalah `"platform_support"` tetapi `allowedRoles` adalah `["platform_owner", "platform_admin"]`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-auth.test.ts`
Expected: FAIL karena `lib/admin-auth.ts` belum ada.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-auth.ts`**

Implementasikan fungsi-fungsi di atas dengan aturan:
- `createSupabaseAdminClient` membaca `NEXT_PUBLIC_SUPABASE_URL` (atau `SUPABASE_URL`) dan `SUPABASE_SERVICE_ROLE_KEY`, membuat client dengan `auth: { autoRefreshToken: false, persistSession: false }`.
- `requirePlatformRole` mengecek token lewat `adminClient.auth.getUser(token)`, memanggil `resolvePlatformActor`, lalu memvalidasi `allowedRoles.includes(actor.role)`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-auth.test.ts`
Expected: PASS seluruh test di `lib/admin-auth.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-auth.ts apps/web/lib/admin-auth.test.ts
git commit -m "feat(admin): add server-side platform role guard and owner bootstrap"
```

---

### Task 3: Endpoint `GET /api/admin/me` dan Helper Klien (`apps/web/lib/admin-client.ts`)

**Files:**
- Create: `apps/web/app/api/admin/me/route.ts`
- Create: `apps/web/lib/admin-client.ts`
- Test: `apps/web/lib/admin-client.test.ts`

**Interfaces:**
- Consumes: `createSupabaseAdminClient`, `parseOwnerEmails`, `resolvePlatformActor` dari `apps/web/lib/admin-auth.ts`
- Produces:
  - Route `GET /api/admin/me` -> JSON `{ role: PlatformRole | null, isRootOwner: boolean, email: string }` (status `200`, atau `401` jika tidak ada token valid, atau `503` jika `admin_not_configured`)
  - `export interface AdminMeResponse { role: PlatformRole | null; isRootOwner: boolean; email: string }`
  - `export async function fetchAdminJson<T>(path: string, accessToken: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; status: number; code: string; message: string }>`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-client.test.ts`**

Uji `fetchAdminJson`:
1. Mengirim header `Authorization: Bearer <token>` dan `Content-Type: application/json` bila ada body.
2. Mengembalikan `{ ok: true, data }` saat `response.ok` true.
3. Mengembalikan `{ ok: false, status, code, message }` saat server merespons `403` atau `503` dengan JSON error `{ code, message }`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-client.test.ts`
Expected: FAIL karena `lib/admin-client.ts` belum ada.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-client.ts` dan `apps/web/app/api/admin/me/route.ts`**

- Di `route.ts`, ekspor `runtime = "nodejs"` dan `dynamic = "force-dynamic"`.
- Verifikasi bearer token; bila valid, panggil `resolvePlatformActor` dan kembalikan `{ role: actor?.role ?? null, isRootOwner: actor?.isRootOwner ?? false, email: user.email ?? "" }`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-client.ts apps/web/lib/admin-client.test.ts apps/web/app/api/admin/me/route.ts
git commit -m "feat(admin): add /api/admin/me endpoint and admin fetch client"
```

---

### Task 4: Query & Endpoint Overview, Users, Organizations, dan Audit Logs

**Files:**
- Create: `apps/web/lib/admin-queries.ts`
- Create: `apps/web/app/api/admin/overview/route.ts`
- Create: `apps/web/app/api/admin/users/route.ts`
- Create: `apps/web/app/api/admin/organizations/route.ts`
- Create: `apps/web/app/api/admin/audit-logs/route.ts`
- Test: `apps/web/lib/admin-queries.test.ts`

**Interfaces:**
- Consumes: `requirePlatformRole` dari `apps/web/lib/admin-auth.ts`
- Produces:
  - `export interface AdminOverviewMetrics { totalUsers: number; active7d: number; active30d: number; totalOrganizations: number; totalProjects: number; totalSimulations: number }`
  - `export interface AdminUserRow { id: string; email: string; createdAt: string; lastSignInAt: string | null; emailConfirmed: boolean; platformRole: PlatformRole | null; organizations: { id: string; name: string; role: string }[]; projectCount: number; simulationCount: number }`
  - `export interface AdminOrganizationRow { id: string; name: string; slug: string; creatorEmail: string | null; memberCount: number; projectCount: number; createdAt: string }`
  - `export interface AdminAuditLogRow { id: string; actorEmail: string; actorRole: string; action: string; targetType: string; targetId: string; reason: string | null; metadataJson: Record<string, unknown>; createdAt: string }`
  - Pure functions: `computeOverviewMetrics(...)`, `buildAdminUserRows(...)`, `buildAdminOrganizationRows(...)`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-queries.test.ts`**

Uji:
1. `computeOverviewMetrics` menghitung `active7d` dan `active30d` berdasarkan `last_sign_in_at` relatif terhadap `now`.
2. `buildAdminUserRows` menggabungkan data `authUsers`, keanggotaan organisasi, jumlah proyek milik user, jumlah simulasi, dan `platformRole`; memfilter berdasarkan query email (case-insensitive, trim spasi); serta menangani `page` di luar rentang dengan mengembalikan `items: []` dan `total` yang akurat.
3. `buildAdminOrganizationRows` menghitung `memberCount` dan `projectCount` per organisasi serta memfilter berdasarkan nama/slug.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-queries.test.ts`
Expected: FAIL karena `lib/admin-queries.ts` belum ada.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-queries.ts` dan 4 route handler**

- Helper `listAllAuthUsers(adminClient)` melakukan loop `adminClient.auth.admin.listUsers({ page, perPage: 1000 })` agar mendukung > 1.000 pengguna.
- `overview`, `users`, `organizations` mengizinkan `["platform_owner", "platform_admin", "platform_support"]`.
- `audit-logs` mengizinkan `["platform_owner", "platform_admin"]` (mengembalikan 50 log terbaru dengan paginasi).

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-queries.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-queries.ts apps/web/lib/admin-queries.test.ts apps/web/app/api/admin/overview/route.ts apps/web/app/api/admin/users/route.ts apps/web/app/api/admin/organizations/route.ts apps/web/app/api/admin/audit-logs/route.ts
git commit -m "feat(admin): add overview, users, organizations, and audit log endpoints"
```

---

### Task 5: Manajemen Tim Admin Platform (`GET/POST /api/admin/roles` & `DELETE /api/admin/roles/[userId]`)

**Files:**
- Create: `apps/web/lib/admin-roles-service.ts`
- Create: `apps/web/app/api/admin/roles/route.ts`
- Create: `apps/web/app/api/admin/roles/[userId]/route.ts`
- Test: `apps/web/lib/admin-roles-service.test.ts`

**Interfaces:**
- Consumes: `requirePlatformRole`, `isRootOwnerEmail`, `PlatformActor`, `PlatformRole` dari `apps/web/lib/admin-auth.ts`
- Produces:
  - `export async function listPlatformRoles(adminClient: SupabaseClient, ownerEmails: string[])`
  - `export async function upsertPlatformRole(adminClient: SupabaseClient, actor: PlatformActor, input: { email: string; role: PlatformRole }, ownerEmails: string[])`
  - `export async function removePlatformRole(adminClient: SupabaseClient, actor: PlatformActor, targetUserId: string, ownerEmails: string[])`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-roles-service.test.ts`**

Uji:
1. `upsertPlatformRole` menolak jika email target belum terdaftar di `auth.users` (`404 user_not_found`).
2. `upsertPlatformRole` menolak jika mencoba menurunkan email di `PLATFORM_OWNER_EMAILS` menjadi `platform_admin` (`403 root_owner_protected`).
3. `removePlatformRole` menolak jika target ada di `PLATFORM_OWNER_EMAILS` (`403 root_owner_protected`).
4. `removePlatformRole` menolak jika target adalah `platform_owner` terakhir di tabel `platform_roles` (`400 last_owner_protected`).
5. `upsertPlatformRole` dan `removePlatformRole` yang valid menulis entri ke `platform_audit_logs` (`role_granted` / `role_updated` / `role_revoked`).

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-roles-service.test.ts`
Expected: FAIL karena `lib/admin-roles-service.ts` belum ada.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-roles-service.ts` dan route `/api/admin/roles` + `/api/admin/roles/[userId]`**

Semua route di sini memanggil `requirePlatformRole(req, ["platform_owner"])`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-roles-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-roles-service.ts apps/web/lib/admin-roles-service.test.ts apps/web/app/api/admin/roles/route.ts "apps/web/app/api/admin/roles/[userId]/route.ts"
git commit -m "feat(admin): add platform role management endpoints with owner safeguards"
```

---

### Task 6: Navigasi `AccountMenu.tsx` dan Halaman UI Dasbor `/admin`

**Files:**
- Create: `apps/web/lib/admin-ui-helpers.ts`
- Test: `apps/web/lib/admin-ui-helpers.test.ts`
- Modify: `apps/web/components/AccountMenu.tsx`
- Create: `apps/web/components/admin/AdminOverviewTab.tsx`
- Create: `apps/web/components/admin/AdminUsersTab.tsx`
- Create: `apps/web/components/admin/AdminOrganizationsTab.tsx`
- Create: `apps/web/components/admin/AdminTeamTab.tsx`
- Create: `apps/web/components/admin/AdminAuditLogTab.tsx`
- Create: `apps/web/components/admin/AdminDashboardClient.tsx`
- Create: `apps/web/app/admin/page.tsx`

**Interfaces:**
- Consumes: `useAuth` (`apps/web/lib/auth-context.tsx`), `getSupabaseClient` (`apps/web/lib/supabase-client.ts`), `fetchAdminJson` (`apps/web/lib/admin-client.ts`), tipe dari `apps/web/lib/admin-queries.ts`
- Produces:
  - Menu tautan "Dasbor Admin" di `AccountMenu.tsx` (hanya muncul bila `/api/admin/me` mengembalikan `role !== null`)
  - Halaman `/admin` dengan tab Ringkasan, Pengguna, Organisasi, Tim Admin (khusus `platform_owner`), dan Audit Log (`platform_owner` & `platform_admin`)

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-ui-helpers.test.ts`**

Uji helper murni UI:
1. `getPlatformRoleLabel("platform_owner")` -> `"Owner Platform"`, `"platform_admin"` -> `"Admin Platform"`, `"platform_support"` -> `"Support Platform"`.
2. `getVisibleAdminTabs("platform_support")` hanya menampilkan `["overview", "users", "organizations"]`; `"platform_admin"` menambahkan `"audit"`; `"platform_owner"` menampilkan semua termasuk `"team"`.
3. `formatAdminDateTime(iso)` memformat tanggal dengan locale Indonesia tanpa error untuk nilai `null` (mengembalikan `"Belum pernah"`).

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-ui-helpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-ui-helpers.ts`, perbarui `AccountMenu.tsx`, dan bangun komponen `/admin`**

Pastikan seluruh komponen `/admin`:
- Menggunakan token CSS yang ada (`var(--surface)`, `var(--border)`, `var(--text)`, `var(--muted)`, `.card`, `.btn`, `.chip`) agar otomatis mendukung Mode Terang dan Mode Gelap.
- Memakai kelas `tabular-nums` pada KPI dan kolom angka.
- Tidak mengandung em dash, en dash, kata promosi kosong, atau data dummy.
- Menangani kondisi akses ditolak (`role === null`), belum login, atau `admin_not_configured` dengan pesan informatif yang aman.

- [ ] **Step 4: Jalankan seluruh verifikasi frontend**

Run: `cd apps/web && npm run typecheck && npm test && npm run build`
Expected: `tsc --noEmit` keluar kode 0, seluruh test Vitest PASS, dan `next build` selesai tanpa error.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-ui-helpers.ts apps/web/lib/admin-ui-helpers.test.ts apps/web/components/AccountMenu.tsx apps/web/components/admin/ apps/web/app/admin/page.tsx
git commit -m "feat(admin): add /admin dashboard UI and AccountMenu entry"
```
