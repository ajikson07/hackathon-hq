// Small, dependency-free helpers shared by the API routes and tests.
export function decodeEntities(s = "") {
  return String(s)
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return " "; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return " "; } });
}
export function stripTags(html = "") {
  return decodeEntities(String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
}
export function htmlToText(html = "") {
  const parts = [stripTags(html)];
  const scriptRe = /<script[^>]*(?:type=["']application\/(?:ld\+)?json["']|id=["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(html))) {
    try {
      const walk = (v) => {
        if (typeof v === "string") { if (v.length > 2 && v.length < 600) parts.push(v); }
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") Object.entries(v).forEach(([k, val]) => { parts.push(k); walk(val); });
      };
      walk(JSON.parse(decodeEntities(m[1])));
    } catch { parts.push(stripTags(m[1])); }
  }
  const attrRe = /(?:alt|title|aria-label)=["']([^"']{8,300})["']/gi;
  while ((m = attrRe.exec(html))) parts.push(decodeEntities(m[1]));
  return parts.join(" ").replace(/\\u003c/g, "<").replace(/\\n/g, " ").replace(/\s+/g, " ").trim();
}
export function metaContent(html, key) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']*)["']`, "i");
  const alt = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${key}["']`, "i");
  const m = html.match(re) || html.match(alt);
  return m ? stripTags(m[1]) : "";
}
export function pageTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? stripTags(m[1]) : "";
}
function money(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
export function findPrize(text = "") {
  const t = String(text).replace(/\s+/g, " ");
  const breakdown = t.match(/prize pool[:\s]*((?:[$€£]\s?[\d,]+(?:\.\d+)?\s*(?:to|for)?\s*(?:1st|2nd|3rd|first|second|third)[^$€£]{0,30}){2,})/i);
  if (breakdown) {
    const amounts = [...breakdown[1].matchAll(/[$€£]\s?([\d,]+(?:\.\d+)?)/g)].map((x) => Number(x[1].replace(/,/g, "")));
    if (amounts.length >= 2) return `${money(amounts.reduce((a, b) => a + b, 0))} total (${amounts.map(money).join(" / ")})`;
  }
  const patterns = [
    /([$€£]\s?[\d,]+(?:\.\d+)?\s?(?:k|million|M)?)\s*(?:in\s+)?(?:base\s+)?(?:prizes|prize pool|cash prizes)/i,
    /(?:prize pool|total prizes|prizes worth|win(?:ning)?|up for grabs)[^$€£\d]{0,50}([$€£]\s?[\d,]+(?:\.\d+)?\s?(?:k|million|M)?)/i,
    /([\d,]+(?:\.\d+)?\s?(?:USDT|USDC))\s*(?:in\s+)?(?:builder\s+)?(?:prizes|prize pool)/i,
    /(?:prize pool|total prizes)[^0-9]{0,50}([\d,]+(?:\.\d+)?\s?(?:USDT|USDC))/i,
    /([$€£]\s?[\d,]+(?:\.\d+)?\s?(?:k|million|M)?(?:\s?(?:USD|in prizes|prize pool))?)/i,
    /([\d,]+(?:\.\d+)?\s?(?:USDT|USDC))\b/i,
  ];
  // 17 January · 16:00 UTC · Registration and submissions close (year from context)
  const noYear = t.match(new RegExp(`(\\d{1,2}\\s+${MONTH})\\s*[·\\-]\\s*(\\d{1,2}:\\d{2})\\s*(UTC|GMT|WAT)?[^.]{0,50}(?:submissions? close|registration and submissions close)`, "i"));
  if (noYear) {
    const year = (t.match(/\b(20\d{2})\b/) || [])[1] || String(new Date().getFullYear() + 1);
    const iso = toISODate(`${noYear[1]} ${year}`);
    if (iso) return iso;
  }
  for (const p of patterns) {
    const m = t.match(p);
    if (m) {
      let v = m[1].replace(/\s+/g, " ").trim();
      const k = v.match(/^([$€£])\s?([\d,]+(?:\.\d+)?)\s?k$/i);
      if (k) v = money(Number(k[2].replace(/,/g, "")) * 1000);
      return v;
    }
  }
  return "";
}
const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
export function findDeadline(text = "") {
  const t = String(text).replace(/\s+/g, " ");
  const date = `(?:${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\.?,?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})`;
  const patterns = [
    new RegExp(`(${date})(?:\\s+at\\s+(\\d{1,2}:\\d{2})\\s*(UTC|GMT|PT|PST|PDT|ET|EST|EDT|WAT)?)?[^.]{0,60}(?:submissions?\\s+(?:close|closed|end)|hackathon ends|registration and submissions close)`, "i"),
    new RegExp(`(?:deadline|submissions?\\s+(?:close|closes|end|ends|due)|registration and submissions close|apply by|closes? on|ends? on|submit by|submission deadline)[:\\s-]*(${date})(?:\\s+at\\s+(\\d{1,2}:\\d{2})\\s*(UTC|GMT|PT|PST|PDT|ET|EST|EDT|WAT)?)?`, "i"),
    new RegExp(`(?:runs?|running|online|from)\\b[^.]{0,80}?\\bto\\s+(${date})`, "i"),
    new RegExp(`\\b\\d{1,2}\\s+to\\s+(\\d{1,2}\\s+${MONTH}\\.?\\s+\\d{4})`, "i"),
    new RegExp(`\\b${date}\\s*[-–]\\s*(${date})`, "i"),
  ];
  // 17 January · 16:00 UTC · Registration and submissions close (year from context)
  const noYear = t.match(new RegExp(`(\\d{1,2}\\s+${MONTH})\\s*[·\\-]\\s*(\\d{1,2}:\\d{2})\\s*(UTC|GMT|WAT)?[^.]{0,50}(?:submissions? close|registration and submissions close)`, "i"));
  if (noYear) {
    const year = (t.match(/\b(20\d{2})\b/) || [])[1] || String(new Date().getFullYear() + 1);
    const iso = toISODate(`${noYear[1]} ${year}`);
    if (iso) return iso;
  }
  for (const p of patterns) {
    let m = null;
    for (const cand of t.matchAll(new RegExp(p.source, "gi"))) {
      const around = t.slice(Math.max(0, cand.index - 80), cand.index + cand[0].length + 80);
      if (/judging ends|winner|announced/i.test(around) && !/submissions? (?:close|closed|end)/i.test(cand[0])) continue;
      m = cand; break;
    }
    if (!m) continue;
    const iso = toISODate(m[1]);
    if (!iso) continue;
    if (m[2]) {
      const tz = { UTC: "Z", GMT: "Z", WAT: "+01:00", PT: "-08:00", PST: "-08:00", PDT: "-07:00", ET: "-05:00", EST: "-05:00", EDT: "-04:00" }[(m[3] || "UTC").toUpperCase()] || "Z";
      return `${iso}T${m[2].padStart(5, "0")}:00${tz}`;
    }
    return iso;
  }
  return "";
}
export function findTracks(text = "") {
  const t = String(text).replace(/\s+/g, " ");
  let m = t.match(/(?:choose to build in|build in|offering[^.]{0,40}in)\s+(?:\w+\s+)?tracks?[^:]{0,80}:\s*([^.]{20,260})\./i)
    || t.match(/(?:tracks?|categories|themes)\s*:\s*([^.]{15,260})(?:\.|$)/i);
  if (m && /,| and /.test(m[1])) return m[1].replace(/\s+/g, " ").trim().slice(0, 300);
  const numbered = [...t.matchAll(/\b0?([1-9])\s*[·.\-)]\s*([A-Z][A-Za-z][A-Za-z /&\-]{2,45}?)(?=\s+(?:0?[1-9]\s*[·.\-)]|decide|build|train|use|make|create)\b|\s{2}|$)/g)]
    .map((x) => x[2].trim()).filter((x) => x.length > 2);
  const uniq = [...new Set(numbered)];
  if (uniq.length >= 2) return uniq.slice(0, 9).join(", ");
  m = t.match(/three ways to get involved:\s*(.{20,220}?)(?:\.|…|\.\.\.|$)/i);
  if (m) return m[1].trim().slice(0, 300);
  m = t.match(/pick one of (?:three|\d+) tracks?:?\s*[-–]?\s*([^.]{20,260})/i);
  if (m) return m[1].trim().slice(0, 300);
  return "";
}
export function toISODate(s = "") {
  const clean = String(s).replace(/(\d)(st|nd|rd|th)/g, "$1").replace(/\./g, "");
  const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  let mm = clean.match(new RegExp(`(${MONTH})\\s+(\\d{1,2}),?\\s+(\\d{4})`, "i"));
  if (mm) return `${mm[3]}-${String(months[mm[1].slice(0, 3).toLowerCase()] + 1).padStart(2, "0")}-${mm[2].padStart(2, "0")}`;
  mm = clean.match(new RegExp(`(\\d{1,2})\\s+(${MONTH}),?\\s+(\\d{4})`, "i"));
  if (mm) return `${mm[3]}-${String(months[mm[2].slice(0, 3).toLowerCase()] + 1).padStart(2, "0")}-${mm[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean.trim())) return clean.trim();
  const d = new Date(clean);
  return isNaN(d) ? "" : d.toISOString().slice(0, 10);
}
export function findXHandles(html = "") {
  const out = [];
  const re = /(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{2,15})/gi;
  let m;
  while ((m = re.exec(html))) {
    const h = m[1];
    if (["share", "intent", "home", "search", "i", "hashtag", "status"].includes(h.toLowerCase())) continue;
    const v = "@" + h;
    if (!out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}
export function findXHandle(html = "") { return findXHandles(html)[0] || ""; }
export function extractLinks(html = "", base = "") {
  const out = [];
  const re = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const url = new URL(decodeEntities(m[1]), base).href;
      if (!/^https?:\/\//i.test(url)) continue;
      if (!out.some((x) => x.url === url)) out.push({ url, text: stripTags(m[2]).slice(0, 120) });
    } catch {}
  }
  return out;
}
export function hostnameOf(url = "") {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
export function cleanName(title = "") {
  return title.split(/\s*[|·–-]\s*/)[0].trim() || title.trim();
}
export function extractFromHtml(html, url) {
  const text = htmlToText(html).slice(0, 160000);
  const title = metaContent(html, "og:title") || pageTitle(html);
  const desc = metaContent(html, "og:description") || metaContent(html, "description") || metaContent(html, "twitter:description");
  let cover = metaContent(html, "og:image") || metaContent(html, "twitter:image");
  if (cover) { try { cover = new URL(cover, url).href; } catch {} }
  const siteName = metaContent(html, "og:site_name");
  const titleParts = title.split(/\s*[|·–-]\s*/).filter(Boolean);
  return {
    name: cleanName(title),
    organizer: siteName || (titleParts.length > 1 ? titleParts[titleParts.length - 1] : hostnameOf(url)),
    summary: desc || stripTags(html).slice(0, 280),
    cover: cover || "",
    link: url,
    prize: findPrize(text),
    deadline: findDeadline(text),
    tracks: findTracks(text),
    xHandle: findXHandle(html),
    xHandles: findXHandles(html),
    source: hostnameOf(url),
    text,
    links: extractLinks(html, url),
  };
}
