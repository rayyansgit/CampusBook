-- 0012 Waitlist offers and the claim window (FR-CON-06, FR-CON-07). Owner: Person E.
-- Undo: rollback/20261207000008_down.sql

insert into app_settings(key, value) values
  ('claim_window_minutes', '120'), ('claim_window_short_minutes', '30'), ('claim_short_within_hours', '24')
on conflict (key) do nothing;

-- Extra checks every booking must pass. An offered slot is held for the person it was offered to.
create or replace function public.booking_guard(p_user uuid, p_res resources, p_start timestamptz, p_end timestamptz)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from waitlist_entries w
     where w.resource_id = p_res.id and w.status = 'offered' and w.offer_expires_at > now() and w.user_id <> p_user
       and tstzrange(w.start_at, w.end_at) &&
           tstzrange(p_start - make_interval(mins => p_res.buffer_minutes), p_end + make_interval(mins => p_res.buffer_minutes))
  ) then raise exception 'SLOT_TAKEN'; end if;
end $$;

-- book_internal as in 20261207000001, plus the per-resource lock and booking_guard().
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

  return v_row;
end $$;

-- Offer free slots on one resource, first come first served. Someone who is not eligible right now
-- (role, rules, or a clashing booking of their own) is skipped but keeps their place (FR-CON-06).
create or replace function public.offer_waitlist(p_resource uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  w     waitlist_entries;
  v_min int;
begin
  perform pg_advisory_xact_lock(hashtext('resource:' || p_resource::text));
  for w in select * from waitlist_entries
            where resource_id = p_resource and status = 'waiting' and start_at > now()
            order by joined_at, id loop
    continue when exists (select 1 from bookings b where b.user_id = w.user_id and b.status in ('pending_approval','confirmed')
                           and tstzrange(b.start_at, b.end_at) && tstzrange(w.start_at, w.end_at));
    continue when booking_problem(w.user_id, w.resource_id, w.start_at, w.end_at, w.attendees, w.purpose) is not null;
    v_min := case when w.start_at <= now() + make_interval(hours => setting_int('claim_short_within_hours', 24))
                  then setting_int('claim_window_short_minutes', 30) else setting_int('claim_window_minutes', 120) end;
    update waitlist_entries
       set status = 'offered', offered_at = now(), offer_expires_at = least(now() + make_interval(mins => v_min), w.start_at)
     where id = w.id;
  end loop;
end $$;

-- A slot frees when a live booking stops being live. Deferred to the end of the transaction: when a user
-- moves a booking, the old slot is judged only after the new one is in place. A waitlist error must never
-- make a cancellation fail.
create or replace function public.on_booking_freed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform offer_waitlist(new.resource_id);
  exception when others then
    raise warning 'offer_waitlist: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists booking_freed on bookings;
create constraint trigger booking_freed after update on bookings
  deferrable initially deferred for each row
  when (old.status in ('pending_approval','confirmed') and new.status not in ('pending_approval','confirmed'))
  execute function public.on_booking_freed();

-- Unclaimed offers expire and pass on; entries expire when their slot starts (FR-CON-07, FR-CON-08).
create or replace function public.check_waitlist() returns void
language plpgsql security definer set search_path = public as $$
declare v_res uuid;
begin
  update waitlist_entries set status = 'expired'
   where (status = 'offered' and offer_expires_at <= now()) or (status = 'waiting' and start_at <= now());
  for v_res in select distinct resource_id from waitlist_entries where status = 'waiting' order by 1 loop
    perform offer_waitlist(v_res);
  end loop;
end $$;

create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform mark_attendance();
  perform check_pending_requests();
  perform check_waitlist();
end $$;

-- Other people see an offered slot as on hold.
create or replace function public.get_availability(p_resource uuid, p_from timestamptz, p_to timestamptz)
returns table (start_at timestamptz, end_at timestamptz, kind text)
language sql stable security definer set search_path = public as $$
  select b.start_at, b.end_at,
         case when b.is_block then 'blocked' when b.status = 'pending_approval' then 'hold' else 'booked' end
    from bookings b
   where b.resource_id = p_resource and b.status in ('pending_approval','confirmed')
     and b.start_at < p_to and b.end_at > p_from
  union all
  select w.start_at, w.end_at, 'hold' from waitlist_entries w
   where w.resource_id = p_resource and w.status = 'offered' and w.offer_expires_at > now()
     and w.user_id is distinct from auth.uid() and w.start_at < p_to and w.end_at > p_from
  union all
  select greatest(k.starts_at, p_from), least(k.ends_at, p_to), 'blocked'
    from blackouts k join resources r on r.id = p_resource
   where (k.resource_id = r.id or k.category_id = r.category_id)
     and k.starts_at < p_to and k.ends_at > p_from;
$$;

revoke all on function public.booking_guard(uuid, resources, timestamptz, timestamptz), public.offer_waitlist(uuid),
  public.on_booking_freed(), public.check_waitlist() from public, anon, authenticated;
