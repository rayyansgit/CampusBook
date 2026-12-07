-- Undo 20261207000008_waitlist_offers.sql. Then re-run 20261207000001 (book_internal), 20261207000003 (change_booking)
-- and get_availability from 20261207000005.
drop trigger if exists booking_freed on bookings;
create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$ begin perform mark_attendance(); perform check_pending_requests(); end $$;
drop function if exists public.check_waitlist();
drop function if exists public.on_booking_freed();
drop function if exists public.offer_waitlist(uuid);
drop function if exists public.booking_guard(uuid, resources, timestamptz, timestamptz);
delete from app_settings where key in ('claim_window_minutes','claim_window_short_minutes','claim_short_within_hours');
