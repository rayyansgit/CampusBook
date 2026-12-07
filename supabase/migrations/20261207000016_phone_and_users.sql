-- 0020 Phone number at registration and user management (FR-ACC-10, FR-ACC-06, 07). Owner: Person B.
-- Undo: rollback/20261207000016_down.sql

-- 03XX-XXXXXXX, 92..., 0092... or +92 3XX XXXXXXX become +923XXXXXXXXX. Anything else is null.
create or replace function public.normalize_phone(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when d ~ '^03[0-9]{9}$'     then '+92' || substr(d, 2)
    when d ~ '^923[0-9]{9}$'    then '+' || d
    when d ~ '^00923[0-9]{9}$'  then '+' || substr(d, 3)
  end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- Nullable: accounts made before this migration have no number until their owner adds one.
alter table profiles add column if not exists phone text;
alter table profiles drop constraint if exists profiles_phone_format;
alter table profiles add constraint profiles_phone_format check (phone ~ '^\+923[0-9]{9}$');
create unique index if not exists profiles_phone_unique on profiles(phone);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dom     text := lower(split_part(new.email, '@', 2));
  r       user_role;
  v_phone text := normalize_phone(new.raw_user_meta_data ->> 'phone');
begin
  select default_role into r from allowed_domains where domain = dom;
  if r is null then raise exception 'DOMAIN_NOT_ALLOWED'; end if;
  if v_phone is null then raise exception 'PHONE_INVALID'; end if;
  -- A registration that was never verified (mistyped email) must not keep the number from its owner.
  update profiles p set phone = null from auth.users u
   where u.id = p.id and p.phone = v_phone and u.email_confirmed_at is null;
  if exists (select 1 from profiles where phone = v_phone) then raise exception 'PHONE_TAKEN'; end if;
  insert into profiles (id, email, full_name, role, phone)
  values (new.id, lower(new.email), new.raw_user_meta_data ->> 'full_name', r, v_phone);
  return new;
end $$;

create or replace function public.update_my_phone(p_phone text) returns text
language plpgsql security definer set search_path = public as $$
declare v_phone text := normalize_phone(p_phone);
begin
  if v_phone is null then raise exception 'PHONE_INVALID'; end if;
  begin
    update profiles set phone = v_phone where id = auth.uid() and is_active;
    if not found then raise exception 'ACCOUNT_INACTIVE'; end if;
  exception when unique_violation then
    raise exception 'PHONE_TAKEN';
  end;
  return v_phone;
end $$;

-- "Verified" lives in auth.users, which the app cannot read, so the list comes from a function.
create or replace function public.admin_users()
returns table (id uuid, email text, full_name text, phone text, role user_role, society text, is_active boolean, verified boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  return query select p.id, p.email, p.full_name, p.phone, p.role, p.society, p.is_active, u.email_confirmed_at is not null, p.created_at
    from profiles p join auth.users u on u.id = p.id order by p.full_name nulls last, p.email;
end $$;

create or replace function public.admin_update_user(p_user uuid, p_role user_role, p_society text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_society text := nullif(btrim(coalesce(p_society, '')), '');
begin
  if not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_role is null or p_active is null then raise exception 'FORBIDDEN'; end if;
  if p_user = auth.uid() and (p_role <> 'admin' or not p_active) then raise exception 'CANNOT_CHANGE_SELF'; end if;  -- no locking yourself out
  if p_role = 'society' and v_society is null then raise exception 'SOCIETY_REQUIRED'; end if;
  update profiles set role = p_role, society = case when p_role = 'society' then v_society end, is_active = p_active where id = p_user;
  if not found then raise exception 'USER_NOT_FOUND'; end if;
end $$;

grant select on allowed_domains to anon, authenticated;
grant insert, update, delete on allowed_domains to authenticated;   -- RLS still limits this to admins

revoke all on function public.update_my_phone(text), public.admin_users(), public.admin_update_user(uuid, user_role, text, boolean) from public, anon;
grant execute on function public.update_my_phone(text), public.admin_users(), public.admin_update_user(uuid, user_role, text, boolean) to authenticated;
