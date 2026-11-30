-- Undo 20261207000021_quotas.sql. Run this, then re-run 20261207000008 (book_internal without quotas)
-- and 20261207000002 (preview_series) straight away.
drop function if exists public.quota_check(bookings);
drop function if exists public.quota_used(quota_rules, uuid, timestamptz);
drop function if exists public.quota_rules_for(uuid, uuid);
drop function if exists public.week_start(date);
drop table if exists quota_exemptions;
drop table if exists quota_rules;
delete from app_settings where key = 'week_starts_on';
