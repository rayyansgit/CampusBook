-- Undo 20261207000001_change_booking.sql. Restores create_booking by re-running 20261118000004.
drop function if exists public.change_booking(uuid, timestamptz, timestamptz);
drop function if exists public.create_booking(uuid, timestamptz, timestamptz, int, text);
drop function if exists public.book_internal(uuid, uuid, timestamptz, timestamptz, int, text, boolean);
alter table bookings drop column if exists created_by;
alter table bookings drop column if exists changed_from;
-- then run supabase/migrations/20261118000004_booking_functions.sql again to bring back create_booking
