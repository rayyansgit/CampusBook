-- Undo 20261207000018_booking_emails.sql
drop trigger if exists waitlist_notify on waitlist_entries;
drop trigger if exists resource_notify on resources;
drop trigger if exists blackout_notify on blackouts;
drop trigger if exists booking_notify_status on bookings;
drop trigger if exists booking_notify_insert on bookings;
drop function if exists public.on_waitlist_event();
drop function if exists public.on_resource_closed();
drop function if exists public.on_blackout_added();
drop function if exists public.notify_affected(uuid, timestamptz, timestamptz, text, text);
drop function if exists public.on_booking_event();
drop function if exists public.notify_booking(uuid, text, text, text);
drop function if exists public.booking_text(bookings);
drop function if exists public.resource_place(uuid);
drop function if exists public.fmt_when(timestamptz, timestamptz);
