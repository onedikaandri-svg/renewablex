# Kontrak Tahap 11: Skema Database & RLS Workspace Organisasi

**Status dokumen:** Kontrak Layer DB / RLS (Brief 3A).  
**Migrasi terkait:** `supabase/migrations/0005_organizations.sql`  
**Dependensi migrasi:** `0001_initial_schema.sql`, `0002_align_with_api_v0_2.sql`, `0003_hybrid_persistence.sql`  
**Cakupan:** Kepemilikan proyek tingkat perusahaan/organisasi (`public.organizations`, `public.organization_members`), kolom opsional `organization_id` pada `public.hybrid_projects`, pembaruan fungsi pembantu RLS `SECURITY DEFINER`, serta matriks akses dan kompatibilitas penuh proyek personal (`organization_id is null`).

---

## 1. Keputusan Produk dan Prinsip Kompatibilitas

1. **Kepemilikan Organisasi (Company / Team Workspace):**
   - Proyek hybrid dapat dimiliki oleh organisasi (`public.hybrid_projects.organization_id` merujuk ke `public.organizations(id) on delete set null`) agar proyek, riwayat simulasi, dan artefak analisis tetap aman milik organisasi meski anggota tim berganti atau keluar.
   - Penghapusan akun pengguna pembuat (`organizations.created_by`) menggunakan `on delete set null` sehingga entitas organisasi tidak ikut terhapus.
2. **Kompatibilitas Penuh Proyek Personal (Model 1 dari `0003`):**
   - Jika `hybrid_projects.organization_id is null`, seluruh aturan akses tetap mengikuti Model 1 (`owner_id = auth.uid()` dan berbagi proyek per-proyek melalui `hybrid_project_members` dengan peran `editor` / `viewer`).
   - Tidak ada perubahan perilaku pada proyek personal eksisting maupun tabel screening PV cepat (`0001` & `0002`).
3. **Pencegahan Rekursi RLS (`42P17`):**
   - Seluruh pemeriksaan keanggotaan dan peran organisasi maupun proyek dilakukan melalui fungsi `SECURITY DEFINER` dengan `set search_path = public` agar tidak memicu rekursi silang antar kebijakan RLS (`organizations` <-> `organization_members` <-> `hybrid_projects` <-> `hybrid_project_members`).
4. **Rumus Tetap di Backend:**
   - Database hanya menyimpan struktur organisasi, keanggotaan, konfigurasi, dan hasil. Tidak ada perhitungan energi, kelistrikan, emisi, atau keuangan di sisi database.

---

## 2. Arsitektur Entitas & Relasi

```text
auth.users (Supabase Auth)
  |-- (0..N, created_by, set null) --> public.organizations
  |                                      |-- (1:N, organization_id, cascade) --> public.organization_members
  |                                      '-- (1:N, organization_id, set null) -> public.hybrid_projects
  |-- (0..N, user_id nullable) --------> public.organization_members
  '-- (1:N, owner_id) -----------------> public.hybrid_projects (proyek personal jika organization_id is null)
```

---

## 3. Spesifikasi Tabel & Kolom Baru

### 3.1 `public.organizations`

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID unik organisasi. |
| `name` | `text` | `not null check (char_length(trim(name)) between 1 and 120)` | Nama perusahaan atau tim. |
| `slug` | `text` | `not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 2 and 80)` | Pengenal URL-safe organisasi (unik case-insensitive via `idx_organizations_slug_uniq`). |
| `created_by` | `uuid` | `references auth.users(id) on delete set null` | Pembuat awal organisasi. |
| `created_at` | `timestamptz` | `not null default now()` | Waktu pembuatan. |
| `updated_at` | `timestamptz` | `not null default now()` | Diperbarui otomatis oleh trigger `trg_organizations_updated_at`. |

### 3.2 `public.organization_members`

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID unik keanggotaan organisasi. |
| `organization_id` | `uuid` | `not null references public.organizations(id) on delete cascade` | Organisasi induk. |
| `user_id` | `uuid` | `references auth.users(id) on delete cascade` (nullable) | ID pengguna terdaftar; `null` untuk undangan email tertunda. |
| `invited_email` | `text` | `not null check (char_length(trim(invited_email)) between 3 and 320 and position('@' in invited_email) > 1)` | Email anggota atau undangan (unik per organisasi secara case-insensitive). |
| `role` | `text` | `not null check (role in ('owner', 'admin', 'engineer', 'viewer'))` | Peran tingkat organisasi. |
| `created_at` | `timestamptz` | `not null default now()` | Waktu keanggotaan dibuat. |

**Indeks:**
- `idx_organization_members_org_user_uniq`: unik `(organization_id, user_id)` untuk `user_id is not null`.
- `idx_organization_members_org_email_uniq`: unik `(organization_id, lower(trim(invited_email)))`.
- `idx_organization_members_user`: `(user_id, organization_id)` untuk `user_id is not null`.
- `idx_organization_members_email_pending`: `(lower(trim(invited_email)))` untuk `user_id is null` (klaim undangan tertunda via `public.org_claim_pending_invites()`).

### 3.3 Perubahan pada `public.hybrid_projects`

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `organization_id` | `uuid` | `references public.organizations(id) on delete set null` (nullable) | `null` menandakan proyek personal (Model 1). Jika terisi, proyek dimiliki bersama oleh organisasi terkait. |

Indeks tambahan: `idx_hybrid_projects_org_updated` pada `(organization_id, updated_at desc)` untuk `organization_id is not null`.

---

## 4. Fungsi Pembantu RLS (`SECURITY DEFINER`)

Seluruh fungsi diberi `revoke all ... from public, anon` dan `grant execute ... to authenticated`:

1. `public.org_is_creator(p_org_id uuid)`: benar jika pemanggil adalah `organizations.created_by`.
2. `public.org_is_member(p_org_id uuid)`: benar jika pemanggil memiliki baris pada `organization_members` (`owner`, `admin`, `engineer`, `viewer`).
3. `public.org_is_owner(p_org_id uuid)`: benar jika peran pemanggil pada organisasi adalah `owner`.
4. `public.org_is_admin_or_owner(p_org_id uuid)`: benar jika peran pemanggil adalah `owner` atau `admin`.
5. `public.org_can_write_project(p_org_id uuid)`: benar jika peran pemanggil adalah `owner`, `admin`, atau `engineer`.
6. `public.hybrid_can_read_project(p_project_id uuid)` (diperbarui): mengizinkan pemilik proyek, anggota proyek (`hybrid_project_members`), atau anggota organisasi (`org_is_member`) jika `organization_id is not null`.
7. `public.hybrid_can_write_project(p_project_id uuid)` (diperbarui): mengizinkan pemilik proyek, `editor` proyek, atau anggota organisasi dengan peran tulis (`owner`, `admin`, `engineer`) jika `organization_id is not null`.
8. `public.hybrid_can_manage_project_members(p_project_id uuid)` & `public.hybrid_can_admin_project(p_project_id uuid)`: mengizinkan pemilik proyek personal (`organization_id is null`), atau `owner`/`admin` organisasi untuk proyek organisasi.
9. `public.hybrid_project_org_id(p_project_id uuid)`: mengembalikan `organization_id` proyek tanpa memicu rekursi RLS.
10. `public.org_claim_pending_invites()`: mengklaim baris undangan `organization_members` dengan `user_id is null` yang cocok dengan email JWT terverifikasi.

---

## 5. Matriks Akses RLS (Proyek Organisasi vs Personal)

| Aktor | `organizations` | `organization_members` | `hybrid_projects` (org) | `hybrid_project_members` (org) | `hybrid_simulation_runs`, `hybrid_analysis_artifacts`, Storage |
|---|---|---|---|---|---|
| `org_owner` | Full CRUD | Full CRUD (termasuk peran `owner`) | Full CRUD | Full CRUD | Full CRUD |
| `org_admin` | Select, Update | Select; Insert/Update/Delete untuk peran non-`owner` | Full CRUD | Full CRUD | Full CRUD |
| `org_engineer` | Select | Select | Select, Insert, Update (tidak bisa ubah `owner_id` atau `organization_id`, tidak bisa Delete) | Select baris milik sendiri saja | Full CRUD |
| `org_viewer` | Select | Select | Select | Select baris milik sendiri saja | Select |
| `non_member` | Denied | Denied | Denied | Denied | Denied |
| `anon` | Denied | Denied | Denied | Denied | Denied |

Untuk proyek personal (`organization_id is null`), seluruh aktor tetap tunduk pada matriks Model 1 (`0003`): hanya `owner_id`, `editor`, dan `viewer` proyek yang memiliki akses sesuai perannya.
