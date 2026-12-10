-- RenewableX Platform Feedback & User Account Status Schema & RLS (Stage 2)
-- Adds user_feedback inbox table and user_account_status suspension table.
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

-- 2. User feedback table -----------------------------------------------------

create table if not exists public.user_feedback (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    user_email text not null
        check (char_length(trim(user_email)) between 3 and 320 and position('@' in user_email) > 1),
    category text not null
        check (category in ('bug', 'feature', 'question', 'other')),
    subject text not null
        check (char_length(trim(subject)) between 3 and 160),
    message text not null
        check (char_length(trim(message)) between 5 and 4000),
    page_path text not null default '/',
    app_context_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(app_context_json) = 'object'),
    status text not null default 'new'
        check (status in ('new', 'in_review', 'resolved', 'dismissed')),
    admin_note text,
    handled_by uuid references auth.users(id) on delete set null,
    handled_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_user_feedback_status_created
    on public.user_feedback (status, created_at desc);

create index if not exists idx_user_feedback_user_created
    on public.user_feedback (user_id, created_at desc);

drop trigger if exists trg_user_feedback_updated_at on public.user_feedback;
create trigger trg_user_feedback_updated_at
    before update on public.user_feedback
    for each row
    execute function public.hybrid_set_updated_at();

revoke all on public.user_feedback from public, anon, authenticated;
grant select, insert on public.user_feedback to authenticated;

alter table public.user_feedback enable row level security;

drop policy if exists "user_feedback_select_own" on public.user_feedback;
create policy "user_feedback_select_own" on public.user_feedback
    for select to authenticated
    using (
        user_id = (select auth.uid())
    );

drop policy if exists "user_feedback_insert_own" on public.user_feedback;
create policy "user_feedback_insert_own" on public.user_feedback
    for insert to authenticated
    with check (
        user_id = (select auth.uid())
    );

-- 3. User account status table -----------------------------------------------

create table if not exists public.user_account_status (
    user_id uuid primary key references auth.users(id) on delete cascade,
    is_suspended boolean not null default false,
    reason text,
    suspended_by uuid references auth.users(id) on delete set null,
    suspended_at timestamptz,
    updated_at timestamptz not null default now()
);

drop trigger if exists trg_user_account_status_updated_at on public.user_account_status;
create trigger trg_user_account_status_updated_at
    before update on public.user_account_status
    for each row
    execute function public.hybrid_set_updated_at();

revoke all on public.user_account_status from public, anon, authenticated;
grant select on public.user_account_status to authenticated;

alter table public.user_account_status enable row level security;

drop policy if exists "user_account_status_select_own" on public.user_account_status;
create policy "user_account_status_select_own" on public.user_account_status
    for select to authenticated
    using (
        user_id = (select auth.uid())
    );

commit;
