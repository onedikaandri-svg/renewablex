-- RenewableX Hybrid Persistence Schema & RLS (Stage 10)
-- Model 1: Personal Workspace + Project Sharing (editor / viewer).
-- Idempotent migration compatible with Supabase Cloud and local PostgreSQL 13+.
-- Does not modify or drop quick PV screening tables from 0001 and 0002.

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

-- 2. Core hybrid persistence tables ------------------------------------------

create table if not exists public.hybrid_projects (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    project_name text not null
        check (char_length(trim(project_name)) between 1 and 160),
    schema_version text not null default '0.8'
        check (schema_version ~ '^[0-9]+\.[0-9]+(\.[0-9]+)?$'),
    config_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(config_json) = 'object'),
    proposal_meta_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(proposal_meta_json) = 'object'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.hybrid_project_members (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.hybrid_projects(id) on delete cascade,
    user_id uuid references auth.users(id) on delete cascade,
    role text not null
        check (role in ('editor', 'viewer')),
    invited_email text not null
        check (char_length(trim(invited_email)) between 3 and 320 and position('@' in invited_email) > 1),
    created_at timestamptz not null default now()
);

create table if not exists public.hybrid_simulation_runs (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.hybrid_projects(id) on delete cascade,
    owner_id uuid not null references auth.users(id) on delete cascade,
    config_hash text not null
        check (char_length(trim(config_hash)) between 1 and 128),
    engine_version text not null
        check (char_length(trim(engine_version)) between 1 and 64),
    contract_version text not null
        check (char_length(trim(contract_version)) between 1 and 32),
    summary_json jsonb not null default '{}'::jsonb
        check (jsonb_typeof(summary_json) = 'object'),
    hourly_storage_path text
        check (
            hourly_storage_path is null
            or (
                position('..' in hourly_storage_path) = 0
                and hourly_storage_path like project_id::text || '/%'
            )
        ),
    created_at timestamptz not null default now()
);

create table if not exists public.hybrid_analysis_artifacts (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.hybrid_projects(id) on delete cascade,
    artifact_type text not null
        check (artifact_type in ('sweep', 'sensitivity', 'weather_custom', 'load_csv')),
    payload_json jsonb
        check (payload_json is null or jsonb_typeof(payload_json) in ('object', 'array')),
    storage_path text
        check (
            storage_path is null
            or (
                position('..' in storage_path) = 0
                and storage_path like project_id::text || '/%'
            )
        ),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint hybrid_analysis_artifacts_content_present_check
        check (payload_json is not null or storage_path is not null)
);

-- 3. Indexes -----------------------------------------------------------------

create index if not exists idx_hybrid_projects_owner_updated
    on public.hybrid_projects (owner_id, updated_at desc);

create unique index if not exists idx_hybrid_project_members_project_user_uniq
    on public.hybrid_project_members (project_id, user_id)
    where user_id is not null;

create unique index if not exists idx_hybrid_project_members_project_email_uniq
    on public.hybrid_project_members (project_id, lower(trim(invited_email)));

create index if not exists idx_hybrid_project_members_user
    on public.hybrid_project_members (user_id, project_id)
    where user_id is not null;

create index if not exists idx_hybrid_project_members_email_pending
    on public.hybrid_project_members (lower(trim(invited_email)))
    where user_id is null;

create index if not exists idx_hybrid_runs_project_created
    on public.hybrid_simulation_runs (project_id, created_at desc);

create index if not exists idx_hybrid_runs_project_hash
    on public.hybrid_simulation_runs (project_id, config_hash);

create index if not exists idx_hybrid_runs_owner
    on public.hybrid_simulation_runs (owner_id);

create index if not exists idx_hybrid_artifacts_project_type_updated
    on public.hybrid_analysis_artifacts (project_id, artifact_type, updated_at desc);

-- 4. Triggers (updated_at and owner_id immutability) -------------------------

create or replace function public.hybrid_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists trg_hybrid_projects_updated_at on public.hybrid_projects;
create trigger trg_hybrid_projects_updated_at
    before update on public.hybrid_projects
    for each row
    execute function public.hybrid_set_updated_at();

drop trigger if exists trg_hybrid_analysis_artifacts_updated_at on public.hybrid_analysis_artifacts;
create trigger trg_hybrid_analysis_artifacts_updated_at
    before update on public.hybrid_analysis_artifacts
    for each row
    execute function public.hybrid_set_updated_at();

-- Prevent editors or anonymous callers from transferring project ownership via UPDATE.
create or replace function public.hybrid_prevent_owner_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if new.owner_id is distinct from old.owner_id
       and current_user in ('authenticated', 'anon') then
        raise exception 'Changing owner_id on hybrid_projects is not permitted'
            using errcode = '42501';
    end if;
    return new;
end;
$$;

drop trigger if exists trg_hybrid_projects_prevent_owner_change on public.hybrid_projects;
create trigger trg_hybrid_projects_prevent_owner_change
    before update on public.hybrid_projects
    for each row
    execute function public.hybrid_prevent_owner_change();

-- 5. SECURITY DEFINER RLS helper functions -----------------------------------
-- Using SECURITY DEFINER helpers breaks mutual RLS recursion between
-- hybrid_projects and hybrid_project_members while keeping checks centralized.

create or replace function public.hybrid_is_project_owner(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.hybrid_projects p
            where p.id = p_project_id
              and p.owner_id = (select auth.uid())
        );
$$;

create or replace function public.hybrid_matches_project_owner(p_project_id uuid, p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and p_owner_id is not null
        and exists (
            select 1
            from public.hybrid_projects p
            where p.id = p_project_id
              and p.owner_id = p_owner_id
        );
$$;

create or replace function public.hybrid_is_project_member(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.hybrid_project_members m
            where m.project_id = p_project_id
              and m.user_id = (select auth.uid())
              and m.role in ('editor', 'viewer')
        );
$$;

create or replace function public.hybrid_is_project_editor(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.hybrid_project_members m
            where m.project_id = p_project_id
              and m.user_id = (select auth.uid())
              and m.role = 'editor'
        );
$$;

create or replace function public.hybrid_can_read_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        public.hybrid_is_project_owner(p_project_id)
        or public.hybrid_is_project_member(p_project_id);
$$;

create or replace function public.hybrid_can_write_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        public.hybrid_is_project_owner(p_project_id)
        or public.hybrid_is_project_editor(p_project_id);
$$;

create or replace function public.hybrid_storage_project_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = public
as $$
declare
    first_segment text;
begin
    if object_name is null
       or position('..' in object_name) > 0
       or strpos(object_name, '/') = 0
       or split_part(object_name, '/', 2) = '' then
        return null;
    end if;

    first_segment := split_part(object_name, '/', 1);
    if first_segment ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
        return first_segment::uuid;
    end if;

    return null;
end;
$$;

revoke all on function public.hybrid_is_project_owner(uuid) from public, anon;
revoke all on function public.hybrid_matches_project_owner(uuid, uuid) from public, anon;
revoke all on function public.hybrid_is_project_member(uuid) from public, anon;
revoke all on function public.hybrid_is_project_editor(uuid) from public, anon;
revoke all on function public.hybrid_can_read_project(uuid) from public, anon;
revoke all on function public.hybrid_can_write_project(uuid) from public, anon;
revoke all on function public.hybrid_storage_project_id(text) from public, anon;

grant execute on function public.hybrid_is_project_owner(uuid) to authenticated;
grant execute on function public.hybrid_matches_project_owner(uuid, uuid) to authenticated;
grant execute on function public.hybrid_is_project_member(uuid) to authenticated;
grant execute on function public.hybrid_is_project_editor(uuid) to authenticated;
grant execute on function public.hybrid_can_read_project(uuid) to authenticated;
grant execute on function public.hybrid_can_write_project(uuid) to authenticated;
grant execute on function public.hybrid_storage_project_id(text) to authenticated;

-- 6. Table privileges & Row Level Security -----------------------------------

grant usage on schema public to authenticated;

revoke all on public.hybrid_projects from public, anon;
revoke all on public.hybrid_project_members from public, anon;
revoke all on public.hybrid_simulation_runs from public, anon;
revoke all on public.hybrid_analysis_artifacts from public, anon;

grant select, insert, update, delete on public.hybrid_projects to authenticated;
grant select, insert, update, delete on public.hybrid_project_members to authenticated;
grant select, insert, update, delete on public.hybrid_simulation_runs to authenticated;
grant select, insert, update, delete on public.hybrid_analysis_artifacts to authenticated;

alter table public.hybrid_projects enable row level security;
alter table public.hybrid_project_members enable row level security;
alter table public.hybrid_simulation_runs enable row level security;
alter table public.hybrid_analysis_artifacts enable row level security;

-- 6a. hybrid_projects policies
drop policy if exists "hybrid_projects_select_access" on public.hybrid_projects;
create policy "hybrid_projects_select_access" on public.hybrid_projects
    for select to authenticated
    using (
        owner_id = (select auth.uid())
        or public.hybrid_is_project_member(id)
    );

drop policy if exists "hybrid_projects_insert_owner" on public.hybrid_projects;
create policy "hybrid_projects_insert_owner" on public.hybrid_projects
    for insert to authenticated
    with check (
        owner_id = (select auth.uid())
    );

drop policy if exists "hybrid_projects_update_owner" on public.hybrid_projects;
create policy "hybrid_projects_update_owner" on public.hybrid_projects
    for update to authenticated
    using (
        owner_id = (select auth.uid())
    )
    with check (
        owner_id = (select auth.uid())
    );

drop policy if exists "hybrid_projects_update_editor" on public.hybrid_projects;
create policy "hybrid_projects_update_editor" on public.hybrid_projects
    for update to authenticated
    using (
        public.hybrid_is_project_editor(id)
    )
    with check (
        public.hybrid_is_project_editor(id)
        and public.hybrid_matches_project_owner(id, owner_id)
    );

drop policy if exists "hybrid_projects_delete_owner" on public.hybrid_projects;
create policy "hybrid_projects_delete_owner" on public.hybrid_projects
    for delete to authenticated
    using (
        owner_id = (select auth.uid())
    );

-- 6b. hybrid_project_members policies
drop policy if exists "hybrid_project_members_select_owner_or_self" on public.hybrid_project_members;
create policy "hybrid_project_members_select_owner_or_self" on public.hybrid_project_members
    for select to authenticated
    using (
        public.hybrid_is_project_owner(project_id)
        or user_id = (select auth.uid())
    );

drop policy if exists "hybrid_project_members_insert_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_insert_owner" on public.hybrid_project_members
    for insert to authenticated
    with check (
        public.hybrid_is_project_owner(project_id)
    );

drop policy if exists "hybrid_project_members_update_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_update_owner" on public.hybrid_project_members
    for update to authenticated
    using (
        public.hybrid_is_project_owner(project_id)
    )
    with check (
        public.hybrid_is_project_owner(project_id)
    );

drop policy if exists "hybrid_project_members_delete_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_delete_owner" on public.hybrid_project_members
    for delete to authenticated
    using (
        public.hybrid_is_project_owner(project_id)
    );

-- 6c. hybrid_simulation_runs policies
drop policy if exists "hybrid_simulation_runs_select_access" on public.hybrid_simulation_runs;
create policy "hybrid_simulation_runs_select_access" on public.hybrid_simulation_runs
    for select to authenticated
    using (
        public.hybrid_can_read_project(project_id)
    );

drop policy if exists "hybrid_simulation_runs_insert_writer" on public.hybrid_simulation_runs;
create policy "hybrid_simulation_runs_insert_writer" on public.hybrid_simulation_runs
    for insert to authenticated
    with check (
        public.hybrid_can_write_project(project_id)
        and (
            owner_id = (select auth.uid())
            or public.hybrid_matches_project_owner(project_id, owner_id)
        )
    );

drop policy if exists "hybrid_simulation_runs_update_writer" on public.hybrid_simulation_runs;
create policy "hybrid_simulation_runs_update_writer" on public.hybrid_simulation_runs
    for update to authenticated
    using (
        public.hybrid_can_write_project(project_id)
    )
    with check (
        public.hybrid_can_write_project(project_id)
        and (
            owner_id = (select auth.uid())
            or public.hybrid_matches_project_owner(project_id, owner_id)
        )
    );

drop policy if exists "hybrid_simulation_runs_delete_writer" on public.hybrid_simulation_runs;
create policy "hybrid_simulation_runs_delete_writer" on public.hybrid_simulation_runs
    for delete to authenticated
    using (
        public.hybrid_can_write_project(project_id)
    );

-- 6d. hybrid_analysis_artifacts policies
drop policy if exists "hybrid_analysis_artifacts_select_access" on public.hybrid_analysis_artifacts;
create policy "hybrid_analysis_artifacts_select_access" on public.hybrid_analysis_artifacts
    for select to authenticated
    using (
        public.hybrid_can_read_project(project_id)
    );

drop policy if exists "hybrid_analysis_artifacts_insert_writer" on public.hybrid_analysis_artifacts;
create policy "hybrid_analysis_artifacts_insert_writer" on public.hybrid_analysis_artifacts
    for insert to authenticated
    with check (
        public.hybrid_can_write_project(project_id)
    );

drop policy if exists "hybrid_analysis_artifacts_update_writer" on public.hybrid_analysis_artifacts;
create policy "hybrid_analysis_artifacts_update_writer" on public.hybrid_analysis_artifacts
    for update to authenticated
    using (
        public.hybrid_can_write_project(project_id)
    )
    with check (
        public.hybrid_can_write_project(project_id)
    );

drop policy if exists "hybrid_analysis_artifacts_delete_writer" on public.hybrid_analysis_artifacts;
create policy "hybrid_analysis_artifacts_delete_writer" on public.hybrid_analysis_artifacts
    for delete to authenticated
    using (
        public.hybrid_can_write_project(project_id)
    );

-- 7. Supabase Storage bucket & prefix-based RLS policies --------------------
-- Skips cleanly on vanilla PostgreSQL where Supabase storage schema is absent.

do $$
begin
    if to_regclass('storage.buckets') is not null
       and to_regclass('storage.objects') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values (
            'hybrid-artifacts',
            'hybrid-artifacts',
            false,
            52428800,
            array[
                'application/json',
                'application/gzip',
                'application/octet-stream',
                'text/csv',
                'text/plain'
            ]
        )
        on conflict (id) do update
        set name = excluded.name,
            public = excluded.public,
            file_size_limit = excluded.file_size_limit,
            allowed_mime_types = excluded.allowed_mime_types;

        drop policy if exists "hybrid_artifacts_storage_select" on storage.objects;
        create policy "hybrid_artifacts_storage_select" on storage.objects
            for select to authenticated
            using (
                bucket_id = 'hybrid-artifacts'
                and public.hybrid_can_read_project(public.hybrid_storage_project_id(name))
            );

        drop policy if exists "hybrid_artifacts_storage_insert" on storage.objects;
        create policy "hybrid_artifacts_storage_insert" on storage.objects
            for insert to authenticated
            with check (
                bucket_id = 'hybrid-artifacts'
                and public.hybrid_can_write_project(public.hybrid_storage_project_id(name))
            );

        drop policy if exists "hybrid_artifacts_storage_update" on storage.objects;
        create policy "hybrid_artifacts_storage_update" on storage.objects
            for update to authenticated
            using (
                bucket_id = 'hybrid-artifacts'
                and public.hybrid_can_write_project(public.hybrid_storage_project_id(name))
            )
            with check (
                bucket_id = 'hybrid-artifacts'
                and public.hybrid_can_write_project(public.hybrid_storage_project_id(name))
            );

        drop policy if exists "hybrid_artifacts_storage_delete" on storage.objects;
        create policy "hybrid_artifacts_storage_delete" on storage.objects
            for delete to authenticated
            using (
                bucket_id = 'hybrid-artifacts'
                and public.hybrid_can_write_project(public.hybrid_storage_project_id(name))
            );
    else
        raise notice 'Skipping hybrid-artifacts bucket and storage.objects policies because storage schema is absent.';
    end if;
end $$;

commit;
