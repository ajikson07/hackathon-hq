# Hackathon HQ

One platform for everyone. Anyone can open the site, search for a hackathon
by name or paste its official link, review the auto filled details, and save
it to their own board. Users sign in with their email, so their board follows
them across phones and computers. Guests can browse and keep a board on
that device only. Boards can be exported and imported as JSON, including
board files exported from the original Hackathon HQ, preserving statuses
(watching, building, submitted, won, closed), covers and checklist progress. The site owner is the only admin and gets
an admin view to see users and saved hackathons across the platform.

Search and auto fill run on public sources that work for every visitor:
Devpost, Devfolio, public web search, the official hackathon page, and the
organizer official X handle when the page links to it. There are no
owner only dependencies and no split between a personal version and a public
version. What the owner sees is what everyone sees, plus the admin view.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without any setup it runs in local demo mode:
search and auto fill work, and saves stay in that browser only. The site
labels this clearly at the top.

## Turn on login and the database (Supabase, free tier is fine)

1. Create a project at https://supabase.com (sign in yourself, pick a name
   and a strong database password, keep that password somewhere safe).
2. In the Supabase dashboard open SQL Editor, paste the whole of
   `supabase/schema.sql`, and click Run. This creates the `hackathons` table
   and row level security, so each user can only see their own rows.
3. Open Authentication, then Providers, and make sure Email is enabled.
   This site uses email sign in links, so users do not need passwords.
4. Open Authentication, then URL Configuration. Set Site URL to your live
   site address, and add the same exact address under Redirect URLs. Add
   `http://localhost:3000` too while testing locally. The sign in link
   returns to the site origin, so that exact origin must be allowlisted.
5. Open Project Settings, then API Keys. Copy the Project URL and the
   anon public key, or the newer publishable key if that is what your
   project shows. Also copy the service role key, or the newer secret key
   if that is what your project shows.
6. Create `.env.local` next to `package.json` using `.env.example`:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key
ADMIN_EMAILS=your-own-email@example.com
SUPABASE_SERVICE_ROLE_KEY=your-service-role-or-secret-key
```

`ADMIN_EMAILS` is the admin allowlist. Put only the owner email there.
The service role key is server only. Never share it, never put it in
browser code, and never prefix it with `NEXT_PUBLIC_`.

7. Restart `npm run dev`, sign in with the admin email, and the Admin
   section appears at the bottom of the page.

## Deploy it as a real website (Vercel)

1. Push this folder to a GitHub repository you own.
2. Sign in at https://vercel.com, choose Add New, then Project, and import
   that repository. Vercel detects Next.js on its own.
3. Before deploying, open Environment Variables and add the same four
   variables from `.env.local`.
4. Deploy. Vercel gives you a live address like
   `https://hackathon-hq.vercel.app`.
5. Go back to Supabase Authentication URL Configuration and set the Site
   URL and Redirect URLs to that live address.
6. Optional: in Vercel open Settings, then Domains, and connect a domain
   you own, for example `hackathonhq.xyz`. Then update the Supabase URLs
   to the domain as well.

Every later push to GitHub redeploys the same site for everyone. There is
no separate copy to sync, so visitors always get the current version.

## How it is built

- Next.js app, deployable to Vercel as is.
- `app/api/search` searches Devpost, Devfolio and public web results, or
  reads a pasted official link directly.
- `app/api/lookup` reads one official page and pulls name, summary, cover,
  prize, deadline and the official X handle where present.
- `app/api/admin` checks the signed in email against `ADMIN_EMAILS` on the
  server, then uses the service role key to show platform data. Normal
  users cannot reach it.
- Supabase Auth for email sign in links, Postgres for saved hackathons,
  row level security so users only ever see their own board.
- Without Supabase variables the app falls back to local demo mode using
  browser storage, clearly labelled.

## Tests

```bash
npm test
npm run build
```

## Honest limits

- Auto fill is best effort. Some official pages hide the deadline or prize
  in images or scripts, so always confirm the exact closing time and prize
  on the official page before you rely on them. Every field is editable.
- Public search sources can change or rate limit. If one source is quiet,
  the others still answer, and pasting the official link always works as a
  direct read.
- Email sign in links depend on Supabase email delivery. On the free tier
  there are sending limits, so heavy public use may need a custom SMTP
  setup in Supabase later.
