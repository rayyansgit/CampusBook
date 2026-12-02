-- 0023 Reminders, complaint messages, review prompts and admin alerts (FR-NOT-03, 04, 07, 08; FR-APR-09; FR-CMP-06, 07).
-- Owner: Person B. Undo: rollback/20261207000019_down.sql

alter table categories add column if not exists reminder_hours int[] not null default '{24,1}';   -- hours before the start
alter table profiles   add column if not exists reminders_on boolean not null default true;        -- user choice (FR-NOT-09)
alter table profiles   add column if not exists admin_alerts text not null default 'each';         -- admin choice (FR-NOT-08)
alter table profiles drop constraint if exists profiles_admin_alerts_check;
alter table profiles add constraint profiles_admin_alerts_check check (admin_alerts in ('each','daily','off'));

insert into app_settings(key, value) values ('digest_hour', '8') on conflict (key) do nothing;

-- Only confirmed bookings get reminders (FR-NOT-07). If two became due at once, only the latest is sent, and a
-- reminder whose moment had already passed when the booking was made is skipped.
create or replace function public.send_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare
  rec record;
  b   bookings;
begin
  for rec in
    select x.id, (select min(h) from unnest(c.reminder_hours) h
                where now() >= x.start_at - make_interval(hours => h) and x.created_at < x.start_at - make_interval(hours => h)) as due
      from bookings x
      join resources r  on r.id = x.resource_id
      join categories c on c.id = r.category_id
      join profiles p   on p.id = x.user_id and p.reminders_on and p.is_active
     where x.status = 'confirmed' and not x.is_block and x.start_at > now() and x.start_at < now() + interval '15 days'
  loop
    continue when rec.due is null;
    select * into b from bookings where id = rec.id;
    perform notify(b.user_id, 'reminder', 'Reminder: ' || (select name from resources where id = b.resource_id),
      E'Your booking is coming up. If you cannot make it, cancel it so someone else can use the slot.\n\n' || booking_text(b),
      '/bookings/', 'booking-' || b.id || '-reminder-' || rec.due);
  end loop;
end $$;

-- After a booking ends: ask for a review (FR-NOT-04).
create or replace function public.on_booking_completed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.is_block and new.end_at > now() - interval '2 days'
     and exists (select 1 from profiles where id = new.user_id and reminders_on) then
    perform notify(new.user_id, 'review_prompt', 'How was it? ' || (select name from resources where id = new.resource_id),
      E'Your booking has ended. Rate it in a few seconds.\n\n' || booking_text(new), '/rate/?id=' || new.id, 'booking-' || new.id || '-review');
  end if;
  return null;
exception when others then
  raise warning 'on_booking_completed: %', sqlerrm;
  return null;
end $$;
drop trigger if exists booking_completed on bookings;
create trigger booking_completed after update on bookings for each row
  when (old.status is distinct from new.status and new.status = 'completed') execute function public.on_booking_completed();

-- Tell the admins. Everyone gets it in the app; the email follows each admin's choice, except that urgent
-- messages (safety, a request about to expire) are always emailed.
create or replace function public.notify_admins(p_kind text, p_subject text, p_body text, p_link text, p_dedupe text, p_urgent boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare a profiles;
begin
  for a in select * from profiles where role = 'admin' and is_active loop
    perform notify(a.id, p_kind, p_subject, p_body, p_link, p_dedupe, p_urgent or a.admin_alerts = 'each');
  end loop;
end $$;

create or replace function public.on_request_for_admins() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  b      bookings;
  v_who  text;
  v_name text;
begin
  select * into b from bookings where id = new.id;
  if b.status is distinct from 'pending_approval' then return null; end if;
  select coalesce(full_name, email) into v_who from profiles where id = b.user_id;
  select name into v_name from resources where id = b.resource_id;
  if tg_op = 'INSERT' then
    perform notify_admins('admin_request', 'New request: ' || v_name,
      v_who || ' asked for' || case when b.series_id is not null then ' a series, starting with' else '' end || E':\n\n' || booking_text(b)
      || coalesce(E'\nPurpose: ' || nullif(btrim(b.purpose), ''), ''),
      '/admin/approvals/', 'request-' || coalesce(b.series_id, b.id));
  else
    perform notify_admins('admin_request_urgent', 'Still undecided: ' || v_name,
      'This request expires at its start time. ' || v_who || E' asked for:\n\n' || booking_text(b),
      '/admin/approvals/', 'request-urgent-' || b.id, true);
  end if;
  return null;
exception when others then
  raise warning 'on_request_for_admins: %', sqlerrm;
  return null;
end $$;
drop trigger if exists booking_admin_alert on bookings;
create constraint trigger booking_admin_alert after insert on bookings
  deferrable initially deferred for each row execute function public.on_request_for_admins();
drop trigger if exists booking_admin_urgent on bookings;
create constraint trigger booking_admin_urgent after update on bookings
  deferrable initially deferred for each row when (old.alerted_at is null and new.alerted_at is not null) execute function public.on_request_for_admins();

-- Complaints: admins hear about a new one (safety immediately), the submitter about every status change.
create or replace function public.on_complaint_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t      complaint_types;
  v_name text := (select name from resources where id = new.resource_id);
  v_ref  text := (select reference from bookings where id = new.booking_id);
begin
  if tg_op = 'INSERT' then
    select * into t from complaint_types where id = new.type_id;
    perform notify_admins(case when t.is_safety then 'admin_safety' else 'admin_complaint' end,
      case when t.is_safety then 'SAFETY issue: ' else 'New complaint: ' end || v_name,
      new.reference || ', ' || t.name || ', at ' || resource_place(new.resource_id) || E':\n\n' || new.description,
      '/admin/complaints/?id=' || new.id, 'complaint-' || new.id, t.is_safety);
  else
    perform notify(new.user_id, 'complaint_status', 'Your report ' || new.reference || ': ' || lower(replace(new.status, '_', ' ')),
      'The status of your report about ' || resource_place(new.resource_id) || ' (booking ' || v_ref || ') is now "' || initcap(replace(new.status, '_', ' ')) || '".'
      || coalesce(E'\n\nNote from the office: ' || new.resolution_note, ''),
      '/bookings/');
  end if;
  return null;
exception when others then
  raise warning 'on_complaint_event: %', sqlerrm;
  return null;
end $$;
drop trigger if exists complaint_notify_new on complaints;
create trigger complaint_notify_new after insert on complaints for each row execute function public.on_complaint_event();
drop trigger if exists complaint_notify_status on complaints;
create trigger complaint_notify_status after update on complaints
  for each row when (old.status is distinct from new.status) execute function public.on_complaint_event();

-- One email a day with what came in, for admins who chose that. Nothing new means no email.
create or replace function public.send_admin_digest() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := now() at time zone coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  a       profiles;
  v_list  text;
begin
  if extract(hour from v_local) < setting_int('digest_hour', 8) then return; end if;
  for a in select * from profiles where role = 'admin' and is_active and admin_alerts = 'daily'
            and not exists (select 1 from notifications n where n.user_id = profiles.id and n.dedupe_key = 'digest-' || v_local::date) loop
    select string_agg('- ' || subject, E'\n' order by id) into v_list from notifications
     where user_id = a.id and kind in ('admin_request','admin_complaint') and email_status = 'none' and created_at > now() - interval '24 hours';
    continue when v_list is null;
    perform notify(a.id, 'admin_digest', 'CampusBook daily summary', E'New since yesterday:\n\n' || v_list, '/admin/approvals/', 'digest-' || v_local::date);
  end loop;
end $$;

create or replace function public.set_my_notifications(p_reminders boolean default null, p_admin_alerts text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_admin_alerts is not null and p_admin_alerts not in ('each','daily','off') then raise exception 'FORBIDDEN'; end if;
  update profiles set reminders_on = coalesce(p_reminders, reminders_on), admin_alerts = coalesce(p_admin_alerts, admin_alerts) where id = auth.uid();
end $$;

create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('campusbook.system', 'on', true);
  perform mark_attendance();
  perform check_pending_requests();
  perform check_waitlist();
  perform send_reminders();
  perform send_admin_digest();
  perform set_config('campusbook.system', 'off', true);
end $$;

revoke all on function public.send_reminders(), public.on_booking_completed(), public.notify_admins(text, text, text, text, text, boolean),
  public.on_request_for_admins(), public.on_complaint_event(), public.send_admin_digest() from public, anon, authenticated;
revoke all on function public.set_my_notifications(boolean, text) from public, anon;
grant execute on function public.set_my_notifications(boolean, text) to authenticated;
