-- 0029 One person's booking history, for disputes; every lookup is logged with its reason (FR-RPT-10, NFR-SEC-04). Owner: Person A.
-- Undo: rollback/20261207000025_down.sql

create or replace function public.admin_user_history(p_user uuid, p_reason text)
returns table (reference text, resource text, start_at timestamptz, end_at timestamptz, status booking_status, checked_in_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'LOOKUP_REASON'; end if;
  select email into v_email from profiles where id = p_user;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
  perform log_audit('users.lookup', v_email, jsonb_build_object('reason', btrim(p_reason)));
  return query select b.reference, r.name, b.start_at, b.end_at, b.status, b.checked_in_at
    from bookings b join resources r on r.id = b.resource_id
   where b.user_id = p_user and not b.is_block order by b.start_at desc limit 200;
end $$;

revoke all on function public.admin_user_history(uuid, text) from public, anon;
grant execute on function public.admin_user_history(uuid, text) to authenticated;
