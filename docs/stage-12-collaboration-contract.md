# Kontrak Tahap 12: Kolaborasi Tim, Alur Review/ACC, Komentar, Audit Trail, & Sharing Aman

**Status dokumen:** Kontrak Layer DB / RLS (Tahap 12A).  
**Migrasi terkait:** `supabase/migrations/0006_collaboration_review_audit.sql`  
**Dependensi migrasi:** `0001_initial_schema.sql`, `0002_align_with_api_v0_2.sql`, `0003_hybrid_persistence.sql`, `0005_organizations.sql`  
**Cakupan:** Penguncian edit saat review/ACC, optimistic locking (`revision`), komentar kontekstual per langkah, log aktivitas append-only, tautan undangan organisasi, tautan baca-saja edisi klien, profil branding organisasi, serta notifikasi in-app.

---

## 1. Keputusan Produk dan Prinsip Keamanan

1. **Aturan ACC dan Komentar (Keputusan Pemilik):**
   - Hanya `owner` dan `admin` organisasi yang berhak memberi status `approved` (ACC) atau `changes_requested` (minta revisi) pada proyek organisasi. Untuk proyek personal (`organization_id is null`), hanya `owner_id` yang berhak memutus review.
   - Seluruh anggota yang memiliki akses baca terhadap proyek (termasuk `viewer`) diperbolehkan menulis komentar review agar masukan tetap terdokumentasi di dalam sistem.
2. **Penguncian Proyek di Level Database (`42501`):**
   - Ketika proyek berada pada status `in_review` atau `approved`, trigger `trg_hybrid_projects_guard_collaboration` menolak perubahan langsung ke `config_json`, `project_name`, `proposal_meta_json`, maupun `is_org_template` dengan kode galat `PROJECT_LOCKED_FOR_REVIEW_OR_APPROVAL`.
   - Perubahan status wajib melalui fungsi RPC resmi (`hybrid_submit_for_review`, `hybrid_decide_review`, `hybrid_reopen_project_revision`), bukan `UPDATE` langsung ke kolom `status` (`USE_WORKFLOW_RPC_FOR_STATUS_CHANGE`).
3. **Optimistic Locking (`revision`):**
   - Setiap perubahan konten pada status `draft` atau `changes_requested` menaikkan `revision` secara otomatis dan mencatat `last_edited_by` serta `last_edited_by_email`. Frontend dapat membandingkan `revision` atau `updated_at` sebelum menyimpan untuk mencegah penimpaan diam-diam.
4. **Kompatibilitas Penuh Proyek Personal & Mode Ringkas:**
   - Seluruh kolom tambahan pada `public.hybrid_projects` memiliki nilai default (`status = 'draft'`, `revision = 1`, `is_org_template = false`) sehingga proyek lama dan Mode Ringkas (`topology_mode == "simple"`) tetap berjalan tanpa perubahan payload wajib.
5. **Rumus Tetap di Backend:**
   - Database hanya menyimpan status review, komentar, metadata, dan tautan run simulasi (`approved_run_id`). Tidak ada perhitungan energi, kelistrikan, emisi, atau keuangan di sisi database.

---

## 2. Arsitektur Entitas & Alur Status

### 2.1 Siklus Status Proyek (`hybrid_projects.status`)

```text
  [draft] --(hybrid_submit_for_review)--> [in_review] (terkunci)
     ^                                        |
     |                                        +--(hybrid_decide_review: approved)--> [approved] (terkunci)
     |                                        |
     +--(hybrid_reopen_project_revision)------+
     |
     +--(hybrid_decide_review: changes_requested)--> [changes_requested] (dapat diedit)
```

---

## 3. Spesifikasi Kolom & Tabel Baru

### 3.1 Perluasan `public.hybrid_projects`

| Kolom | Tipe | Default & Constraint | Keterangan |
|---|---|---|---|
| `status` | `text` | `not null default 'draft'`, check (`draft`, `in_review`, `changes_requested`, `approved`) | Status kolaborasi proyek. |
| `revision` | `integer` | `not null default 1`, check (`revision >= 1`) | Nomor revisi naik saat diedit atau dibuka ulang. |
| `last_edited_by` | `uuid` | `references auth.users(id) on delete set null` | Pengubah konten terakhir. |
| `last_edited_by_email` | `text` | nullable | Email pengubah terakhir untuk tampilan UI cepat. |
| `submitted_for_review_by` | `uuid` | `references auth.users(id) on delete set null` | Pengaju review terakhir. |
| `submitted_for_review_at` | `timestamptz` | nullable | Waktu pengajuan review. |
| `approved_by` | `uuid` | `references auth.users(id) on delete set null` | Pemberi ACC (`owner`/`admin`). |
| `approved_at` | `timestamptz` | nullable | Waktu ACC disahkan. |
| `approved_run_id` | `uuid` | `references public.hybrid_simulation_runs(id) on delete set null` | Run simulasi persis yang menjadi dasar ACC. |
| `review_note` | `text` | nullable | Catatan pengajuan atau keputusan review. |
| `is_org_template` | `boolean` | `not null default false` | Penanda template standar organisasi. |

Indeks tambahan: `idx_hybrid_projects_org_status` pada `(organization_id, status, updated_at desc)` untuk `organization_id is not null`.

### 3.2 `public.project_comments`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | `uuid` (PK) | ID unik komentar. |
| `project_id` | `uuid` (FK `hybrid_projects.id` cascade) | Proyek terkait. |
| `parent_id` | `uuid` (FK `project_comments.id` cascade, nullable) | Komentar induk untuk balasan berantai. |
| `step_key` | `text` | Konteks langkah (`general`, `location`, `load`, `system`, `ems`, `economics`, `run`, `results`, `compare`, `export`). |
| `author_id` | `uuid` (FK `auth.users.id` cascade) | Pembuat komentar. |
| `author_email` | `text` | Email pembuat komentar (3 sampai 320 karakter). |
| `body` | `text` | Isi komentar (1 sampai 4000 karakter). |
| `resolved` | `boolean` | Status penyelesaian diskusi (`false` default). |
| `resolved_by` | `uuid` (nullable) | Penutup diskusi. |
| `resolved_at` | `timestamptz` (nullable) | Waktu diskusi ditandai selesai. |
| `created_at`, `updated_at` | `timestamptz` | Diperbarui oleh trigger `trg_project_comments_updated_at`. |

### 3.3 `public.project_activity_logs` (Append-Only Audit Trail)

Hak akses `UPDATE` dan `DELETE` dicabut sepenuhnya dari `public`, `anon`, dan `authenticated`. Hanya `SELECT` dan `INSERT` yang diizinkan untuk `authenticated` sesuai RLS.

- Kolom: `id`, `organization_id` (nullable, cascade), `project_id` (nullable, cascade), `actor_id` (set null), `actor_email`, `action`, `metadata_json`, `created_at`.
- Nilai `action` yang sah: `project_created`, `project_updated`, `simulation_run`, `submitted_for_review`, `approved`, `changes_requested`, `reopened_revision`, `comment_added`, `comment_resolved`, `member_invited`, `member_role_changed`, `member_removed`, `workspace_moved`, `invite_link_created`, `invite_link_revoked`, `org_profile_updated`, `ownership_transferred`, `member_left`.

### 3.4 `public.organization_invite_links`

- Kolom: `id`, `organization_id` (cascade), `token` (unik, 24 sampai 128 karakter), `role` (`admin`, `engineer`, `viewer`), `created_by`, `expires_at` (default `now() + interval '7 days'`), `max_uses` (nullable, minimal 1), `use_count` (default 0), `revoked_at` (nullable), `created_at`.
- Hanya dapat dikelola oleh `owner` atau `admin` organisasi melalui `org_is_admin_or_owner(organization_id)`.

### 3.5 `public.project_share_links`

- Kolom: `id`, `project_id` (cascade), `token` (unik, 24 sampai 128 karakter), `label`, `edition` (`client`), `created_by`, `expires_at` (nullable), `revoked_at` (nullable), `created_at`.
- Hanya dapat dikelola oleh admin proyek (`hybrid_can_admin_project(project_id)`).

### 3.6 `public.organization_profiles`

- Kolom: `organization_id` (PK, FK `organizations.id` cascade), `legal_name` (maks 160), `address` (maks 500), `logo_storage_path`, `default_prepared_by` (maks 120), `default_footer_note` (maks 500), `default_currency_code` (`IDR`, `USD`, `JPY`), `updated_at`.

### 3.7 `public.user_notifications`

- Kolom: `id`, `user_id` (cascade), `organization_id` (nullable, cascade), `project_id` (nullable, cascade), `kind` (`invite_received`, `review_requested`, `project_approved`, `changes_requested`, `comment_added`), `title` (1 sampai 200), `body` (maks 1000), `read_at`, `created_at`.

---

## 4. Fungsi RPC (`SECURITY DEFINER`) & Kode Galat Stabil

Seluruh RPC memakai `set search_path = public` dan `revoke all ... from public, anon`.

| Fungsi RPC | Akses | Parameter & Return | Kode Galat Utama |
|---|---|---|---|
| `public.hybrid_submit_for_review` | `authenticated` (`hybrid_can_write_project`) | `(p_project_id uuid, p_note text default null) -> hybrid_projects` | `INVALID_PROJECT_STATUS_TRANSITION` |
| `public.hybrid_decide_review` | `authenticated` (`org_is_admin_or_owner` / pemilik personal) | `(p_project_id uuid, p_decision text, p_note text default null, p_approved_run_id uuid default null) -> hybrid_projects` | `INVALID_REVIEW_DECISION`, `INVALID_PROJECT_STATUS_TRANSITION`, `APPROVED_RUN_NOT_FOUND_FOR_PROJECT` |
| `public.hybrid_reopen_project_revision` | `authenticated` (`hybrid_can_write_project`) | `(p_project_id uuid, p_note text default null) -> hybrid_projects` | `INVALID_PROJECT_STATUS_TRANSITION` |
| `public.org_accept_invite_link` | `authenticated` | `(p_token text) -> uuid` (`organization_id`) | `INVALID_OR_EXPIRED_TOKEN` |
| `public.hybrid_get_shared_project_snapshot` | `anon`, `authenticated` | `(p_token text) -> jsonb` (ringkasan aman edisi klien) | `INVALID_OR_EXPIRED_TOKEN` |
| `public.org_leave_organization` | `authenticated` | `(p_org_id uuid) -> void` | `LAST_OWNER_CANNOT_LEAVE` |
| `public.org_transfer_ownership` | `authenticated` (`org_is_owner`) | `(p_org_id uuid, p_target_user_id uuid) -> void` | `INVALID_TARGET_OWNER` |

### Kode Galat Trigger `trg_hybrid_projects_guard_collaboration`
- `PROJECT_LOCKED_FOR_REVIEW_OR_APPROVAL` (`42501`): upaya mengubah konten proyek saat `status` adalah `in_review` atau `approved`.
- `USE_WORKFLOW_RPC_FOR_STATUS_CHANGE` (`42501`): upaya mengubah `hybrid_projects.status` secara langsung tanpa RPC workflow.

---

## 5. Matriks Akses RLS

| Tabel | `org_owner` / `org_admin` | `org_engineer` | `org_viewer` | `non_member` / `anon` |
|---|---|---|---|---|
| `project_comments` | Select, Insert, Update, Delete | Select, Insert, Update (termasuk resolve), Delete milik sendiri | Select, Insert, Update/Delete milik sendiri | Denied |
| `project_activity_logs` | Select, Insert (actor sendiri) | Select, Insert (actor sendiri) | Select, Insert (actor sendiri) | Denied |
| `organization_invite_links` | Full CRUD | Denied | Denied | Denied (hanya via RPC `org_accept_invite_link` bagi `authenticated`) |
| `project_share_links` | Full CRUD | Denied | Denied | Denied (hanya snapshot aman via RPC `hybrid_get_shared_project_snapshot`) |
| `organization_profiles` | Full CRUD | Select | Select | Denied |
| `user_notifications` | Select/Update/Delete milik sendiri; Insert untuk anggota | Select/Update/Delete milik sendiri; Insert untuk anggota | Select/Update/Delete milik sendiri; Insert untuk anggota | Denied |
