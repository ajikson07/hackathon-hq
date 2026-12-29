// Durable researched-hackathon cache.
// Order: in-memory (same serverless instance) -> Supabase table
// public.hackathon_research_cache (service role, server only) -> bundled
// public seed facts researched from official sources. The app works fully
// before the Supabase migration is run; the table just makes every later
// search instant and immune to search-provider throttling.
const memory = new Map();
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

export function cacheKeyForUrl(url = "") {
  try {
    const u = new URL(url);
    return ("url:" + u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "")).toLowerCase();
  } catch { return "url:" + String(url).trim().toLowerCase(); }
}
export function cacheKeyForName(name = "") {
  return "name:" + String(name).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
export function completeness(r = {}) {
  return ["prize", "deadline", "tracks"].filter((k) => r[k]).length;
}
export function isComplete(r = {}) { return completeness(r) === 3; }
function isFresh(entry) {
  return entry && Date.now() - new Date(entry.researched_at || 0).getTime() < STALE_MS;
}

// Public facts researched from official sources only (official site and the
// organiser's official X handle). No private board data is seeded here.
const SEED = [
  {
    key: "url:hackathon.lofitheyeti.com",
    name_key: "name:clay hackathon",
    researched_at: "2026-12-29T00:00:00Z",
    result: {
      name: "CLAY Hackathon",
      organizer: "Lofi Foundation",
      summary: "Code Like a Yeti. Build on Sui and submit your project to the CLAY Hackathon, the Lofi community build competition. Submit your GitHub repo, demo video, and logo to enter.",
      cover: "https://lofifoundation.com/assets/img/hackathon/clay-banner.jpg",
      link: "https://hackathon.lofitheyeti.com/",
      prize: "$2,450 total ($1,500 first, $700 second, $250 third)",
      deadline: "2026-12-31",
      tracks: "Mini-game featuring Lofi, AI product, Free entry (build anything)",
      xHandle: "@lofitheyeti",
      xHandles: ["@lofitheyeti"],
      source: "hackathon.lofitheyeti.com",
      sourcesUsed: ["https://hackathon.lofitheyeti.com/", "https://x.com/lofitheyeti"],
      uncertainFields: ["Deadline is from the organiser saying submissions run through the end of the year, so confirm the exact closing time."],
      missingFields: [],
      deadlineNote: "Confirm the exact closing time and timezone on the official page.",
    },
  },
];
for (const s of SEED) {
  memory.set(s.key, s);
  if (s.name_key) memory.set(s.name_key, s);
}

function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || /your-|placeholder/i.test(url + key)) return null;
  return { url: url.replace(/\/$/, ""), key };
}
async function supabaseGet(key) {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(
      `${cfg.url}/rest/v1/hackathon_research_cache?cache_key=eq.${encodeURIComponent(key)}&select=cache_key,name_key,result,sources,researched_at&limit=1`,
      { headers: { apikey: cfg.key, authorization: `Bearer ${cfg.key}` }, signal: ctrl.signal }
    );
    clearTimeout(t);
    if (!res.ok) return null; // table not migrated yet: seed/memory still work
    const rows = await res.json().catch(() => []);
    return rows[0] || null;
  } catch { return null; }
}
async function supabasePut(entry) {
  const cfg = supabaseConfig();
  if (!cfg) return;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    await fetch(`${cfg.url}/rest/v1/hackathon_research_cache?on_conflict=cache_key`, {
      method: "POST",
      headers: {
        apikey: cfg.key, authorization: `Bearer ${cfg.key}`,
        "content-type": "application/json", prefer: "resolution=merge-duplicates",
      },
      body: JSON.stringify({
        cache_key: entry.key, name_key: entry.name_key || "",
        result: entry.result, sources: entry.result.sourcesUsed || [],
        researched_at: entry.researched_at,
      }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
  } catch {}
}

// Returns { entry, fresh } or null. A complete stale entry is still returned
// so callers can serve it when live research is throttled.
export async function getCachedResearch(keys = []) {
  for (const key of keys.filter(Boolean)) {
    const hit = memory.get(key);
    if (hit) return { entry: hit, fresh: isFresh(hit) };
  }
  for (const key of keys.filter(Boolean)) {
    const row = await supabaseGet(key);
    if (row?.result) {
      const entry = { key: row.cache_key, name_key: row.name_key, result: row.result, researched_at: row.researched_at };
      memory.set(entry.key, entry);
      if (entry.name_key) memory.set(entry.name_key, entry);
      return { entry, fresh: isFresh(entry) };
    }
  }
  return null;
}

// Only cache results that are at least as complete as what we already have,
// so a throttled blank research run can never overwrite good facts.
export async function putCachedResearch(key, nameKey, result) {
  if (!key || !result || completeness(result) === 0) return;
  const existing = memory.get(key);
  if (existing && completeness(existing.result) > completeness(result)) return;
  const entry = { key, name_key: nameKey || "", result, researched_at: new Date().toISOString() };
  memory.set(key, entry);
  if (nameKey) memory.set(nameKey, entry);
  await supabasePut(entry);
}

// Merge cached facts into a fresh result, filling only blanks.
export function fillFromCache(result, cachedResult) {
  if (!cachedResult) return result;
  const out = { ...result };
  for (const k of ["name", "organizer", "summary", "cover", "prize", "deadline", "tracks", "xHandle"]) {
    if (!out[k] && cachedResult[k]) out[k] = cachedResult[k];
  }
  if ((!out.xHandles || !out.xHandles.length) && cachedResult.xHandles?.length) out.xHandles = cachedResult.xHandles;
  out.sourcesUsed = [...new Set([...(out.sourcesUsed || []), ...(cachedResult.sourcesUsed || [])])].slice(0, 8);
  out.uncertainFields = [...new Set([...(out.uncertainFields || []), ...(cachedResult.uncertainFields || [])])];
  out.missingFields = (out.missingFields || []).filter((m) =>
    !((/deadline/i.test(m) && out.deadline) || (/prize/i.test(m) && out.prize) || (/tracks/i.test(m) && out.tracks)));
  if (out.deadline && !out.deadlineNote) out.deadlineNote = cachedResult.deadlineNote || "";
  return out;
}
