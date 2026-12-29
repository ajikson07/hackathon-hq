import test from "node:test";
import assert from "node:assert";
import { extractFromHtml, findPrize, findDeadline } from "../lib/parse.mjs";
import { isPublicHttpUrl } from "../lib/search.mjs";
test("extracts og fields, prize, deadline, X handle", () => {
  const html = `<title>Clay Hackathon III | Lofi</title>
    <meta property="og:title" content="Clay Hackathon III">
    <meta property="og:description" content="Build on Sui and ship something fun.">
    <meta property="og:image" content="/cover.jpg">
    <body>Prize pool $2,450. Submission deadline: December 31, 2026.
    Follow <a href="https://x.com/lofitheyeti">us</a></body>`;
  const r = extractFromHtml(html, "https://hackathon.lofitheyeti.com/");
  assert.equal(r.name, "Clay Hackathon III");
  assert.equal(r.cover, "https://hackathon.lofitheyeti.com/cover.jpg");
  assert.match(r.prize, /\$2,450/);
  assert.equal(r.deadline, "2026-12-31");
  assert.equal(r.xHandle, "@lofitheyeti");
});
test("prize and deadline helpers handle plain text", () => {
  assert.match(findPrize("Win $30,000 in prizes"), /\$30,000/);
  assert.equal(findDeadline("Apply by 25 January 2027"), "2027-01-25");
});

test("public lookup URL guard blocks local and private targets", () => {
  assert.equal(isPublicHttpUrl("https://hackathon.lofitheyeti.com/"), true);
  assert.equal(isPublicHttpUrl("http://localhost:3000/admin"), false);
  assert.equal(isPublicHttpUrl("http://127.0.0.1:3000/"), false);
  assert.equal(isPublicHttpUrl("http://169.254.169.254/latest/meta-data/"), false);
  assert.equal(isPublicHttpUrl("http://192.168.1.1/"), false);
  assert.equal(isPublicHttpUrl("file:///etc/passwd"), false);
});

import { findTracks, htmlToText } from "../lib/parse.mjs";
import { parseBraveResults } from "../lib/search.mjs";
test("official X prize breakdown is summed, not left blank", () => {
  assert.equal(findPrize("Submission Prize Pool: $1,500 to 1st $700 to 2nd $250 to 3rd"), "$2,450 total ($1,500 / $700 / $250)");
  assert.match(findPrize("offering $65,000 in base prizes"), /\$65,000/);
  assert.match(findPrize("2,750 USDT in builder prizes"), /2,750 USDT/);
});
test("deadline ranges and key dates are extracted", () => {
  assert.equal(findDeadline("runs online from December 15, 2026 to January 15, 2027"), "2027-01-15");
  assert.equal(findDeadline("11 to 17 January 2027 · Online"), "2027-01-17");
  assert.equal(findDeadline("17 January · 16:00 UTC · Registration and submissions close"), "2027-01-17");
  assert.equal(findDeadline("January 15, 2027 at 23:59 Hackathon ends: Submissions closed"), "2027-01-15T23:59:00Z");
});
test("tracks from official copy", () => {
  assert.match(findTracks("Choose to build in nine tracks, offering $65,000 in base prizes: NEAR Intents, Zama, AnomaPay and Nym."), /NEAR Intents/);
  assert.match(findTracks("For our third round, we're giving builders three ways to get involved: Build a mini-game featuring Lofi Ship an AI product Free entry: build anything"), /mini-game/);
});
test("structured data text is searchable", () => {
  const html = `<script type="application/ld+json">{"name":"X Hackathon","prize":"$5,000 in prizes","endDate":"2027-02-01"}</script>`;
  assert.match(htmlToText(html), /\$5,000/);
});
test("Brave snippet parsing keeps official X evidence", () => {
  const html = `<div class="snippet svelte-x" data-type="web"><cite>https://x.com <span>› lofitheyeti</span></cite><div class="title search-snippet-title" title="Lofi The Yeti (@lofitheyeti) on X">x</div><div class="generic-snippet"><span>Prize Pool: $1,500 to 1st $700 to 2nd $250 to 3rd</span></div></div>`;
  const r = parseBraveResults(html);
  assert.equal(r[0].link, "https://x.com/lofitheyeti");
  assert.match(r[0].snippet, /Prize Pool/);
});

import { parseBingResults, parseDuckHtmlResults } from "../lib/search.mjs";
import { getCachedResearch, fillFromCache, cacheKeyForUrl } from "../lib/research-cache.mjs";
test("Bing and DuckDuckGo HTML snippets parse as fallback routes", () => {
  const bing = `<li class="b_algo"><h2><a href="https://x.com/lofitheyeti">Lofi on X</a></h2><p>Prize Pool: $1,500 to 1st $700 to 2nd $250 to 3rd</p></li>`;
  assert.equal(parseBingResults(bing)[0].link, "https://x.com/lofitheyeti");
  assert.match(parseBingResults(bing)[0].snippet, /\$1,500/);
  const ddg = `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fx.com%2Flofitheyeti">Lofi</a><a class="result__snippet">CLAY Hackathon prize pool</a>`;
  assert.equal(parseDuckHtmlResults(ddg)[0].link, "https://x.com/lofitheyeti");
});
test("seeded public research cache fills Clay blanks, never overwrites", async () => {
  const cached = await getCachedResearch([cacheKeyForUrl("https://hackathon.lofitheyeti.com/")]);
  assert.ok(cached);
  assert.match(cached.entry.result.prize, /\$2,450 total/);
  assert.equal(cached.entry.result.deadline, "2026-12-31");
  assert.match(cached.entry.result.tracks, /Mini-game/);
  const filled = fillFromCache({ prize: "", deadline: "", tracks: "", missingFields: ["Prize x", "Deadline x", "Tracks x"] }, cached.entry.result);
  assert.match(filled.prize, /\$2,450/);
  assert.equal(filled.missingFields.length, 0);
});
