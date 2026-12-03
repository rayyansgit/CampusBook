-- Undo 20261207000014_complaint_admin.sql
drop function if exists public.take_out_of_service(uuid, timestamptz, timestamptz, text, int);
drop function if exists public.bookings_in_period(uuid, timestamptz, timestamptz);
drop function if exists public.add_complaint_note(uuid, text);
drop function if exists public.set_complaint_type(uuid, uuid);
