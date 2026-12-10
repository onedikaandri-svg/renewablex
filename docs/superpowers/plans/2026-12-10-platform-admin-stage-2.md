# Platform Owner & Admin Dashboard (Stage 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan Kotak Feedback dan Laporan Masalah pengguna di dalam aplikasi serta kontrol Suspend/Aktifkan akun di Dasbor Admin `/admin` (Tahap 2).

**Architecture:** Melanjutkan Opsi A di `apps/web`: migrasi SQL `0008` menambah tabel `user_feedback` dan `user_account_status`, endpoint pengguna (`/api/feedback`) dan endpoint admin (`/api/admin/feedback*`, `/api/admin/users/[id]/suspend|unsuspend`) berjalan di server Next.js dengan `requirePlatformRole` dan `supabaseAdmin`, sementara UI menambah modal feedback di `AccountMenu.tsx`, tab Inbox Feedback di `/admin`, serta aksi suspend/unsuspend di tab Pengguna.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase (`@supabase/supabase-js` v2 + Admin Auth API), PostgreSQL, Vitest.

**Spec:** [2026-12-10-platform-owner-admin-dashboard-design.md](file:///c:/Users/Wandika/renewablex/docs/superpowers/specs/2026-12-10-platform-owner-admin-dashboard-design.md)

## Global Constraints

- `SUPABASE_SERVICE_ROLE_KEY` dan `PLATFORM_OWNER_EMAILS` hanya boleh dibaca di kode server (`app/api/**`, `lib/admin-*` server-only), tidak boleh pernah muncul di `NEXT_PUBLIC_*` atau komponen klien (`"use client"`).
- Dilarang menggunakan em dash atau en dash di kode, komentar, pesan error, dokumen, maupun teks UI.
- UI wajib berbahasa Indonesia yang jelas, memakai `tabular-nums` untuk angka/tanggal di tabel, mendukung Mode Terang dan Mode Gelap (WCAG AA), serta responsif mulai lebar 360px.
- Mode fallback lokal (`localStorage`) saat Supabase belum dikonfigurasi tidak boleh rusak.
- Dilarang `push` langsung ke `main`; kerjakan di branch fitur `feat/platform-admin-stage-2`.
- Sebelum selesai, `cd apps/web && npm run typecheck && npm test && npm run build` wajib lulus tanpa error.

## Review Focus

- Pengguna yang di-suspend saat sesi masih aktif (`AuthContext`) harus melihat pesan alasan penangguhan dan otomatis keluar (`signOut`), sementara login ulang di `/login` menampilkan pesan umum aman tanpa membocorkan alasan privat.
- `platform_admin` tidak boleh men-suspend akun `platform_owner` atau email di `PLATFORM_OWNER_EMAILS`, dan tidak ada yang boleh men-suspend dirinya sendiri (`403` / `400`).
- Input feedback (`subject` 3..160 karakter, `message` 5..4000 karakter, `category` valid) yang di luar batas wajib ditolak `400` dengan pesan jelas, tanpa membocorkan data proyek sensitif di `app_context_json`.
- Penjaga `requirePlatformRole` di `admin-auth.ts` wajib menolak admin/support yang status akunnya sedang di-suspend (`403 account_suspended`).
- Pengujian UI dan helper berjalan bersih meski tabel `0008` belum dimigrasi di environment tertentu (fallback aman tanpa crash di `AuthContext`).

---

### Task 1: Migrasi Database `0008_platform_feedback_and_status.sql`

**Files:**
- Create: `supabase/migrations/0008_platform_feedback_and_status.sql`

**Interfaces:**
- Produces:
  - Tabel `public.user_feedback` (`id`, `user_id`, `user_email`, `category`, `subject`, `message`, `page_path`, `app_context_json`, `status`, `admin_note`, `handled_by`, `handled_at`, `created_at`, `updated_at`)
  - Tabel `public.user_account_status` (`user_id` PK, `is_suspended`, `reason`, `suspended_by`, `suspended_at`, `updated_at`)

- [ ] **Step 1: Buat branch fitur baru**

Run: `git checkout -b feat/platform-admin-stage-2`
Expected: Switched to a new branch `feat/platform-admin-stage-2`.

- [ ] **Step 2: Tulis file migrasi `supabase/migrations/0008_platform_feedback_and_status.sql`**

Ikuti pola idempoten dari `0007_platform_admin_foundation.sql`:
1. Role guards (`authenticated`, `anon`).
2. `create table if not exists public.user_feedback` dengan check constraints (`category in ('bug', 'feature', 'question', 'other')`, `char_length(trim(subject)) between 3 and 160`, `char_length(trim(message)) between 5 and 4000`, `status in ('new', 'in_review', 'resolved', 'dismissed')`), index `(status, created_at desc)` dan `(user_id, created_at desc)`, serta trigger `trg_user_feedback_updated_at`.
3. RLS `user_feedback`: `authenticated` boleh `select` dan `insert` baris miliknya sendiri (`user_id = (select auth.uid())`).
4. `create table if not exists public.user_account_status` dengan trigger `trg_user_account_status_updated_at`.
5. RLS `user_account_status`: `authenticated` boleh `select` baris miliknya sendiri (`user_id = (select auth.uid())`); mutasi hanya lewat `service_role`.

- [ ] **Step 3: Verifikasi struktur SQL migrasi**

Run: `Get-Content -Raw supabase/migrations/0008_platform_feedback_and_status.sql | Select-String -Pattern "create table|enable row level security|create policy"`
Expected: Terlihat 2 tabel, 2 `enable row level security`, dan 3 `create policy`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/0008_platform_feedback_and_status.sql
git commit -m "feat(db): add user_feedback and user_account_status schema"
```

---

### Task 2: Layanan & Endpoint Pengguna `/api/feedback`

**Files:**
- Create: `apps/web/lib/feedback-service.ts`
- Create: `apps/web/app/api/feedback/route.ts`
- Test: `apps/web/lib/feedback-service.test.ts`

**Interfaces:**
- Consumes: `createSupabaseAdminClient` dari `apps/web/lib/admin-auth.ts`
- Produces:
  - `export type FeedbackCategory = "bug" | "feature" | "question" | "other"`
  - `export type FeedbackStatus = "new" | "in_review" | "resolved" | "dismissed"`
  - `export interface UserFeedbackRow { id: string; userId: string; userEmail: string; category: FeedbackCategory; subject: string; message: string; pagePath: string; appContextJson: Record<string, unknown>; status: FeedbackStatus; adminNote: string | null; handledBy: string | null; handledAt: string | null; createdAt: string; updatedAt: string }`
  - `export function validateFeedbackInput(input: unknown): { ok: true; data: ValidatedFeedbackInput } | { ok: false; code: string; message: string }`
  - `export async function submitUserFeedback(adminClient: SupabaseClient, user: { id: string; email: string }, input: ValidatedFeedbackInput)`
  - `export async function listOwnFeedback(adminClient: SupabaseClient, userId: string)`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/feedback-service.test.ts`**

Uji `validateFeedbackInput` (menolak subject < 3 karakter, message < 5 karakter, category tidak valid, serta membersihkan `pagePath` dan `appContextJson`) dan `submitUserFeedback` / `listOwnFeedback`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/feedback-service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan `apps/web/lib/feedback-service.ts` dan `apps/web/app/api/feedback/route.ts`**

`GET /api/feedback` dan `POST /api/feedback` memverifikasi bearer token user via `adminClient.auth.getUser(token)`, menolak `401` jika tidak valid, dan memakai `feedback-service.ts`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/feedback-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/feedback-service.ts apps/web/lib/feedback-service.test.ts apps/web/app/api/feedback/route.ts
git commit -m "feat(feedback): add user feedback submission and listing API"
```

---

### Task 3: Inbox Feedback Admin (`GET /api/admin/feedback` & `PATCH /api/admin/feedback/[id]`)

**Files:**
- Create: `apps/web/lib/admin-feedback-service.ts`
- Create: `apps/web/app/api/admin/feedback/route.ts`
- Create: `apps/web/app/api/admin/feedback/[id]/route.ts`
- Test: `apps/web/lib/admin-feedback-service.test.ts`

**Interfaces:**
- Consumes: `requirePlatformRole`, `PlatformActor` dari `apps/web/lib/admin-auth.ts`, `UserFeedbackRow`, `FeedbackStatus`, `FeedbackCategory` dari `apps/web/lib/feedback-service.ts`
- Produces:
  - `export async function listAdminFeedback(adminClient: SupabaseClient, filter: { status?: string; category?: string; page?: number; pageSize?: number })`
  - `export async function updateAdminFeedback(adminClient: SupabaseClient, actor: PlatformActor, feedbackId: string, input: { status: FeedbackStatus; adminNote?: string | null })`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-feedback-service.test.ts`**

Uji filter `status` / `category`, paginasi, validasi status update tidak valid (`400`), `404` bila ID feedback tidak ditemukan, serta penulisan entri `feedback_updated` ke `platform_audit_logs`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-feedback-service.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan `apps/web/lib/admin-feedback-service.ts` dan 2 route handler**

Kedua route menggunakan `requirePlatformRole(req, ["platform_owner", "platform_admin", "platform_support"])`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-feedback-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-feedback-service.ts apps/web/lib/admin-feedback-service.test.ts apps/web/app/api/admin/feedback/route.ts "apps/web/app/api/admin/feedback/[id]/route.ts"
git commit -m "feat(admin): add admin feedback inbox and status update endpoints"
```

---

### Task 4: Layanan & Endpoint Suspend/Unsuspend Akun + Integrasi `admin-auth` & `admin-queries`

**Files:**
- Create: `apps/web/lib/admin-account-service.ts`
- Create: `apps/web/app/api/admin/users/[id]/suspend/route.ts`
- Create: `apps/web/app/api/admin/users/[id]/unsuspend/route.ts`
- Modify: `apps/web/lib/admin-auth.ts` (cek `user_account_status` di `requirePlatformRole`)
- Modify: `apps/web/lib/admin-queries.ts` (sertakan `isSuspended` dan `suspendedReason` di `AdminUserRow`)
- Test: `apps/web/lib/admin-account-service.test.ts`
- Modify: `apps/web/lib/admin-auth.test.ts`, `apps/web/lib/admin-queries.test.ts`

**Interfaces:**
- Consumes: `requirePlatformRole`, `isRootOwnerEmail`, `parseOwnerEmails`, `PlatformActor` dari `apps/web/lib/admin-auth.ts`
- Produces:
  - `export async function suspendUserAccount(adminClient: SupabaseClient, actor: PlatformActor, targetUserId: string, reason: string, ownerEmails: string[])`
  - `export async function unsuspendUserAccount(adminClient: SupabaseClient, actor: PlatformActor, targetUserId: string)`
  - `AdminUserRow` bertambah field `isSuspended: boolean` dan `suspendedReason: string | null`.

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-account-service.test.ts` dan tambahkan kasus baru di `admin-auth.test.ts` & `admin-queries.test.ts`**

Uji:
1. Suspend menolak alasan kosong (< 5 karakter) -> `400`.
2. Suspend menolak target diri sendiri (`actor.userId === targetUserId`) -> `400 self_suspend_forbidden`.
3. Suspend menolak target root owner (`PLATFORM_OWNER_EMAILS`) -> `403 root_owner_protected`.
4. `platform_admin` ditolak saat mencoba suspend `platform_owner` -> `403 forbidden_suspend_owner`.
5. Suspend valid memperbarui `user_account_status`, memanggil `auth.admin.updateUserById(id, { ban_duration: "876000h" })`, memanggil `auth.admin.signOut(id, "global")`, dan menulis `user_suspended` ke `platform_audit_logs`.
6. Unsuspend valid mengatur `is_suspended = false`, `ban_duration: "none"`, dan menulis `user_unsuspended` ke `platform_audit_logs`.
7. `requirePlatformRole` menolak user yang memiliki `user_account_status.is_suspended === true` dengan `403 account_suspended`.

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/admin-account-service.test.ts lib/admin-auth.test.ts lib/admin-queries.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan `admin-account-service.ts`, route `suspend`/`unsuspend`, serta pembaruan `admin-auth.ts` & `admin-queries.ts`**

Route `suspend` dan `unsuspend` memanggil `requirePlatformRole(req, ["platform_owner", "platform_admin"])`.

- [ ] **Step 4: Jalankan test untuk memastikan lulus**

Run: `cd apps/web && npx vitest run lib/admin-account-service.test.ts lib/admin-auth.test.ts lib/admin-queries.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/admin-account-service.ts apps/web/lib/admin-account-service.test.ts apps/web/lib/admin-auth.ts apps/web/lib/admin-auth.test.ts apps/web/lib/admin-queries.ts apps/web/lib/admin-queries.test.ts "apps/web/app/api/admin/users/[id]/suspend/route.ts" "apps/web/app/api/admin/users/[id]/unsuspend/route.ts"
git commit -m "feat(admin): add user suspend/unsuspend endpoints and session guard"
```

---

### Task 5: Penanganan Suspend di Klien (`auth-helpers.ts`, `auth-context.tsx`) dan Modal Feedback (`FeedbackModal.tsx`, `AccountMenu.tsx`)

**Files:**
- Modify: `apps/web/lib/auth-helpers.ts`
- Modify: `apps/web/lib/auth-context.tsx`
- Create: `apps/web/components/FeedbackModal.tsx`
- Modify: `apps/web/components/AccountMenu.tsx`
- Create: `apps/web/lib/auth-helpers.test.ts`

**Interfaces:**
- Consumes: `POST /api/feedback`, `useAuth`, `getSupabaseClient`
- Produces:
  - `translateAuthError` menangani `"user is banned"` / `"banned"` dengan pesan umum aman dalam EN/ID/JA.
  - `AuthContext` memeriksa `user_account_status` saat sesi dimuat; jika `is_suspended === true`, menampilkan toast dengan alasan dan memanggil `signOut`.
  - `FeedbackModal.tsx` dan tombol menu `"Kirim Masukan / Laporkan Masalah"` di `AccountMenu.tsx` (otomatis mengirim `pagePath` dan ringkasan konteks aman).

- [ ] **Step 1: Tulis failing test di `apps/web/lib/auth-helpers.test.ts`**

Uji `translateAuthError("User is banned", "id")` mengembalikan pesan penangguhan akun dalam Bahasa Indonesia (dan EN/JA).

- [ ] **Step 2: Jalankan test untuk memastikan gagal**

Run: `cd apps/web && npx vitest run lib/auth-helpers.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementasikan pembaruan `auth-helpers.ts`, `auth-context.tsx`, `FeedbackModal.tsx`, dan `AccountMenu.tsx`**

Pastikan jika tabel `user_account_status` belum ada (error query), `AuthContext` mengabaikannya dengan aman tanpa memecah sesi pengguna.

- [ ] **Step 4: Jalankan test & typecheck**

Run: `cd apps/web && npx vitest run lib/auth-helpers.test.ts && npm run typecheck`
Expected: PASS & exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/auth-helpers.ts apps/web/lib/auth-helpers.test.ts apps/web/lib/auth-context.tsx apps/web/components/FeedbackModal.tsx apps/web/components/AccountMenu.tsx
git commit -m "feat(feedback): add in-app feedback modal and suspended session handling"
```

---

### Task 6: UI Tab Feedback & Aksi Suspend/Aktifkan di `/admin`

**Files:**
- Modify: `apps/web/lib/admin-ui-helpers.ts`
- Modify: `apps/web/lib/admin-ui-helpers.test.ts`
- Create: `apps/web/components/admin/AdminFeedbackTab.tsx`
- Modify: `apps/web/components/admin/AdminUsersTab.tsx`
- Modify: `apps/web/components/admin/AdminDashboardClient.tsx`

**Interfaces:**
- Consumes: `fetchAdminJson`, `GET/PATCH /api/admin/feedback`, `POST /api/admin/users/[id]/suspend|unsuspend`
- Produces:
  - `getVisibleAdminTabs` menyertakan `"feedback"` untuk semua peran (`platform_owner`, `platform_admin`, `platform_support`).
  - `AdminFeedbackTab.tsx`: filter status (`all`, `new`, `in_review`, `resolved`, `dismissed`) dan kategori, lihat `pagePath` & konteks, serta ubah status + `adminNote`.
  - `AdminUsersTab.tsx`: kolom status akun (`Aktif` / `Ditangguhkan`) serta tombol `Suspend` / `Aktifkan` (tampil untuk `platform_owner` & `platform_admin`, kecuali root owner / diri sendiri) dengan modal/konfirmasi alasan wajib.

- [ ] **Step 1: Perbarui `apps/web/lib/admin-ui-helpers.test.ts` untuk menyertakan tab `feedback` dan label status feedback**

Run: `cd apps/web && npx vitest run lib/admin-ui-helpers.test.ts`
Expected: FAIL sampai `admin-ui-helpers.ts` diperbarui.

- [ ] **Step 2: Implementasikan pembaruan `admin-ui-helpers.ts`, `AdminFeedbackTab.tsx`, `AdminUsersTab.tsx`, dan `AdminDashboardClient.tsx`**

Pastikan memakai `.admin-table`, `.admin-num`, `tabular-nums`, token CSS tema Terang/Gelap, dan bebas em/en dash.

- [ ] **Step 3: Jalankan verifikasi penuh frontend**

Run: `cd apps/web && npm run typecheck && npm test && npm run build`
Expected: `tsc --noEmit` exit 0, seluruh test Vitest PASS, dan `next build` sukses.

- [ ] **Step 4: Commit**

```bash
git add apps/web/lib/admin-ui-helpers.ts apps/web/lib/admin-ui-helpers.test.ts apps/web/components/admin/AdminFeedbackTab.tsx apps/web/components/admin/AdminUsersTab.tsx apps/web/components/admin/AdminDashboardClient.tsx
git commit -m "feat(admin): add feedback inbox tab and user suspend controls"
```
