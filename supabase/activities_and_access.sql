-- Apply once in Supabase SQL Editor on an existing NearNest project.
-- Repairs authenticated Data API grants and adds the real member-led activity
-- and RSVP feature. RLS remains enabled and limits members to their own writes.
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.friend_requests to authenticated;
grant select, insert on public.friendships to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, update on public.notifications to authenticated;
grant select, insert, update, delete on public.user_locations to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create table if not exists public.community_events (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(trim(title)) between 4 and 100),
  description text not null default '' check (length(description) <= 1200),
  category text not null check (category in ('Coffee & food','Outdoors','Arts & culture','Books & study','Fitness','Games','Volunteering','Other')),
  starts_at timestamptz not null,
  venue_name text not null check (length(trim(venue_name)) between 2 and 120),
  city text not null check (length(trim(city)) between 2 and 80),
  neighbourhood text,
  status text not null default 'published' check (status in ('published','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_events_upcoming on public.community_events (starts_at) where status = 'published';
alter table public.community_events enable row level security;
drop policy if exists "members read published activities" on public.community_events;
create policy "members read published activities" on public.community_events for select to authenticated using (status = 'published' or creator_id = auth.uid());
drop policy if exists "members host activities" on public.community_events;
create policy "members host activities" on public.community_events for insert to authenticated with check (creator_id = auth.uid() and status = 'published');
drop policy if exists "hosts edit own activities" on public.community_events;
create policy "hosts edit own activities" on public.community_events for update to authenticated using (creator_id = auth.uid()) with check (creator_id = auth.uid());
drop policy if exists "hosts cancel own activities" on public.community_events;
create policy "hosts cancel own activities" on public.community_events for delete to authenticated using (creator_id = auth.uid());
grant select, insert, update, delete on public.community_events to authenticated;
-- Published events are intentionally discoverable before sign-in. Members still need
-- authentication for RSVPs, event creation, edits, and cancellations.
grant select on public.community_events to anon;
drop policy if exists "public read published events" on public.community_events;
create policy "public read published events" on public.community_events for select to anon using (status = 'published');

create table if not exists public.community_event_attendees (
  event_id uuid not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.community_event_attendees enable row level security;
drop policy if exists "members read own activity RSVPs" on public.community_event_attendees;
create policy "members read own activity RSVPs" on public.community_event_attendees for select to authenticated using (user_id = auth.uid());
drop policy if exists "members RSVP themselves" on public.community_event_attendees;
create policy "members RSVP themselves" on public.community_event_attendees for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.community_events e where e.id = event_id and e.status = 'published'));
drop policy if exists "members leave own activities" on public.community_event_attendees;
create policy "members leave own activities" on public.community_event_attendees for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.community_event_attendees to authenticated;
