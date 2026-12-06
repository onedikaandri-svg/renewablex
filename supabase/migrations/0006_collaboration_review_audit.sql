-- Migration 0006: Collaboration, Review/ACC Workflow, Comments, Audit Trail,
-- Invite Links, Client Share Links, Organization Profiles, and Notifications.
-- Builds on 0003_hybrid_persistence.sql and 0005_organizations.sql while keeping
-- personal projects (organization_id is null) backward-compatible.

begin;

-- 1. Extend public.hybrid_projects with workflow, revision, and template columns

alter table public.hybrid_projects
    add column if not exists status text not null default 'draft',
    add column if not exists revision integer not null default 1,
    add column if not exists last_edited_by uuid references auth.users(id) on delete set null,
    add column if not exists last_edited_by_email text,
    add column if not exists submitted_for_review_by uuid references auth.users(id) on delete set null,
    add column if not exists submitted_for_review_at timestamptz,
    add column if not exists approved_by uuid references auth.users(id) on delete set null,
    add column if not exists approved_at timestamptz,
    add column if not exists approved_run_id uuid references public.hybrid_simulation_runs(id) on delete set null,
    add column if not exists review_note text,
    add column if not exists is_org_template boolean not null default false;

do $$
begin
    alter table public.hybrid_projects
        add constraint chk_hybrid_projects_status
        check (status in ('draft', 'in_review', 'changes_requested', 'approved'));
exception
    when duplicate_object then null;
end $$;

do $$
begin
    alter table public.hybrid_projects
        add constraint chk_hybrid_projects_revision
        check (revision >= 1);
exception
    when duplicate_object then null;
end $$;

create index if not exists idx_hybrid_projects_org_status
    on public.hybrid_projects (organization_id, status, updated_at desc)
    where organization_id is not null;

-- 2. Contextual Project Comments

create table if not exists public.project_comments (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.hybrid_projects(id) on delete cascade,
    parent_id uuid references public.project_comments(id) on delete cascade,
    step_key text not null default 'general'
        check (step_key in ('general', 'location', 'load', 'system', 'ems', 'economics', 'run', 'results', 'compare', 'export')),
    author_id uuid not null references auth.users(id) on delete cascade,
    author_email text not null check (char_length(trim(author_email)) between 3 and 320),
    body text not null check (char_length(trim(body)) between 1 and 4000),
    resolved boolean not null default false,
    resolved_by uuid references auth.users(id) on delete set null,
    resolved_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_project_comments_project_created
    on public.project_comments (project_id, created_at asc);

create index if not exists idx_project_comments_project_step_resolved
    on public.project_comments (project_id, step_key, resolved);

drop trigger if exists trg_project_comments_updated_at on public.project_comments;
create trigger trg_project_comments_updated_at
    before update on public.project_comments
    for each row
    execute function public.hybrid_set_updated_at();

revoke all on public.project_comments from public, anon;
grant select, insert, update, delete on public.project_comments to authenticated;

alter table public.project_comments enable row level security;

drop policy if exists "project_comments_select_member" on public.project_comments;
create policy "project_comments_select_member" on public.project_comments
    for select to authenticated
    using (
        public.hybrid_can_read_project(project_id)
    );

drop policy if exists "project_comments_insert_reader" on public.project_comments;
create policy "project_comments_insert_reader" on public.project_comments
    for insert to authenticated
    with check (
        author_id = (select auth.uid())
        and public.hybrid_can_read_project(project_id)
    );

drop policy if exists "project_comments_update_author_or_writer" on public.project_comments;
create policy "project_comments_update_author_or_writer" on public.project_comments
    for update to authenticated
    using (
        author_id = (select auth.uid())
        or public.hybrid_can_write_project(project_id)
    )
    with check (
        author_id = (select auth.uid())
        or public.hybrid_can_write_project(project_id)
    );

drop policy if exists "project_comments_delete_author_or_admin" on public.project_comments;
create policy "project_comments_delete_author_or_admin" on public.project_comments
    for delete to authenticated
    using (
        author_id = (select auth.uid())
        or public.hybrid_can_admin_project(project_id)
    );

-- 3. Append-Only Activity & Audit Trail

create table if not exists public.project_activity_logs (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid references public.organizations(id) on delete cascade,
    project_id uuid references public.hybrid_projects(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    actor_email text,
    action text not null check (action in (
        'project_created',
        'project_updated',
        'simulation_run',
        'submitted_for_review',
        'approved',
        'changes_requested',
        'reopened_revision',
        'comment_added',
        'comment_resolved',
        'member_invited',
        'member_role_changed',
        'member_removed',
        'workspace_moved',
        'invite_link_created',
        'invite_link_revoked',
        'org_profile_updated',
        'ownership_transferred',
        'member_left'
    )),
    metadata_json jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    constraint chk_project_activity_logs_scope
        check (organization_id is not null or project_id is not null)
);

create index if not exists idx_project_activity_logs_project
    on public.project_activity_logs (project_id, created_at desc)
    where project_id is not null;

create index if not exists idx_project_activity_logs_org
    on public.project_activity_logs (organization_id, created_at desc)
    where organization_id is not null;

revoke all on public.project_activity_logs from public, anon;
grant select, insert on public.project_activity_logs to authenticated;

alter table public.project_activity_logs enable row level security;

drop policy if exists "project_activity_logs_select_access" on public.project_activity_logs;
create policy "project_activity_logs_select_access" on public.project_activity_logs
    for select to authenticated
    using (
        (project_id is not null and public.hybrid_can_read_project(project_id))
        or (organization_id is not null and public.org_is_member(organization_id))
    );

drop policy if exists "project_activity_logs_insert_actor" on public.project_activity_logs;
create policy "project_activity_logs_insert_actor" on public.project_activity_logs
    for insert to authenticated
    with check (
        actor_id = (select auth.uid())
        and (
            (project_id is not null and public.hybrid_can_read_project(project_id))
            or (organization_id is not null and public.org_is_member(organization_id))
        )
    );

-- 4. Organization Invite Links

create table if not exists public.organization_invite_links (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    token text not null unique check (char_length(token) between 24 and 128),
    role text not null check (role in ('admin', 'engineer', 'viewer')),
    created_by uuid references auth.users(id) on delete set null,
    expires_at timestamptz not null default (now() + interval '7 days'),
    max_uses integer check (max_uses is null or max_uses >= 1),
    use_count integer not null default 0 check (use_count >= 0),
    revoked_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_organization_invite_links_org
    on public.organization_invite_links (organization_id, created_at desc);

revoke all on public.organization_invite_links from public, anon;
grant select, insert, update, delete on public.organization_invite_links to authenticated;

alter table public.organization_invite_links enable row level security;

drop policy if exists "organization_invite_links_admin_all" on public.organization_invite_links;
create policy "organization_invite_links_admin_all" on public.organization_invite_links
    for all to authenticated
    using (
        public.org_is_admin_or_owner(organization_id)
    )
    with check (
        public.org_is_admin_or_owner(organization_id)
    );

-- 5. Client Read-Only Share Links

create table if not exists public.project_share_links (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.hybrid_projects(id) on delete cascade,
    token text not null unique check (char_length(token) between 24 and 128),
    label text,
    edition text not null default 'client' check (edition in ('client')),
    created_by uuid references auth.users(id) on delete set null,
    expires_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_project_share_links_project
    on public.project_share_links (project_id, created_at desc);

revoke all on public.project_share_links from public, anon;
grant select, insert, update, delete on public.project_share_links to authenticated;

alter table public.project_share_links enable row level security;

drop policy if exists "project_share_links_admin_all" on public.project_share_links;
create policy "project_share_links_admin_all" on public.project_share_links
    for all to authenticated
    using (
        public.hybrid_can_admin_project(project_id)
    )
    with check (
        public.hybrid_can_admin_project(project_id)
    );

-- 6. Organization Profiles (Shared Branding & Report Defaults)

create table if not exists public.organization_profiles (
    organization_id uuid primary key references public.organizations(id) on delete cascade,
    legal_name text check (legal_name is null or char_length(trim(legal_name)) <= 160),
    address text check (address is null or char_length(address) <= 500),
    logo_storage_path text,
    default_prepared_by text check (default_prepared_by is null or char_length(default_prepared_by) <= 120),
    default_footer_note text check (default_footer_note is null or char_length(default_footer_note) <= 500),
    default_currency_code text not null default 'IDR' check (default_currency_code in ('IDR', 'USD', 'JPY')),
    updated_at timestamptz not null default now()
);

drop trigger if exists trg_organization_profiles_updated_at on public.organization_profiles;
create trigger trg_organization_profiles_updated_at
    before update on public.organization_profiles
    for each row
    execute function public.hybrid_set_updated_at();

revoke all on public.organization_profiles from public, anon;
grant select, insert, update, delete on public.organization_profiles to authenticated;

alter table public.organization_profiles enable row level security;

drop policy if exists "organization_profiles_select_member" on public.organization_profiles;
create policy "organization_profiles_select_member" on public.organization_profiles
    for select to authenticated
    using (
        public.org_is_member(organization_id)
    );

drop policy if exists "organization_profiles_insert_admin" on public.organization_profiles;
create policy "organization_profiles_insert_admin" on public.organization_profiles
    for insert to authenticated
    with check (
        public.org_is_admin_or_owner(organization_id)
    );

drop policy if exists "organization_profiles_update_admin" on public.organization_profiles;
create policy "organization_profiles_update_admin" on public.organization_profiles
    for update to authenticated
    using (
        public.org_is_admin_or_owner(organization_id)
    )
    with check (
        public.org_is_admin_or_owner(organization_id)
    );

drop policy if exists "organization_profiles_delete_admin" on public.organization_profiles;
create policy "organization_profiles_delete_admin" on public.organization_profiles
    for delete to authenticated
    using (
        public.org_is_admin_or_owner(organization_id)
    );

-- 7. In-App User Notifications

create table if not exists public.user_notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    organization_id uuid references public.organizations(id) on delete cascade,
    project_id uuid references public.hybrid_projects(id) on delete cascade,
    kind text not null check (kind in (
        'invite_received',
        'review_requested',
        'project_approved',
        'changes_requested',
        'comment_added'
    )),
    title text not null check (char_length(trim(title)) between 1 and 200),
    body text check (body is null or char_length(body) <= 1000),
    read_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists idx_user_notifications_user_created
    on public.user_notifications (user_id, created_at desc);

create index if not exists idx_user_notifications_user_unread
    on public.user_notifications (user_id, created_at desc)
    where read_at is null;

revoke all on public.user_notifications from public, anon;
grant select, insert, update, delete on public.user_notifications to authenticated;

alter table public.user_notifications enable row level security;

drop policy if exists "user_notifications_select_self" on public.user_notifications;
create policy "user_notifications_select_self" on public.user_notifications
    for select to authenticated
    using (
        user_id = (select auth.uid())
    );

drop policy if exists "user_notifications_insert_scoped" on public.user_notifications;
create policy "user_notifications_insert_scoped" on public.user_notifications
    for insert to authenticated
    with check (
        user_id = (select auth.uid())
        or (project_id is not null and public.hybrid_can_read_project(project_id))
        or (organization_id is not null and public.org_is_member(organization_id))
    );

drop policy if exists "user_notifications_update_self" on public.user_notifications;
create policy "user_notifications_update_self" on public.user_notifications
    for update to authenticated
    using (
        user_id = (select auth.uid())
    )
    with check (
        user_id = (select auth.uid())
    );

drop policy if exists "user_notifications_delete_self" on public.user_notifications;
create policy "user_notifications_delete_self" on public.user_notifications
    for delete to authenticated
    using (
        user_id = (select auth.uid())
    );

-- 8. Project Lock & Revision Trigger + Workflow RPCs

create or replace function public.hybrid_guard_collaboration()
returns trigger
language plpgsql
set search_path = public
as $$
declare
    v_bypass boolean;
    v_content_changed boolean;
    v_email text;
begin
    v_bypass := current_setting('app.bypass_project_lock', true) = 'on';

    v_content_changed :=
        new.config_json is distinct from old.config_json
        or new.project_name is distinct from old.project_name
        or new.proposal_meta_json is distinct from old.proposal_meta_json
        or new.is_org_template is distinct from old.is_org_template;

    if not v_bypass and current_user in ('authenticated', 'anon') then
        if old.status in ('in_review', 'approved') and v_content_changed then
            raise exception 'PROJECT_LOCKED_FOR_REVIEW_OR_APPROVAL'
                using errcode = '42501';
        end if;

        if new.status is distinct from old.status then
            raise exception 'USE_WORKFLOW_RPC_FOR_STATUS_CHANGE'
                using errcode = '42501';
        end if;
    end if;

    if not v_bypass and old.status in ('draft', 'changes_requested') and v_content_changed then
        if new.revision = old.revision then
            new.revision := old.revision + 1;
        end if;
        if (select auth.uid()) is not null then
            new.last_edited_by := (select auth.uid());
            v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
            if v_email <> '' then
                new.last_edited_by_email := v_email;
            end if;
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists trg_hybrid_projects_guard_collaboration on public.hybrid_projects;
create trigger trg_hybrid_projects_guard_collaboration
    before update on public.hybrid_projects
    for each row
    execute function public.hybrid_guard_collaboration();

-- 8a. Submit project for review (draft or changes_requested -> in_review)
create or replace function public.hybrid_submit_for_review(
    p_project_id uuid,
    p_note text default null
)
returns public.hybrid_projects
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_project public.hybrid_projects;
    v_note text;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if not public.hybrid_can_write_project(p_project_id) then
        raise exception 'Permission denied to submit project for review' using errcode = '42501';
    end if;

    select * into v_project
    from public.hybrid_projects
    where id = p_project_id
    for update;

    if not found then
        raise exception 'Project not found' using errcode = 'P0002';
    end if;

    if v_project.status not in ('draft', 'changes_requested') then
        raise exception 'INVALID_PROJECT_STATUS_TRANSITION' using errcode = 'P0001';
    end if;

    v_note := nullif(trim(coalesce(p_note, '')), '');
    v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '');

    perform set_config('app.bypass_project_lock', 'on', true);

    update public.hybrid_projects
    set
        status = 'in_review',
        submitted_for_review_by = v_uid,
        submitted_for_review_at = now(),
        review_note = coalesce(v_note, review_note)
    where id = p_project_id
    returning * into v_project;

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        v_project.organization_id,
        v_project.id,
        v_uid,
        v_email,
        'submitted_for_review',
        jsonb_build_object('revision', v_project.revision, 'note', v_note)
    );

    return v_project;
end;
$$;

-- 8b. Decide review (in_review -> approved or changes_requested)
-- Only organization owner/admin (or personal project owner) may approve or request changes.
create or replace function public.hybrid_decide_review(
    p_project_id uuid,
    p_decision text,
    p_note text default null,
    p_approved_run_id uuid default null
)
returns public.hybrid_projects
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_project public.hybrid_projects;
    v_note text;
    v_run_exists boolean;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if p_decision not in ('approved', 'changes_requested') then
        raise exception 'INVALID_REVIEW_DECISION' using errcode = '22023';
    end if;

    select * into v_project
    from public.hybrid_projects
    where id = p_project_id
    for update;

    if not found then
        raise exception 'Project not found' using errcode = 'P0002';
    end if;

    if v_project.organization_id is not null then
        if not public.org_is_admin_or_owner(v_project.organization_id) then
            raise exception 'Only organization owner or admin can decide project review' using errcode = '42501';
        end if;
    else
        if v_project.owner_id <> v_uid then
            raise exception 'Only project owner can decide project review' using errcode = '42501';
        end if;
    end if;

    if v_project.status <> 'in_review' then
        raise exception 'INVALID_PROJECT_STATUS_TRANSITION' using errcode = 'P0001';
    end if;

    if p_decision = 'approved' and p_approved_run_id is not null then
        select exists (
            select 1
            from public.hybrid_simulation_runs r
            where r.id = p_approved_run_id
              and r.project_id = p_project_id
        ) into v_run_exists;
        if not v_run_exists then
            raise exception 'APPROVED_RUN_NOT_FOUND_FOR_PROJECT' using errcode = '22023';
        end if;
    end if;

    v_note := nullif(trim(coalesce(p_note, '')), '');
    v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '');

    perform set_config('app.bypass_project_lock', 'on', true);

    if p_decision = 'approved' then
        update public.hybrid_projects
        set
            status = 'approved',
            approved_by = v_uid,
            approved_at = now(),
            approved_run_id = p_approved_run_id,
            review_note = v_note
        where id = p_project_id
        returning * into v_project;
    else
        update public.hybrid_projects
        set
            status = 'changes_requested',
            approved_by = null,
            approved_at = null,
            approved_run_id = null,
            review_note = v_note
        where id = p_project_id
        returning * into v_project;
    end if;

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        v_project.organization_id,
        v_project.id,
        v_uid,
        v_email,
        p_decision,
        jsonb_build_object(
            'revision', v_project.revision,
            'approved_run_id', v_project.approved_run_id,
            'note', v_note
        )
    );

    return v_project;
end;
$$;

-- 8c. Reopen locked project into a new editable draft revision
create or replace function public.hybrid_reopen_project_revision(
    p_project_id uuid,
    p_note text default null
)
returns public.hybrid_projects
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_project public.hybrid_projects;
    v_note text;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if not public.hybrid_can_write_project(p_project_id) then
        raise exception 'Permission denied to reopen project revision' using errcode = '42501';
    end if;

    select * into v_project
    from public.hybrid_projects
    where id = p_project_id
    for update;

    if not found then
        raise exception 'Project not found' using errcode = 'P0002';
    end if;

    if v_project.status not in ('in_review', 'approved') then
        raise exception 'INVALID_PROJECT_STATUS_TRANSITION' using errcode = 'P0001';
    end if;

    v_note := nullif(trim(coalesce(p_note, '')), '');
    v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '');

    perform set_config('app.bypass_project_lock', 'on', true);

    update public.hybrid_projects
    set
        status = 'draft',
        revision = v_project.revision + 1,
        approved_by = null,
        approved_at = null,
        approved_run_id = null,
        review_note = coalesce(v_note, review_note),
        last_edited_by = v_uid,
        last_edited_by_email = coalesce(v_email, last_edited_by_email)
    where id = p_project_id
    returning * into v_project;

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        v_project.organization_id,
        v_project.id,
        v_uid,
        v_email,
        'reopened_revision',
        jsonb_build_object('revision', v_project.revision, 'note', v_note)
    );

    return v_project;
end;
$$;

-- 8d. Accept organization invite link
create or replace function public.org_accept_invite_link(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_link public.organization_invite_links;
    v_existing_member public.organization_members;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    select * into v_link
    from public.organization_invite_links
    where token = trim(coalesce(p_token, ''))
    for update;

    if not found
       or v_link.revoked_at is not null
       or v_link.expires_at <= now()
       or (v_link.max_uses is not null and v_link.use_count >= v_link.max_uses) then
        raise exception 'INVALID_OR_EXPIRED_TOKEN' using errcode = 'P0001';
    end if;

    v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
    if v_email = '' then
        v_email := v_uid::text || '@local.invalid';
    end if;

    select * into v_existing_member
    from public.organization_members
    where organization_id = v_link.organization_id
      and user_id = v_uid;

    if found then
        return v_link.organization_id;
    end if;

    select * into v_existing_member
    from public.organization_members
    where organization_id = v_link.organization_id
      and lower(trim(invited_email)) = v_email
      and user_id is null
    for update;

    if found then
        update public.organization_members
        set user_id = v_uid
        where id = v_existing_member.id;
    else
        insert into public.organization_members (
            organization_id,
            user_id,
            invited_email,
            role
        ) values (
            v_link.organization_id,
            v_uid,
            v_email,
            v_link.role
        );
    end if;

    update public.organization_invite_links
    set use_count = use_count + 1
    where id = v_link.id;

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        v_link.organization_id,
        null,
        v_uid,
        v_email,
        'member_invited',
        jsonb_build_object('via', 'invite_link', 'role', v_link.role)
    );

    return v_link.organization_id;
end;
$$;

-- 8e. Fetch safe client-edition snapshot via share link token (anon + authenticated)
create or replace function public.hybrid_get_shared_project_snapshot(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_link public.project_share_links;
    v_project public.hybrid_projects;
    v_profile public.organization_profiles;
    v_run public.hybrid_simulation_runs;
    v_has_profile boolean := false;
    v_has_run boolean := false;
begin
    select * into v_link
    from public.project_share_links
    where token = trim(coalesce(p_token, ''));

    if not found
       or v_link.revoked_at is not null
       or (v_link.expires_at is not null and v_link.expires_at <= now()) then
        raise exception 'INVALID_OR_EXPIRED_TOKEN' using errcode = 'P0001';
    end if;

    select * into v_project
    from public.hybrid_projects
    where id = v_link.project_id;

    if not found then
        raise exception 'Project not found' using errcode = 'P0002';
    end if;

    if v_project.organization_id is not null then
        select * into v_profile
        from public.organization_profiles
        where organization_id = v_project.organization_id;
        v_has_profile := found;
    end if;

    if v_project.approved_run_id is not null then
        select * into v_run
        from public.hybrid_simulation_runs
        where id = v_project.approved_run_id
          and project_id = v_project.id;
        v_has_run := found;
    end if;

    if not v_has_run then
        select * into v_run
        from public.hybrid_simulation_runs
        where project_id = v_project.id
        order by created_at desc
        limit 1;
        v_has_run := found;
    end if;

    return jsonb_build_object(
        'project_id', v_project.id,
        'project_name', v_project.project_name,
        'schema_version', v_project.schema_version,
        'status', v_project.status,
        'revision', v_project.revision,
        'approved_at', v_project.approved_at,
        'proposal_meta_json', v_project.proposal_meta_json,
        'updated_at', v_project.updated_at,
        'edition', v_link.edition,
        'label', v_link.label,
        'organization_profile', case
            when v_has_profile then jsonb_build_object(
                'legal_name', v_profile.legal_name,
                'address', v_profile.address,
                'default_prepared_by', v_profile.default_prepared_by,
                'default_footer_note', v_profile.default_footer_note
            )
            else null
        end,
        'simulation_run', case
            when v_has_run then jsonb_build_object(
                'id', v_run.id,
                'engine_version', v_run.engine_version,
                'contract_version', v_run.contract_version,
                'summary_json', v_run.summary_json,
                'created_at', v_run.created_at
            )
            else null
        end
    );
end;
$$;

-- 8f. Leave organization (blocks removing the last owner)
create or replace function public.org_leave_organization(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_member public.organization_members;
    v_owner_count integer;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    select * into v_member
    from public.organization_members
    where organization_id = p_org_id
      and user_id = v_uid
    for update;

    if not found then
        raise exception 'Membership not found' using errcode = 'P0002';
    end if;

    if v_member.role = 'owner' then
        select count(*) into v_owner_count
        from public.organization_members
        where organization_id = p_org_id
          and role = 'owner';

        if v_owner_count <= 1 then
            raise exception 'LAST_OWNER_CANNOT_LEAVE' using errcode = 'P0001';
        end if;
    end if;

    delete from public.organization_members
    where id = v_member.id;

    v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', v_member.invited_email))), '');

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        p_org_id,
        null,
        v_uid,
        v_email,
        'member_left',
        jsonb_build_object('previous_role', v_member.role)
    );
end;
$$;

-- 8g. Transfer organization ownership to an active member
create or replace function public.org_transfer_ownership(
    p_org_id uuid,
    p_target_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_uid uuid;
    v_email text;
    v_target public.organization_members;
begin
    v_uid := (select auth.uid());
    if v_uid is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    if not public.org_is_owner(p_org_id) then
        raise exception 'Only an organization owner can transfer ownership' using errcode = '42501';
    end if;

    if p_target_user_id is null or p_target_user_id = v_uid then
        raise exception 'INVALID_TARGET_OWNER' using errcode = '22023';
    end if;

    select * into v_target
    from public.organization_members
    where organization_id = p_org_id
      and user_id = p_target_user_id
    for update;

    if not found then
        raise exception 'Target user must be an active organization member' using errcode = 'P0002';
    end if;

    update public.organization_members
    set role = 'owner'
    where id = v_target.id;

    update public.organization_members
    set role = 'admin'
    where organization_id = p_org_id
      and user_id = v_uid;

    v_email := nullif(lower(trim(coalesce(auth.jwt() ->> 'email', ''))), '');

    insert into public.project_activity_logs (
        organization_id,
        project_id,
        actor_id,
        actor_email,
        action,
        metadata_json
    ) values (
        p_org_id,
        null,
        v_uid,
        v_email,
        'ownership_transferred',
        jsonb_build_object('target_user_id', p_target_user_id, 'target_email', v_target.invited_email)
    );
end;
$$;

-- 8h. Explicit function privileges
revoke all on function public.hybrid_submit_for_review(uuid, text) from public, anon;
revoke all on function public.hybrid_decide_review(uuid, text, text, uuid) from public, anon;
revoke all on function public.hybrid_reopen_project_revision(uuid, text) from public, anon;
revoke all on function public.org_accept_invite_link(text) from public, anon;
revoke all on function public.hybrid_get_shared_project_snapshot(text) from public;
revoke all on function public.org_leave_organization(uuid) from public, anon;
revoke all on function public.org_transfer_ownership(uuid, uuid) from public, anon;

grant execute on function public.hybrid_submit_for_review(uuid, text) to authenticated;
grant execute on function public.hybrid_decide_review(uuid, text, text, uuid) to authenticated;
grant execute on function public.hybrid_reopen_project_revision(uuid, text) to authenticated;
grant execute on function public.org_accept_invite_link(text) to authenticated;
grant execute on function public.hybrid_get_shared_project_snapshot(text) to anon, authenticated;
grant execute on function public.org_leave_organization(uuid) to authenticated;
grant execute on function public.org_transfer_ownership(uuid, uuid) to authenticated;

commit;
