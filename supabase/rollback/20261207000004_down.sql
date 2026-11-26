-- Undo 20261207000004_check_in.sql
do $$ begin perform cron.unschedule('campusbook-housekeeping'); exception when others then null; end $$;
drop function if exists public.run_housekeeping();
drop function if exists public.mark_attendance();
drop function if exists public.admin_set_attendance(uuid, booking_status);
drop function if exists public.check_in(uuid);
drop function if exists public.schedule_job(text, text, text);
drop function if exists public.setting_int(text, int);
alter table bookings drop column if exists checked_in_at;
delete from app_settings where key in ('checkin_before_minutes','checkin_after_minutes','checkin_required','checkin_since');
