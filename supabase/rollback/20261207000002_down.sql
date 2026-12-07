-- Undo 20261207000002_recurring_series.sql (series bookings stay as plain bookings).
drop function if exists public.create_series(uuid, text, int[], date, date, int, time, time, int, text, date[]);
drop function if exists public.preview_series(uuid, text, int[], date, date, int, time, time, int, text);
drop function if exists public.series_dates(text, int[], date, date, int);
alter table bookings drop column if exists series_id;
drop table if exists booking_series;
delete from app_settings where key = 'max_occurrences';
