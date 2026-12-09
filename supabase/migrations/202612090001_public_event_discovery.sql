grant select on public.community_events to anon;
drop policy if exists "public read published events" on public.community_events;
create policy "public read published events"
  on public.community_events
  for select to anon
  using (status = 'published');
