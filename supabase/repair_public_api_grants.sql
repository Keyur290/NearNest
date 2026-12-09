-- Run in Supabase SQL Editor after schema.sql when profile/friends/notification
-- requests fail with "permission denied for table ...".
-- These grants do not bypass RLS; existing policies still restrict each row.
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.friend_requests to authenticated;
grant select, insert on public.friendships to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, update on public.notifications to authenticated;
grant select, insert, update, delete on public.user_locations to authenticated;
grant usage, select on all sequences in schema public to authenticated;
