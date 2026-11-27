-- 0015 Reviews (FR-REV-01, 02, 03, 07). Owner: Person C.
-- Undo: rollback/20261207000011_down.sql

create table if not exists reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references bookings(id),   -- at most one per booking
  resource_id uuid not null references resources(id),
  user_id     uuid not null references profiles(id),
  rating      int  not null check (rating between 1 and 5),
  comment     text check (char_length(comment) <= 500),
  hidden      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists reviews_resource_idx on reviews(resource_id);

insert into app_settings(key, value) values ('review_window_days', '7') on conflict (key) do nothing;

-- Authors see their own review, admins see all. Everyone else only sees the nameless summary (next migration).
alter table reviews enable row level security;
drop policy if exists reviews_read on reviews;
create policy reviews_read on reviews for select using (user_id = auth.uid() or is_admin());
revoke insert, update, delete on reviews from anon, authenticated;
grant select on reviews to authenticated;

create or replace function public.submit_review(p_booking uuid, p_rating int, p_comment text default null) returns reviews
language plpgsql security definer set search_path = public as $$
declare
  b     bookings;
  v_row reviews;
begin
  select * into b from bookings where id = p_booking and user_id = auth.uid() and not is_block;
  if not found then raise exception 'NOT_FOUND'; end if;
  if b.status <> 'completed' then raise exception 'REVIEW_NOT_COMPLETED'; end if;   -- also refuses no-shows (FR-REV-07)
  if now() > b.end_at + make_interval(days => setting_int('review_window_days', 7)) then raise exception 'REVIEW_WINDOW_CLOSED'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'REVIEW_RATING'; end if;
  if char_length(btrim(coalesce(p_comment, ''))) > 500 then raise exception 'REVIEW_TOO_LONG'; end if;
  begin
    insert into reviews (booking_id, resource_id, user_id, rating, comment)
    values (b.id, b.resource_id, b.user_id, p_rating, nullif(btrim(coalesce(p_comment, '')), '')) returning * into v_row;
  exception when unique_violation then
    raise exception 'REVIEW_EXISTS';
  end;
  return v_row;
end $$;

revoke all on function public.submit_review(uuid, int, text) from public, anon;
grant execute on function public.submit_review(uuid, int, text) to authenticated;
