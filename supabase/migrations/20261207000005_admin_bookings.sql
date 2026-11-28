-- 0009 Admin books on behalf of a user and places blocks (FR-BKG-16). Owner: Person D.
-- A block is a booking row owned by the admin, so the database no-overlap rule covers it too.
-- Undo: rollback/20261207000005_down.sql

alter table bookings add column if not exists is_block boolean not null default false;

create or replace function public.admin_create_booking(
  p_email text, p_resource uuid, p_start timestamptz, p_end timestamptz, p_attendees int default 1, p_purpose text default null
) returns bookings
language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  select id into v_user from profiles where email = lower(btrim(p_email));
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  return book_internal(v_user, p_resource, p_start, p_end, p_attendees, p_purpose, true);
end $$;

create or replace function public.admin_place_block(p_resource uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'BLOCK_REASON_REQUIRED'; end if;
  v_row := book_internal(auth.uid(), p_resource, p_start, p_end, 1, p_reason, true);
  update bookings set is_block = true where id = v_row.id returning * into v_row;
  return v_row;
end $$;

create or replace function public.admin_cancel_booking(p_booking uuid, p_reason text) returns bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'CANCEL_REASON_REQUIRED'; end if;
  update bookings set status = 'cancelled', decided_by = auth.uid(), decision_reason = btrim(p_reason)
   where id = p_booking and status in ('pending_approval','confirmed') returning * into v_row;
  if not found then raise exception 'NOT_CANCELLABLE'; end if;
  return v_row;
end $$;

-- Blocks show as "blocked" in the availability grid.
create or replace function public.get_availability(p_resource uuid, p_from timestamptz, p_to timestamptz)
returns table (start_at timestamptz, end_at timestamptz, kind text)
language sql stable security definer set search_path = public as $$
  select b.start_at, b.end_at,
         case when b.is_block then 'blocked' when b.status = 'pending_approval' then 'hold' else 'booked' end
    from bookings b
   where b.resource_id = p_resource and b.status in ('pending_approval','confirmed')
     and b.start_at < p_to and b.end_at > p_from
  union all
  select greatest(k.starts_at, p_from), least(k.ends_at, p_to), 'blocked'
    from blackouts k join resources r on r.id = p_resource
   where (k.resource_id = r.id or k.category_id = r.category_id)
     and k.starts_at < p_to and k.ends_at > p_from;
$$;

-- Nobody checks in to a block, so it is never a no-show.
create or replace function public.mark_attendance() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_after    interval := make_interval(mins => setting_int('checkin_after_minutes', 15));
  v_required boolean  := coalesce((select value from app_settings where key = 'checkin_required'), 'true') = 'true';
  v_since    timestamptz := coalesce((select value::timestamptz from app_settings where key = 'checkin_since'), now());
begin
  if v_required then
    update bookings set status = 'no_show'
     where status = 'confirmed' and not is_block and checked_in_at is null
       and start_at >= v_since and start_at + v_after < now();
  end if;
  update bookings set status = 'completed' where status = 'confirmed' and end_at <= now();
end $$;

revoke all on function public.admin_create_booking(text, uuid, timestamptz, timestamptz, int, text),
  public.admin_place_block(uuid, timestamptz, timestamptz, text), public.admin_cancel_booking(uuid, text) from public, anon;
grant execute on function public.admin_create_booking(text, uuid, timestamptz, timestamptz, int, text),
  public.admin_place_block(uuid, timestamptz, timestamptz, text), public.admin_cancel_booking(uuid, text) to authenticated;
