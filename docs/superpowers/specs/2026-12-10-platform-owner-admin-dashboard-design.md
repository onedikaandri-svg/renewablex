# Spesifikasi Desain: Dasbor Khusus Owner dan Admin Platform RenewableX

Tanggal: 2026-12-10  
Status: Menunggu Persetujuan Pemilik  
Pendekatan Terpilih: Opsi A (Halaman `/admin` di `apps/web` + Next.js Server API `/api/admin/*` + Supabase Service Role)

---

## 1. Tujuan dan Latar Belakang (Intent & Why)

RenewableX saat ini sudah memiliki pengelolaan peran tingkat organisasi (`owner`, `admin`, `engineer`, `viewer`) di tabel `organizations` dan `organization_members` (Stage 11), serta alur kolaborasi dan audit tingkat proyek (Stage 12). Namun, peran tersebut hanya berlaku di dalam lingkup satu organisasi atau proyek tertentu.

Sebagai pemilik developer (Owner Platform), Anda memerlukan **Pusat Kendali Platform** lintas seluruh akun personal dan organisasi di RenewableX untuk:

1. **Pemantauan Pengguna dan Adopsi:** Melihat siapa saja yang mendaftar, kapan terakhir login, akun dan organisasi mana yang paling aktif, serta jumlah proyek dan simulasi yang dibuat.
2. **Pengelolaan Peran Platform:** Membedakan hak akses pengelola platform (`platform_owner`, `platform_admin`, `platform_support`) di atas peran tingkat organisasi.
3. **Kontrol Akses (Pendaftaran Terbuka + Suspend):** Pendaftaran pengguna baru tetap terbuka langsung pakai tanpa menunggu persetujuan manual, namun Owner dan Admin dapat melakukan *suspend* (penangguhan sementara) dan mengaktifkan kembali akun yang bermasalah.
4. **Kotak Feedback dan Laporan Masalah:** Memberi jalur langsung bagi pengguna di dalam aplikasi untuk mengirim saran fitur, pertanyaan, atau laporan bug beserta konteks halaman yang sedang dibuka, lalu menindaklanjutinya dari dasbor admin.
5. **Dukungan Teknis (Troubleshooting) dan Inspeksi Proyek:** Melihat ringkasan simulasi/aktivitas bermasalah serta membuka proyek pengguna dalam mode baca-saja (*read-only*) untuk membantu debugging secara langsung, dengan pencatatan audit otomatis.

---

## 2. Goals, Non-Goals, dan Anti-Goals

### Goals
- Menyediakan halaman dasbor `/admin` di `apps/web` yang hanya bisa dibuka oleh pengguna yang memiliki peran platform aktif.
- Membagi rilis menjadi 3 tahap inkremental (1 Brief = 1 Layer) agar cepat dipakai dan minim risiko:
  - **Tahap 1 (Fondasi dan Pemantauan):** Skema `platform_roles` dan `platform_audit_logs`, endpoint server `/api/admin/*`, KPI ringkas (total user, aktif 7 hari dan 30 hari, total proyek, total simulasi), daftar pengguna (email, tanggal daftar, terakhir login, organisasi, jumlah proyek), daftar organisasi, serta manajemen tim admin platform oleh `platform_owner`.
  - **Tahap 2 (Feedback dan Kontrol Akun):** Tombol/modal "Kirim Masukan / Laporkan Masalah" di aplikasi (diakses dari `AccountMenu.tsx` / shell utama) yang otomatis mencatat `page_path` dan konteks versi aplikasi, tabel `user_feedback`, tab Inbox Feedback di `/admin` (status `new`, `in_review`, `resolved`, `dismissed` + catatan internal), serta fitur Suspend/Aktifkan akun (`user_account_status` + Supabase Admin Auth `ban_duration` agar sesi langsung terhenti).
  - **Tahap 3 (Dukungan Teknis dan Inspeksi Proyek):** Ringkasan simulasi/aktivitas bermasalah dan fitur **Inspeksi Proyek (Mode Baca-Saja / Read-Only)** di `/admin/projects/[id]` bagi `platform_owner` dan `platform_admin` untuk melihat konfigurasi proyek pengguna demi debugging, disertai banner peringatan "Mode Inspeksi Admin (Baca-Saja)" dan pencatatan wajib ke `platform_audit_logs` setiap kali proyek dibuka (mencatat siapa adminnya, proyek mana, kapan, dan alasan singkat).

### Non-Goals
- Tidak mengubah pendaftaran pengguna menjadi tertutup (*approval* manual). Pengguna baru tetap langsung bisa masuk dan memakai aplikasi.
- Tidak membangun sistem billing, langganan berbayar, atau batasan kuota paket di spesifikasi ini.
- Tidak mengubah rumus fisika, finansial, atau endpoint di `services/calculation-engine/` (engine Python di Render tetap fokus pada perhitungan teknis/ekonomi).
- Tidak membuat aplikasi Next.js kedua yang terpisah (`apps/admin`).
- Admin tidak boleh mengubah atau menyimpan edit langsung ke proyek pengguna melalui mode inspeksi (murni baca-saja untuk melindungi integritas data klien).

### Anti-Goals
- `SUPABASE_SERVICE_ROLE_KEY` tidak boleh pernah muncul di kode klien/browser, komponen React, atau variabel lingkungan `NEXT_PUBLIC_*`.
- Pengguna tanpa peran platform tidak boleh dapat mengakses rute `/api/admin/*` (server wajib menolak dengan `401 Unauthorized` atau `403 Forbidden`).
- Inspeksi proyek pengguna tidak boleh berjalan diam-diam tanpa jejak audit di `platform_audit_logs`.
- Penambahan fitur admin tidak boleh merusak mode fallback `localStorage` saat Supabase belum dikonfigurasi, dan tidak boleh memutus kompatibilitas mundur (`topology_mode == "simple"`, proyek personal, dan organisasi Stage 10-12).

---

## 3. Batasan Sistem dan Arsitektur Saat Ini (Constraints)

- **Web Frontend:** Next.js 16 App Router (`apps/web`) di-host di Vercel. Autentikasi klien memakai `getSupabaseClient()` (`apps/web/lib/supabase-client.ts`) dan `AuthProvider` (`apps/web/lib/auth-context.tsx`), serta navigasi akun di `apps/web/components/AccountMenu.tsx`.
- **Database:** Supabase PostgreSQL dengan migrasi `0001` hingga `0006`:
  - Proyek dan simulasi berada di `public.hybrid_projects`, `public.hybrid_simulation_runs`, `public.hybrid_analysis_artifacts` (`0003`).
  - Organisasi dan keanggotaan berada di `public.organizations`, `public.organization_members` (`0005`).
  - Status review, komentar, dan audit tingkat proyek berada di `public.project_comments` dan `public.project_activity_logs` (`0006`).
- **Akses `auth.users`:** Data `email`, `created_at`, `last_sign_in_at`, dan status ban berada di skema internal `auth.users` Supabase. Klien browser (`anon key`) diblokir oleh RLS (*Row Level Security*, aturan keamanan per baris di database) sehingga tidak bisa melihat daftar akun lintas pengguna. Akses lintas pengguna wajib lewat server menggunakan `SUPABASE_SERVICE_ROLE_KEY`.
- **Aturan Wajib Proyek (`AGENTS.md`):**
  - Komunikasi dan teks UI berbahasa Indonesia yang jelas, tanpa em dash atau en dash di kode, komentar, dokumen, dan UI.
  - UI wajib memakai `tabular-nums` untuk angka KPI/tabel, mendukung Mode Terang dan Mode Gelap (lolos kontras WCAG AA), responsif mulai lebar 360px, dan bebas kata promosi kosong atau data palsu.
  - Semua perubahan skema API/DB wajib terdokumentasi dan diuji dengan tes otomatis (`vitest`, `typecheck`, `npm run build`).

---

## 4. Pendekatan yang Dipertimbangkan (Approaches)

### Opsi A: Halaman `/admin` di `apps/web` + Next.js Server API (`/api/admin/*`) + Supabase Service Role (Dipilih)
- **Cara Kerja:** Dasbor `/admin` berada di aplikasi web utama `apps/web`. Seluruh pengambilan data `auth.users`, statistik lintas tenant, pengelolaan feedback, suspend akun, dan pembacaan proyek untuk inspeksi berjalan melalui endpoint server Next.js (`/api/admin/*`) yang memverifikasi token sesi pengguna lalu menggunakan klien server `supabaseAdmin` (`SUPABASE_SERVICE_ROLE_KEY`).
- **Trade-off:** Membutuhkan konfigurasi environment variable rahasia di server Vercel (`SUPABASE_SERVICE_ROLE_KEY`, `PLATFORM_OWNER_EMAILS`) dan disiplin memakai satu penjaga otorisasi terpusat di setiap route handler.
- **Alasan Dipilih:** Paling aman untuk mengakses `auth.users` dan mencabut sesi pengguna via Supabase Admin Auth API secara seketika saat di-suspend, tidak membebani engine Python di Render (free plan yang tidur saat idle), dan dapat langsung memakai ulang komponen tampilan proyek RenewableX untuk mode inspeksi baca-saja.

### Opsi B: Fungsi SQL `SECURITY DEFINER` (RPC) Langsung dari Browser (Ditolak)
- **Cara Kerja:** Browser memanggil RPC PostgreSQL dengan hak `SECURITY DEFINER` (berjalan dengan izin pemilik fungsi) untuk membaca `auth.users` dan tabel lintas organisasi.
- **Trade-off dan Alasan Ditolak:** Membaca langsung tabel internal `auth.users` dari SQL rentan terhadap perubahan skema internal Supabase, serta tidak memiliki akses ke Admin Auth API untuk memutus/ban sesi login pengguna secara instan ketika di-suspend. Pengujian logika kompleks juga lebih sulit dibanding TypeScript di Next.js API.

### Opsi C: Aplikasi Admin Terpisah (`apps/admin`) (Ditolak)
- **Cara Kerja:** Membuat proyek Next.js kedua di monorepo dengan domain dan deploy Vercel terpisah.
- **Trade-off dan Alasan Ditolak:** Menggandakan konfigurasi deploy, pipeline CI, pengelolaan autentikasi, serta menyalin banyak komponen tampilan proyek untuk kebutuhan Tahap 3 (inspeksi proyek). Tidak efisien untuk kebutuhan tim saat ini.

---

## 5. Keputusan Desain dan Kontrak Inti

### 5.1 Matriks Peran Platform (`platform_roles`)

Peran platform bersifat global (lintas seluruh organisasi dan akun personal) dan terpisah dari peran organisasi (`organizations` / `organization_members`).

| Kemampuan | `platform_owner` | `platform_admin` | `platform_support` |
|---|---|---|---|
| Lihat ringkasan KPI, daftar pengguna, & organisasi | Ya | Ya | Ya (ringkasan & profil dasar) |
| Lihat daftar feedback & perbarui status/catatan | Ya | Ya | Ya |
| Suspend & aktifkan kembali akun pengguna | Ya | Ya (kecuali sesama owner) | Tidak |
| Inspeksi proyek pengguna (mode baca-saja) | Ya | Ya | Tidak |
| Lihat audit log platform | Ya | Ya | Tidak |
| Angkat/ubah/cabut `platform_admin` & `platform_support` | Ya | Tidak | Tidak |
| Angkat/cabut `platform_owner` lain | Ya (proteksi: minimal 1 owner aktif tersisa) | Tidak | Tidak |

Aturan pengamanan peran:
- Sistem wajib menolak upaya menurunkan atau mencabut peran `platform_owner` terakhir yang ada di `platform_roles`, serta menolak `platform_admin` yang mencoba memodifikasi peran atau men-suspend akun `platform_owner`.
- *(Keputusan arsitektur)* Email yang tercantum di `PLATFORM_OWNER_EMAILS` berstatus sebagai *root owner* yang dilindungi: selama email tersebut masih ada di `PLATFORM_OWNER_EMAILS`, peran `platform_owner`-nya tidak bisa diturunkan atau dicabut lewat UI/API `/api/admin/roles` (harus dihapus dari environment variable server terlebih dahulu). Ini mencegah siklus pencabutan lalu promosi ulang otomatis oleh `/api/admin/me`.

### 5.2 Bootstrap Owner Pertama dan Konfigurasi Server

- Menggunakan environment variable khusus server (tidak pernah berawalan `NEXT_PUBLIC_`):
  - `SUPABASE_SERVICE_ROLE_KEY`: kunci rahasia Supabase untuk klien server admin.
  - `PLATFORM_OWNER_EMAILS`: daftar email pemilik platform (dipisah koma, misalnya `owner@domain.com`), digunakan sebagai mekanisme bootstrap tepercaya sekaligus daftar *root owner*.
- Saat pengguna terautentikasi memanggil `GET /api/admin/me`, server memvalidasi JWT akses Supabase-nya:
  1. Jika `user.id` sudah ada di `public.platform_roles`, kembalikan perannya.
  2. Jika belum ada di `public.platform_roles`, tetapi email terverifikasi pengguna cocok dengan daftar `PLATFORM_OWNER_EMAILS`, server otomatis menyisipkan baris `platform_owner` ke `public.platform_roles` dan mencatat kejadian bootstrap di `public.platform_audit_logs`.
  3. Jika tidak cocok, server mengembalikan `{ role: null }` (atau `403` pada endpoint admin lain).
- Menu "Dasbor Admin" di `AccountMenu.tsx` hanya ditampilkan apabila pemanggilan `/api/admin/me` mengembalikan peran platform non-null.

### 5.3 Penjaga Otorisasi Server Terpusat (`/api/admin/*`)

Seluruh endpoint di bawah `apps/web/app/api/admin/` wajib memanggil helper tunggal `requirePlatformRole(request, allowedRoles)`:
1. Mengambil bearer token dari header `Authorization: Bearer <access_token>`.
2. Memverifikasi token lewat Supabase Auth (`supabaseAdmin.auth.getUser(token)`). Token tidak valid atau kosong mengembalikan `401`.
3. Mengecek status suspend akun pemanggil (jika di-suspend, tolak dengan `403`).
4. Memeriksa peran di `public.platform_roles` (termasuk bootstrap `PLATFORM_OWNER_EMAILS` hanya untuk cek `/api/admin/me` atau saat user mengakses). Jika tidak termasuk `allowedRoles`, kembalikan `403`.
5. Hanya setelah langkah 1 sampai 4 lolos, handler boleh melakukan query lintas-tenant menggunakan `supabaseAdmin`.

Jika `SUPABASE_SERVICE_ROLE_KEY` belum diisi di environment server, endpoint `/api/admin/*` mengembalikan error terstruktur `503` dengan kode `admin_not_configured` (dan aplikasi pengguna biasa tetap berjalan normal tanpa error).

### 5.4 Rancangan Skema Database

#### Tahap 1: Migrasi `0007_platform_admin_foundation.sql`
1. `public.platform_roles`
   - `user_id uuid primary key references auth.users(id) on delete cascade`
   - `email text not null`
   - `role text not null check (role in ('platform_owner', 'platform_admin', 'platform_support'))`
   - `granted_by uuid references auth.users(id) on delete set null`
   - `created_at timestamptz not null default now()`
   - `updated_at timestamptz not null default now()`
   - **RLS:** Aktif. Pengguna `authenticated` hanya boleh `select` baris miliknya sendiri (`user_id = auth.uid()`). Tidak ada izin `insert`, `update`, atau `delete` dari klien (`anon` maupun `authenticated`); seluruh perubahan dilakukan lewat `service_role`.
2. `public.platform_audit_logs` (append-only)
   - `id uuid primary key default gen_random_uuid()`
   - `actor_id uuid references auth.users(id) on delete set null`
   - `actor_email text not null`
   - `actor_role text not null`
   - `action text not null` (contoh: `bootstrap_owner`, `role_granted`, `role_updated`, `role_revoked`, `user_suspended`, `user_unsuspended`, `feedback_updated`, `project_inspected`)
   - `target_type text not null` (contoh: `user`, `platform_role`, `feedback`, `project`)
   - `target_id text not null`
   - `reason text`
   - `metadata_json jsonb not null default '{}'::jsonb`
   - `created_at timestamptz not null default now()`
   - **RLS:** Aktif. Tidak ada kebijakan `select`/`insert`/`update`/`delete` untuk `anon` atau `authenticated`; hanya diakses oleh server (`service_role`).

#### Tahap 2: Migrasi `0008_platform_feedback_and_status.sql`
1. `public.user_feedback`
   - `id uuid primary key default gen_random_uuid()`
   - `user_id uuid not null references auth.users(id) on delete cascade`
   - `user_email text not null`
   - `category text not null check (category in ('bug', 'feature', 'question', 'other'))`
   - `subject text not null check (char_length(trim(subject)) between 3 and 160)`
   - `message text not null check (char_length(trim(message)) between 5 and 4000)`
   - `page_path text not null default '/'`
   - `app_context_json jsonb not null default '{}'::jsonb` (menyimpan nama proyek aktif bila ada, id organisasi aktif tanpa membocorkan isi angka sensitif, browser user-agent ringkas, dan versi aplikasi)
   - `status text not null default 'new' check (status in ('new', 'in_review', 'resolved', 'dismissed'))`
   - `admin_note text`
   - `handled_by uuid references auth.users(id) on delete set null`
   - `handled_at timestamptz`
   - `created_at timestamptz not null default now()`
   - `updated_at timestamptz not null default now()`
   - **RLS:** Pengguna `authenticated` boleh `insert` (dengan `user_id = auth.uid()`) dan `select` baris miliknya sendiri. Pembaruan status/catatan dilakukan lewat endpoint `/api/admin/feedback/[id]` menggunakan `service_role`.
2. `public.user_account_status`
   - `user_id uuid primary key references auth.users(id) on delete cascade`
   - `is_suspended boolean not null default false`
   - `reason text`
   - `suspended_by uuid references auth.users(id) on delete set null`
   - `suspended_at timestamptz`
   - `updated_at timestamptz not null default now()`
   - **RLS:** Aktif. Pengguna `authenticated` boleh `select` baris miliknya sendiri agar sesi yang sudah login dapat menampilkan banner alasan penangguhan sebelum otomatis keluar; mutasi hanya lewat `service_role`.
   - *(Keputusan arsitektur)* Saat akun di-suspend via `POST /api/admin/users/[id]/suspend`, server menjalankan 3 langkah: (1) memperbarui `user_account_status`, (2) memanggil `supabaseAdmin.auth.admin.updateUserById(id, { ban_duration: '876000h' })`, dan (3) memanggil `supabaseAdmin.auth.admin.signOut(id, 'global')` untuk mencabut refresh token aktif. Di sisi aplikasi, `translateAuthError` di `apps/web/lib/auth-helpers.ts` menerjemahkan error login akun terbanned menjadi pesan umum yang aman tanpa membocorkan alasan privat sebelum login, sementara `AuthContext` memeriksa `user_account_status` saat memuat sesi agar pengguna yang terlanjur aktif segera diberi alasan penangguhan lalu otomatis keluar (*sign out*). (Saat diaktifkan kembali lewat `unsuspend`, server mengatur `ban_duration: 'none'`.)

#### Tahap 3: Migrasi `0009_platform_simulation_errors.sql` (Dukungan Teknis & Log Error)
1. `public.platform_simulation_errors`
   - `id uuid primary key default gen_random_uuid()`
   - `user_id uuid references auth.users(id) on delete set null`
   - `user_email text`
   - `project_id uuid references public.hybrid_projects(id) on delete set null`
   - `project_name text`
   - `endpoint text not null` (contoh: `/v1/hybrid/simulate`, `/v1/hybrid/validate`, `/v1/hybrid/autosize`)
   - `http_status integer`
   - `error_code text`
   - `error_message text not null`
   - `context_json jsonb not null default '{}'::jsonb` (ringkasan topologi aktif/mode tanpa menyalin seluruh file cuaca/beban besar)
   - `created_at timestamptz not null default now()`
   - **RLS:** Aktif. Pengguna `authenticated` boleh `insert` baris error miliknya sendiri (`user_id = auth.uid()`) saat gagal simulasi di Langkah 7 (atau dicatat langsung oleh server proxy `/api/engine/*`); pembacaan lintas pengguna hanya lewat `service_role`.

### 5.5 Rencana Endpoint Server (`/api/admin/*` dan `/api/feedback`)

- **Tahap 1:**
  - `GET /api/admin/me`: memeriksa peran platform pengguna saat ini (plus bootstrap `PLATFORM_OWNER_EMAILS`).
  - `GET /api/admin/overview`: ringkasan metrik platform (total pengguna, pengguna aktif 7 hari terakhir, pengguna aktif 30 hari terakhir, total organisasi, total proyek, total simulasi).
  - `GET /api/admin/users`: daftar pengguna dengan paginasi, pencarian email, dan ringkasan aktivitas (`created_at`, `last_sign_in_at`, status suspend, daftar organisasi yang diikuti, jumlah proyek, jumlah simulasi).
  - `GET /api/admin/organizations`: daftar organisasi beserta jumlah anggota dan jumlah proyek.
  - `GET /api/admin/roles` & `POST /api/admin/roles` & `DELETE /api/admin/roles/[userId]`: melihat dan mengelola tim admin platform (khusus `platform_owner`).
  - `GET /api/admin/audit-logs`: membaca riwayat aktivitas platform (untuk `platform_owner` dan `platform_admin`).
- **Tahap 2:**
  - `POST /api/feedback` dan `GET /api/feedback` (untuk pengguna yang sedang login mengirim masukan dan melihat daftar kirimannya sendiri).
  - `GET /api/admin/feedback` dan `PATCH /api/admin/feedback/[id]`: membaca inbox masukan seluruh pengguna dan memperbarui status/catatan internal.
  - `POST /api/admin/users/[id]/suspend` dan `POST /api/admin/users/[id]/unsuspend`: menangguhkan atau mengaktifkan kembali akun pengguna beserta alasan wajib.
- **Tahap 3:**
  - `GET /api/admin/errors`: daftar log simulasi/validasi gagal dari `public.platform_simulation_errors` dengan filter tanggal/kode error dan tautan ke proyek terkait (jika `project_id` ada di cloud).
  - `GET /api/admin/users/[id]/projects`: daftar seluruh proyek yang dapat diakses pengguna tertentu (mencakup proyek milik pribadi, proyek organisasi yang diikutinya, dan proyek yang dibagikan lewat `hybrid_project_members`, lengkap dengan label kepemilikan/perannya) agar admin tetap bisa menemukan proyek organisasi yang dilaporkan anggota non-owner.
  - `GET /api/admin/organizations/[id]/projects`: daftar proyek milik organisasi tertentu untuk drill-down langsung dari tab Organisasi.
  - `POST /api/admin/projects/[id]/inspect`: menerima alasan inspeksi wajib (minimal 5 karakter), mencatat aksi `project_inspected` ke `platform_audit_logs`, lalu mengembalikan snapshot baca-saja dari Postgres (`project`, `latest_run`, `activity_logs`) untuk ditampilkan di `/admin/projects/[id]`. Tidak menarik file 8.760 jam dari bucket Storage `hybrid-artifacts`.

### 5.6 Rancangan Antarmuka (`/admin`)

- **Akses dan Navigasi:**
  - Tautan "Dasbor Admin" hanya tampil di `AccountMenu.tsx` untuk pengguna yang memiliki peran platform.
  - Jika pengguna biasa mengakses `/admin` langsung lewat URL, halaman menampilkan status akses ditolak yang ramah tanpa membocorkan data apa pun.
- **Struktur Tab di `/admin`:**
  1. **Ringkasan:** Kartu KPI (`tabular-nums`) untuk total pengguna, aktif 7 hari, aktif 30 hari, total organisasi, total proyek, dan total simulasi.
  2. **Pengguna:** Tabel responsif dengan kolom Email, Terdaftar, Login Terakhir, Status Akun, Organisasi, Proyek, dan Aksi (Detail/Inspeksi Proyek di Tahap 3, Suspend/Aktifkan di Tahap 2).
  3. **Organisasi:** Tabel organisasi (nama, slug, pembuat, jumlah anggota, jumlah proyek, tanggal dibuat).
  4. **Feedback (Tahap 2):** Antrean masukan dengan filter status (`new`, `in_review`, `resolved`, `dismissed`) dan kategori, tampilan konteks halaman asal (`page_path`), serta form update status dan catatan internal.
  5. **Tim Admin (khusus `platform_owner`):** Daftar pemilik/admin/support platform, form tambah admin/support berdasarkan email pengguna terdaftar, dan tombol ubah/cabut peran.
  6. **Audit Log:** Tabel kronologis aktivitas sensitif di platform (siapa, aksi, target, alasan, waktu).
- **Mode Inspeksi Proyek (`/admin/projects/[id]`, Tahap 3):**
  - Sebelum data proyek dimuat, modal konfirmasi meminta alasan inspeksi (mis. referensi laporan feedback atau temuan log error).
  - Halaman inspeksi berbentuk **inspektor 1 halaman (baca-saja)** berbasis data Postgres: menampilkan banner menonjol berwarna peringatan di bagian atas (*"Mode Inspeksi Admin (Baca-Saja). Perubahan tidak dapat disimpan."*), ringkasan konfigurasi `config_json` terstruktur, pratinjau skematik SLD (`SystemSchematicSvg`), ringkasan KPI/finansial/bulanan dari `summary_json` run terakhir, serta `activity_logs` proyek. Grafik 8.760 jam dari Storage `hybrid-artifacts` tidak dimuat agar ringan dan aman dari batas payload serverless.
  - Tidak ada tombol simpan/ubah/hapus yang aktif, dan data proyek pengguna tidak ditulis ke `localStorage` proyek pribadi milik admin.

---

## 6. Yang Diserahkan ke Builder (Left to the Builder)

Bagian teknis berikut dapat diputuskan langsung oleh pelaksana saat menyusun rencana implementasi (`writing-plans`) dan penulisan kode:
- Struktur dan penamaan detail komponen UI di bawah `apps/web/components/admin/` serta helper API di `apps/web/lib/admin-*.ts`.
- Ukuran paginasi default (disarankan 25 baris per halaman) serta cara pengurutan default (misalnya pengguna terbaru login di urutan atas) dan mekanisme *debouncing* pencarian.
- Desain detail test unit Vitest (mock Supabase Auth & client database) dan skrip verifikasi migrasi SQL di PostgreSQL lokal / CI.
- Pemilihan ikon yang sudah tersedia di `apps/web/components/Icons.tsx` agar konsisten dengan sistem desain `DESIGN.md`.
