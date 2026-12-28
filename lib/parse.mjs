// Small, dependency-free helpers shared by the API routes and tests.
export function stripTags(html = "") {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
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
export function findPrize(text = "") {
  const m = text.match(/(?:prize(?:s| pool)?[^$€£₦]{0,40})?([$€£₦]\s?[\d,]+(?:\.\d+)?\s?(?:k|K|million|M)?(?:\s?(?:USD|in prizes|prize pool))?)/);
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}
export function findDeadline(text = "") {
  const patterns = [
    /(?:deadline|submissions? (?:close|end|due)|apply by|closes? on|ends? on)[:\s]*([A-Z][a-z]{2,8}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})/i,
    /(?:deadline|submissions? (?:close|end|due)|apply by)[:\s]*(\d{4}-\d{2}-\d{2})/i,
    /(?:deadline|submissions? (?:close|end|due)|apply by)[:\s]*(\d{1,2}\s+[A-Z][a-z]{2,8}\s+\d{4})/i,
  ];
  for (const p of patterns) { const m = text.match(p); if (m) return toISODate(m[1]); }
  return "";
}
export function toISODate(s = "") {
  const clean = s.replace(/(\d)(st|nd|rd|th)/g, "$1");
  const d = new Date(clean);
  if (isNaN(d)) return "";
  return d.toISOString().slice(0, 10);
}
export function findXHandle(html = "") {
  const m = html.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{2,15})/);
  if (!m || ["share", "intent", "home", "search"].includes(m[1].toLowerCase())) return "";
  return "@" + m[1];
}
export function hostnameOf(url = "") {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
export function cleanName(title = "") {
  return title.split(/\s*[|·–-]\s*/)[0].trim() || title.trim();
}
export function extractFromHtml(html, url) {
  const text = stripTags(html).slice(0, 60000);
  const title = metaContent(html, "og:title") || pageTitle(html);
  const desc = metaContent(html, "og:description") || metaContent(html, "description");
  let cover = metaContent(html, "og:image") || metaContent(html, "twitter:image");
  if (cover && cover.startsWith("/")) { try { cover = new URL(cover, url).href; } catch {} }
  return {
    name: cleanName(title),
    organizer: hostnameOf(url),
    summary: desc || text.slice(0, 280),
    cover: cover || "",
    link: url,
    prize: findPrize(text),
    deadline: findDeadline(text),
    tracks: "",
    xHandle: findXHandle(html),
    source: hostnameOf(url),
  };
}
