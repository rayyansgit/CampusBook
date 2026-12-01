-- 0026 Remaining quota for users, settings editor and audit for admins (FR-QUO-01, 08, 09; NFR-MNT-01). Owner: Person A.
-- Undo: rollback/20261207000022_down.sql

-- My limits: on one resource, or on everything. p_at picks the day or week.
create or replace function public.my_quotas(p_resource uuid default null, p_at timestamptz default now())
returns table (id uuid, name text, scope text, subject text, metric text, max_value numeric, used numeric)
language sql stable security definer set search_path = public as $$
  select q.id, q.name, coalesce(r.name, c.name), q.subject, q.metric, q.max_value, round(quota_used(q, auth.uid(), p_at), 2)
    from quota_rules q
    left join resources r  on r.id = q.resource_id
    left join categories c on c.id = q.category_id
   where exists (select 1 from resources x cross join lateral quota_rules_for(auth.uid(), x.id) a
                  where a.id = q.id and x.status <> 'retired' and (p_resource is null or x.id = p_resource))
   order by q.name;
$$;

-- Settings are text, and a typo in one could stop the automatic jobs, so they are changed through this check.
create or replace function public.set_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v    text := btrim(coalesce(p_value, ''));
  v_lo int;
  v_hi int;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_key = 'checkin_required' then
    if v not in ('true','false') then raise exception 'SETTING_INVALID'; end if;
    -- switching it back on must not turn the bookings made meanwhile into no-shows
    if v = 'true' then update app_settings set value = now()::text where key = 'checkin_since'
      and (select value from app_settings where key = 'checkin_required') = 'false'; end if;
  elsif p_key = 'site_url' then
    if v !~ '^https://[^\s<>"]+$' then raise exception 'SETTING_INVALID'; end if;
  else
    select lo, hi into v_lo, v_hi from (values
      ('claim_window_minutes', 5, 1440), ('claim_window_short_minutes', 5, 1440), ('claim_short_within_hours', 0, 168),
      ('review_window_days', 1, 60), ('review_edit_hours', 0, 336), ('complaint_window_days', 1, 60), ('pending_alert_hours', 1, 336),
      ('checkin_before_minutes', 0, 120), ('checkin_after_minutes', 1, 120), ('max_occurrences', 1, 52),
      ('large_space_capacity', 1, 1000), ('week_starts_on', 1, 7), ('digest_hour', 0, 23)) as s(k, lo, hi) where k = p_key;
    if not found or v !~ '^[0-9]{1,4}$' or v::int not between v_lo and v_hi then raise exception 'SETTING_INVALID'; end if;
  end if;
  insert into app_settings(key, value) values (p_key, v) on conflict (key) do update set value = excluded.value;
end $$;

drop trigger if exists audit_quota_rules on quota_rules;
create trigger audit_quota_rules after insert or update or delete on quota_rules for each row execute function audit_row();
drop trigger if exists audit_quota_exemptions on quota_exemptions;
create trigger audit_quota_exemptions after insert or update or delete on quota_exemptions for each row execute function audit_row();

revoke all on function public.my_quotas(uuid, timestamptz), public.set_setting(text, text) from public, anon;
grant execute on function public.my_quotas(uuid, timestamptz), public.set_setting(text, text) to authenticated;
