-- 0025 Usage quotas (FR-QUO-02 to 07). Owner: Person A.
-- Undo: rollback/20261207000021_down.sql

create table if not exists quota_rules (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(btrim(name)) > 0),
  resource_id uuid references resources(id),
  category_id uuid references categories(id),
  subject     text not null check (subject in ('user','role','society')),   -- each user / each user with a role / a society together
  role        user_role,
  metric      text not null check (metric in ('hours_per_day','hours_per_week','bookings_per_week','max_active')),
  max_value   numeric not null check (max_value > 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  check ((resource_id is null) <> (category_id is null)),
  check ((subject = 'role') = (role is not null))
);

create table if not exists quota_exemptions (
  id         uuid primary key default gen_random_uuid(),
  rule_id    uuid not null references quota_rules(id) on delete cascade,
  user_id    uuid references profiles(id) on delete cascade,
  society    text,
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (society is null))
);
create unique index if not exists quota_exempt_user on quota_exemptions(rule_id, user_id) where user_id is not null;
create unique index if not exists quota_exempt_society on quota_exemptions(rule_id, lower(btrim(society))) where society is not null;

insert into app_settings(key, value) values ('week_starts_on', '1') on conflict (key) do nothing;   -- ISO: 1 = Monday (FR-QUO-06)

alter table quota_rules      enable row level security;
alter table quota_exemptions enable row level security;
drop policy if exists quota_rules_read on quota_rules;
create policy quota_rules_read on quota_rules for select to authenticated using (true);
drop policy if exists quota_rules_admin on quota_rules;
create policy quota_rules_admin on quota_rules for all using (is_admin()) with check (is_admin());
drop policy if exists quota_exempt_admin on quota_exemptions;
create policy quota_exempt_admin on quota_exemptions for all using (is_admin()) with check (is_admin());
grant select, insert, update, delete on quota_rules, quota_exemptions to authenticated;   -- RLS still limits writes to admins

-- First day of the week that contains a date.
create or replace function public.week_start(p_day date) returns date
language sql stable security definer set search_path = public as $$
  select p_day - ((extract(isodow from p_day)::int - least(greatest(setting_int('week_starts_on', 1), 1), 7) + 7) % 7);
$$;

-- The rules that limit this user on this resource, without the ones they are exempt from.
create or replace function public.quota_rules_for(p_user uuid, p_resource uuid) returns setof quota_rules
language sql stable security definer set search_path = public as $$
  select q.* from quota_rules q
    join resources r on r.id = p_resource
    join profiles p  on p.id = p_user
   where q.is_active and (q.resource_id = r.id or q.category_id = r.category_id)
     and case q.subject when 'user' then true when 'role' then p.role = q.role
              else p.role = 'society' and nullif(btrim(p.society), '') is not null end
     and not exists (select 1 from quota_exemptions e where e.rule_id = q.id
                      and (e.user_id = p.id or (p.role = 'society' and lower(btrim(e.society)) = lower(btrim(p.society)))));
$$;

-- How much of a rule is used, counting the day or week of p_at. No-shows count; cancelled, rejected and expired
-- bookings do not (FR-QUO-05). Society rules add up everyone from the same society.
create or replace function public.quota_used(p_rule quota_rules, p_user uuid, p_at timestamptz) returns numeric
language sql stable security definer set search_path = public as $$
  with t as (select coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi') tz),
  day as (select (p_at at time zone tz)::date d, tz from t),
  mine as (
    select b.*, (b.start_at at time zone day.tz)::date as d
      from bookings b join resources r on r.id = b.resource_id cross join day
     where (r.id = p_rule.resource_id or r.category_id = p_rule.category_id) and not b.is_block
       and b.status in ('pending_approval','confirmed','completed','no_show')
       and case when p_rule.subject = 'society' then b.user_id in (
                  select o.id from profiles o join profiles me on me.id = p_user
                   where o.role = 'society' and lower(btrim(o.society)) = lower(btrim(me.society)))
                else b.user_id = p_user end
  )
  select case p_rule.metric
    when 'hours_per_day'     then (select coalesce(sum(extract(epoch from end_at - start_at)) / 3600, 0) from mine, day where mine.d = day.d)
    when 'hours_per_week'    then (select coalesce(sum(extract(epoch from end_at - start_at)) / 3600, 0) from mine, day where week_start(mine.d) = week_start(day.d))
    when 'bookings_per_week' then (select count(*) from mine, day where week_start(mine.d) = week_start(day.d))
    else (select count(*) from mine where status in ('pending_approval','confirmed') and end_at > now())
  end;
$$;

-- Called with the new booking already inserted, so "used" includes it. Refuses with the rule's name and what is
-- left (FR-QUO-04). Existing bookings are never touched (FR-QUO-07).
create or replace function public.quota_check(p_booking bookings) returns void
language plpgsql security definer set search_path = public as $$
declare
  q      quota_rules;
  v_used numeric;
  v_new  numeric;
begin
  for q in select * from quota_rules_for(p_booking.user_id, p_booking.resource_id) order by name loop
    -- two bookings at once on different resources must not both squeeze under the same limit
    perform pg_advisory_xact_lock(hashtext('quota:' || q.id || ':' ||
      case when q.subject = 'society' then (select lower(btrim(society)) from profiles where id = p_booking.user_id) else p_booking.user_id::text end));
    v_used := quota_used(q, p_booking.user_id, p_booking.start_at);
    if v_used > q.max_value then
      v_new := case when q.metric like 'hours%' then extract(epoch from p_booking.end_at - p_booking.start_at) / 3600 else 1 end;
      raise exception 'QUOTA_EXCEEDED %', jsonb_build_object('rule', q.name, 'metric', q.metric, 'max', q.max_value,
        'left', round(greatest(q.max_value - (v_used - v_new), 0), 2));
    end if;
  end loop;
end $$;

-- book_internal as in 20261207000008, plus quota_check().
create or replace function public.book_internal(
  p_user      uuid,
  p_resource  uuid,
  p_start     timestamptz,
  p_end       timestamptz,
  p_attendees int     default 1,
  p_purpose   text    default null,
  p_admin     boolean default false
) returns bookings
language plpgsql security definer set search_path = public as $$
declare
  v_prof   profiles;
  v_res    resources;
  v_cat    categories;
  v_mode   approval_mode;
  v_status booking_status;
  v_mins   numeric;
  v_tz     text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_large  int  := coalesce((select value from app_settings where key = 'large_space_capacity')::int, 30);
  v_row    bookings;
begin
  select * into v_prof from profiles where id = p_user and is_active;
  if not found then raise exception 'ACCOUNT_INACTIVE'; end if;

  -- one booking at a time per resource, so the buffer, offer and quota checks cannot race
  perform pg_advisory_xact_lock(hashtext('resource:' || p_resource::text));
  select * into v_res from resources where id = p_resource;
  if not found or v_res.status <> 'active' then raise exception 'RESOURCE_UNAVAILABLE'; end if;
  select * into v_cat from categories where id = v_res.category_id;

  if not p_admin and not (v_prof.role = any (v_res.allowed_roles)) then raise exception 'ROLE_NOT_ALLOWED'; end if;
  if p_end <= p_start  then raise exception 'INVALID_RANGE'; end if;
  if p_start < now()   then raise exception 'IN_PAST'; end if;
  if not p_admin and p_start > now() + make_interval(days => v_res.advance_days) then raise exception 'BEYOND_ADVANCE_WINDOW'; end if;

  v_mins := extract(epoch from (p_end - p_start)) / 60;
  if not p_admin and (v_mins < v_res.min_minutes or v_mins > v_res.max_minutes) then raise exception 'DURATION_LIMITS'; end if;
  if (extract(epoch from p_start)::bigint % (v_res.slot_minutes * 60)) <> 0
     or (extract(epoch from p_end)::bigint % (v_res.slot_minutes * 60)) <> 0 then
    raise exception 'SLOT_ALIGNMENT';
  end if;

  if (p_start at time zone v_tz)::date <> (p_end at time zone v_tz)::date
     or (p_start at time zone v_tz)::time < v_res.open_time
     or (p_end   at time zone v_tz)::time > v_res.close_time then
    raise exception 'OUTSIDE_HOURS';
  end if;

  if p_attendees > v_res.capacity then raise exception 'OVER_CAPACITY'; end if;

  if exists (
    select 1 from blackouts b
    where (b.resource_id = v_res.id or b.category_id = v_res.category_id)
      and tstzrange(b.starts_at, b.ends_at) && tstzrange(p_start, p_end)
  ) then raise exception 'BLACKOUT'; end if;

  -- approval decision (FR-APR-01, FR-APR-06); admins booking on behalf are confirmed directly
  v_mode := coalesce(v_res.approval_mode, v_cat.default_approval);
  if v_prof.role = 'society' and v_res.capacity > v_large then v_mode := 'approval'; end if;
  if p_admin then v_mode := 'auto'; end if;
  if v_mode = 'approval' and nullif(btrim(coalesce(p_purpose, '')), '') is null then
    raise exception 'PURPOSE_REQUIRED';
  end if;
  v_status := (case when v_mode = 'approval' then 'pending_approval' else 'confirmed' end)::booking_status;

  -- buffer between bookings (friendly check; the exclusion constraint is the hard backstop)
  if v_res.buffer_minutes > 0 and exists (
    select 1 from bookings x
    where x.resource_id = v_res.id and x.status in ('pending_approval','confirmed')
      and tstzrange(x.start_at, x.end_at) &&
          tstzrange(p_start - make_interval(mins => v_res.buffer_minutes),
                    p_end   + make_interval(mins => v_res.buffer_minutes))
  ) then raise exception 'SLOT_TAKEN'; end if;

  perform booking_guard(p_user, v_res, p_start, p_end);

  begin
    insert into bookings (resource_id, user_id, start_at, end_at, attendees, purpose, status, created_by)
    values (v_res.id, p_user, p_start, p_end, greatest(p_attendees, 1), p_purpose, v_status, auth.uid())
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';   -- BR-01: lost the race, nothing half-written
  end;

  -- after the insert, so a taken slot is reported as taken (and can be waitlisted) before any quota is
  if not p_admin then perform quota_check(v_row); end if;
  return v_row;
end $$;

-- The series preview must add its dates up: three dates can each fit a weekly quota but not all together.
-- It now books all the dates it can, then rolls the whole lot back (variables survive the rollback, bookings do not).
create or replace function public.preview_series(
  p_resource uuid, p_freq text, p_weekdays int[], p_first date, p_until date, p_count int,
  p_start time, p_end time, p_attendees int default 1, p_purpose text default null
) returns table (occurs_on date, start_at timestamptz, end_at timestamptz, ok boolean, reason text)
language plpgsql security definer set search_path = public as $$
declare
  v_tz      text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_dates   date[];
  v_reasons text[] := '{}';
  v_d       date;
  i         int;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select coalesce(array_agg(d), '{}') into v_dates from series_dates(p_freq, p_weekdays, p_first, p_until, p_count) d;
  begin
    foreach v_d in array v_dates loop
      begin
        perform book_internal(auth.uid(), p_resource, (v_d + p_start) at time zone v_tz, (v_d + p_end) at time zone v_tz, p_attendees, p_purpose);
        v_reasons := array_append(v_reasons, null);
      exception when others then
        v_reasons := array_append(v_reasons, sqlerrm);
      end;
    end loop;
    raise exception '__DRY_RUN_DONE__';
  exception when others then
    if sqlerrm <> '__DRY_RUN_DONE__' then raise; end if;
  end;
  for i in 1 .. cardinality(v_dates) loop
    occurs_on := v_dates[i];
    start_at  := (v_dates[i] + p_start) at time zone v_tz;
    end_at    := (v_dates[i] + p_end) at time zone v_tz;
    reason    := v_reasons[i];
    ok        := reason is null;
    return next;
  end loop;
end $$;

revoke all on function public.week_start(date), public.quota_rules_for(uuid, uuid), public.quota_used(quota_rules, uuid, timestamptz),
  public.quota_check(bookings) from public, anon, authenticated;
