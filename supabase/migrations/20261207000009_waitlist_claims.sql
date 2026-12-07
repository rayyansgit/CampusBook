-- 0013 Accept, decline or leave the waitlist (FR-CON-08, FR-CON-09). Owner: Person E.
-- Undo: rollback/20261207000009_down.sql

-- Books through book_internal, so an approval-required resource gives a Pending Approval booking (FR-CON-09).
create or replace function public.accept_offer(p_entry uuid) returns bookings
language plpgsql security definer set search_path = public as $$
declare
  w   waitlist_entries;
  v_b bookings;
begin
  select * into w from waitlist_entries where id = p_entry and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if w.status <> 'offered' or w.offer_expires_at <= now() then raise exception 'OFFER_EXPIRED'; end if;
  v_b := book_internal(w.user_id, w.resource_id, w.start_at, w.end_at, w.attendees, w.purpose);
  update waitlist_entries set status = 'accepted', booking_id = v_b.id where id = w.id;
  return v_b;
end $$;

-- p_decline: turn down an offer. Otherwise leave the queue. Either way the next person gets a chance.
create or replace function public.leave_waitlist(p_entry uuid, p_decline boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare w waitlist_entries;
begin
  select * into w from waitlist_entries where id = p_entry and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if w.status not in ('waiting','offered') then raise exception 'WAITLIST_NOT_ACTIVE'; end if;
  update waitlist_entries
     set status = case when p_decline and w.status = 'offered' then 'declined' else 'left' end where id = w.id;
  if w.status = 'offered' then perform offer_waitlist(w.resource_id); end if;
end $$;

revoke all on function public.accept_offer(uuid), public.leave_waitlist(uuid, boolean) from public, anon;
grant execute on function public.accept_offer(uuid), public.leave_waitlist(uuid, boolean) to authenticated;
