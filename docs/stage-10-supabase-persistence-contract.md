# Kontrak Tahap 10: Skema Database & RLS Persistensi Hybrid Supabase

**Status dokumen:** Kontrak Layer DB / RLS (Brief 1 dari rangkaian Tahap 10).  
**Migrasi terkait:** `supabase/migrations/0003_hybrid_persistence.sql`, `supabase/migrations/0004_project_invite_claim.sql`  
**Cakupan:** Skema PostgreSQL (Supabase), bucket Storage `hybrid-artifacts`, kebijakan Row Level Security (RLS) Model 1 (Personal Workspace + Share Editor/Viewer), alur migrasi data lokal (`localStorage`) ke cloud, serta panduan setup Supabase untuk pemilik proyek.

---

## 1. Keputusan Produk dan Prinsip Kompatibilitas

1. **Model Akses (Model 1: Personal Workspace + Share Editor/Viewer):**
   - Setiap pengguna login (`auth.users`) memiliki ruang kerja pribadi dengan `owner_id = auth.uid()`.
   - Pemilik proyek dapat membagikan proyek tertentu ke pengguna lain melalui tabel `hybrid_project_members` dengan peran `editor` (baca dan ubah proyek, hasil simulasi, serta artefak) atau `viewer` (hanya baca).
   - Pengguna anonim (`anon`) dan pengguna login non-anggota tidak memiliki akses baca maupun tulis.
2. **Kompatibilitas Penuh dengan Screening PV Lama (`0001` & `0002`):**
   - Tabel screening PV cepat (`profiles`, `projects`, `technical_inputs`, `financial_inputs`, `scenarios`, `calculation_runs`, `annual_results`, `ai_analyses`, `reports`) dipertahankan utuh tanpa diubah atau dihapus.
   - Seluruh entitas baru menggunakan awalan `hybrid_` agar tidak bentrok dengan tabel screening PV yang sudah ada.
3. **Migrasi Bersih, Idempoten, dan Lintas Lingkungan:**
   - `0003_hybrid_persistence.sql` aman dijalankan ulang (`create table if not exists`, `create index if not exists`, `create or replace function`, `drop trigger if exists`, `drop policy if exists`, dan blok Storage bersyarat).
   - Menggunakan `gen_random_uuid()` bawaan PostgreSQL 13+ tanpa bergantung pada ekstensi tambahan, serta menjaga pembuatan role `authenticated` dan `anon` agar dapat diuji langsung di PostgreSQL lokal standar.
4. **Mode Fallback Lokal (`localStorage`):**
   - Implementasi frontend pada Brief 3 wajib tetap mendukung mode offline / `localStorage` secara otomatis ketika variabel lingkungan Supabase belum dikonfigurasi. Kontrak ini tidak mengubah `apps/web/` maupun `services/calculation-engine/`.
5. **Rumus Tetap di Backend:**
   - Database hanya menyimpan konfigurasi, ringkasan hasil, artefak analisis, dan referensi berkas Storage. Tidak ada rumus energi, kelistrikan, emisi, atau keuangan di sisi database maupun frontend.

---

## 2. Arsitektur Entitas & Relasi

```text
auth.users (Supabase Auth)
  |-- (1:N, owner_id) ---------> public.hybrid_projects
  |                                |-- (1:N, project_id) --> public.hybrid_project_members
  |                                |-- (1:N, project_id) --> public.hybrid_simulation_runs
  |                                |-- (1:N, project_id) --> public.hybrid_analysis_artifacts
  |                                '-- (prefix {project_id}/...) --> storage.objects (bucket: hybrid-artifacts)
  |-- (0..N, user_id nullable)-> public.hybrid_project_members
  '-- (1:N, owner_id) ---------> public.hybrid_simulation_runs
```

Aturan hapus berantai (*cascade*):
- Menghapus proyek pada `public.hybrid_projects` otomatis menghapus baris terkait pada `hybrid_project_members`, `hybrid_simulation_runs`, dan `hybrid_analysis_artifacts`.
- Pembersihan berkas fisik di bucket `hybrid-artifacts` dengan prefix `{project_id}/` dilakukan oleh layer aplikasi/backend ketika proyek dihapus agar tidak menyisakan objek yatim (*orphan objects*) di Storage.

---

## 3. Spesifikasi Tabel (`public.hybrid_*`)

### 3.1 `public.hybrid_projects`
Menyimpan identitas proyek hybrid, konfigurasi lengkap `HybridProjectConfig`, dan metadata proposal laporan PDF `ReportProposalMeta`.

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID proyek unik (UUID v4). |
| `owner_id` | `uuid` | `not null references auth.users(id) on delete cascade` | Pemilik utama proyek. Tidak dapat diubah oleh `authenticated` maupun `anon` saat `UPDATE`. |
| `project_name` | `text` | `not null check (char_length(trim(project_name)) between 1 and 160)` | Nama proyek untuk daftar workspace. |
| `schema_version` | `text` | `not null default '0.8' check (schema_version ~ '^[0-9]+\.[0-9]+(\.[0-9]+)?$')` | Mengikuti `HybridProjectConfig.schemaVersion` (mis. `"0.8"`). |
| `config_json` | `jsonb` | `not null default '{}'::jsonb check (jsonb_typeof(config_json) = 'object')` | Snapshot konfigurasi proyek (`project`, `simulation`, `load_profile`, `components`, `finance`, `topology`). |
| `proposal_meta_json` | `jsonb` | `not null default '{}'::jsonb check (jsonb_typeof(proposal_meta_json) = 'object')` | Metadata proposal laporan (`ReportProposalMeta`: `preparedBy`, `preparedFor`, `documentNumber`, `projectScheme`, `keyConditions`). |
| `created_at` | `timestamptz` | `not null default now()` | Waktu pembuatan baris. |
| `updated_at` | `timestamptz` | `not null default now()` | Diperbarui otomatis oleh trigger `trg_hybrid_projects_updated_at`. |

**Catatan penyimpangan ukuran muatan (`config_json`):**
- Data cuaca atau beban 8.760 jam berukuran besar (berkas custom JSON cuaca atau CSV beban mentah) disarankan dipindahkan ke `hybrid_analysis_artifacts` + Storage `hybrid-artifacts` pada Brief 3 agar baris `hybrid_projects` tetap ringan saat memuat daftar proyek.
- `weatherPreview` dan `loadPreview` bersifat turunan UI/cache sehingga boleh dikosongkan pada `config_json` cloud.

### 3.2 `public.hybrid_project_members`
Menyimpan daftar anggota yang diberi akses berbagi proyek pada Model 1.

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID unik keanggotaan. |
| `project_id` | `uuid` | `not null references public.hybrid_projects(id) on delete cascade` | Proyek yang dibagikan. |
| `user_id` | `uuid` | `references auth.users(id) on delete cascade` (nullable) | ID pengguna yang sudah terdaftar; boleh `null` saat undangan masih menunggu pendaftaran email. |
| `role` | `text` | `not null check (role in ('editor', 'viewer'))` | Peran akses pada proyek: `editor` atau `viewer`. |
| `invited_email` | `text` | `not null check (char_length(trim(invited_email)) between 3 and 320 and position('@' in invited_email) > 1)` | Email penerima undangan (unik per proyek secara case-insensitive lewat indeks ekspresi). |
| `created_at` | `timestamptz` | `not null default now()` | Waktu undangan dibuat. |

**Indeks unik & pencarian:**
- `idx_hybrid_project_members_project_user_uniq`: unik `(project_id, user_id)` untuk `user_id is not null`.
- `idx_hybrid_project_members_project_email_uniq`: unik `(project_id, lower(trim(invited_email)))`.
- `idx_hybrid_project_members_user`: `(user_id, project_id)` untuk daftar proyek yang dibagikan ke pengguna.
- `idx_hybrid_project_members_email_pending`: `(lower(trim(invited_email)))` dengan filter `user_id is null` untuk proses klaim undangan saat user baru mendaftar.

### 3.3 `public.hybrid_simulation_runs`
Menyimpan riwayat eksekusi simulasi (`HybridSimulateResponse` tanpa array deret waktu 8.760 jam yang dipindahkan ke Storage).

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID run simulasi. |
| `project_id` | `uuid` | `not null references public.hybrid_projects(id) on delete cascade` | Proyek sumber simulasi. |
| `owner_id` | `uuid` | `not null references auth.users(id) on delete cascade` | Pencatat/eksekutor run (`auth.uid()` saat dijalankan atau `owner_id` proyek saat migrasi). |
| `config_hash` | `text` | `not null check (char_length(trim(config_hash)) between 1 and 128)` | Hash konfigurasi dari engine (`HybridSimulateResponse.config_hash`) atau fingerprint klien. |
| `engine_version` | `text` | `not null check (char_length(trim(engine_version)) between 1 and 64)` | Versi engine kalkulasi (mis. `"0.8.0"`). |
| `contract_version` | `text` | `not null check (char_length(trim(contract_version)) between 1 and 32)` | Versi kontrak API hybrid (mis. `"0.8"`). |
| `summary_json` | `jsonb` | `not null default '{}'::jsonb check (jsonb_typeof(summary_json) = 'object')` | Seluruh objek ringkasan `HybridSimulateResponse` (tanpa `hourly_year_1`), termasuk `summary`, `monthly`, `finance`, `project_finance`, `ems_summary`, `energy_audit`, `electrical_network`, dan `warnings`. |
| `hourly_storage_path` | `text` | `check (hourly_storage_path is null or (position('..' in hourly_storage_path) = 0 and hourly_storage_path like project_id::text || '/%'))` | Jalur objek pada bucket `hybrid-artifacts` untuk deret waktu 8.760 jam (`hourly_year_1`). |
| `created_at` | `timestamptz` | `not null default now()` | Waktu simulasi disimpan. |

### 3.4 `public.hybrid_analysis_artifacts`
Menyimpan hasil sapuan (*sweep*), analisis sensitivitas (*tornado*), berkas cuaca custom, dan CSV beban per proyek.

| Kolom | Tipe | Constraint & Default | Keterangan |
|---|---|---|---|
| `id` | `uuid` | `primary key default gen_random_uuid()` | ID artefak analisis. |
| `project_id` | `uuid` | `not null references public.hybrid_projects(id) on delete cascade` | Proyek induk artefak. |
| `artifact_type` | `text` | `not null check (artifact_type in ('sweep', 'sensitivity', 'weather_custom', 'load_csv'))` | Jenis artefak yang disimpan. |
| `payload_json` | `jsonb` | `check (payload_json is null or jsonb_typeof(payload_json) in ('object', 'array'))` | Muatan JSON inline (mis. `HybridSweepResult` atau `HybridSensitivityResponse` ukuran wajar). |
| `storage_path` | `text` | `check (storage_path is null or (position('..' in storage_path) = 0 and storage_path like project_id::text || '/%'))` | Jalur objek pada bucket `hybrid-artifacts` untuk berkas besar (mis. `weather_custom`, `load_csv`, atau sweep ribuan kombinasi). |
| `created_at` | `timestamptz` | `not null default now()` | Waktu pembuatan. |
| `updated_at` | `timestamptz` | `not null default now()` | Diperbarui otomatis oleh trigger `trg_hybrid_analysis_artifacts_updated_at`. |

**Constraint tabel tambahan:**
- `hybrid_analysis_artifacts_content_present_check`: mewajibkan minimal salah satu dari `payload_json` atau `storage_path` bernilai tidak null.

### 3.5 Trigger Basis Data
1. `public.hybrid_set_updated_at()`: memperbarui `updated_at = now()` sebelum setiap operasi `UPDATE` pada `hybrid_projects` dan `hybrid_analysis_artifacts`.
2. `public.hybrid_prevent_owner_change()`: menolak perubahan kolom `owner_id` pada `hybrid_projects` jika dilakukan oleh role `authenticated` atau `anon` (SQLSTATE `42501`), sehingga `editor` tidak dapat mengambil alih kepemilikan proyek.

---

## 4. Spesifikasi Bucket Storage (`hybrid-artifacts`)

Deret waktu 8.760 jam dan berkas masukan besar tidak disimpan langsung di tabel relasional, melainkan pada Supabase Storage bucket privat bernama `hybrid-artifacts`.

- **Visibilitas:** `public = false` (privat, akses hanya melalui token pengguna terautentikasi atau *signed URL* dengan otorisasi RLS).
- **Batas ukuran per objek:** `52428800` byte (50 MiB).
- **MIME type yang diizinkan:** `application/json`, `application/gzip`, `application/octet-stream`, `text/csv`, `text/plain`.
- **Konvensi penamaan jalur (*object key*):**
  - Deret waktu simulasi 8.760 jam: `{project_id}/runs/{run_id}/hourly_year_1.json` (atau `.json.gz` jika dikompresi).
  - Cuaca kustom: `{project_id}/artifacts/weather_custom/{artifact_id}.json`.
  - Beban CSV: `{project_id}/artifacts/load_csv/{artifact_id}.csv`.
  - Hasil sapuan / sensitivitas besar: `{project_id}/artifacts/{artifact_type}/{artifact_id}.json`.
- **Validasi jalur anti *path-traversal*:**
  - Fungsi `public.hybrid_storage_project_id(object_name text)` menolak jalur bernilai `null`, mengandung `..`, tidak mengandung `/`, tidak memiliki segmen kedua, atau tidak diawali UUID v4/hex yang valid pada segmen pertama.
  - Constraint `CHECK` pada `hourly_storage_path` dan `storage_path` juga mewajibkan prefix `{project_id}/` dan menolak `..`.

---

## 5. Kebijakan RLS & Pencegahan Rekursi

### 5.1 Fungsi Pembantu `SECURITY DEFINER`
Karena kebijakan `hybrid_projects` membaca `hybrid_project_members` dan kebijakan `hybrid_project_members` perlu memeriksa kepemilikan pada `hybrid_projects`, pengecekan silang secara langsung antar kebijakan akan memicu galat PostgreSQL `42P17` (*infinite recursion detected in policy*). Untuk mencegah rekursi tersebut sekaligus menjaga konsistensi aturan akses, `0003_hybrid_persistence.sql` mendefinisikan fungsi `SECURITY DEFINER` dengan `set search_path = public`:

- `public.hybrid_is_project_owner(p_project_id uuid)`
- `public.hybrid_matches_project_owner(p_project_id uuid, p_owner_id uuid)`
- `public.hybrid_is_project_member(p_project_id uuid)`
- `public.hybrid_is_project_editor(p_project_id uuid)`
- `public.hybrid_can_read_project(p_project_id uuid)`
- `public.hybrid_can_write_project(p_project_id uuid)`
- `public.hybrid_storage_project_id(object_name text)` (`IMMUTABLE`)

Seluruh fungsi di atas dicabut hak eksekusinya dari `public` dan `anon`, lalu diberikan `EXECUTE` hanya kepada role `authenticated`.

### 5.1a Fungsi RPC Klaim Undangan (`0004_project_invite_claim.sql`)
Untuk menghubungkan undangan proyek yang dikirim sebelum pengguna mendaftar (`hybrid_project_members.user_id is null`), `0004_project_invite_claim.sql` menyediakan fungsi RPC:

- **`public.hybrid_claim_pending_invites()` -> `integer`**
  - Bertipe `SECURITY DEFINER` dengan `set search_path = public`.
  - Hak `EXECUTE` dicabut dari `public` dan `anon`, lalu diberikan hanya kepada role `authenticated`.
  - Mengambil `auth.uid()` dan email terverifikasi dari `auth.jwt() ->> 'email'`. Jika salah satunya kosong/null, mengembalikan `0`.
  - Memperbarui baris `public.hybrid_project_members` dengan `user_id is null` dan `lower(trim(invited_email)) = lower(trim(email))` menjadi `user_id = auth.uid()` (melewati proyek jika `user_id` tersebut sudah terdaftar sebagai anggota).
  - Mengembalikan jumlah baris undangan yang berhasil diklaim (`integer`). Setelah klaim berhasil, pengguna langsung lolos kebijakan RLS `SELECT`/`UPDATE` sesuai perannya (`viewer` atau `editor`).

### 5.2 Matriks Akses Model 1

| Sumber Daya | Owner (`owner_id = auth.uid()`) | Editor (`role = 'editor'`) | Viewer (`role = 'viewer'`) | Non-Member (Login) | Anonim (`anon`) |
|---|---|---|---|---|---|
| `hybrid_projects` | SELECT, INSERT, UPDATE, DELETE | SELECT, UPDATE (tanpa ubah `owner_id`) | SELECT | Ditolak (0 baris / 42501) | Ditolak total (revoke + RLS) |
| `hybrid_project_members` | SELECT, INSERT, UPDATE, DELETE | SELECT baris diri sendiri saja | SELECT baris diri sendiri saja | Ditolak | Ditolak total |
| `hybrid_simulation_runs` | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, UPDATE, DELETE | SELECT | Ditolak | Ditolak total |
| `hybrid_analysis_artifacts` | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, UPDATE, DELETE | SELECT | Ditolak | Ditolak total |
| Bucket `hybrid-artifacts` (`{project_id}/...`) | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, UPDATE, DELETE | SELECT | Ditolak | Ditolak total |

Aturan penting tambahan pada `hybrid_simulation_runs`:
- Ketika `editor` atau `owner` menyisipkan atau memperbarui baris run, `owner_id` run harus bernilai `auth.uid()` (eksekutor saat itu) atau sama dengan `owner_id` proyek pemilik. Pengisian `owner_id` ke pengguna ketiga di luar pemilik proyek ditolak oleh `WITH CHECK`.

---

## 6. Alur Migrasi Data Lokal (`localStorage`) ke Cloud (Acuan Brief 3)

### 6.1 Pemetaan Kunci `localStorage` Eksisting ke Supabase

| Sumber Lokal (`apps/web/lib/hybrid-storage.ts` & `report-narrative.ts`) | Target Cloud Supabase | Catatan Transformasi |
|---|---|---|
| `renewablex.hybrid.projects.v1` (array `HybridProjectConfig`) | `public.hybrid_projects` | `id` dinormalisasi ke UUID v4 bila masih berformat `proj-...`; `project.project_name` -> `project_name`; `schemaVersion` -> `schema_version`; payload proyek -> `config_json` (tanpa `weatherPreview` / `loadPreview`). |
| `renewablex.reportMeta.{projectId}` (`ReportProposalMeta`) | `public.hybrid_projects.proposal_meta_json` | Digabung ke baris `hybrid_projects` yang sesuai. |
| `simulation.weather_data` (array 8.760 jam bila `weather_source = 'custom_json'`) | `public.hybrid_analysis_artifacts` (`artifact_type = 'weather_custom'`) + bucket `hybrid-artifacts` | Disimpan sebagai `{project_id}/artifacts/weather_custom/{artifact_id}.json`; di `config_json` cukup simpan referensi atau ringkasan metadata agar dokumen DB tetap kecil. |
| `load_profile.csv_text` (CSV beban 8.760 jam bila `mode = 'csv'`) | `public.hybrid_analysis_artifacts` (`artifact_type = 'load_csv'`) + bucket `hybrid-artifacts` | Disimpan sebagai `{project_id}/artifacts/load_csv/{artifact_id}.csv`. |
| `renewablex.hybrid.result.v1.{projectId}` & `renewablex.hybrid.result_meta.v1.{projectId}` (`HybridSimulateResponse`) | `public.hybrid_simulation_runs` + bucket `hybrid-artifacts` | Pisahkan `hourly_year_1` ke `{project_id}/runs/{run_id}/hourly_year_1.json` dan catat di `hourly_storage_path`; sisa objek `HybridSimulateResponse` masuk ke `summary_json`. |
| `renewablex.hybrid.sweep.v1.{projectId}` (`HybridSweepResult`) | `public.hybrid_analysis_artifacts` (`artifact_type = 'sweep'`) | Masuk ke `payload_json` atau `storage_path` bila ukuran melebihi ambang JSON inline (mis. > 1 MB). |
| `renewablex.hybrid.sensitivity.v1.{projectId}` (`HybridSensitivityResponse`) | `public.hybrid_analysis_artifacts` (`artifact_type = 'sensitivity'`) | Masuk ke `payload_json` (atau `storage_path` bila sangat besar). |

### 6.2 Alur Kerja Migrasi & Mode Fallback Lokal (Brief 3)
1. **Deteksi Mode Otomatis:**
   - Jika `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` tidak diatur, aplikasi berjalan penuh di mode `localStorage` tanpa error atau permintaan jaringan ke Supabase.
   - Jika variabel env Supabase tersedia namun pengguna belum login, aplikasi menampilkan opsi masuk/daftar serta tetap menjaga proyek lokal yang ada sampai pengguna login.
2. **Deteksi Data Lokal & Prompt Migrasi Idempoten:**
   - Setelah pengguna berhasil login pertama kali dan ditemukan data pada `renewablex.hybrid.projects.v1`, UI menawarkan aksi eksplisit ("Impor Proyek Lokal ke Akun Cloud").
   - Untuk setiap proyek lokal:
     a. Buat pemetaan `localProjectId -> cloudUuid` (gunakan `id` langsung bila sudah UUID v4 valid, atau buat UUID v4 baru jika berformat legacy `proj-...`). Simpan peta idempotensi tersebut di `localStorage` (`renewablex.hybrid.cloud_id_map.v1`) agar eksekusi ulang tidak menduplikasi proyek.
     b. Upsert baris ke `public.hybrid_projects` dengan `owner_id = auth.uid()`.
     c. Unggah objek besar (`hourly_year_1`, `weather_custom`, `load_csv`) ke bucket `hybrid-artifacts` dengan prefix `{cloudUuid}/...`, lalu sisipkan baris metadata ke `hybrid_simulation_runs` dan `hybrid_analysis_artifacts`.
3. **Retensi & Keamanan Data Lokal:**
   - Jangan menghapus data `localStorage` sebelum seluruh unggahan Storage dan penulisan tabel proyek + run terkonfirmasi sukses.
   - Simpan penanda sinkronisasi per proyek (`syncedAt`, `cloudProjectId`) agar mode offline sementara atau reload halaman tidak memicu impor ganda.

---

## 7. Panduan Setup Supabase Singkat untuk Pemilik Proyek

1. **Buat Project Supabase Baru:**
   - Masuk ke dashboard Supabase (`https://supabase.com/dashboard`) lalu pilih **New Project**.
   - Pilih region terdekat dengan pengguna Indonesia, disarankan **Singapore (`ap-southeast-1`)**.
   - Simpan password database dengan aman (jangan dimasukkan ke repositori Git).
2. **Jalankan Keempat File Migrasi Secara Berurutan:**
   - Buka menu **SQL Editor** di dashboard Supabase (atau gunakan Supabase CLI `supabase db push` setelah project terhubung).
   - Jalankan file migrasi berurutan:
     1) `supabase/migrations/0001_initial_schema.sql`
     2) `supabase/migrations/0002_align_with_api_v0_2.sql`
     3) `supabase/migrations/0003_hybrid_persistence.sql`
     4) `supabase/migrations/0004_project_invite_claim.sql`
3. **Verifikasi Tabel, Bucket, dan RLS:**
   - Buka **Table Editor** / **Database -> Tables**: pastikan tabel `hybrid_projects`, `hybrid_project_members`, `hybrid_simulation_runs`, dan `hybrid_analysis_artifacts` muncul dengan status **RLS Enabled**, serta seluruh tabel screening PV dari `0001`/`0002` tetap ada.
   - Buka **Storage -> Buckets**: pastikan bucket `hybrid-artifacts` berstatus **Private** (`Public = false`).
4. **Aktifkan Autentikasi:**
   - Buka **Authentication -> Providers**: pastikan provider **Email** aktif sesuai kebutuhan login workspace (Model 1).
5. **Konfigurasi Environment Frontend (untuk Brief 3 / Vercel):**
   - Ambil **Project URL** dan **anon / publishable key** dari **Project Settings -> API**.
   - Tambahkan hanya `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` ke environment Vercel dan `.env.local`.
   - **Peringatan keamanan:** Jangan pernah menaruh `service_role` key pada kode frontend atau variabel `NEXT_PUBLIC_*`.

---

## 8. Verifikasi SQL dan Isolasi RLS

Hasil eksekusi aktual skrip verifikasi `0003_hybrid_persistence.sql` pada PostgreSQL (`@electric-sql/pglite`) dengan skema stand-in `auth` dan `storage`:

- **Total pemeriksaan lulus:** 19 dari 19 kelompok uji (0 gagal).
- **Lingkungan PostgreSQL lokal polos (tanpa role `authenticated`/`anon` awal dan tanpa skema `storage`):** migrasi `0003_hybrid_persistence.sql` berhasil dijalankan dan idempoten saat dijalankan ulang kedua kali.
- **Lingkungan stand-in Supabase (`0001` + `0002` + `0003` + `storage`):** seluruh tabel screening PV lama tetap utuh, bucket `hybrid-artifacts` berstatus privat (`public = false`, batas 50 MiB), migrasi `0003` idempoten saat dijalankan ulang, dan trigger `updated_at` memperbarui stempel waktu pada `hybrid_projects` serta `hybrid_analysis_artifacts`.
- **Matriks isolasi RLS (5 aktor):**
  - `Owner`: akses penuh pada proyek milik sendiri; gagal memalsukan `owner_id` milik owner lain; terisolasi dari proyek dan objek Storage milik owner lain.
  - `Editor`: dapat membaca dan memperbarui `hybrid_projects` proyek terkait, namun gagal mengubah `owner_id` (`42501`) maupun menghapus proyek; hanya melihat baris keanggotaannya sendiri dan gagal menambah/mengubah/menghapus anggota; memiliki CRUD penuh pada `hybrid_simulation_runs`, `hybrid_analysis_artifacts`, dan objek Storage di bawah prefix proyeknya saja (jalur proyek lain dan *path traversal* `..` ditolak).
  - `Viewer`: dapat membaca proyek, baris keanggotaannya sendiri, run, artefak, dan Storage di bawah proyek terkait; seluruh operasi `INSERT`, `UPDATE`, dan `DELETE` ditolak.
  - `Non-member`: melihat 0 baris pada seluruh tabel dan Storage, serta seluruh operasi tulis ditolak.
  - `Anonim (anon)`: seluruh akses `SELECT` pada tabel, `storage.objects`, dan fungsi pembantu ditolak (`permission denied`).
