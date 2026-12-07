-- Undo 20261207000022_quota_admin.sql
drop trigger if exists audit_quota_exemptions on quota_exemptions;
drop trigger if exists audit_quota_rules on quota_rules;
drop function if exists public.set_setting(text, text);
drop function if exists public.my_quotas(uuid, timestamptz);
