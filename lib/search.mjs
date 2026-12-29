import { extractFromHtml, stripTags, hostnameOf, findPrize, findDeadline, toISODate } from "./parse.mjs";

const UA = { "user-agent": "Mozilla/5.0 (compatible; HackathonHQ/1.0)" };
const MAX_RESPONSE_BYTES = 2_000_000;

function isPrivateIpv4(host) {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224;
}

export function isPublicHttpUrl(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (isPrivateIpv4(host)) return false;
    // Block literal IPv6 in user supplied lookups. Public hackathon pages use
    // normal hostnames, and this avoids loopback/link-local/private forms.
    if (host.includes(":")) return false;
    return true;
  } catch { return false; }
}

async function readLimited(res) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => {});
      return "";
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

async function getText(url, opts = {}) {
  const { publicOnly = false, ...fetchOpts } = opts;
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    if (publicOnly && !isPublicHttpUrl(current)) return "";
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(current, {
        ...fetchOpts,
        headers: { ...UA, ...(fetchOpts.headers || {}) },
        signal: ctrl.signal,
        redirect: "manual",
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location");
        if (!location) return "";
        current = new URL(location, current).toString();
        continue;
      }
      if (!res.ok) return "";
      return await readLimited(res);
    } catch { return ""; } finally { clearTimeout(t); }
  }
  return "";
}

export async function lookupUrl(url) {
  if (!isPublicHttpUrl(url)) return null;
  const html = await getText(url, { publicOnly: true });
  if (!html) return null;
  const out = extractFromHtml(html, url);
  // Official X fallback: many organizers announce prize and deadline there
  // even when the site itself keeps them in scripts or images.
  if (out.xHandle && (!out.prize || !out.deadline)) {
    const handle = out.xHandle.slice(1);
    const feed = await getText(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}`);
    if (feed) {
      const text = stripTags(feed.replace(/\\u003c/g, "<")).slice(0, 80000);
      if (!out.prize) out.prize = findPrize(text);
      if (!out.deadline) out.deadline = findDeadline(text);
    }
  }
  return out;
}

function deadlineFromRange(range) {
  const parts = range.split(/\s+-\s+/);
  const end = parts[parts.length - 1] || "";
  const year = (range.match(/\d{4}/g) || []).pop() || "";
  return toISODate(/\d{4}/.test(end) ? end : `${end}, ${year}`);
}
async function devpostSearch(q) {
  const txt = await getText(`https://devpost.com/api/hackathons?search=${encodeURIComponent(q)}&status[]=open&status[]=upcoming`);
  if (!txt) return [];
  try {
    const data = JSON.parse(txt);
    return (data.hackathons || []).slice(0, 6).map((h) => ({
      name: h.title || "",
      organizer: h.organization_name || "Devpost",
      summary: (h.themes || []).map((t) => t.name).join(", ") ? `Themes: ${(h.themes || []).map((t) => t.name).join(", ")}` : "",
      cover: h.thumbnail_url ? (h.thumbnail_url.startsWith("//") ? "https:" + h.thumbnail_url : h.thumbnail_url) : "",
      link: h.url || "",
      prize: stripTags(h.prize_amount || ""),
      deadline: deadlineFromRange(h.submission_period_dates || ""),
      tracks: (h.themes || []).map((t) => t.name).join(", "),
      dates: h.submission_period_dates || "",
      source: "Devpost",
    }));
  } catch { return []; }
}

async function devfolioSearch(q) {
  const txt = await getText("https://api.devfolio.co/api/search/hackathons", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "hackathon", from: 0, size: 20, filters: {}, query: q }),
  });
  if (!txt) return [];
  try {
    const data = JSON.parse(txt);
    const hits = data?.hits?.hits || data?.hackathons || [];
    return hits.slice(0, 6).map((hit) => {
      const h = hit._source || hit;
      return {
        name: h.name || h.title || "",
        organizer: h.organizer?.name || "Devfolio",
        summary: h.tagline || h.description || "",
        cover: h.cover_img || h.logo || "",
        link: h.slug ? `https://${h.slug}.devfolio.co/` : (h.website || ""),
        prize: h.prize_pool ? String(h.prize_pool) : "",
        deadline: (h.ends_at || h.submission_deadline || "").slice(0, 10),
        tracks: (h.tracks || []).map((t) => t.name || t).join(", "),
        source: "Devfolio",
      };
    }).filter((r) => r.name && r.link);
  } catch { return []; }
}

async function webSearch(q) {
  // Public, key-free search results page. Used only to find candidate official pages.
  const html = await getText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q + " hackathon")}`);
  if (!html) return [];
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 6) {
    let href = m[1].replace(/&amp;/g, "&");
    const uddg = href.match(/uddg=([^&]+)/);
    if (uddg) href = decodeURIComponent(uddg[1]);
    if (!href.startsWith("http")) continue;
    out.push({
      name: stripTags(m[2]), organizer: hostnameOf(href), summary: "", cover: "",
      link: href, prize: "", deadline: "", tracks: "", source: "Web",
    });
  }
  return out;
}


async function bingSearch(q) {
  const html = await getText(`https://www.bing.com/search?q=${encodeURIComponent(q + " hackathon official site")}&count=10`);
  if (!html) return [];
  const out = [];
  const re = /<li class="b_algo"[\s\S]*?<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 8) {
    let href = m[1].replace(/&amp;/g, "&");
    const u = href.match(/[?&]u=a1([^&]+)/);
    if (u) { try { href = Buffer.from(decodeURIComponent(u[1]), "base64").toString("utf8"); } catch {} }
    if (!href.startsWith("http")) continue;
    const title = stripTags(m[2]);
    if (!/hackathon/i.test(title + " " + href)) continue;
    out.push({ name: title, organizer: hostnameOf(href), summary: "", cover: "",
      link: href, prize: "", deadline: "", tracks: "", source: "Web" });
  }
  return out;
}


async function braveSearch(q) {
  const html = await getText(`https://search.brave.com/search?q=${encodeURIComponent(q + " hackathon")}&source=web`);
  if (!html) return [];
  const out = [];
  const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 8) {
    const href = m[1].replace(/&amp;/g, "&");
    if (/brave\.com|bing\.com|duckduckgo\.com/.test(href)) continue;
    const title = stripTags(m[2]);
    if (title.length < 8 || !/hackathon/i.test(title + " " + href)) continue;
    if (out.some((r) => r.link === href)) continue;
    out.push({ name: title, organizer: hostnameOf(href), summary: "", cover: "",
      link: href, prize: "", deadline: "", tracks: "", source: "Web" });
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
  const [a, b, c, d, e] = await Promise.all([devpostSearch(query), devfolioSearch(query), webSearch(query), bingSearch(query), braveSearch(query)]);
  const seen = new Set(); const merged = [];
  for (const r of [...a, ...b, ...c, ...d, ...e]) {
    const key = (r.link || r.name).toLowerCase();
    if (!r.name || seen.has(key)) continue;
    seen.add(key); merged.push(r);
  }
  // Prefer results whose name actually matches the query, official pages first among web results.
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && t !== "hackathon");
  const score = (r) => {
    const hay = `${r.name} ${r.organizer} ${r.link}`.toLowerCase();
    return tokens.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
  };
  const relevant = merged.filter((r) => score(r) > 0);
  const list = relevant;
  list.sort((x, y) => score(y) - score(x));
  return list.slice(0, 10);
}
