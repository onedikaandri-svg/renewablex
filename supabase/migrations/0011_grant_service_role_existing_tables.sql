-- Ensure Supabase service_role explicitly has privileges on existing
-- organization, hybrid project, simulation, and activity tables read by /api/admin/*.

begin;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'service_role') then
        grant all on table
            public.organizations,
            public.organization_members,
            public.hybrid_projects,
            public.hybrid_project_members,
            public.hybrid_simulation_runs,
            public.hybrid_analysis_artifacts,
            public.project_comments,
            public.project_activity_logs
        to service_role;
    end if;
end $$;

commit;
