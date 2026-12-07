-- 0018 Complaint handling for admins (FR-CMP-05, FR-CMP-07). Owner: Person C.
-- Undo: rollback/20261207000014_down.sql

create or replace function public.set_complaint_type(p_complaint uuid, p_type uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  select name into v_name from complaint_types where id = p_type;
  if not found then raise exception 'COMPLAINT_TYPE'; end if;
  update complaints set type_id = p_type, updated_at = now() where id = p_complaint and type_id <> p_type;
  if found then insert into complaint_events (complaint_id, actor, kind, detail) values (p_complaint, auth.uid(), 'type', v_name); end if;
end $$;

create or replace function public.add_complaint_note(p_complaint uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'NOTE_REQUIRED'; end if;
  insert into complaint_events (complaint_id, actor, kind, detail) values (p_complaint, auth.uid(), 'note', btrim(p_note));
end $$;

-- Bookings that an out-of-service period would cancel. Admin blocks are left alone.
create or replace function public.bookings_in_period(p_resource uuid, p_from timestamptz, p_to timestamptz) returns setof bookings
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select * from bookings b
    where b.resource_id = p_resource and not b.is_block and b.status in ('pending_approval','confirmed')
      and b.start_at < p_to and b.end_at > greatest(p_from, now())
    order by b.start_at;
end $$;

-- Takes the resource out of service for a period: a blackout plus cancelling what is in the way.
-- p_expected is the number of bookings the admin saw and confirmed. If it changed meanwhile, nothing happens.
create or replace function public.take_out_of_service(p_complaint uuid, p_from timestamptz, p_to timestamptz, p_reason text, p_expected int)
returns int
language plpgsql security definer set search_path = public as $$
declare
  c     complaints;
  v_ids uuid[];
  v_id  uuid;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_to <= p_from or p_to <= now() then raise exception 'INVALID_RANGE'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'CANCEL_REASON_REQUIRED'; end if;
  select * into c from complaints where id = p_complaint;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform pg_advisory_xact_lock(hashtext('resource:' || c.resource_id::text));   -- no new booking slips in
  select coalesce(array_agg(id), '{}') into v_ids from bookings_in_period(c.resource_id, p_from, p_to);
  if cardinality(v_ids) <> p_expected then raise exception 'AFFECTED_CHANGED'; end if;

  insert into blackouts (resource_id, starts_at, ends_at, reason) values (c.resource_id, p_from, p_to, btrim(p_reason));
  foreach v_id in array v_ids loop
    perform admin_cancel_booking(v_id, 'Out of service: ' || btrim(p_reason));
  end loop;
  insert into complaint_events (complaint_id, actor, kind, detail)
  values (c.id, auth.uid(), 'out_of_service',
          to_char(p_from at time zone 'Asia/Karachi', 'DD Mon HH24:MI') || ' to ' || to_char(p_to at time zone 'Asia/Karachi', 'DD Mon HH24:MI')
          || ', ' || cardinality(v_ids) || ' booking(s) cancelled');
  return cardinality(v_ids);
end $$;

revoke all on function public.set_complaint_type(uuid, uuid), public.add_complaint_note(uuid, text),
  public.bookings_in_period(uuid, timestamptz, timestamptz), public.take_out_of_service(uuid, timestamptz, timestamptz, text, int) from public, anon;
grant execute on function public.set_complaint_type(uuid, uuid), public.add_complaint_note(uuid, text),
  public.bookings_in_period(uuid, timestamptz, timestamptz), public.take_out_of_service(uuid, timestamptz, timestamptz, text, int) to authenticated;
