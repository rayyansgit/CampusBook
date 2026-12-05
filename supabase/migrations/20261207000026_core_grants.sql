-- 0030 Explicit grants on the Sprint 1 tables. Owner: Person A.
-- Older Supabase projects gave signed-in users access to every new table by default; newer ones do not, so a
-- fresh install failed with "permission denied for table resources". RLS (0003) still decides which rows.
-- Undo: rollback/20261207000026_down.sql
grant usage on schema public to anon, authenticated, service_role;
grant select on allowed_domains to anon;
grant select on app_settings, profiles, bookings to authenticated;
grant select, insert, update, delete on allowed_domains, categories, resources, blackouts to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
