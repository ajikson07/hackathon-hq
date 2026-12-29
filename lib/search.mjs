import { extractFromHtml, stripTags, hostnameOf, findPrize, findDeadline, findTracks, toISODate, decodeEntities } from "./parse.mjs";
import { cacheKeyForUrl, cacheKeyForName, getCachedResearch, putCachedResearch, fillFromCache, isComplete, completeness } from "./research-cache.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UA = { "user-agent": "Mozilla/5.0 (compatible; HackathonHQ/1.0; +https://hackathonhq.vercel.app)" };
const MAX_RESPONSE_BYTES = 2_500_000;
const SOCIAL = /(^|\.)(x\.com|twitter\.com|youtube\.com|youtu\.be|reddit\.com|facebook\.com|instagram\.com|tiktok\.com|linkedin\.com|t\.me|telegram\.org|discord\.com|discord\.gg)$/i;

function isPrivateIpv4(host) {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
export function isPublicHttpUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (isPrivateIpv4(host) || host.includes(":")) return false;
    return true;
  } catch { return false; }
}
async function readLimited(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = []; let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => {}); return ""; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}
const robotsCache = new Map();
async function robotsAllowed(url) {
  try {
    const u = new URL(url);
    if (/(^|\.)(devpost\.com|devfolio\.co|search\.brave\.com|syndication\.twitter\.com|bing\.com|duckduckgo\.com|google\.com)$/i.test(u.hostname)) return true;
    if (!robotsCache.has(u.origin)) {
      robotsCache.set(u.origin, (async () => {
        try {
          const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3500);
          const res = await fetch(u.origin + "/robots.txt", { headers: UA, signal: ctrl.signal });
          clearTimeout(t);
          return res.ok ? await readLimited(res) : "";
        } catch { return ""; }
      })());
    }
    const txt = await robotsCache.get(u.origin);
    if (!txt) return true;
    let applies = false; const disallows = [];
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*(user-agent|disallow|allow)\s*:\s*(.*?)\s*(?:#.*)?$/i);
      if (!m) continue;
      if (/user-agent/i.test(m[1])) applies = ["*", "hackathonhq"].includes(m[2].toLowerCase());
      else if (applies && /disallow/i.test(m[1]) && m[2]) disallows.push(m[2]);
    }
    return !disallows.some((d) => {
      const pattern = "^" + d.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + (d.endsWith("$") ? "" : ".*") + "$";
      try { return new RegExp(pattern).test(u.pathname); } catch { return false; }
    });
  } catch { return true; }
}
async function fetchPage(url, opts = {}) {
  const { publicOnly = false, timeout = 8000, retries = 2, ...fetchOpts } = opts;
  let current = url;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const result = await fetchPageOnce(current, { publicOnly, timeout, ...fetchOpts });
    if (result.text || ![0, 408, 425, 429, 500, 502, 503, 504].includes(result.status) || attempt === retries) return result;
    const retryAfter = Math.min(Number(result.retryAfter || 0) * 1000, 2500);
    await sleep(Math.max(retryAfter, 450 * 2 ** attempt) + Math.floor(Math.random() * 350));
  }
}
async function fetchPageOnce(url, opts = {}) {
  const { publicOnly = false, timeout = 8000, ...fetchOpts } = opts;
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    if (publicOnly && !isPublicHttpUrl(current)) return { text: "", url: current, status: 0 };
    if (publicOnly && !(await robotsAllowed(current))) return { text: "", url: current, status: 0, robotsBlocked: true };
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(current, { ...fetchOpts, headers: { ...UA, ...(fetchOpts.headers || {}) }, signal: ctrl.signal, redirect: "manual" });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location");
        if (!location) return { text: "", url: current, status: res.status };
        current = new URL(location, current).toString(); continue;
      }
      if (!res.ok) return { text: "", url: current, status: res.status, retryAfter: res.headers.get("retry-after") || "" };
      return { text: await readLimited(res), url: current, status: res.status };
    } catch { return { text: "", url: current, status: 0 }; } finally { clearTimeout(t); }
  }
  return { text: "", url: current, status: 0 };
}
async function getText(url, opts = {}) { return (await fetchPage(url, opts)).text; }

// ---- Brave public search: candidates + snippets (official X included) ----
export function parseBraveResults(html = "") {
  const out = [];
  const blocks = String(html).split(/<div class="snippet[^"]*"[^>]*data-type="web"/i).slice(1);
  for (const block of blocks.slice(0, 12)) {
    const title = decodeEntities((block.match(/search-snippet-title[^>]*title="([^"]+)"/i) || [])[1] || stripTags((block.match(/search-snippet-title[^>]*>([\s\S]*?)<\/div>/i) || [])[1] || ""));
    const cite = stripTags((block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i) || [])[1] || "")
      .replace(/\s*›\s*/g, "/").replace(/\s+/g, "");
    let link = cite.startsWith("http") ? cite : (cite ? "https://" + cite : "");
    const snippet = stripTags((block.match(/generic-snippet[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i) || [])[1] || "");
    if (!title || !link) continue;
    try { link = new URL(link).href; } catch { continue; }
    out.push({ title: stripTags(title), link, snippet });
  }
  return out;
}
export function parseDuckResults(html = "") {
  const out = [];
  const re = /<a[^>]+class=['"]result-link['"][^>]+href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>[\s\S]*?<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 10) {
    let link = decodeEntities(m[1]);
    const uddg = link.match(/uddg=([^&]+)/);
    if (uddg) link = decodeURIComponent(uddg[1]);
    if (link.startsWith("//")) link = "https:" + link;
    out.push({ title: stripTags(m[2]), link, snippet: stripTags(m[3]) });
  }
  return out;
}
export function parseBingResults(html = "") {
  const out = [];
  const blocks = String(html).split(/<li class="b_algo"/i).slice(1);
  for (const block of blocks.slice(0, 12)) {
    const a = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    let link = decodeEntities(a[1]);
    const u = link.match(/[?&]u=a1([A-Za-z0-9_-]+)/);
    if (u) { try { link = Buffer.from(u[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); } catch {} }
    const snippet = stripTags((block.match(/<p[^>]*>([\s\S]*?)<\/p>/i) || [])[1] || "");
    const cite = stripTags((block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i) || [])[1] || "");
    out.push({ title: stripTags(a[2]), link, snippet: `${snippet} ${cite}`.trim() });
  }
  return out.filter((r) => /^https?:\/\//i.test(r.link));
}
export function parseGoogleResults(html = "") {
  const out = [];
  const re = /<a href="\/url\?q=(https?:[^"&]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 10) {
    const link = decodeURIComponent(m[1]);
    if (/google\./i.test(hostnameOf(link))) continue;
    out.push({ title: stripTags(m[2]), link, snippet: stripTags(html.slice(m.index, m.index + 900)) });
  }
  return out;
}
export function parseDuckHtmlResults(html = "") {
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 10) {
    let link = decodeEntities(m[1]);
    const uddg = link.match(/uddg=([^&]+)/);
    if (uddg) link = decodeURIComponent(uddg[1]);
    if (link.startsWith("//")) link = "https:" + link;
    out.push({ title: stripTags(m[2]), link, snippet: stripTags(m[3]) });
  }
  return out;
}
// Multiple independent public search routes. Providers throttle server IPs
// intermittently, so no single route is trusted: Brave, Bing, DuckDuckGo
// Lite, DuckDuckGo HTML, then Google, each with fetch retries/backoff.
async function webSearchResults(query) {
  const q = encodeURIComponent(query);
  const routes = [
    [`https://search.brave.com/search?q=${q}&source=web`, parseBraveResults],
    [`https://www.bing.com/search?q=${q}&count=10&setlang=en`, parseBingResults],
    [`https://lite.duckduckgo.com/lite/?q=${q}`, (h) => /bots use DuckDuckGo|anomaly/i.test(h) ? [] : parseDuckResults(h)],
    [`https://html.duckduckgo.com/html/?q=${q}`, (h) => /anomaly/i.test(h) ? [] : parseDuckHtmlResults(h)],
    [`https://www.google.com/search?q=${q}&num=10&hl=en`, parseGoogleResults],
  ];
  for (const [url, parse] of routes) {
    const html = await getText(url, { timeout: 9000, retries: 1 });
    const results = html ? parse(html) : [];
    if (results.length) return results;
    await sleep(250);
  }
  return [];
}
const braveResults = webSearchResults;
async function dorahacksLookup(url, nameHint = "") {
  const feed = await getText("https://dorahacks.io/hackathon/feed.xml", { timeout: 9000 });
  if (!feed) return null;
  const slug = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
  const items = [...feed.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
  const item = items.find((it) => it.toLowerCase().includes(nameHint.toLowerCase().replace(/ hackathon$/i, "")) || it.includes(`/hackathon/${slug}`));
  if (!item) return null;
  const title = stripTags((item.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || "");
  const text = stripTags(item.replace(/<!\[CDATA\[|\]\]>/g, " "));
  const fields = fieldsFromText(text);
  return { name: title || nameHint, organizer: "DoraHacks", summary: text.slice(0, 400), cover: "", link: url,
    ...fields, xHandle: "", xHandles: [], source: "DoraHacks", text, links: [] };
}
function fieldsFromText(text) {
  return { prize: findPrize(text), deadline: findDeadline(text), tracks: findTracks(text) };
}
function mergeFields(target, fields, sourceUrl, sources, uncertain) {
  for (const key of ["prize", "deadline", "tracks"]) {
    if (!target[key] && fields[key]) {
      target[key] = fields[key];
      if (sourceUrl && !sources.includes(sourceUrl)) sources.push(sourceUrl);
    }
  }
}
function nameTokens(name = "") {
  return name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !["hackathon", "challenge", "the", "2026", "2027"].includes(t));
}
function relevant(text, name) {
  const hay = text.toLowerCase(); const tokens = nameTokens(name);
  return tokens.length === 0 || tokens.some((t) => hay.includes(t));
}

// Dig official X announcements (via public search snippets + syndication feed)
// and general official announcements for whatever is still blank.
async function enrichFromOfficialHandles(out, sources, uncertain) {
  const name = out.name || "";
  let handles = (out.xHandles && out.xHandles.length ? out.xHandles : (out.xHandle ? [out.xHandle] : [])).slice(0, 1);
  const runQuery = async (q, crawlResults = false) => {
    const results = await braveResults(q);
    for (const r of results) {
      const text = `${r.title} ${r.snippet}`;
      const isOfficialX = handles.some((h) => r.link.toLowerCase().includes(`x.com/${h.replace(/^@/, "").toLowerCase()}`));
      if (!isOfficialX && !relevant(text, name)) continue;
      if (!isOfficialX && SOCIAL.test(hostnameOf(r.link))) continue;
      mergeFields(out, fieldsFromText(text), r.link, sources, uncertain);
      if (/through the end of the year/i.test(text) && !out.deadline) {
        const year = (text.match(/\b(20\d{2})\b/) || [])[1] || String(new Date().getFullYear());
        out.deadline = `${year}-12-31`;
        uncertain.push("Deadline is from the organiser saying it runs through the end of the year, so confirm the exact closing time.");
        if (!sources.includes(r.link)) sources.push(r.link);
      }
    }
    if (crawlResults && (!out.prize || !out.deadline || !out.tracks)) {
      const pages = results.filter((r) => !SOCIAL.test(hostnameOf(r.link)) && relevant(`${r.title} ${r.snippet}`, name)).slice(0, 2);
      for (const r of pages) {
        const page = await fetchPage(r.link, { publicOnly: true, timeout: 7000 });
        if (!page.text) continue;
        const ex = extractFromHtml(page.text, page.url);
        const before = `${out.prize}|${out.deadline}|${out.tracks}`;
        mergeFields(out, ex, page.url, sources, uncertain);
        if (`${out.prize}|${out.deadline}|${out.tracks}` !== before && !uncertain.some((x) => /announcement or listing/i.test(x))) {
          uncertain.push("Some details came from an announcement or listing page because the official page was thin or blocked, so confirm them on the official page.");
        }
        if (out.prize && out.deadline && out.tracks) break;
      }
    }
    return results;
  };
  if (!handles.length && (!out.prize || !out.deadline || !out.tracks)) {
    const results = await runQuery(`"${name}" site:x.com prize deadline`);
    for (const r of results) {
      const m = r.link.match(/x\.com\/([A-Za-z0-9_]{2,15})/i);
      if (m && relevant(`${r.title} ${r.snippet}`, name)) { handles = ["@" + m[1]]; out.xHandles = handles; break; }
    }
    await sleep(400);
  }
  const handle = handles[0]?.replace(/^@/, "");
  const steps = [];
  if (!out.prize) steps.push(handle ? `site:x.com/${handle} "${name}" prize pool` : `"${name}" prize pool`);
  if (!out.tracks) steps.push(handle ? `site:x.com/${handle} "${name}" tracks ways to get involved` : `"${name}" tracks "Everyday apps" OR "pick one track"`);
  if (!out.deadline) steps.push(handle ? `site:x.com/${handle} ${nameTokens(name).join(" ")} submissions "end of the year" deadline` : `"${name}" submissions close deadline`);
  if (!out.deadline) steps.push(`"${name}" "through the end of the year" submissions`);
  if (!out.prize || !out.deadline || !out.tracks) steps.push(`"${name}" prize deadline tracks official announcement`);
  for (const q of [...new Set(steps)].slice(0, 6)) {
    if (out.prize && out.deadline && out.tracks) break;
    await runQuery(q, !q.startsWith("site:x.com"));
    await sleep(800);
  }
  if (handles.length && (!out.prize || !out.deadline || !out.tracks)) {
    const handle = handles[0].replace(/^@/, "");
    // Direct official-handle routes, each retried with backoff: syndication
    // timeline, profile page, and the public search page for the handle.
    const routes = [
      `https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}?dnt=true`,
      `https://x.com/${handle}`,
      `https://x.com/search?q=${encodeURIComponent(`from:${handle} ${name}`)}&src=typed_query`,
    ];
    for (const route of routes) {
      if (out.prize && out.deadline && out.tracks) break;
      const feed = await getText(route, { timeout: 7000, retries: 2 });
      if (feed && feed.length > 200 && !/rate limit/i.test(feed.slice(0, 200))) {
        const text = stripTags(feed.replace(/\\u003c/g, "<")).slice(0, 120000);
        if (relevant(text, name)) mergeFields(out, fieldsFromText(text), `https://x.com/${handle}`, sources, uncertain);
      }
      await sleep(400);
    }
  }
}

function relevantLink(link, baseHost) {
  const host = hostnameOf(link.url);
  if (SOCIAL.test(host)) return false;
  const hay = `${link.url} ${link.text}`.toLowerCase();
  if (/\.(png|jpe?g|gif|svg|css|js|ico|woff2?)(\?|$)/.test(hay)) return false;
  if (/(rules|prize|schedule|faq|submission|submit|tracks?|challenge|hackathon|announcement|blog|news)/.test(hay)) return true;
  // Related official site linked from the page, e.g. foundation/main site.
  return host !== baseHost && /(foundation|main site|official)/.test(hay);
}
async function crawlRelated(out, firstHtml, baseUrl, sources) {
  if (out.prize && out.deadline && out.tracks) return;
  const baseHost = hostnameOf(baseUrl);
  const candidates = [];
  for (const link of out.links || []) if (relevantLink(link, baseHost)) candidates.push(link.url);
  // Sitemap discovery for rules/prize/schedule pages not linked on the home page.
  try {
    const origin = new URL(baseUrl).origin;
    const sm = await getText(origin + "/sitemap.xml", { publicOnly: true, timeout: 5000 });
    for (const m of sm.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
      const u = decodeEntities(m[1].trim());
      if (/(rules|prize|schedule|faq|submission|tracks?|hackathon)/i.test(u)) candidates.push(u);
    }
  } catch {}
  const urls = [...new Set(candidates)].filter((u) => u !== baseUrl && isPublicHttpUrl(u)).slice(0, 7);
  const pages = await Promise.allSettled(urls.map((u) => fetchPage(u, { publicOnly: true, timeout: 7000 })));
  for (const p of pages) {
    if (p.status !== "fulfilled" || !p.value.text) continue;
    const ex = extractFromHtml(p.value.text, p.value.url);
    mergeFields(out, ex, p.value.url, sources, []);
    if (!out.xHandles.length) for (const h of ex.xHandles || []) if (!out.xHandles.includes(h)) out.xHandles.push(h);
    if (!out.cover && ex.cover) out.cover = ex.cover;
    if (out.prize && out.deadline && out.tracks) break;
  }
}

function deadlineFromRange(range) {
  const parts = String(range).split(/\s+-\s+/);
  const end = parts[parts.length - 1] || "";
  const year = (String(range).match(/\d{4}/g) || []).pop() || "";
  return toISODate(/\d{4}/.test(end) ? end : `${end}, ${year}`);
}
function devpostCandidate(h) {
  const themes = (h.themes || []).map((t) => t.name).join(", ");
  return {
    name: h.title || "", organizer: h.organization_name || "Devpost",
    summary: themes ? `Themes: ${themes}` : "",
    cover: h.thumbnail_url ? (h.thumbnail_url.startsWith("//") ? "https:" + h.thumbnail_url : h.thumbnail_url).replace("medium_square", "original") : "",
    link: h.url || "", prize: stripTags(h.prize_amount || ""),
    deadline: deadlineFromRange(h.submission_period_dates || ""),
    tracks: themes, dates: h.submission_period_dates || "", source: "Devpost",
    xHandle: "", xHandles: [], sourcesUsed: [h.url || "https://devpost.com"].filter(Boolean),
    uncertainFields: [], missingFields: [],
  };
}
async function devpostSearch(q) {
  const txt = await getText(`https://devpost.com/api/hackathons?search=${encodeURIComponent(q)}&status[]=open&status[]=upcoming&status[]=ended`);
  if (!txt) return [];
  try { return (JSON.parse(txt).hackathons || []).slice(0, 6).map(devpostCandidate); } catch { return []; }
}
async function devfolioSearch(q) {
  const txt = await getText("https://api.devfolio.co/api/search/hackathons", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "hackathon", from: 0, size: 20, filters: {}, query: q }),
  });
  if (!txt) return [];
  try {
    const data = JSON.parse(txt);
    const hits = data?.hits?.hits || data?.hackathons || [];
    return hits.slice(0, 6).map((hit) => {
      const h = hit._source || hit;
      return {
        name: h.name || h.title || "", organizer: h.organizer?.name || "Devfolio",
        summary: h.tagline || h.description || "", cover: h.cover_img || h.logo || "",
        link: h.slug ? `https://${h.slug}.devfolio.co/` : (h.website || ""),
        prize: h.prize_pool ? String(h.prize_pool) : "",
        deadline: (h.ends_at || h.submission_deadline || "").slice(0, 10),
        tracks: (h.tracks || []).map((t) => t.name || t).join(", "), source: "Devfolio",
        xHandle: "", xHandles: [], sourcesUsed: [], uncertainFields: [], missingFields: [],
      };
    }).filter((r) => r.name && r.link);
  } catch { return []; }
}

async function lookupUrlLive(url) {
  if (!isPublicHttpUrl(url)) return null;
  const sources = [url]; const uncertain = [];
  const host = hostnameOf(url);
  // Devpost pages often bot-block direct reads; its public listing API has the facts.
  if (host.endsWith("devpost.com") && host !== "devpost.com") {
    const slug = host.replace(".devpost.com", "");
    const terms = [slug.replace(/[-_]+/g, " "), slug.replace(/([a-z])([A-Z])/g, "$1 $2"), slug.split("-")[0], "agentic web", "voice ai"];
    let results = [];
    for (const term of [...new Set(terms)]) {
      results = await devpostSearch(term);
      if (results.some((r) => hostnameOf(r.link) === host)) break;
    }
    const match = results.find((r) => hostnameOf(r.link) === host) || results[0];
    if (match) {
      const out = { ...match, link: url };
      await enrichFromOfficialHandles(out, sources, uncertain);
      return finish(out, sources, uncertain);
    }
  }
  if (host.endsWith("dorahacks.io")) {
    const slugName = (new URL(url).pathname.split("/").filter(Boolean).pop() || "").replace(/[-_]+/g, " ");
    const dora = await dorahacksLookup(url, slugName);
    if (dora) {
      sources.push("https://dorahacks.io/hackathon/feed.xml");
      await enrichFromOfficialHandles(dora, sources, uncertain);
      return finish(dora, sources, uncertain);
    }
  }
  const page = await fetchPage(url, { publicOnly: true, timeout: 9000 });
  let out;
  if (page.text && !/just a moment|human verification|captcha/i.test(page.text.slice(0, 3000))) {
    out = extractFromHtml(page.text, page.url);
    out.link = url;
    await crawlRelated(out, page.text, page.url, sources);
  } else {
    // Blocked/thin page: derive a name from the slug and dig announcements.
    const slug = new URL(url).pathname.split("/").filter(Boolean).pop() || host.split(".")[0];
    const name = slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    out = { name: /hackathon/i.test(name) ? name : `${name} Hackathon`, organizer: host, summary: "", cover: "", link: url,
      prize: "", deadline: "", tracks: "", xHandle: "", xHandles: [], source: host, text: "", links: [] };
    uncertain.push("The official page could not be read directly, so details below come from organiser announcements and listings. Confirm them on the official page.");
  }
  await enrichFromOfficialHandles(out, sources, uncertain);
  if (out.xHandles?.length) out.xHandle = out.xHandles[0];
  return finish(out, sources, uncertain);
}
export async function lookupUrl(url) {
  if (!isPublicHttpUrl(url)) return null;
  const key = cacheKeyForUrl(url);
  const cached = await getCachedResearch([key]);
  // Complete + fresh researched result: serve instantly, no provider calls.
  if (cached && cached.fresh && isComplete(cached.entry.result)) {
    return { ...cached.entry.result, link: url };
  }
  let live = null;
  try { live = await lookupUrlLive(url); } catch { live = null; }
  if (!live) return cached ? { ...cached.entry.result, link: url } : null;
  // A throttled live run must never blank out previously researched facts.
  const merged = cached ? fillFromCache(live, cached.entry.result) : live;
  await putCachedResearch(key, cacheKeyForName(merged.name || ""), merged);
  return merged;
}
function finish(out, sources, uncertain) {
  if (!out.xHandle && out.xHandles?.length) out.xHandle = out.xHandles[0];
  const { text, links, ...clean } = out;
  const missing = [];
  if (!clean.deadline) missing.push("Deadline could not be confirmed from the official site or organiser announcements, please set it from the official page.");
  if (!clean.prize) missing.push("Prize could not be confirmed from the official site or organiser announcements, add it if the official page lists one.");
  if (!clean.tracks) missing.push("Tracks could not be confirmed from official sources.");
  return { ...clean, sourcesUsed: [...new Set(sources)].slice(0, 8), uncertainFields: [...new Set(uncertain)], missingFields: missing,
    deadlineNote: clean.deadline ? "Confirm the exact closing time and timezone on the official page." : "" };
}

async function webCandidates(q) {
  const queries = [`"${q}" official hackathon`, `${q} hackathon prize deadline`];
  const settled = await Promise.allSettled(queries.map((x) => braveResults(x)));
  const out = [];
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const r of s.value) {
      const host = hostnameOf(r.link);
      if (SOCIAL.test(host)) continue;
      if (/search\.brave|bing\.com|duckduckgo/.test(host)) continue;
      const text = `${r.title} ${r.snippet}`;
      if (!relevant(text, q)) continue;
      const fields = fieldsFromText(text);
      out.push({
        name: r.title.split(/\s*[|·–-]\s*/)[0].trim(), organizer: host,
        summary: r.snippet.slice(0, 280), cover: "", link: r.link,
        prize: fields.prize, deadline: fields.deadline, tracks: fields.tracks,
        source: "Web", xHandle: "", xHandles: [], sourcesUsed: [r.link], uncertainFields: [], missingFields: [],
      });
    }
  }
  return out;
}
export async function searchHackathons(q) {
  const query = (q || "").trim();
  if (!query) return [];
  if (/^https?:\/\//i.test(query)) {
    const one = await lookupUrl(query);
    return one ? [one] : [];
  }
  const cached = await getCachedResearch([cacheKeyForName(query)]);
  const [a, b, c] = await Promise.all([devpostSearch(query), devfolioSearch(query), webCandidates(query)]);
  const seen = new Set(); const merged = [];
  for (const r of [...a, ...b, ...c]) {
    const key = (r.link || r.name).toLowerCase().replace(/\/$/, "");
    if (!r.name || seen.has(key)) continue;
    seen.add(key); merged.push(r);
  }
  const tokens = nameTokens(query);
  const score = (r) => {
    const hay = `${r.name} ${r.organizer} ${r.link}`.toLowerCase();
    let s = tokens.reduce((sum, t) => sum + (hay.includes(t) ? 2 : 0), 0);
    if (r.name.toLowerCase().includes(query.toLowerCase())) s += 6;
    if (r.prize) s += 1; if (r.deadline) s += 1;
    if (["Devpost", "Devfolio"].includes(r.source)) s += 2;
    return s;
  };
  let results = merged.filter((r) => {
    const hay = `${r.name} ${r.link}`.toLowerCase();
    return tokens.length === 0 || tokens.some((t) => hay.includes(t));
  }).sort((x, y) => score(y) - score(x)).slice(0, 10);
  if (cached && isComplete(cached.entry.result)) {
    const hit = cached.entry.result;
    const idx = results.findIndex((r) => cacheKeyForUrl(r.link || "") === cacheKeyForUrl(hit.link || ""));
    if (idx >= 0) results[idx] = fillFromCache(results[idx], hit);
    else results = [hit, ...results].slice(0, 10);
    results.sort((x, y) => completeness(y) - completeness(x) || score(y) - score(x));
  }
  return results;
}
