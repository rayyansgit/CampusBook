-- Undo 20261207000013_complaints.sql (deletes all complaints; empty the complaint-photos bucket in the dashboard).
do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists complaint_photo_upload on storage.objects';
    execute 'drop policy if exists complaint_photo_read on storage.objects';
  end if;
end $$;
drop function if exists public.set_complaint_status(uuid, text, text);
drop function if exists public.submit_complaint(uuid, uuid, text, text);
drop table if exists complaint_events;
drop table if exists complaints;
drop function if exists public.log_complaint_status();
drop table if exists complaint_types;
drop sequence if exists complaint_ref_seq;
delete from app_settings where key = 'complaint_window_days';
