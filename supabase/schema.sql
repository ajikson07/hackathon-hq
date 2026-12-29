-- Optional Hackathon HQ researched-hackathon cache.
-- The website itself has no account or email sign in. Visitor boards live
-- in each visitor's browser, with JSON export and import. This table only
-- caches public researched hackathon facts on the server so repeat searches
-- stay complete even when public search sources throttle requests.
-- Paste this file into Supabase Dashboard > SQL Editor > Run if you want
-- the durable cache. Server routes write with the service role key only;
-- no anon/authenticated access, so researched public facts are served
-- through the API and cannot be poisoned by visitors.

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
