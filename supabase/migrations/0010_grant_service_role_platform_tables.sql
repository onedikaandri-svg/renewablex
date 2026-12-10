-- Ensure Supabase service_role explicitly has full privileges on all platform admin tables.

begin;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        grant all on table
            public.platform_roles,
            public.platform_audit_logs,
            public.user_feedback,
            public.user_account_status,
            public.platform_simulation_errors
        to service_role;
    end if;
end $$;

commit;
