-- 0005 Change booking time (FR-BKG-10). Owner: Person D.
-- Moves the create_booking checks into one internal function, book_internal(), so every way of
-- making a booking (create, change, series, waitlist, admin) runs exactly the same rules.
-- Undo: rollback/20261207000001_down.sql

alter table bookings add column if not exists changed_from uuid references bookings(id);
alter table bookings add column if not exists created_by   uuid references profiles(id);

-- Internal: validate and insert one booking for p_user. Not callable from the browser.
-- p_admin = an admin is booking on someone's behalf: role, advance window and approval are skipped,
-- the no-overlap rule, hours, blackouts and capacity still apply (FR-BKG-16).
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

  begin
    insert into bookings (resource_id, user_id, start_at, end_at, attendees, purpose, status, created_by)
    values (v_res.id, p_user, p_start, p_end, greatest(p_attendees, 1), p_purpose, v_status, auth.uid())
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';   -- BR-01: lost the race, nothing half-written
  end;

  return v_row;
end $$;

revoke all on function public.book_internal(uuid, uuid, timestamptz, timestamptz, int, text, boolean) from public, anon, authenticated;

-- Same signature and behaviour as before; now a thin wrapper.
create or replace function public.create_booking(
  p_resource  uuid,
  p_start     timestamptz,
  p_end       timestamptz,
  p_attendees int  default 1,
  p_purpose   text default null
) returns bookings
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  return book_internal(auth.uid(), p_resource, p_start, p_end, p_attendees, p_purpose);
end $$;

-- FR-BKG-10: the old booking is cancelled and the new one made in ONE transaction.
-- If the new time fails any check, the exception rolls everything back and the old slot is kept.
create or replace function public.change_booking(
  p_booking uuid,
  p_start   timestamptz,
  p_end     timestamptz
) returns bookings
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
  update bookings set changed_from = v_old.id where id = v_new.id returning * into v_new;
  return v_new;
end $$;

revoke all on function public.change_booking(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.create_booking(uuid, timestamptz, timestamptz, int, text) to authenticated;
grant execute on function public.change_booking(uuid, timestamptz, timestamptz) to authenticated;
