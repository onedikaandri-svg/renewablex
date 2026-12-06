-- RenewableX Hybrid Invite Claim RPC (Stage 10, Brief 1A)
-- Allows newly registered or signed-in users to claim pending project invites
-- matching their verified JWT email in public.hybrid_project_members.
-- Idempotent migration compatible with Supabase Cloud and local PostgreSQL 13+.

begin;

create or replace function public.hybrid_claim_pending_invites()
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

    -- Claim only pending rows (user_id is null) matching the caller's JWT email.
    -- Skip rows where the caller is already a member of the same project.
    update public.hybrid_project_members m
    set user_id = v_user_id
    where m.user_id is null
      and lower(trim(m.invited_email)) = v_email
      and not exists (
          select 1
          from public.hybrid_project_members existing
          where existing.project_id = m.project_id
            and existing.user_id = v_user_id
      );

    get diagnostics v_claimed_count = row_count;
    return coalesce(v_claimed_count, 0);
end;
$$;

revoke all on function public.hybrid_claim_pending_invites() from public, anon;
grant execute on function public.hybrid_claim_pending_invites() to authenticated;

commit;
