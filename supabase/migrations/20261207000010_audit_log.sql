-- 0014 Audit log of admin actions (NFR-SEC-04). Owner: Person E.
-- Written by database triggers, so an admin action cannot skip it. Nobody can edit or delete entries from the app.
-- Undo: rollback/20261207000010_down.sql

create table if not exists audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid references profiles(id) on delete set null,
  action     text not null,             -- e.g. 'resources.update', 'bookings.status', 'users.lookup'
  target_id  text,
  details    jsonb not null default '{}'
);
create index if not exists audit_log_at_idx on audit_log(at desc);
alter table audit_log enable row level security;
drop policy if exists audit_admin_read on audit_log;
create policy audit_admin_read on audit_log for select using (is_admin());
revoke all on audit_log from anon, authenticated;
grant select on audit_log to authenticated;

create or replace function public.log_audit(p_action text, p_target text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into audit_log (actor, action, target_id, details) values (auth.uid(), p_action, p_target, coalesce(p_details, '{}'));
$$;

-- Generic trigger: records what an ADMIN changed as {column: [old, new]}. Automatic jobs are not admin actions,
-- even when an admin's page is what triggered them, so run_housekeeping sets campusbook.system = on.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old  jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  v_new  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  v_row  jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_diff jsonb;
begin
  if not is_admin() or current_setting('campusbook.system', true) = 'on' then return null; end if;
  -- an admin's bookings for themselves are ordinary use, not an admin action
  if tg_table_name = 'bookings' and (v_row ->> 'user_id')::uuid = auth.uid()
     and not (v_row ->> 'is_block')::boolean and (v_row ->> 'decided_by') is null then return null; end if;

  select jsonb_object_agg(k, jsonb_build_array(v_old -> k, v_new -> k)) into v_diff
    from (select jsonb_object_keys(v_old || v_new) k) keys
   where (v_old -> k) is distinct from (v_new -> k);
  if v_diff is null then return null; end if;
  perform log_audit(tg_table_name || '.' || lower(tg_op),
                    coalesce(v_row ->> 'reference', v_row ->> 'name', v_row ->> 'email', v_row ->> 'key', v_row ->> 'domain', v_row ->> 'id'),
                    v_diff);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['resources','categories','blackouts','allowed_domains','app_settings','profiles','bookings'] loop
    execute format('drop trigger if exists audit_%1$s on %1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on %1$I for each row execute function audit_row()', t);
  end loop;
end $$;

create or replace function public.run_housekeeping() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('campusbook.system', 'on', true);
  perform mark_attendance();
  perform check_pending_requests();
  perform check_waitlist();
  perform set_config('campusbook.system', 'off', true);
end $$;

revoke all on function public.log_audit(text, text, jsonb), public.audit_row() from public, anon, authenticated;
