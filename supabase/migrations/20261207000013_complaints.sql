-- 0017 Complaints: report an issue and follow it (FR-CMP-01 to 04, 06). Owner: Person C.
-- Undo: rollback/20261207000013_down.sql

create table if not exists complaint_types (
  id        uuid primary key default gen_random_uuid(),
  name      text not null unique,
  is_safety boolean not null default false,   -- alerts admins immediately (FR-CMP-07)
  is_active boolean not null default true,
  sort      int not null default 100
);
insert into complaint_types (name, is_safety, sort) values
  ('Equipment', false, 1), ('AC / HVAC', false, 2), ('Cleanliness', false, 3),
  ('Furniture', false, 4), ('Safety', true, 5), ('Other', false, 6)
on conflict (name) do nothing;

create sequence if not exists complaint_ref_seq start 1;
create table if not exists complaints (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique default ('C-' || lpad(nextval('complaint_ref_seq')::text, 3, '0')),
  resource_id     uuid not null references resources(id),
  booking_id      uuid not null references bookings(id),
  user_id         uuid not null references profiles(id),
  type_id         uuid not null references complaint_types(id),
  description     text not null check (char_length(btrim(description)) > 0),
  photo_path      text,
  status          text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  resolution_note text,                         -- shown to the submitter
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  resolved_at     timestamptz
);
create index if not exists complaints_resource_idx on complaints(resource_id, created_at desc);
create index if not exists complaints_user_idx on complaints(user_id);

-- Time-stamped history. Admins only, because it also holds their internal notes.
create table if not exists complaint_events (
  id           bigint generated always as identity primary key,
  complaint_id uuid not null references complaints(id) on delete cascade,
  at           timestamptz not null default now(),
  actor        uuid references profiles(id) on delete set null,
  kind         text not null check (kind in ('opened','status','type','note','duplicate','out_of_service')),
  detail       text not null
);
create index if not exists complaint_events_idx on complaint_events(complaint_id, id);

insert into app_settings(key, value) values ('complaint_window_days', '7') on conflict (key) do nothing;

alter table complaint_types  enable row level security;
alter table complaints       enable row level security;
alter table complaint_events enable row level security;
drop policy if exists ctypes_read on complaint_types;
create policy ctypes_read on complaint_types for select to authenticated using (true);
drop policy if exists ctypes_admin on complaint_types;
create policy ctypes_admin on complaint_types for all using (is_admin()) with check (is_admin());
drop policy if exists complaints_read on complaints;
create policy complaints_read on complaints for select using (user_id = auth.uid() or is_admin());
drop policy if exists cevents_read on complaint_events;
create policy cevents_read on complaint_events for select using (is_admin());
grant select, insert, update on complaint_types to authenticated;
revoke insert, update, delete on complaints, complaint_events from anon, authenticated;
grant select on complaints, complaint_events to authenticated;

-- From the start of the booking until 7 days after it ends. A no-show may still report: a locked room or a
-- broken door is a reason not to have checked in. Cancelled, rejected and expired bookings may not.
create or replace function public.submit_complaint(p_booking uuid, p_type uuid, p_description text, p_photo text default null)
returns complaints
language plpgsql security definer set search_path = public as $$
declare
  b     bookings;
  v_row complaints;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_active) then raise exception 'ACCOUNT_INACTIVE'; end if;
  select * into b from bookings where id = p_booking and user_id = auth.uid() and not is_block;
  if not found then raise exception 'NOT_FOUND'; end if;
  if b.status not in ('confirmed','completed','no_show') then raise exception 'COMPLAINT_NOT_ALLOWED'; end if;
  if now() < b.start_at then raise exception 'COMPLAINT_TOO_EARLY'; end if;
  if now() > b.end_at + make_interval(days => setting_int('complaint_window_days', 7)) then raise exception 'COMPLAINT_WINDOW_CLOSED'; end if;
  if nullif(btrim(coalesce(p_description, '')), '') is null then raise exception 'COMPLAINT_DESCRIPTION'; end if;
  if not exists (select 1 from complaint_types where id = p_type and is_active) then raise exception 'COMPLAINT_TYPE'; end if;
  if p_photo is not null and split_part(p_photo, '/', 1) <> auth.uid()::text then raise exception 'FORBIDDEN'; end if;
  insert into complaints (resource_id, booking_id, user_id, type_id, description, photo_path)
  values (b.resource_id, b.id, b.user_id, p_type, btrim(p_description), p_photo) returning * into v_row;
  insert into complaint_events (complaint_id, actor, kind, detail) values (v_row.id, v_row.user_id, 'opened', 'Open');
  return v_row;
end $$;

-- Admin only. Resolving needs a resolution note, because the submitter is told what was done (FR-CMP-06).
create or replace function public.set_complaint_status(p_complaint uuid, p_status text, p_resolution text default null)
returns complaints
language plpgsql security definer set search_path = public as $$
declare
  c      complaints;
  v_note text := nullif(btrim(coalesce(p_resolution, '')), '');
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_status is null or p_status not in ('open','in_progress','resolved','closed') then raise exception 'COMPLAINT_STATUS'; end if;
  select * into c from complaints where id = p_complaint for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_status = 'resolved' and coalesce(v_note, c.resolution_note) is null then raise exception 'RESOLUTION_REQUIRED'; end if;
  update complaints
     set status = p_status, resolution_note = coalesce(v_note, resolution_note), updated_at = now(),
         resolved_at = case when p_status in ('resolved','closed') then coalesce(resolved_at, now()) else null end
   where id = p_complaint returning * into c;
  return c;
end $$;

-- Every status change is time-stamped, however it happens.
create or replace function public.log_complaint_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into complaint_events (complaint_id, actor, kind, detail)
  values (new.id, auth.uid(), 'status', initcap(replace(new.status, '_', ' ')));
  return null;
end $$;
drop trigger if exists complaint_status on complaints;
create trigger complaint_status after update of status on complaints
  for each row when (old.status is distinct from new.status) execute function public.log_complaint_status();

drop trigger if exists audit_complaints on complaints;
create trigger audit_complaints after update on complaints for each row execute function audit_row();
drop trigger if exists audit_complaint_types on complaint_types;
create trigger audit_complaint_types after insert or update or delete on complaint_types for each row execute function audit_row();

revoke all on function public.log_complaint_status() from public, anon, authenticated;
revoke all on function public.submit_complaint(uuid, uuid, text, text), public.set_complaint_status(uuid, text, text) from public, anon;
grant execute on function public.submit_complaint(uuid, uuid, text, text), public.set_complaint_status(uuid, text, text) to authenticated;

-- Photos: a private bucket. Each user uploads to their own folder; only they and admins can look.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Supabase Storage is not available; complaint photos stay off.';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('complaint-photos', 'complaint-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists complaint_photo_upload on storage.objects';
  execute 'drop policy if exists complaint_photo_read on storage.objects';
  execute $p$create policy complaint_photo_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'complaint-photos' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  execute $p$create policy complaint_photo_read on storage.objects for select to authenticated
    using (bucket_id = 'complaint-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))$p$;
end $$;
