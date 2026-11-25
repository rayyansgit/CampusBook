-- 0007 Edit or cancel part of a series (FR-BKG-13, SRS "Recurring Bookings" recommendation). Owner: Person D.
-- Scope: 'one' = this occurrence, 'following' = this and all later ones (splits the series here),
-- 'all' = every future occurrence. Occurrences already past are never altered.
-- Undo: rollback/20261207000003_down.sql

create or replace function public.cancel_series(p_booking uuid, p_scope text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_b bookings;
  v_n int;
begin
  select * into v_b from bookings where id = p_booking;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_b.user_id <> auth.uid() and not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_scope not in ('one','following','all') then raise exception 'INVALID_SCOPE'; end if;
  if p_scope = 'one' or v_b.series_id is null then
    perform cancel_booking(p_booking);
    return 1;
  end if;
  update bookings set status = 'cancelled'
   where series_id = v_b.series_id and user_id = v_b.user_id
     and status in ('pending_approval','confirmed') and start_at > now()
     and (p_scope = 'all' or start_at >= v_b.start_at);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'NOT_CANCELLABLE'; end if;
  return v_n;
end $$;

-- Moves every occurrence in scope to a new time of day on its own date. All or nothing: if one date
-- cannot move, the exception names it and nothing changes.
create or replace function public.change_series(p_booking uuid, p_scope text, p_start time, p_end time)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_tz     text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_b      bookings;
  v_x      bookings;
  v_new    bookings;
  v_rows   bookings[];
  v_day    date;
  v_series uuid;
  v_n      int := 0;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select * into v_b from bookings where id = p_booking;
  if not found or v_b.series_id is null then raise exception 'NOT_FOUND'; end if;
  if v_b.user_id <> auth.uid() then raise exception 'FORBIDDEN'; end if;
  if p_scope not in ('following','all') then raise exception 'INVALID_SCOPE'; end if;
  if p_end <= p_start then raise exception 'INVALID_RANGE'; end if;

  -- remember the occurrences, then free ALL their old slots before booking the new ones
  perform 1 from bookings where series_id = v_b.series_id for update;
  select array_agg(b order by b.start_at) into v_rows from bookings b
   where b.series_id = v_b.series_id and b.user_id = v_b.user_id
     and b.status in ('pending_approval','confirmed') and b.start_at > now()
     and (p_scope = 'all' or b.start_at >= v_b.start_at);
  if v_rows is null then raise exception 'NOT_CANCELLABLE'; end if;
  update bookings set status = 'cancelled', decision_reason = 'Series moved to a new time'
   where id in (select (r).id from unnest(v_rows) r);

  v_series := v_b.series_id;
  if p_scope = 'following' then
    v_day := (v_b.start_at at time zone v_tz)::date;
    insert into booking_series (user_id, resource_id, freq, weekdays, first_date, until_date, occurrences,
                                start_time, end_time, attendees, purpose)
    select user_id, resource_id, freq, weekdays, v_day, until_date, occurrences, p_start, p_end, attendees, purpose
      from booking_series where id = v_b.series_id returning id into v_series;
    -- the old half now ends the day before the split (it can become empty when splitting at its first date)
    update booking_series set until_date = greatest(first_date, v_day - 1) where id = v_b.series_id;
  else
    update booking_series set start_time = p_start, end_time = p_end where id = v_b.series_id;
  end if;

  foreach v_x in array v_rows loop
    v_day := (v_x.start_at at time zone v_tz)::date;
    begin
      v_new := book_internal(v_x.user_id, v_x.resource_id, (v_day + p_start) at time zone v_tz,
                             (v_day + p_end) at time zone v_tz, v_x.attendees, v_x.purpose);
    exception when others then
      raise exception 'SERIES_CONFLICT % %', v_day, sqlerrm;
    end;
    update bookings set series_id = v_series, changed_from = v_x.id where id = v_new.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- change_booking (FR-BKG-10) on one occurrence keeps it in its series.
create or replace function public.change_booking(p_booking uuid, p_start timestamptz, p_end timestamptz)
returns bookings
language plpgsql security definer set search_path = public as $$
declare
  v_old bookings;
  v_new bookings;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select * into v_old from bookings where id = p_booking for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_old.user_id <> auth.uid() then raise exception 'FORBIDDEN'; end if;
  if v_old.status not in ('pending_approval','confirmed') then raise exception 'NOT_CANCELLABLE'; end if;
  if v_old.start_at <= now() then raise exception 'ALREADY_STARTED'; end if;
  if v_old.start_at = p_start and v_old.end_at = p_end then raise exception 'NO_CHANGE'; end if;

  update bookings set status = 'cancelled', decision_reason = 'Moved to a new time' where id = v_old.id;
  v_new := book_internal(v_old.user_id, v_old.resource_id, p_start, p_end, v_old.attendees, v_old.purpose);
  update bookings set changed_from = v_old.id, series_id = v_old.series_id where id = v_new.id returning * into v_new;
  return v_new;
end $$;

revoke all on function public.cancel_series(uuid, text), public.change_series(uuid, text, time, time) from public, anon;
grant execute on function public.cancel_series(uuid, text), public.change_series(uuid, text, time, time) to authenticated;
