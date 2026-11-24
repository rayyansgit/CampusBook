-- 0006 Recurring bookings (FR-BKG-11, 12, 14). Owner: Person D.
-- A series is a rule; each occurrence is an ordinary booking made through book_internal(),
-- so approval rules, blackouts, buffers (and later quotas) apply to every date on its own.
-- Undo: rollback/20261207000002_down.sql

create table if not exists booking_series (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id),
  resource_id uuid not null references resources(id),
  freq        text not null check (freq in ('daily','weekly')),
  weekdays    int[] not null default '{}',          -- ISO: 1 = Monday ... 7 = Sunday (weekly only)
  first_date  date not null,
  until_date  date,                                 -- ends on a date ...
  occurrences int  check (occurrences > 0),         -- ... or after N occurrences
  start_time  time not null,
  end_time    time not null,
  attendees   int  not null default 1,
  purpose     text,
  created_at  timestamptz not null default now(),
  check (until_date is not null or occurrences is not null),
  check (end_time > start_time)
);

alter table bookings add column if not exists series_id uuid references booking_series(id);
create index if not exists bookings_series_idx on bookings(series_id);

insert into app_settings(key, value) values ('max_occurrences', '26') on conflict (key) do nothing;

alter table booking_series enable row level security;
drop policy if exists series_read on booking_series;
create policy series_read on booking_series for select using (user_id = auth.uid() or is_admin());
grant select on booking_series to authenticated;

-- The dates of a series, capped by the admin maximum (FR-BKG-11).
create or replace function public.series_dates(
  p_freq text, p_weekdays int[], p_first date, p_until date, p_count int
) returns setof date
language plpgsql stable security definer set search_path = public as $$
declare
  v_max  int := coalesce((select value from app_settings where key = 'max_occurrences')::int, 26);
  v_d    date := p_first;
  v_n    int := 0;
  v_stop date := coalesce(p_until, p_first + 366);
begin
  if p_freq not in ('daily','weekly') then raise exception 'INVALID_SERIES'; end if;
  if p_freq = 'weekly' and coalesce(array_length(p_weekdays, 1), 0) = 0 then raise exception 'INVALID_SERIES'; end if;
  if p_until is not null and p_until < p_first then raise exception 'INVALID_SERIES'; end if;
  while v_d <= v_stop and v_n < least(coalesce(p_count, v_max), v_max) loop
    if p_freq = 'daily' or extract(isodow from v_d)::int = any (p_weekdays) then
      v_n := v_n + 1;
      return next v_d;
    end if;
    v_d := v_d + 1;
  end loop;
end $$;

-- Dry run: tries every occurrence and rolls each one back, reporting which dates would fail and why (FR-BKG-12).
create or replace function public.preview_series(
  p_resource uuid, p_freq text, p_weekdays int[], p_first date, p_until date, p_count int,
  p_start time, p_end time, p_attendees int default 1, p_purpose text default null
) returns table (occurs_on date, start_at timestamptz, end_at timestamptz, ok boolean, reason text)
language plpgsql security definer set search_path = public as $$
declare
  v_tz text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_d  date;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  for v_d in select * from series_dates(p_freq, p_weekdays, p_first, p_until, p_count) loop
    occurs_on := v_d;
    start_at  := (v_d + p_start) at time zone v_tz;
    end_at    := (v_d + p_end) at time zone v_tz;
    begin
      perform book_internal(auth.uid(), p_resource, start_at, end_at, p_attendees, p_purpose);
      raise exception '__DRY_RUN_OK__';
    exception when others then
      ok := (sqlerrm = '__DRY_RUN_OK__');
      reason := case when ok then null else sqlerrm end;
    end;
    return next;
  end loop;
end $$;

-- Books every date except the ones the user chose to skip. All or nothing: if any date fails now
-- (someone took it since the preview), nothing is booked and the user previews again. No silent drops.
create or replace function public.create_series(
  p_resource uuid, p_freq text, p_weekdays int[], p_first date, p_until date, p_count int,
  p_start time, p_end time, p_attendees int default 1, p_purpose text default null, p_skip date[] default '{}'
) returns booking_series
language plpgsql security definer set search_path = public as $$
declare
  v_tz  text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_s   booking_series;
  v_d   date;
  v_b   bookings;
  v_n   int := 0;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  insert into booking_series (user_id, resource_id, freq, weekdays, first_date, until_date, occurrences,
                              start_time, end_time, attendees, purpose)
  values (auth.uid(), p_resource, p_freq, coalesce(p_weekdays, '{}'), p_first, p_until, p_count,
          p_start, p_end, greatest(p_attendees, 1), p_purpose)
  returning * into v_s;

  for v_d in select * from series_dates(p_freq, p_weekdays, p_first, p_until, p_count) loop
    continue when v_d = any (coalesce(p_skip, '{}'));
    begin
      v_b := book_internal(auth.uid(), p_resource, (v_d + p_start) at time zone v_tz, (v_d + p_end) at time zone v_tz,
                           p_attendees, p_purpose);
    exception when others then
      raise exception 'SERIES_CONFLICT % %', v_d, sqlerrm;
    end;
    update bookings set series_id = v_s.id where id = v_b.id;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'SERIES_EMPTY'; end if;
  return v_s;
end $$;

revoke all on function public.series_dates(text, int[], date, date, int) from public, anon;
revoke all on function public.preview_series(uuid, text, int[], date, date, int, time, time, int, text) from public, anon;
revoke all on function public.create_series(uuid, text, int[], date, date, int, time, time, int, text, date[]) from public, anon;
grant execute on function public.series_dates(text, int[], date, date, int) to authenticated;
grant execute on function public.preview_series(uuid, text, int[], date, date, int, time, time, int, text) to authenticated;
grant execute on function public.create_series(uuid, text, int[], date, date, int, time, time, int, text, date[]) to authenticated;
