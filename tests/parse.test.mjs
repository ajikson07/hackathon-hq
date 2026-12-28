import test from "node:test";
import assert from "node:assert";
import { extractFromHtml, findPrize, findDeadline } from "../lib/parse.mjs";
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
