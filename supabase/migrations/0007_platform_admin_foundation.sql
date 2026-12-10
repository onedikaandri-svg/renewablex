-- RenewableX Platform Admin Foundation Schema & RLS (Stage 1)
-- Adds global platform_roles and append-only platform_audit_logs.
-- Idempotent migration compatible with Supabase Cloud and local PostgreSQL 13+.

begin;

-- 1. Role guards for local PostgreSQL testing (no-op on Supabase Cloud) -----

do $$
begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
    end if;
end $$;

-- 2. Platform roles table ----------------------------------------------------

create table if not exists public.platform_roles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    email text not null
        check (char_length(trim(email)) between 3 and 320 and position('@' in email) > 1),
    role text not null
        check (role in ('platform_owner', 'platform_admin', 'platform_support')),
    granted_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_platform_roles_role
    on public.platform_roles (role);

drop trigger if exists trg_platform_roles_updated_at on public.platform_roles;
create trigger trg_platform_roles_updated_at
    before update on public.platform_roles
    for each row
    execute function public.hybrid_set_updated_at();

revoke all on public.platform_roles from public, anon, authenticated;
grant select on public.platform_roles to authenticated;

alter table public.platform_roles enable row level security;

drop policy if exists "platform_roles_select_own" on public.platform_roles;
create policy "platform_roles_select_own" on public.platform_roles
    for select to authenticated
    using (
        user_id = (select auth.uid())
    );

-- 3. Append-only platform audit logs -----------------------------------------

create table if not exists public.platform_audit_logs (
    id uuid primary key default gen_random_uuid(),
    actor_id uuid references auth.users(id) on delete set null,
    actor_email text not null
        check (char_length(trim(actor_email)) between 1 and 320),
    actor_role text not null
        check (char_length(trim(actor_role)) between 1 and 64),
    action text not null
        check (char_length(trim(action)) between 1 and 120),
    target_type text not null
        check (char_length(trim(target_type)) between 1 and 64),
    target_id text not null
        check (char_length(trim(target_id)) between 1 and 255),
    reason text,
    metadata_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(metadata_json) = 'object'),
    created_at timestamptz not null default now()
);

create index if not exists idx_platform_audit_logs_created
    on public.platform_audit_logs (created_at desc);

create index if not exists idx_platform_audit_logs_action
    on public.platform_audit_logs (action, created_at desc);

revoke all on public.platform_audit_logs from public, anon, authenticated;

alter table public.platform_audit_logs enable row level security;

commit;
