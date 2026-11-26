-- 0008 Check-in and automatic no-show (FR-BKG-15) + the background job runner. Owner: Person D.
-- Undo: rollback/20261207000004_down.sql

alter table bookings add column if not exists checked_in_at timestamptz;

-- checkin_since: bookings that started before this feature existed are never marked No-Show.
insert into app_settings(key, value) values
  ('checkin_before_minutes', '15'), ('checkin_after_minutes', '15'), ('checkin_required', 'true'),
  ('checkin_since', now()::text)
on conflict (key) do nothing;

create or replace function public.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from app_settings where key = p_key), p_default);
$$;

create or replace function public.check_in(p_booking uuid) returns bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  select * into v_row from bookings where id = p_booking for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.user_id is distinct from auth.uid() then raise exception 'FORBIDDEN'; end if;
  if v_row.status <> 'confirmed' then raise exception 'CHECKIN_NOT_CONFIRMED'; end if;
  if now() < v_row.start_at - make_interval(mins => setting_int('checkin_before_minutes', 15)) then raise exception 'CHECKIN_TOO_EARLY'; end if;
  if now() > v_row.start_at + make_interval(mins => setting_int('checkin_after_minutes', 15)) then raise exception 'CHECKIN_CLOSED'; end if;
  update bookings set checked_in_at = coalesce(checked_in_at, now()) where id = p_booking returning * into v_row;
  return v_row;
end $$;

-- An admin can correct the automatic result, e.g. the user was there but forgot to check in.
create or replace function public.admin_set_attendance(p_booking uuid, p_status booking_status) returns bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('completed','no_show') then raise exception 'INVALID_STATUS'; end if;
  update bookings set status = p_status
   where id = p_booking and status in ('confirmed','completed','no_show') and start_at <= now()
   returning * into v_row;
  if not found then raise exception 'NOT_FOUND'; end if;
  return v_row;
end $$;

-- Confirmed bookings become No-Show after the grace period without a check-in, or Completed at the end.
create or replace function public.mark_attendance() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_after    interval := make_interval(mins => setting_int('checkin_after_minutes', 15));
  v_required boolean  := coalesce((select value from app_settings where key = 'checkin_required'), 'true') = 'true';
  v_since    timestamptz := coalesce((select value::timestamptz from app_settings where key = 'checkin_since'), now());
begin
  if v_required then
    update bookings set status = 'no_show'
     where status = 'confirmed' and checked_in_at is null and start_at >= v_since and start_at + v_after < now();
  end if;
  update bookings set status = 'completed' where status = 'confirmed' and end_at <= now();
end $$;

-- Everything time-driven runs from here, every minute. Later migrations add steps by replacing this function.
-- It is idempotent, so the app may also call it when pg_cron is not available.
create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform mark_attendance();
end $$;

-- Schedules a job if pg_cron exists; otherwise does nothing (the app's own calls still keep things moving).
create or replace function public.schedule_job(p_name text, p_cron text, p_sql text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute format('select cron.schedule(%L, %L, %L)', p_name, p_cron, p_sql);
  end if;
end $$;

do $$ begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron not available (%): enable it under Database > Extensions, then re-run this file', sqlerrm;
end $$;

revoke all on function public.check_in(uuid), public.admin_set_attendance(uuid, booking_status), public.run_housekeeping() from public, anon;
revoke all on function public.mark_attendance(), public.schedule_job(text, text, text), public.setting_int(text, int) from public, anon, authenticated;
grant execute on function public.check_in(uuid), public.admin_set_attendance(uuid, booking_status), public.run_housekeeping() to authenticated;

select public.schedule_job('campusbook-housekeeping', '* * * * *', 'select public.run_housekeeping()');
