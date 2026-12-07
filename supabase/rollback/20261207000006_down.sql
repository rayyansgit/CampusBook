-- Undo 20261207000006_approval_deadlines.sql. Then re-run decide_booking from 20261118000004.
create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$ begin perform mark_attendance(); end $$;
drop function if exists public.check_pending_requests();
drop function if exists public.decide_series(uuid, boolean, text);
drop function if exists public.decide_booking(uuid, boolean, text);
alter table bookings drop column if exists alerted_at;
alter table bookings drop column if exists decided_at;
delete from app_settings where key = 'pending_alert_hours';
