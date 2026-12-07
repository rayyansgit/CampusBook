-- Undo 20261207000005_admin_bookings.sql. Then re-run 20261207000004 (mark_attendance) and get_availability from 20261118000004.
drop function if exists public.admin_cancel_booking(uuid, text);
drop function if exists public.admin_place_block(uuid, timestamptz, timestamptz, text);
drop function if exists public.admin_create_booking(text, uuid, timestamptz, timestamptz, int, text);
alter table bookings drop column if exists is_block cascade;
