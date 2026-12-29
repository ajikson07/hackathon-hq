-- Hackathon HQ database setup.
-- Paste this whole file into Supabase Dashboard > SQL Editor > Run.

create table if not exists public.hackathons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  organizer text default '',
  link text default '',
  cover text default '',
  summary text default '',
  prize text default '',
  tracks text default '',
  track text default '',
  project_name text default '',
  cover_image_url text default '',
  deadline timestamptz,
  status text not null default 'watching'
    check (status in ('watching','building','submitted','won','closed')),
  checklist jsonb not null default '[]'::jsonb,
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.hackathons enable row level security;

-- RLS policies below still decide which rows each signed-in user can touch.
-- These grants only let the authenticated role reach the table through the API.
grant select, insert, update, delete on table public.hackathons to authenticated;
grant all on table public.hackathons to service_role;

create or replace function public.set_hackathons_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists hackathons_set_updated_at on public.hackathons;
create trigger hackathons_set_updated_at
  before update on public.hackathons
  for each row execute function public.set_hackathons_updated_at();

-- Each signed-in user can only see and change their own rows.
drop policy if exists "own rows select" on public.hackathons;
drop policy if exists "own rows insert" on public.hackathons;
drop policy if exists "own rows update" on public.hackathons;
drop policy if exists "own rows delete" on public.hackathons;

create policy "own rows select" on public.hackathons
  for select to authenticated using (auth.uid() = user_id);
create policy "own rows insert" on public.hackathons
  for insert to authenticated with check (auth.uid() = user_id);
create policy "own rows update" on public.hackathons
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows delete" on public.hackathons
  for delete to authenticated using (auth.uid() = user_id);

create index if not exists hackathons_user_deadline_idx
  on public.hackathons (user_id, deadline);

-- Restore migration for databases created with the earlier schema.
-- Safe to run more than once. Run the whole file in the SQL Editor.
alter table public.hackathons add column if not exists track text default '';
alter table public.hackathons add column if not exists project_name text default '';
alter table public.hackathons add column if not exists cover_image_url text default '';
update public.hackathons set track = tracks where coalesce(track, '') = '' and coalesce(tracks, '') <> '';
update public.hackathons set cover_image_url = cover where coalesce(cover_image_url, '') = '' and coalesce(cover, '') <> '';
alter table public.hackathons drop constraint if exists hackathons_status_check;
update public.hackathons set status = 'closed' where status = 'done';
alter table public.hackathons
  add constraint hackathons_status_check
  check (status in ('watching','building','submitted','won','closed'));
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'hackathons'
      and column_name = 'deadline' and data_type = 'date'
  ) then
    alter table public.hackathons
      alter column deadline type timestamptz
      using (deadline::timestamp + interval '23 hours 59 minutes') at time zone 'UTC';
  end if;
end $$;

-- Durable researched-hackathon cache. Server routes write with the service
-- role key only; no anon/authenticated access, so researched public facts
-- are served through the API and cannot be poisoned by visitors.
create table if not exists public.hackathon_research_cache (
  cache_key text primary key,
  name_key text default '',
  result jsonb not null,
  sources jsonb not null default '[]'::jsonb,
  researched_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hackathon_research_cache_name_idx
  on public.hackathon_research_cache (name_key);
alter table public.hackathon_research_cache enable row level security;
grant all on table public.hackathon_research_cache to service_role;
revoke all on table public.hackathon_research_cache from anon, authenticated;
