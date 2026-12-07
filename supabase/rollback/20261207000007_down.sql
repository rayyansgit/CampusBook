-- Undo 20261207000007_waitlist.sql (deletes all waitlist entries).
drop function if exists public.my_waitlist();
drop function if exists public.waitlist_ahead(uuid, timestamptz, timestamptz);
drop function if exists public.join_waitlist(uuid, timestamptz, timestamptz, int, text);
drop function if exists public.booking_problem(uuid, uuid, timestamptz, timestamptz, int, text);
drop table if exists waitlist_entries;
