-- 0022 Booking and waitlist messages (FR-NOT-01, 02, 05). Owner: Person B.
-- The triggers are deferred to the end of the transaction, so they see the finished result: a block is already
-- marked as a block, a moved booking already points at its old one, a dry run has been rolled back.
-- Undo: rollback/20261207000018_down.sql

create or replace function public.fmt_when(p_start timestamptz, p_end timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select to_char(p_start at time zone tz, 'FMDy FMDD Mon YYYY, HH24:MI') || ' to ' || to_char(p_end at time zone tz, 'HH24:MI')
    from (select coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi') tz) t;
$$;

create or replace function public.resource_place(p_resource uuid) returns text
language sql stable security definer set search_path = public as $$
  select name || coalesce(' (' || nullif(concat_ws(', ', nullif(building, ''), nullif(location, '')), '') || ')', '') from resources where id = p_resource;
$$;

-- Resource, place, date, time and reference: what every booking email must state (FR-NOT-05).
create or replace function public.booking_text(b bookings) returns text
language sql stable security definer set search_path = public as $$
  select resource_place(b.resource_id) || E'\n' || fmt_when(b.start_at, b.end_at) || E'\nReference ' || b.reference;
$$;

-- One message per booking event. Several dates of a series changed together make ONE message that lists them all.
create or replace function public.notify_booking(p_booking uuid, p_kind text, p_subject text, p_intro text) returns void
language plpgsql security definer set search_path = public as $$
declare
  b      bookings;
  v_name text;
begin
  select * into b from bookings where id = p_booking;
  select name into v_name from resources where id = b.resource_id;
  if b.series_id is null then
    perform notify(b.user_id, p_kind, p_subject || ': ' || v_name, p_intro || E'\n\n' || booking_text(b), '/bookings/', 'booking-' || b.id || '-' || p_kind);
  else
    insert into notifications as n (user_id, kind, subject, body, link, dedupe_key)
    values (b.user_id, p_kind, p_subject || ': ' || v_name || ' (series)',
            p_intro || E'\n\n' || resource_place(b.resource_id) || E'\n' || fmt_when(b.start_at, b.end_at) || ', reference ' || b.reference,
            '/bookings/', 'series-' || b.series_id || '-' || p_kind || '-' || txid_current())
    on conflict (user_id, dedupe_key) where dedupe_key is not null
    do update set body = n.body || E'\n' || fmt_when(b.start_at, b.end_at) || ', reference ' || b.reference;
  end if;
end $$;

create or replace function public.on_booking_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b      bookings;
  v_note text;
begin
  select * into b from bookings where id = new.id;
  if not found or b.is_block or b.status <> new.status then return null; end if;   -- only the final state counts
  v_note := case when nullif(btrim(coalesce(b.decision_reason, '')), '') is not null then ' ' || btrim(b.decision_reason) else '' end;

  if tg_op = 'INSERT' then
    if b.status = 'pending_approval' then
      perform notify_booking(b.id, 'booking_requested', 'Request sent for approval',
        case when b.changed_from is not null then 'Your booking moved to a new time and needs approval again.'
             else 'Your request was sent to the Facilities Office. We will email you when it is decided.' end);
    elsif b.status = 'confirmed' then
      if b.changed_from is not null then
        perform notify_booking(b.id, 'booking_changed', 'Booking changed', 'Your booking moved to a new time.');
      elsif exists (select 1 from waitlist_entries where booking_id = b.id) then
        perform notify_booking(b.id, 'booking_confirmed', 'Waitlist offer accepted', 'You accepted the offer and the slot is yours.');
      elsif b.created_by is distinct from b.user_id then
        perform notify_booking(b.id, 'booking_confirmed', 'Booked for you', 'The Facilities Office made this booking for you.');
      else
        perform notify_booking(b.id, 'booking_confirmed', 'Booking confirmed', 'Your booking is confirmed.');
      end if;
    end if;
  elsif old.status = 'pending_approval' and b.status = 'confirmed' then
    perform notify_booking(b.id, 'booking_approved', 'Request approved', 'Your request was approved.' || coalesce(' Note:' || nullif(v_note, ''), ''));
  elsif b.status = 'rejected' then
    perform notify_booking(b.id, 'booking_rejected', 'Request rejected', 'Your request was rejected. Reason:' || v_note);
  elsif b.status = 'expired' then
    perform notify_booking(b.id, 'booking_expired', 'Request expired', 'Your request expired because nobody decided it before its start time.');
  elsif b.status = 'cancelled' and not exists (select 1 from bookings where changed_from = b.id) then
    if b.decided_by is not null and b.decided_by is distinct from b.user_id and v_note <> '' then
      perform notify_booking(b.id, 'booking_cancelled', 'Booking cancelled', 'The Facilities Office cancelled your booking. Reason:' || v_note);
    else
      perform notify_booking(b.id, 'booking_cancelled', 'Booking cancelled', 'Your booking was cancelled.');
    end if;
  end if;
  return null;
exception when others then
  raise warning 'on_booking_event: %', sqlerrm;   -- never break a booking because of a message (FR-NOT-06)
  return null;
end $$;

drop trigger if exists booking_notify_insert on bookings;
create constraint trigger booking_notify_insert after insert on bookings
  deferrable initially deferred for each row execute function public.on_booking_event();
drop trigger if exists booking_notify_status on bookings;
create constraint trigger booking_notify_status after update on bookings
  deferrable initially deferred for each row when (old.status is distinct from new.status) execute function public.on_booking_event();

-- A blackout, retirement or out-of-service decision: tell everyone whose booking is still there (FR-NOT-01).
create or replace function public.notify_affected(p_resource uuid, p_from timestamptz, p_to timestamptz, p_key text, p_what text) returns void
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  for b in select * from bookings x
            where x.resource_id = p_resource and not x.is_block and x.status in ('pending_approval','confirmed')
              and x.end_at > greatest(p_from, now()) and x.start_at < p_to loop
    perform notify(b.user_id, 'booking_affected', 'Your booking is affected: ' || (select name from resources where id = p_resource),
      p_what || E' Your booking is still listed, but you may not be able to use it. Contact the Facilities Office, or pick another time.\n\n' || booking_text(b),
      '/bookings/', p_key || '-' || b.id);
  end loop;
end $$;

create or replace function public.on_blackout_added() returns trigger
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  for r in select id from resources where id = new.resource_id or category_id = new.category_id loop
    perform notify_affected(r, new.starts_at, new.ends_at, 'blackout-' || new.id,
      'This time is now blocked' || coalesce(' (' || nullif(btrim(new.reason), '') || ')', '') || '.');
  end loop;
  return null;
exception when others then
  raise warning 'on_blackout_added: %', sqlerrm;
  return null;
end $$;
drop trigger if exists blackout_notify on blackouts;
create constraint trigger blackout_notify after insert on blackouts
  deferrable initially deferred for each row execute function public.on_blackout_added();

create or replace function public.on_resource_closed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notify_affected(new.id, now(), 'infinity', 'resource-' || new.status || '-' || txid_current(),
    case new.status when 'retired' then 'This resource has been retired.' else 'This resource is out of service.' end);
  return null;
exception when others then
  raise warning 'on_resource_closed: %', sqlerrm;
  return null;
end $$;
drop trigger if exists resource_notify on resources;
create constraint trigger resource_notify after update on resources
  deferrable initially deferred for each row
  when (old.status is distinct from new.status and new.status in ('retired','out_of_service')) execute function public.on_resource_closed();

-- Waitlist: joined, offered, offer expired (FR-NOT-02). Accepting an offer sends the booking message above.
create or replace function public.on_waitlist_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_text text := resource_place(new.resource_id) || E'\n' || fmt_when(new.start_at, new.end_at);
  v_name text := (select name from resources where id = new.resource_id);
  v_tz   text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
begin
  if tg_op = 'INSERT' then
    perform notify(new.user_id, 'waitlist_joined', 'You joined the waitlist: ' || v_name,
      E'We will email you if this slot becomes free.\n\n' || v_text, '/waitlist/', 'waitlist-' || new.id || '-joined');
  elsif new.status = 'offered' then
    perform notify(new.user_id, 'waitlist_offer', 'Slot offer: ' || v_name,
      'The slot you were waiting for is free. Accept it before ' || to_char(new.offer_expires_at at time zone v_tz, 'HH24:MI on FMDy FMDD Mon')
      || E', or it goes to the next person.\n\n' || v_text, '/waitlist/', 'waitlist-' || new.id || '-offer');
  elsif old.status = 'offered' and new.status = 'expired' then
    perform notify(new.user_id, 'waitlist_expired', 'Offer expired: ' || v_name,
      E'You did not accept in time, so the slot went to the next person.\n\n' || v_text, '/waitlist/', 'waitlist-' || new.id || '-expired');
  end if;
  return null;
exception when others then
  raise warning 'on_waitlist_event: %', sqlerrm;
  return null;
end $$;
drop trigger if exists waitlist_notify on waitlist_entries;
create trigger waitlist_notify after insert or update of status on waitlist_entries
  for each row execute function public.on_waitlist_event();

revoke all on function public.fmt_when(timestamptz, timestamptz), public.resource_place(uuid), public.booking_text(bookings),
  public.notify_booking(uuid, text, text, text), public.on_booking_event(), public.notify_affected(uuid, timestamptz, timestamptz, text, text),
  public.on_blackout_added(), public.on_resource_closed(), public.on_waitlist_event() from public, anon, authenticated;
