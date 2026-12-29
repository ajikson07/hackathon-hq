# Hackathon HQ

One platform for everyone. Anyone can open the site, search for a hackathon
by name or paste its official link, review the auto filled details, and save
it to their own board.

There is no account and no email sign in. Each visitor's board is saved in
their own browser, on that device only, so nobody else can see or change
it. Boards can be exported and imported as JSON, including board files
exported from the original Hackathon HQ, preserving statuses (watching,
building, submitted, won, closed), covers and checklist progress. Export
regularly to keep a backup or move the board to another device, because
clearing the browser's site data removes the local board.

Every searched hackathon gets proper research before review. Search and
auto fill run on public sources that work for every visitor: Devpost,
Devfolio, DoraHacks, public web search, the official hackathon page and
its linked rules, prize, schedule and FAQ pages, and the organizer's
official X handle and announcements when the official site is thin.
Sources are shown in the review form, and anything uncertain or missing
is flagged rather than invented.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. No setup is needed for the board, search,
auto fill, import or export.

## Optional researched-hackathon cache (Supabase)

Researched public hackathon facts can be cached on the server so repeat
searches stay complete even when public search sources throttle requests.
This cache holds no visitor boards and no personal data.

1. Create a free project at https://supabase.com.
2. In the Supabase dashboard open SQL Editor, paste the whole of
   `supabase/schema.sql`, and click Run. This creates only the
   `hackathon_research_cache` table.
3. Open Project Settings, then API Keys. Copy the Project URL and the
   service role key, or the newer secret key if that is what your project
   shows.
4. Create `.env.local` next to `package.json` using `.env.example`:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-or-secret-key
```

The service role key is server only. Never share it, never put it in
browser code, and never prefix it with `NEXT_PUBLIC_`. Without these
variables the site still works, using in-memory research caching.

## Deploy it as a real website (Vercel)

1. Push this folder to a GitHub repository you own.
2. Sign in at https://vercel.com, choose Add New, then Project, and import
   that repository. Vercel detects Next.js on its own.
3. Optionally add the two cache environment variables above.
4. Deploy. The live site is https://hackathonhq.vercel.app.

Every later push to GitHub redeploys the same site for everyone. There is
no separate copy to sync, so visitors always get the current version.
Their boards stay in their own browsers either way.

## How it is built

- Next.js app, deployable to Vercel as is.
- `app/api/search` searches Devpost, Devfolio, DoraHacks and public web
  results, or reads a pasted official link directly.
- `app/api/lookup` deeply researches one official page: linked official
  pages, platform data, and the organizer's official X announcements
  when needed, returning deadline, prize, tracks, cover, sources and
  uncertainty warnings for review before saving.
- Researched facts are cached in memory and, when configured, in the
  Supabase `hackathon_research_cache` table, so a throttled search
  source cannot turn a known result blank.
- Visitor boards use browser local storage with JSON export and import.
  There is no account, email sign in, or admin view.

## Tests

```bash
npm test
npm run build
```

## Honest limits

- Auto fill is best effort. Some official pages hide the deadline or prize
  in images or scripts, so always confirm the exact closing time and prize
  on the official page before you rely on them. Every field is editable,
  and uncertain or missing fields are flagged in the review form.
- Public search sources can change or rate limit. The research pipeline
  retries across several routes and uses the researched-facts cache, and
  pasting the official link always works as a direct read.
- A board lives in one browser until it is exported. Clearing site data
  without an exported backup removes it.
