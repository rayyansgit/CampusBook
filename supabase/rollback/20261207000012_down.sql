-- Undo 20261207000012_review_summary.sql
drop trigger if exists audit_reviews on reviews;
drop function if exists public.hide_review(uuid, boolean);
drop function if exists public.edit_review(uuid, int, text);
drop function if exists public.resource_rating(uuid);
delete from app_settings where key = 'review_edit_hours';
