-- Undo 20261207000016_phone_and_users.sql (deletes the stored phone numbers).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dom text := lower(split_part(new.email, '@', 2));
  r   user_role;
begin
  select default_role into r from allowed_domains where domain = dom;
  if r is null then raise exception 'DOMAIN_NOT_ALLOWED'; end if;
  insert into profiles (id, email, full_name, role) values (new.id, lower(new.email), new.raw_user_meta_data ->> 'full_name', r);
  return new;
end $$;
drop function if exists public.admin_update_user(uuid, user_role, text, boolean);
drop function if exists public.admin_users();
drop function if exists public.update_my_phone(text);
drop index if exists profiles_phone_unique;
alter table profiles drop column if exists phone;
drop function if exists public.normalize_phone(text);
