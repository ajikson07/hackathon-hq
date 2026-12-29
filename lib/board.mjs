// Board shape shared by the UI and import/export files.
// Internal/export shape matches the original Hackathon HQ:
// { hackathons: [{ name, organizer, deadline, prize, url, track,
//   projectName, status, notes, coverUrl, checklist: [{ label, done }] }] }

export const STATUSES = ["watching", "building", "submitted", "won", "closed"];

export const DEFAULT_CHECKLIST = [
  "Read the rules, theme and judging criteria",
  "Confirm eligibility and team size",
  "Register on the hackathon platform",
  "Working product built and tested",
  "Demo video recorded",
  "README with setup steps and screenshots",
  "Pitch deck or project description written",
  "Live link and repo link checked in a private window",
  "Submitted before the deadline, confirmation saved",
];

export function uid() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function cleanText(v, max) {
  return typeof v === "string" ? v.slice(0, max) : "";
}
function cleanUrl(v, max = 1000) {
  const s = cleanText(v, max).trim();
  return /^https?:\/\//i.test(s) ? s : "";
}

/** Validates anything read from local storage or an imported file before it
 *  becomes board state, so a damaged or foreign file can never break the page.
 *  Accepts the original export shape and the standalone row-ish shape. */
export function sanitizeBoard(raw) {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray(raw.hackathons)
      ? raw.hackathons
      : null;
  if (!list) return null;
  const seen = new Set();
  const out = [];
  for (const entry of list.slice(0, 200)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry;
    const name = cleanText(e.name, 160).trim();
    const deadline = cleanText(e.deadline, 60).trim();
    if (!name || !deadline || Number.isNaN(new Date(deadline).getTime())) continue;
    let id = cleanText(e.id, 80) || uid();
    if (seen.has(id)) id = uid();
    seen.add(id);
    const checklistRaw = Array.isArray(e.checklist) ? e.checklist : [];
    const checklist = checklistRaw.slice(0, 100).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const label = cleanText(item.label, 200).trim();
      if (!label) return [];
      return [{ id: cleanText(item.id, 80) || uid(), label, done: item.done === true }];
    });
    const status = STATUSES.includes(e.status)
      ? e.status
      : e.status === "done"
        ? "closed"
        : "watching";
    out.push({
      id,
      name,
      organizer: cleanText(e.organizer, 160),
      deadline: new Date(deadline).toISOString(),
      prize: cleanText(e.prize, 120),
      url: cleanUrl(e.url || e.link, 600),
      track: cleanText(e.track || e.tracks, 200),
      projectName: cleanText(e.projectName || e.project_name, 160),
      status,
      summary: cleanText(e.summary, 2000),
      notes: cleanText(e.notes, 4000),
      coverUrl: cleanUrl(e.coverUrl || e.cover, 1000),
      coverImageUrl: cleanUrl(e.coverImageUrl || e.cover_image_url || e.coverUrl || e.cover, 1000),
      checklist,
    });
  }
  return out;
}
