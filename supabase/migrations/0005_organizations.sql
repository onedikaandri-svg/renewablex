-- RenewableX Organization Workspace Schema & RLS (Stage 11, Brief 3A)
-- Adds company/organization ownership (organizations, organization_members)
-- and optional organization_id on hybrid_projects while preserving Model 1
-- personal project isolation (organization_id is null).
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

-- 2. Organization tables -----------------------------------------------------

create table if not exists public.organizations (
    id uuid primary key default gen_random_uuid(),
    name text not null
        check (char_length(trim(name)) between 1 and 120),
    slug text not null
        check (
            slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
            and char_length(slug) between 2 and 80
        ),
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists idx_organizations_slug_uniq
    on public.organizations (lower(slug));

create index if not exists idx_organizations_created_by
    on public.organizations (created_by)
    where created_by is not null;

create table if not exists public.organization_members (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    user_id uuid references auth.users(id) on delete cascade,
    invited_email text not null
        check (char_length(trim(invited_email)) between 3 and 320 and position('@' in invited_email) > 1),
    role text not null
        check (role in ('owner', 'admin', 'engineer', 'viewer')),
    created_at timestamptz not null default now()
);

create unique index if not exists idx_organization_members_org_user_uniq
    on public.organization_members (organization_id, user_id)
    where user_id is not null;

create unique index if not exists idx_organization_members_org_email_uniq
    on public.organization_members (organization_id, lower(trim(invited_email)));

create index if not exists idx_organization_members_user
    on public.organization_members (user_id, organization_id)
    where user_id is not null;

create index if not exists idx_organization_members_email_pending
    on public.organization_members (lower(trim(invited_email)))
    where user_id is null;

-- 3. Add optional organization_id to hybrid_projects -------------------------

alter table public.hybrid_projects
    add column if not exists organization_id uuid references public.organizations(id) on delete set null;

create index if not exists idx_hybrid_projects_org_updated
    on public.hybrid_projects (organization_id, updated_at desc)
    where organization_id is not null;

-- 4. Triggers ----------------------------------------------------------------

drop trigger if exists trg_organizations_updated_at on public.organizations;
create trigger trg_organizations_updated_at
    before update on public.organizations
    for each row
    execute function public.hybrid_set_updated_at();

-- 5. SECURITY DEFINER RLS helper functions -----------------------------------
-- All helpers run as SECURITY DEFINER with search_path = public to avoid
-- mutual RLS recursion (SQLSTATE 42P17) across organizations,
-- organization_members, hybrid_projects, and hybrid_project_members.

create or replace function public.org_is_creator(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_org_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.organizations o
            where o.id = p_org_id
              and o.created_by = (select auth.uid())
        );
$$;

create or replace function public.org_is_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_org_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.organization_members om
            where om.organization_id = p_org_id
              and om.user_id = (select auth.uid())
              and om.role in ('owner', 'admin', 'engineer', 'viewer')
        );
$$;

create or replace function public.org_is_owner(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_org_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.organization_members om
            where om.organization_id = p_org_id
              and om.user_id = (select auth.uid())
              and om.role = 'owner'
        );
$$;

create or replace function public.org_is_admin_or_owner(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_org_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.organization_members om
            where om.organization_id = p_org_id
              and om.user_id = (select auth.uid())
              and om.role in ('owner', 'admin')
        );
$$;

create or replace function public.org_can_write_project(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_org_id is not null
        and (select auth.uid()) is not null
        and exists (
            select 1
            from public.organization_members om
            where om.organization_id = p_org_id
              and om.user_id = (select auth.uid())
              and om.role in ('owner', 'admin', 'engineer')
        );
$$;

-- Update hybrid_* helpers so organization projects grant access by org role
-- while personal projects (organization_id is null) preserve Model 1 exactly.

create or replace function public.hybrid_can_read_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and (select auth.uid()) is not null
        and (
            public.hybrid_is_project_owner(p_project_id)
            or public.hybrid_is_project_member(p_project_id)
            or exists (
                select 1
                from public.hybrid_projects p
                where p.id = p_project_id
                  and p.organization_id is not null
                  and public.org_is_member(p.organization_id)
            )
        );
$$;

create or replace function public.hybrid_can_write_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select
        p_project_id is not null
        and (select auth.uid()) is not null
        and (
            public.hybrid_is_project_owner(p_project_id)
            or public.hybrid_is_project_editor(p_project_id)
            or exists (
                select 1
                from public.hybrid_projects p
                where p.id = p_project_id
                  and p.organization_id is not null
                  and public.org_can_write_project(p.organization_id)
            )
        );
$$;

create or replace function public.hybrid_can_manage_project_members(p_project_id uuid)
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
              and (
                  (p.organization_id is null and p.owner_id = (select auth.uid()))
                  or (p.organization_id is not null and public.org_is_admin_or_owner(p.organization_id))
              )
        );
$$;

create or replace function public.hybrid_can_admin_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select public.hybrid_can_manage_project_members(p_project_id);
$$;

create or replace function public.hybrid_project_org_id(p_project_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select p.organization_id
    from public.hybrid_projects p
    where p.id = p_project_id;
$$;

-- Claim pending organization invites matching verified JWT email.
create or replace function public.org_claim_pending_invites()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_user_id uuid;
    v_email text;
    v_claimed_count integer := 0;
begin
    v_user_id := auth.uid();
    v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));

    if v_user_id is null or v_email = '' then
        return 0;
    end if;

    update public.organization_members om
    set user_id = v_user_id
    where om.user_id is null
      and lower(trim(om.invited_email)) = v_email
      and not exists (
          select 1
          from public.organization_members existing
          where existing.organization_id = om.organization_id
            and existing.user_id = v_user_id
      );

    get diagnostics v_claimed_count = row_count;
    return coalesce(v_claimed_count, 0);
end;
$$;

revoke all on function public.org_is_creator(uuid) from public, anon;
revoke all on function public.org_is_member(uuid) from public, anon;
revoke all on function public.org_is_owner(uuid) from public, anon;
revoke all on function public.org_is_admin_or_owner(uuid) from public, anon;
revoke all on function public.org_can_write_project(uuid) from public, anon;
revoke all on function public.hybrid_can_manage_project_members(uuid) from public, anon;
revoke all on function public.hybrid_can_admin_project(uuid) from public, anon;
revoke all on function public.hybrid_project_org_id(uuid) from public, anon;
revoke all on function public.org_claim_pending_invites() from public, anon;

grant execute on function public.org_is_creator(uuid) to authenticated;
grant execute on function public.org_is_member(uuid) to authenticated;
grant execute on function public.org_is_owner(uuid) to authenticated;
grant execute on function public.org_is_admin_or_owner(uuid) to authenticated;
grant execute on function public.org_can_write_project(uuid) to authenticated;
grant execute on function public.hybrid_can_manage_project_members(uuid) to authenticated;
grant execute on function public.hybrid_can_admin_project(uuid) to authenticated;
grant execute on function public.hybrid_project_org_id(uuid) to authenticated;
grant execute on function public.org_claim_pending_invites() to authenticated;

-- 6. Table privileges & Row Level Security -----------------------------------

revoke all on public.organizations from public, anon;
revoke all on public.organization_members from public, anon;

grant select, insert, update, delete on public.organizations to authenticated;
grant select, insert, update, delete on public.organization_members to authenticated;

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

-- 6a. organizations policies
drop policy if exists "organizations_select_member" on public.organizations;
create policy "organizations_select_member" on public.organizations
    for select to authenticated
    using (
        public.org_is_member(id)
        or created_by = (select auth.uid())
    );

drop policy if exists "organizations_insert_creator" on public.organizations;
create policy "organizations_insert_creator" on public.organizations
    for insert to authenticated
    with check (
        created_by = (select auth.uid())
    );

drop policy if exists "organizations_update_admin_or_owner" on public.organizations;
create policy "organizations_update_admin_or_owner" on public.organizations
    for update to authenticated
    using (
        public.org_is_admin_or_owner(id)
    )
    with check (
        public.org_is_admin_or_owner(id)
    );

drop policy if exists "organizations_delete_owner" on public.organizations;
create policy "organizations_delete_owner" on public.organizations
    for delete to authenticated
    using (
        public.org_is_owner(id)
    );

-- 6b. organization_members policies
drop policy if exists "organization_members_select_member" on public.organization_members;
create policy "organization_members_select_member" on public.organization_members
    for select to authenticated
    using (
        public.org_is_member(organization_id)
        or user_id = (select auth.uid())
    );

drop policy if exists "organization_members_insert_admin_or_owner" on public.organization_members;
create policy "organization_members_insert_admin_or_owner" on public.organization_members
    for insert to authenticated
    with check (
        public.org_is_owner(organization_id)
        or (
            public.org_is_admin_or_owner(organization_id)
            and role <> 'owner'
        )
        or (
            public.org_is_creator(organization_id)
            and role = 'owner'
            and user_id = (select auth.uid())
        )
    );

drop policy if exists "organization_members_update_admin_or_owner" on public.organization_members;
create policy "organization_members_update_admin_or_owner" on public.organization_members
    for update to authenticated
    using (
        public.org_is_owner(organization_id)
        or (
            public.org_is_admin_or_owner(organization_id)
            and role <> 'owner'
        )
    )
    with check (
        public.org_is_owner(organization_id)
        or (
            public.org_is_admin_or_owner(organization_id)
            and role <> 'owner'
        )
    );

drop policy if exists "organization_members_delete_admin_or_owner" on public.organization_members;
create policy "organization_members_delete_admin_or_owner" on public.organization_members
    for delete to authenticated
    using (
        public.org_is_owner(organization_id)
        or (
            public.org_is_admin_or_owner(organization_id)
            and role <> 'owner'
        )
    );

-- 6c. Refresh hybrid_projects policies to support organizations while keeping
-- Model 1 personal projects (organization_id is null) identical to 0003.

drop policy if exists "hybrid_projects_select_access" on public.hybrid_projects;
create policy "hybrid_projects_select_access" on public.hybrid_projects
    for select to authenticated
    using (
        owner_id = (select auth.uid())
        or public.hybrid_is_project_member(id)
        or (
            organization_id is not null
            and public.org_is_member(organization_id)
        )
    );

drop policy if exists "hybrid_projects_insert_owner" on public.hybrid_projects;
create policy "hybrid_projects_insert_owner" on public.hybrid_projects
    for insert to authenticated
    with check (
        owner_id = (select auth.uid())
        and (
            organization_id is null
            or public.org_can_write_project(organization_id)
        )
    );

drop policy if exists "hybrid_projects_update_owner" on public.hybrid_projects;
create policy "hybrid_projects_update_owner" on public.hybrid_projects
    for update to authenticated
    using (
        (
            organization_id is null
            and owner_id = (select auth.uid())
        )
        or (
            organization_id is not null
            and public.org_is_admin_or_owner(organization_id)
        )
    )
    with check (
        (
            organization_id is null
            and owner_id = (select auth.uid())
        )
        or (
            organization_id is not null
            and public.org_is_admin_or_owner(organization_id)
        )
    );

drop policy if exists "hybrid_projects_update_editor" on public.hybrid_projects;
create policy "hybrid_projects_update_editor" on public.hybrid_projects
    for update to authenticated
    using (
        public.hybrid_is_project_editor(id)
        or (
            organization_id is not null
            and public.org_can_write_project(organization_id)
        )
    )
    with check (
        public.hybrid_matches_project_owner(id, owner_id)
        and (
            (
                organization_id is null
                and public.hybrid_project_org_id(id) is null
                and public.hybrid_is_project_editor(id)
            )
            or (
                organization_id is not null
                and organization_id = public.hybrid_project_org_id(id)
                and (
                    public.org_can_write_project(organization_id)
                    or public.hybrid_is_project_editor(id)
                )
            )
        )
    );

drop policy if exists "hybrid_projects_delete_owner" on public.hybrid_projects;
create policy "hybrid_projects_delete_owner" on public.hybrid_projects
    for delete to authenticated
    using (
        (
            organization_id is null
            and owner_id = (select auth.uid())
        )
        or (
            organization_id is not null
            and public.org_is_admin_or_owner(organization_id)
        )
    );

-- 6d. Refresh hybrid_project_members policies to use hybrid_can_manage_project_members

drop policy if exists "hybrid_project_members_select_owner_or_self" on public.hybrid_project_members;
create policy "hybrid_project_members_select_owner_or_self" on public.hybrid_project_members
    for select to authenticated
    using (
        public.hybrid_can_manage_project_members(project_id)
        or user_id = (select auth.uid())
    );

drop policy if exists "hybrid_project_members_insert_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_insert_owner" on public.hybrid_project_members
    for insert to authenticated
    with check (
        public.hybrid_can_manage_project_members(project_id)
    );

drop policy if exists "hybrid_project_members_update_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_update_owner" on public.hybrid_project_members
    for update to authenticated
    using (
        public.hybrid_can_manage_project_members(project_id)
    )
    with check (
        public.hybrid_can_manage_project_members(project_id)
    );

drop policy if exists "hybrid_project_members_delete_owner" on public.hybrid_project_members;
create policy "hybrid_project_members_delete_owner" on public.hybrid_project_members
    for delete to authenticated
    using (
        public.hybrid_can_manage_project_members(project_id)
    );

commit;
