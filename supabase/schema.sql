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
