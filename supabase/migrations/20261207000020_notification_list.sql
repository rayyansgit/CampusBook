-- 0024 In-app notification list (FR-NOT-09). Owner: Person B.
-- Undo: rollback/20261207000020_down.sql

create index if not exists notifications_unread_idx on notifications(user_id) where read_at is null;

create or replace function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;
revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;
