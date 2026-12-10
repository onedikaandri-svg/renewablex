# Platform Owner & Admin Dashboard (Stage 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Melengkapi Dasbor Khusus Owner dan Admin Platform dengan log error simulasi otomatis (`platform_simulation_errors`), penemuan proyek lintas kepemilikan (pribadi, organisasi, bersama), serta Inspektor Proyek Baca-Saja di `/admin/projects/[id]` (Tahap 3).

**Architecture:** Melanjutkan Opsi A di `apps/web`: migrasi `0009` menambah `public.platform_simulation_errors` (terkunci untuk klien, ditulis lewat `/api/errors`), endpoint admin `/api/admin/errors`, `/api/admin/users/[id]/projects`, `/api/admin/organizations/[id]/projects`, dan `POST /api/admin/projects/[id]/inspect` (mencatat `project_inspected` ke `platform_audit_logs`), serta inspektor 1 halaman di `/admin/projects/[id]` berbasis Postgres tanpa menarik file 8.760 jam dari Storage.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase (`@supabase/supabase-js` v2), PostgreSQL, Vitest.

**Spec:** [2026-12-10-platform-owner-admin-dashboard-design.md](file:///c:/Users/Wandika/renewablex/docs/superpowers/specs/2026-12-10-platform-owner-admin-dashboard-design.md)

## Global Constraints

- `SUPABASE_SERVICE_ROLE_KEY` dan `PLATFORM_OWNER_EMAILS` hanya boleh dibaca di kode server (`app/api/**`, `lib/admin-*` server-only), tidak boleh pernah muncul di `NEXT_PUBLIC_*` atau komponen klien (`"use client"`).
- Dilarang menggunakan em dash atau en dash di kode, komentar, pesan error, dokumen, maupun teks UI.
- UI wajib berbahasa Indonesia yang jelas, memakai `tabular-nums` untuk angka KPI/tabel, mendukung Mode Terang dan Mode Gelap (WCAG AA), serta responsif mulai lebar 360px.
- Mode Inspeksi Proyek (`/admin/projects/[id]`) murni baca-saja, tidak menarik file 8.760 jam dari `hybrid-artifacts` Storage, dan tidak boleh menulis ke `localStorage` proyek pribadi admin.
- Dilarang `push` langsung ke `main`; kerjakan di branch fitur `feat/platform-admin-stage-3`.
- Sebelum selesai, `cd apps/web && npm run typecheck && npm test && npm run build` wajib lulus tanpa error.

## Review Focus

- Pencatatan error dari Langkah 7 (`run/page.tsx`) bersifat *best-effort* (*fire-and-forget*) sehingga kegagalan `/api/errors` atau user yang belum login tidak pernah mengganggu tampilan error simulasi utama.
- `POST /api/admin/projects/[id]/inspect` wajib menolak alasan kosong / < 5 karakter (`400 invalid_reason`) dan wajib menolak `platform_support` (`403 forbidden_platform_role`) sebelum mengembalikan data proyek apa pun.
- `listUserAccessibleProjects` harus menggabungkan proyek pribadi (`owner_id`), proyek organisasi (`organization_members` dengan `user_id` non-null), dan proyek bersama (`hybrid_project_members` dengan `user_id` non-null) tanpa duplikasi ID proyek.
- `/admin/projects/[id]` harus tetap aman bila `config_json` proyek lama memiliki field minimal atau `latestRun` bernilai `null`.

---

### Task 1: Migrasi Database `0009_platform_simulation_errors.sql`

**Files:**
- Create: `supabase/migrations/0009_platform_simulation_errors.sql`

- [ ] **Step 1: Buat branch fitur `feat/platform-admin-stage-3` dan tulis `0009_platform_simulation_errors.sql`**

Tabel `public.platform_simulation_errors`: `id`, `user_id`, `user_email`, `project_id`, `project_name`, `endpoint`, `http_status`, `error_code`, `error_message`, `context_json`, `created_at`. Index `(created_at desc)` dan `(error_code, created_at desc)`. RLS aktif, `revoke all from public, anon, authenticated` (akses hanya via `service_role`).

- [ ] **Step 2: Verifikasi struktur SQL & commit**

---

### Task 2: Layanan Log Error & Endpoint (`/api/errors`, `/api/admin/errors`) + Hook `run/page.tsx`

**Files:**
- Create: `apps/web/lib/admin-errors-service.ts`
- Create: `apps/web/lib/admin-errors-service.test.ts`
- Create: `apps/web/lib/error-telemetry-client.ts`
- Create: `apps/web/app/api/errors/route.ts`
- Create: `apps/web/app/api/admin/errors/route.ts`
- Modify: `apps/web/app/hybrid/[projectId]/run/page.tsx`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-errors-service.test.ts` (RED)**
- [ ] **Step 2: Implementasikan `admin-errors-service.ts`, `error-telemetry-client.ts`, route `/api/errors`, route `/api/admin/errors`, dan hook non-blocking di `run/page.tsx` (GREEN)**
- [ ] **Step 3: Commit**

---

### Task 3: Layanan & Endpoint Penemuan Proyek & Inspeksi Baca-Saja

**Files:**
- Create: `apps/web/lib/admin-project-inspector-service.ts`
- Create: `apps/web/lib/admin-project-inspector-service.test.ts`
- Create: `apps/web/app/api/admin/users/[id]/projects/route.ts`
- Create: `apps/web/app/api/admin/organizations/[id]/projects/route.ts`
- Create: `apps/web/app/api/admin/projects/[id]/inspect/route.ts`

- [ ] **Step 1: Tulis failing test di `apps/web/lib/admin-project-inspector-service.test.ts` (RED)**
- [ ] **Step 2: Implementasikan `admin-project-inspector-service.ts` dan 3 route handler (GREEN)**
- [ ] **Step 3: Commit**

---

### Task 4: Tab Log Error (`AdminErrorsTab.tsx`) & Drill-Down Proyek di `/admin`

**Files:**
- Modify: `apps/web/lib/admin-ui-helpers.ts`
- Modify: `apps/web/lib/admin-ui-helpers.test.ts`
- Create: `apps/web/components/admin/AdminErrorsTab.tsx`
- Modify: `apps/web/components/admin/AdminUsersTab.tsx`
- Modify: `apps/web/components/admin/AdminOrganizationsTab.tsx`
- Modify: `apps/web/components/admin/AdminDashboardClient.tsx`

- [ ] **Step 1: Perbarui `admin-ui-helpers.test.ts` untuk tab `errors` (RED)**
- [ ] **Step 2: Implementasikan `admin-ui-helpers.ts`, `AdminErrorsTab.tsx`, modal daftar proyek di `AdminUsersTab.tsx` & `AdminOrganizationsTab.tsx`, dan integrasi di `AdminDashboardClient.tsx` (GREEN)**
- [ ] **Step 3: Commit**

---

### Task 5: Halaman Inspektor Proyek Baca-Saja (`/admin/projects/[id]`)

**Files:**
- Create: `apps/web/components/admin/AdminProjectInspectorClient.tsx`
- Create: `apps/web/app/admin/projects/[id]/page.tsx`

- [ ] **Step 1: Implementasikan `AdminProjectInspectorClient.tsx` & `page.tsx`**
- [ ] **Step 2: Verifikasi `npm run typecheck && npm test && npm run build` (GREEN)**
- [ ] **Step 3: Commit**

---

### Task 6: Pembaruan Handover (`docs/handover/README.md`) & Verifikasi Akhir

**Files:**
- Modify: `docs/handover/README.md`

- [ ] **Step 1: Catat Stage 15 (Platform Owner & Admin Console Stages 1-3) di `docs/handover/README.md`**
- [ ] **Step 2: Jalankan `cd apps/web && npm run typecheck && npm test && npm run build` & commit**
