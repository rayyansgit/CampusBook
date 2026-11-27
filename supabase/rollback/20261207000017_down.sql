-- Undo 20261207000017_notifications.sql (deletes all notifications).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule('campusbook-email') where exists (select 1 from cron.job where jobname = 'campusbook-email')$q$;
  end if;
end $$;
drop function if exists public.dispatch_notifications();
drop function if exists public.admin_retry_email(bigint);
drop function if exists public.finish_notification(bigint, boolean, text);
drop function if exists public.claim_notifications(int);
drop function if exists public.notify(uuid, text, text, text, text, text, boolean);
drop table if exists notifications;
delete from app_settings where key = 'site_url';
