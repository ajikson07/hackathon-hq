// Board shape shared by the UI, import/export files and Supabase rows.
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

/** Supabase row (current schema) -> internal board entry. */
export function fromRow(row) {
  const [entry] = sanitizeBoard([{
    id: row.id,
    name: row.name,
    organizer: row.organizer,
    deadline: row.deadline,
    prize: row.prize,
    url: row.url || row.link,
    track: row.track || row.tracks,
    projectName: row.project_name || row.projectName,
    status: row.status,
    summary: row.summary,
    notes: row.notes,
    coverUrl: row.cover,
    coverImageUrl: row.cover_image_url || row.cover,
    checklist: row.checklist,
  }]) || [];
  return entry || null;
}

/** Internal entry -> Supabase row for the restored schema. */
export function toRow(h, userId) {
  return {
    user_id: userId,
    name: h.name,
    organizer: h.organizer || "",
    link: h.url || "",
    cover: h.coverUrl || "",
    cover_image_url: h.coverImageUrl || h.coverUrl || "",
    summary: h.summary || "",
    prize: h.prize || "",
    track: h.track || "",
    tracks: h.track || "",
    project_name: h.projectName || "",
    deadline: h.deadline ? new Date(h.deadline).toISOString() : null,
    status: STATUSES.includes(h.status) ? h.status : "watching",
    checklist: h.checklist || [],
    notes: h.notes || "",
  };
}

/** Fallback row for the pre-restore schema (date deadline, done status,
 *  no project_name/track/cover_image_url columns), so saving still works
 *  before the migration SQL is run. Full fidelity returns after migration. */
export function toLegacyRow(h, userId) {
  return {
    user_id: userId,
    name: h.name,
    organizer: h.organizer || "",
    link: h.url || "",
    cover: h.coverUrl || h.coverImageUrl || "",
    summary: h.summary || "",
    prize: h.prize || "",
    tracks: h.track || "",
    deadline: h.deadline ? new Date(h.deadline).toISOString().slice(0, 10) : null,
    status: ["watching", "building", "submitted"].includes(h.status) ? h.status : "done",
    checklist: h.checklist || [],
    notes: h.notes || "",
  };
}

export function isSchemaMismatch(error) {
  const msg = `${error?.message || ""} ${error?.details || ""} ${error?.code || ""}`.toLowerCase();
  return (
    msg.includes("column") ||
    msg.includes("schema cache") ||
    msg.includes("check constraint") ||
    msg.includes("violates check") ||
    msg.includes("invalid input syntax for type date") ||
    error?.code === "PGRST204" ||
    error?.code === "23514" ||
    error?.code === "42703"
  );
}
