-- 0019 Complaint history per resource and duplicates (FR-CMP-08, FR-CMP-09). Owner: Person C.
-- Undo: rollback/20261207000015_down.sql

alter table complaints add column if not exists duplicate_of uuid references complaints(id);

-- Links a complaint to the original and closes it. The original must itself be an original, so there are no chains.
create or replace function public.mark_duplicate(p_complaint uuid, p_original uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  c complaints;
  o complaints;
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into c from complaints where id = p_complaint for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into o from complaints where id = p_original;
  if not found or o.id = c.id or o.duplicate_of is not null or o.resource_id <> c.resource_id
     or exists (select 1 from complaints where duplicate_of = c.id) then
    raise exception 'DUPLICATE_INVALID';
  end if;
  update complaints
     set duplicate_of = o.id, status = 'closed', resolved_at = coalesce(resolved_at, now()), updated_at = now(),
         resolution_note = coalesce(resolution_note, 'Already reported as ' || o.reference || '. We are handling it there.')
   where id = c.id;
  insert into complaint_events (complaint_id, actor, kind, detail) values (c.id, auth.uid(), 'duplicate', 'Duplicate of ' || o.reference);
end $$;

revoke all on function public.mark_duplicate(uuid, uuid) from public, anon;
grant execute on function public.mark_duplicate(uuid, uuid) to authenticated;
