-- Undo 20261207000003_edit_series.sql. Re-run 20261207000001 afterwards to restore the earlier change_booking.
drop function if exists public.change_series(uuid, text, time, time);
drop function if exists public.cancel_series(uuid, text);
