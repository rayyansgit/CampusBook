-- Undo 20261207000011_reviews.sql (deletes all reviews).
drop function if exists public.submit_review(uuid, int, text);
drop table if exists reviews;
delete from app_settings where key = 'review_window_days';
