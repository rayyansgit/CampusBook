-- Undo 20261207000024_report_quality.sql
drop function if exists public.report_quality(date, date, uuid, uuid);
drop function if exists public.report_heatmap(date, date, uuid, uuid);
