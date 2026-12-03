-- Undo 20261207000023_report_usage.sql
drop function if exists public.report_usage(date, date, uuid, uuid);
drop function if exists public.report_guard(date, date);
