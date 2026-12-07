-- Undo 20261207000020_notification_list.sql
drop function if exists public.mark_notifications_read();
drop index if exists notifications_unread_idx;
