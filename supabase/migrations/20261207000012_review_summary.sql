-- 0016 Rating summary, editing and hiding reviews (FR-REV-04, 05, 06). Owner: Person C.
-- Undo: rollback/20261207000012_down.sql

insert into app_settings(key, value) values ('review_edit_hours', '48') on conflict (key) do nothing;

-- Average, count and recent comments, never who wrote them (FR-REV-05). Hidden reviews are left out.
create or replace function public.resource_rating(p_resource uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'average', (select round(avg(rating), 1) from reviews where resource_id = p_resource and not hidden),
    'count',   (select count(*) from reviews where resource_id = p_resource and not hidden),
    'recent',  coalesce((select jsonb_agg(jsonb_build_object('rating', x.rating, 'comment', x.comment, 'on', x.created_at::date) order by x.created_at desc)
                           from (select * from reviews where resource_id = p_resource and not hidden and comment is not null
                                  order by created_at desc limit 5) x), '[]'::jsonb));
$$;

create or replace function public.edit_review(p_review uuid, p_rating int, p_comment text default null) returns reviews
language plpgsql security definer set search_path = public as $$
declare v_row reviews;
begin
  select * into v_row from reviews where id = p_review and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if now() > v_row.created_at + make_interval(hours => setting_int('review_edit_hours', 48)) then raise exception 'REVIEW_EDIT_CLOSED'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'REVIEW_RATING'; end if;
  if char_length(btrim(coalesce(p_comment, ''))) > 500 then raise exception 'REVIEW_TOO_LONG'; end if;
  update reviews set rating = p_rating, comment = nullif(btrim(coalesce(p_comment, '')), ''), updated_at = now()
   where id = p_review returning * into v_row;
  return v_row;
end $$;

create or replace function public.hide_review(p_review uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  update reviews set hidden = p_hidden where id = p_review;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

drop trigger if exists audit_reviews on reviews;
create trigger audit_reviews after update of hidden on reviews for each row execute function audit_row();

revoke all on function public.resource_rating(uuid), public.edit_review(uuid, int, text), public.hide_review(uuid, boolean) from public, anon;
grant execute on function public.resource_rating(uuid), public.edit_review(uuid, int, text), public.hide_review(uuid, boolean) to authenticated;
