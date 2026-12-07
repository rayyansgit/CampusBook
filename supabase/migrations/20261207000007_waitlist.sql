-- 0011 Waitlist: join and position (FR-CON-04, FR-CON-05). Owner: Person E.
-- Undo: rollback/20261207000007_down.sql

create table if not exists waitlist_entries (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references profiles(id),
  resource_id      uuid not null references resources(id),
  start_at         timestamptz not null,
  end_at           timestamptz not null,
  attendees        int  not null default 1 check (attendees > 0),
  purpose          text,
  status           text not null default 'waiting'
                   check (status in ('waiting','offered','accepted','declined','left','expired')),
  joined_at        timestamptz not null default clock_timestamp(),  -- server time decides the order
  offered_at       timestamptz,
  offer_expires_at timestamptz,
  booking_id       uuid references bookings(id),
  check (end_at > start_at)
);
-- At most one live entry per user, resource and time range.
create unique index if not exists waitlist_one_live_entry on waitlist_entries(user_id, resource_id, start_at, end_at)
  where status in ('waiting','offered');
create index if not exists waitlist_queue_idx on waitlist_entries(resource_id, joined_at) where status in ('waiting','offered');

alter table waitlist_entries enable row level security;
drop policy if exists waitlist_read on waitlist_entries;
create policy waitlist_read on waitlist_entries for select using (user_id = auth.uid() or is_admin());
grant select on waitlist_entries to authenticated;

-- Tries the booking and rolls it back. Returns null if it would succeed, otherwise the error code.
create or replace function public.booking_problem(
  p_user uuid, p_resource uuid, p_start timestamptz, p_end timestamptz, p_attendees int, p_purpose text
) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform book_internal(p_user, p_resource, p_start, p_end, p_attendees, p_purpose);
  raise exception '__DRY_RUN_OK__';
exception when others then
  return nullif(sqlerrm, '__DRY_RUN_OK__');
end $$;

-- You can only queue for a slot that you could otherwise book: every rule except "taken" must pass.
create or replace function public.join_waitlist(
  p_resource uuid, p_start timestamptz, p_end timestamptz, p_attendees int default 1, p_purpose text default null
) returns waitlist_entries
language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_problem text;
  v_row     waitlist_entries;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if exists (select 1 from bookings where user_id = v_uid and resource_id = p_resource
              and status in ('pending_approval','confirmed')
              and tstzrange(start_at, end_at) && tstzrange(p_start, p_end)) then
    raise exception 'WAITLIST_OWN_BOOKING';
  end if;
  v_problem := booking_problem(v_uid, p_resource, p_start, p_end, p_attendees, p_purpose);
  if v_problem is null then raise exception 'WAITLIST_SLOT_FREE'; end if;
  if v_problem <> 'SLOT_TAKEN' then raise exception '%', v_problem; end if;
  begin
    insert into waitlist_entries (user_id, resource_id, start_at, end_at, attendees, purpose)
    values (v_uid, p_resource, p_start, p_end, greatest(p_attendees, 1), p_purpose) returning * into v_row;
  exception when unique_violation then
    raise exception 'WAITLIST_ALREADY_JOINED';
  end;
  return v_row;
end $$;

-- My entries with my place in line: people ahead of me are earlier live entries that overlap my range.
create or replace function public.my_waitlist()
returns table (id uuid, resource_id uuid, resource_name text, start_at timestamptz, end_at timestamptz, status text,
               joined_at timestamptz, offer_expires_at timestamptz, queue_position int)
language sql stable security definer set search_path = public as $$
  select w.id, w.resource_id, r.name, w.start_at, w.end_at, w.status, w.joined_at, w.offer_expires_at,
         (select count(*)::int + 1 from waitlist_entries o
           where o.resource_id = w.resource_id and o.status in ('waiting','offered') and o.id <> w.id
             and (o.joined_at, o.id) < (w.joined_at, w.id)
             and tstzrange(o.start_at, o.end_at) && tstzrange(w.start_at, w.end_at))
    from waitlist_entries w join resources r on r.id = w.resource_id
   where w.user_id = auth.uid() and (w.status in ('waiting','offered') or w.start_at > now() - interval '14 days')
   order by w.start_at;
$$;

revoke all on function public.booking_problem(uuid, uuid, timestamptz, timestamptz, int, text) from public, anon, authenticated;
revoke all on function public.join_waitlist(uuid, timestamptz, timestamptz, int, text), public.my_waitlist() from public, anon;
grant execute on function public.join_waitlist(uuid, timestamptz, timestamptz, int, text), public.my_waitlist() to authenticated;

-- "Queue: 2 ahead" before joining (wireframe p.7). Only a number, never who is waiting.
create or replace function public.waitlist_ahead(p_resource uuid, p_start timestamptz, p_end timestamptz) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from waitlist_entries
   where resource_id = p_resource and status in ('waiting','offered')
     and tstzrange(start_at, end_at) && tstzrange(p_start, p_end);
$$;
revoke all on function public.waitlist_ahead(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.waitlist_ahead(uuid, timestamptz, timestamptz) to authenticated;
