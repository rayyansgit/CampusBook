-- 0021 Notification outbox (FR-NOT-06). Owner: Person B.
-- The database writes a row per message; the send-notifications Edge Function emails it later. Booking actions
-- therefore never wait for, or fail because of, email. Undo: rollback/20261207000017_down.sql

create table if not exists notifications (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references profiles(id) on delete cascade,
  kind            text not null,
  subject         text not null,
  body            text not null,
  link            text,                    -- path in the app, e.g. /bookings/
  dedupe_key      text,                    -- the same key is never sent twice to the same user
  created_at      timestamptz not null default now(),
  read_at         timestamptz,
  email_status    text not null default 'pending' check (email_status in ('pending','sending','sent','failed','none')),
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at      timestamptz,
  sent_at         timestamptz,
  last_error      text
);
create unique index if not exists notifications_dedupe on notifications(user_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_user_idx on notifications(user_id, id desc);
create index if not exists notifications_queue_idx on notifications(next_attempt_at) where email_status in ('pending','sending');

insert into app_settings(key, value) values ('site_url', 'https://rayyansgit.github.io/CampusBook') on conflict (key) do nothing;

alter table notifications enable row level security;
drop policy if exists notifications_read on notifications;
create policy notifications_read on notifications for select using (user_id = auth.uid() or is_admin());
revoke insert, update, delete on notifications from anon, authenticated;
grant select on notifications to authenticated;

-- Queue a message. Never raises: a notification problem must not undo a booking (FR-NOT-06).
create or replace function public.notify(
  p_user uuid, p_kind text, p_subject text, p_body text, p_link text default null, p_dedupe text default null, p_email boolean default true
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, subject, body, link, dedupe_key, email_status)
  values (p_user, p_kind, p_subject, p_body, p_link, p_dedupe, case when p_email then 'pending' else 'none' end)
  on conflict do nothing;
exception when others then
  raise warning 'notify %: %', p_kind, sqlerrm;
end $$;

-- Used only by the Edge Function (service role). "skip locked" lets two runs overlap without sending twice;
-- a run that died is picked up again after 10 minutes. Anything older than a day is out of date, so it is not sent.
create or replace function public.claim_notifications(p_limit int default 20)
returns table (id bigint, email text, full_name text, subject text, body text, link text, site_url text)
language plpgsql security definer set search_path = public as $$
begin
  update notifications n set email_status = 'failed', last_error = 'Not sent within 24 hours.'
   where n.email_status in ('pending','sending') and n.created_at < now() - interval '24 hours';
  return query
  with picked as (
    select n.id from notifications n
     where (n.email_status = 'pending' and n.next_attempt_at <= now())
        or (n.email_status = 'sending' and n.claimed_at < now() - interval '10 minutes')
     order by n.id limit p_limit for update skip locked
  ), claimed as (
    update notifications n set email_status = 'sending', claimed_at = now(), attempts = n.attempts + 1
      from picked where n.id = picked.id returning n.*
  )
  select c.id, p.email, p.full_name, c.subject, c.body, c.link,
         coalesce((select value from app_settings where key = 'site_url'), '')
    from claimed c join profiles p on p.id = c.user_id order by c.id;
end $$;

-- Retries after 2, 4, 8 and 16 minutes, then gives up and leaves it in the admin failure log.
create or replace function public.finish_notification(p_id bigint, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update notifications
     set email_status    = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
         sent_at         = case when p_ok then now() end,
         next_attempt_at = now() + make_interval(mins => power(2, least(attempts, 5))::int),
         last_error      = case when p_ok then null else left(p_error, 500) end
   where id = p_id and email_status = 'sending';
$$;

create or replace function public.admin_retry_email(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  update notifications set email_status = 'pending', attempts = 0, next_attempt_at = now(), created_at = now()
   where id = p_id and email_status = 'failed';
end $$;

-- Every minute, if there is something to send: call the Edge Function. Needs pg_net and two Vault secrets
-- (docs/SETUP.md, "Email"). Without them it does nothing, and messages still appear in the app.
create or replace function public.dispatch_notifications() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  if not exists (select 1 from notifications where email_status in ('pending','sending') and next_attempt_at <= now()) then return; end if;
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then return; end if;
  execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'campusbook_project_url'),
                    (select decrypted_secret from vault.decrypted_secrets where name = 'campusbook_cron_secret')$q$ into v_url, v_secret;
  if v_url is null or v_secret is null then return; end if;
  execute $q$select net.http_post(url := $1, headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', $2::text), body := '{}'::jsonb)$q$
    using rtrim(v_url, '/') || '/functions/v1/send-notifications', v_secret;
end $$;

do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net not available (%): enable it under Database > Extensions', sqlerrm;
end $$;

revoke all on function public.notify(uuid, text, text, text, text, text, boolean), public.claim_notifications(int),
  public.finish_notification(bigint, boolean, text), public.dispatch_notifications() from public, anon, authenticated;
grant execute on function public.claim_notifications(int), public.finish_notification(bigint, boolean, text) to service_role;
revoke all on function public.admin_retry_email(bigint) from public, anon;
grant execute on function public.admin_retry_email(bigint) to authenticated;

select public.schedule_job('campusbook-email', '* * * * *', 'select public.dispatch_notifications()');
