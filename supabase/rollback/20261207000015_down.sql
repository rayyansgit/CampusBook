-- Undo 20261207000015_complaint_history.sql
drop function if exists public.mark_duplicate(uuid, uuid);
alter table complaints drop column if exists duplicate_of;
