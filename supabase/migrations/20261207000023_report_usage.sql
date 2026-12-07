-- 0027 Reports: utilization per resource (FR-RPT-01, 02, 03). Owner: Person A.
-- Undo: rollback/20261207000023_down.sql

-- Admin-only, and at most a year at a time.
create or replace function public.report_guard(p_from date, p_to date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'REPORT_RANGE'; end if;
end $$;

-- Booked hours count confirmed, completed and no-show bookings: the slot was taken either way.
-- Bookable hours are the opening hours minus blackouts and admin blocks, from the day the resource was added.
create or replace function public.report_usage(p_from date, p_to date, p_category uuid default null, p_resource uuid default null)
returns table (resource_id uuid, name text, category text, bookings int, booked_hours numeric, bookable_hours numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_tz text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
begin
  perform report_guard(p_from, p_to);
  return query
  with res as (
    select r.*, c.name as cat from resources r join categories c on c.id = r.category_id
     where (p_category is null or r.category_id = p_category) and (p_resource is null or r.id = p_resource)
  ), used as (
    select b.resource_id as rid, count(*)::int as n, sum(extract(epoch from b.end_at - b.start_at)) / 3600 as hours
      from bookings b join res on res.id = b.resource_id
     where not b.is_block and b.status in ('confirmed','completed','no_show')
       and (b.start_at at time zone v_tz)::date between p_from and p_to
     group by 1
  ), closed as (
    select x.rid, range_agg(x.span) as spans from (
      select res.id as rid, tstzrange(k.starts_at, k.ends_at) as span
        from blackouts k join res on k.resource_id = res.id or k.category_id = res.category_id
      union all
      select b.resource_id, tstzrange(b.start_at, b.end_at) from bookings b join res on res.id = b.resource_id
       where b.is_block and b.status in ('confirmed','completed')
    ) x group by x.rid
  ), open_hours as (
    select res.id as rid, sum(extract(epoch from upper(s) - lower(s))) / 3600 as hours
      from res
      cross join lateral generate_series(greatest(p_from, (res.created_at at time zone v_tz)::date)::timestamp, p_to::timestamp, interval '1 day') d
      left join closed on closed.rid = res.id
      cross join lateral unnest(
        tstzmultirange(tstzrange((d + res.open_time) at time zone v_tz, (d + greatest(res.close_time, res.open_time)) at time zone v_tz))
        - coalesce(closed.spans, '{}'::tstzmultirange)) s
     group by res.id
  )
  select res.id, res.name, res.cat, coalesce(used.n, 0), round(coalesce(used.hours, 0), 1), round(coalesce(open_hours.hours, 0), 1)
    from res left join used on used.rid = res.id left join open_hours on open_hours.rid = res.id
   where res.status <> 'retired' or used.n > 0
   order by 5 desc, 2;
end $$;

revoke all on function public.report_guard(date, date) from public, anon, authenticated;
revoke all on function public.report_usage(date, date, uuid, uuid) from public, anon;
grant execute on function public.report_usage(date, date, uuid, uuid) to authenticated;
