-- Undo 20261207000010_audit_log.sql (deletes the audit history).
do $$
declare t text;
begin
  foreach t in array array['resources','categories','blackouts','allowed_domains','app_settings','profiles','bookings'] loop
    execute format('drop trigger if exists audit_%1$s on %1$I', t);
  end loop;
end $$;
drop function if exists public.audit_row();
drop function if exists public.log_audit(text, text, jsonb);
drop table if exists audit_log;
