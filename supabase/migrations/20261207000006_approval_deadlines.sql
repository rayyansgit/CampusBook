-- 0010 Approval deadlines and series decisions (FR-APR-09, FR-APR-10). Owner: Person E.
-- Undo: rollback/20261207000006_down.sql

alter table bookings add column if not exists decided_at timestamptz;  -- when an admin approved / rejected
alter table bookings add column if not exists alerted_at timestamptz;  -- when admins were reminded it is still undecided

insert into app_settings(key, value) values ('pending_alert_hours', '48') on conflict (key) do nothing;

create or replace function public.decide_booking(p_booking uuid, p_approve boolean, p_note text default null)
returns bookings
language plpgsql security definer set search_path = public as $$
declare v_row bookings;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into v_row from bookings where id = p_booking for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_row.status <> 'pending_approval' then raise exception 'NOT_PENDING'; end if;
  if v_row.start_at <= now() then raise exception 'REQUEST_EXPIRED'; end if;
  if not p_approve and nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'REASON_REQUIRED'; end if;
  update bookings
     set status = (case when p_approve then 'confirmed' else 'rejected' end)::booking_status,
         decided_by = auth.uid(), decided_at = now(), decision_reason = p_note
   where id = p_booking returning * into v_row;
  return v_row;
end $$;

-- Decide every still-pending date of a series at once (FR-APR-10). Single dates still use decide_booking.
create or replace function public.decide_series(p_series uuid, p_approve boolean, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_n  int := 0;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  for v_id in select id from bookings
               where series_id = p_series and status = 'pending_approval' and start_at > now() order by start_at loop
    perform decide_booking(v_id, p_approve, p_note);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'NOT_PENDING'; end if;
  return v_n;
end $$;

-- FR-APR-09: flag requests close to their start; expire the ones that reached it undecided.
create or replace function public.check_pending_requests() returns void
language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'expired', decision_reason = 'No decision was made before the start time.'
   where status = 'pending_approval' and start_at <= now();
  update bookings set alerted_at = now()
   where status = 'pending_approval' and alerted_at is null
     and start_at <= now() + make_interval(hours => setting_int('pending_alert_hours', 48));
end $$;

create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform mark_attendance();
  perform check_pending_requests();
end $$;

revoke all on function public.check_pending_requests() from public, anon, authenticated;
revoke all on function public.decide_series(uuid, boolean, text) from public, anon;
grant execute on function public.decide_series(uuid, boolean, text) to authenticated;
