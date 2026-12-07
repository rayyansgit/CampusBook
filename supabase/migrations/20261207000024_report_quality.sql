-- 0028 Reports: busiest times, no-shows, ratings, complaints, waitlist and approvals (FR-RPT-04 to 08). Owner: Person A.
-- Undo: rollback/20261207000024_down.sql

-- Bookings under way in each hour of the week (1 = Monday).
create or replace function public.report_heatmap(p_from date, p_to date, p_category uuid default null, p_resource uuid default null)
returns table (dow int, hour int, bookings int)
language plpgsql stable security definer set search_path = public as $$
declare v_tz text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
begin
  perform report_guard(p_from, p_to);
  return query
  select extract(isodow from h)::int, extract(hour from h)::int, count(*)::int
    from bookings b join resources r on r.id = b.resource_id
    cross join lateral generate_series(date_trunc('hour', b.start_at at time zone v_tz),
                                       (b.end_at at time zone v_tz) - interval '1 second', interval '1 hour') h
   where not b.is_block and b.status in ('confirmed','completed','no_show')
     and (b.start_at at time zone v_tz)::date between p_from and p_to
     and (p_category is null or r.category_id = p_category) and (p_resource is null or r.id = p_resource)
   group by 1, 2 order by 1, 2;
end $$;

-- Totals rather than averages, so the page can add resources together correctly.
create or replace function public.report_quality(p_from date, p_to date, p_category uuid default null, p_resource uuid default null)
returns table (resource_id uuid, name text, attended int, no_shows int, rating_sum int, rating_count int,
               complaints_open int, complaints_resolved int, resolve_days numeric, waitlisted int,
               approved int, rejected int, undecided int, decide_days numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := coalesce((select value from app_settings where key = 'timezone'), 'Asia/Karachi');
  v_lo timestamptz := p_from::timestamp at time zone v_tz;
  v_hi timestamptz := (p_to + 1)::timestamp at time zone v_tz;
begin
  perform report_guard(p_from, p_to);
  return query
  select r.id, r.name,
         coalesce(a.attended, 0)::int, coalesce(a.no_shows, 0)::int, coalesce(v.total, 0)::int, coalesce(v.n, 0)::int,
         coalesce(c.open_n, 0)::int, coalesce(c.done_n, 0)::int, round(coalesce(c.days, 0), 2), coalesce(w.n, 0)::int,
         coalesce(q.approved, 0)::int, coalesce(q.rejected, 0)::int, coalesce(q.undecided, 0)::int, round(coalesce(q.days, 0), 2)
    from resources r
    left join lateral (
      select count(*) filter (where b.status = 'completed') as attended, count(*) filter (where b.status = 'no_show') as no_shows
        from bookings b where b.resource_id = r.id and not b.is_block and b.start_at >= v_lo and b.start_at < v_hi) a on true
    left join lateral (
      select sum(x.rating) as total, count(*) as n from reviews x
       where x.resource_id = r.id and not x.hidden and x.created_at >= v_lo and x.created_at < v_hi) v on true
    left join lateral (   -- a duplicate is the same problem, so it is not counted again
      select count(*) filter (where x.status in ('open','in_progress')) as open_n,
             count(*) filter (where x.status in ('resolved','closed')) as done_n,
             sum(extract(epoch from x.resolved_at - x.created_at) / 86400) filter (where x.status in ('resolved','closed')) as days
        from complaints x where x.resource_id = r.id and x.duplicate_of is null and x.created_at >= v_lo and x.created_at < v_hi) c on true
    left join lateral (
      select count(*) as n from waitlist_entries x where x.resource_id = r.id and x.joined_at >= v_lo and x.joined_at < v_hi) w on true
    left join lateral (   -- requests by the day they were made
      select count(*) filter (where b.decided_at is not null and b.status <> 'rejected') as approved,
             count(*) filter (where b.status = 'rejected') as rejected,
             count(*) filter (where b.status in ('pending_approval','expired')) as undecided,
             sum(extract(epoch from b.decided_at - b.created_at) / 86400) as days
        from bookings b where b.resource_id = r.id and not b.is_block and b.created_at >= v_lo and b.created_at < v_hi) q on true
   where (p_category is null or r.category_id = p_category) and (p_resource is null or r.id = p_resource)
   order by r.name;
end $$;

revoke all on function public.report_heatmap(date, date, uuid, uuid), public.report_quality(date, date, uuid, uuid) from public, anon;
grant execute on function public.report_heatmap(date, date, uuid, uuid), public.report_quality(date, date, uuid, uuid) to authenticated;
