-- Undo 20261207000019_reminders_alerts.sql
create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('campusbook.system', 'on', true);
  perform mark_attendance();
  perform check_pending_requests();
  perform check_waitlist();
  perform set_config('campusbook.system', 'off', true);
end $$;
drop trigger if exists complaint_notify_status on complaints;
drop trigger if exists complaint_notify_new on complaints;
drop trigger if exists booking_admin_urgent on bookings;
drop trigger if exists booking_admin_alert on bookings;
drop trigger if exists booking_completed on bookings;
drop function if exists public.set_my_notifications(boolean, text);
drop function if exists public.send_admin_digest();
drop function if exists public.on_complaint_event();
drop function if exists public.on_request_for_admins();
drop function if exists public.notify_admins(text, text, text, text, text, boolean);
drop function if exists public.on_booking_completed();
drop function if exists public.send_reminders();
alter table profiles drop column if exists admin_alerts;
alter table profiles drop column if exists reminders_on;
alter table categories drop column if exists reminder_hours;
delete from app_settings where key = 'digest_hour';
