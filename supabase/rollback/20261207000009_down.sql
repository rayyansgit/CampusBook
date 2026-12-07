-- Undo 20261207000009_waitlist_claims.sql
drop function if exists public.leave_waitlist(uuid, boolean);
drop function if exists public.accept_offer(uuid);
