-- RenewableX Platform Simulation Errors Schema & RLS (Stage 3)
-- Adds platform_simulation_errors append-only operational telemetry table.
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

-- 2. Platform simulation errors table ----------------------------------------

create table if not exists public.platform_simulation_errors (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete set null,
    user_email text,
    project_id uuid references public.hybrid_projects(id) on delete set null,
    project_name text,
    endpoint text not null
        check (char_length(trim(endpoint)) between 1 and 160),
    http_status integer,
    error_code text,
    error_message text not null
        check (char_length(trim(error_message)) between 1 and 2000),
    context_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(context_json) = 'object'),
    created_at timestamptz not null default now()
);

create index if not exists idx_platform_simulation_errors_created
    on public.platform_simulation_errors (created_at desc);

create index if not exists idx_platform_simulation_errors_code_created
    on public.platform_simulation_errors (error_code, created_at desc)
    where error_code is not null;

revoke all on public.platform_simulation_errors from public, anon, authenticated;

alter table public.platform_simulation_errors enable row level security;

commit;
