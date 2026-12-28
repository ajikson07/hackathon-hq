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
  deadline date,
  status text not null default 'watching'
    check (status in ('watching','building','submitted','done')),
  checklist jsonb not null default '[]'::jsonb,
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.hackathons enable row level security;

-- Each signed-in user can only see and change their own rows.
drop policy if exists "own rows select" on public.hackathons;
drop policy if exists "own rows insert" on public.hackathons;
drop policy if exists "own rows update" on public.hackathons;
drop policy if exists "own rows delete" on public.hackathons;

create policy "own rows select" on public.hackathons
  for select using (auth.uid() = user_id);
create policy "own rows insert" on public.hackathons
  for insert with check (auth.uid() = user_id);
create policy "own rows update" on public.hackathons
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows delete" on public.hackathons
  for delete using (auth.uid() = user_id);

create index if not exists hackathons_user_deadline_idx
  on public.hackathons (user_id, deadline);
