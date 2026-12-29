"use client";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, ChevronDown, ChevronLeft,
  ChevronRight, Download, ExternalLink, Flame, Link2, Loader2, LogOut, Pause, Pencil,
  Play, Plus, Search, ShieldCheck, Sparkles, Timer, Trash2, Trophy, Upload, X,
} from "lucide-react";
import { supabase, supabaseConfigured } from "../lib/supabase";
import {
  STATUSES, DEFAULT_CHECKLIST, uid, sanitizeBoard, fromRow, toRow, toLegacyRow,
  isSchemaMismatch,
} from "../lib/board.mjs";

// Hackathon HQ, restored to the original design Ajikson loved, now backed by
// Supabase: sign in with your email and your board follows you across devices.
// Guests can still browse and keep a board on this device only.

const BOARD_KEY = "hackathon-hq-public-board-v1";

function loadBoard() {
  try {
    const raw = window.localStorage.getItem(BOARD_KEY);
    if (!raw) return [];
    return sanitizeBoard(JSON.parse(raw)) ?? [];
  } catch {
    return [];
  }
}

const STATUS_LABEL = {
  watching: "Watching", building: "Building", submitted: "Submitted", won: "Won", closed: "Closed",
};
const STATUS_COLOR = {
  watching: "var(--violet)", building: "var(--coral)", submitted: "var(--accent)",
  won: "var(--amber)", closed: "var(--dim)",
};
const FILTERS = ["all", ...STATUSES];

function readiness(h) {
  if (!h.checklist.length) return 0;
  return Math.round((h.checklist.filter((i) => i.done).length / h.checklist.length) * 100);
}

function countdown(deadline, now) {
  const ms = new Date(deadline).getTime() - now;
  if (Number.isNaN(ms)) return { text: deadline, tone: "ok", d: 0, hrs: 0, m: 0 };
  if (ms < 0) {
    const d = Math.floor(-ms / 86400000);
    return { text: d === 0 ? "Deadline passed today" : `Passed ${d}d ago`, tone: "past", d: 0, hrs: 0, m: 0 };
  }
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440), hrs = Math.floor((mins % 1440) / 60), m = mins % 60;
  const text = d > 0 ? `${d}d ${hrs}h left` : hrs > 0 ? `${hrs}h ${m}m left` : `${m}m left`;
  return { text, tone: ms < 86400000 ? "red" : ms < 7 * 86400000 ? "amber" : "ok", d, hrs, m };
}

function fmtDeadline(deadline) {
  const d = new Date(deadline);
  if (Number.isNaN(d.getTime())) return deadline;
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

const pad = (n) => String(n).padStart(2, "0");
function toLocalInput(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T23:59`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 16);
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) return value.slice(0, 16);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const emptyForm = {
  name: "", organizer: "", deadline: "", prize: "", url: "", track: "",
  projectName: "", status: "watching", notes: "", coverUrl: "",
};

function Wordmark() {
  return (
    <div className="leading-none">
      <p className="whitespace-nowrap text-[26px] font-extrabold tracking-tight sm:text-[32px]">
        Hackathon <span style={{ color: "var(--accent)" }}>HQ</span>
      </p>
      <p className="mt-1 hidden text-xs font-medium text-[var(--dim)] sm:block">Find it. Build it. Ship it before the clock runs out.</p>
    </div>
  );
}

function ReadinessRing({ pct, small = false }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className={`relative shrink-0 ${small ? "h-16 w-16" : "h-20 w-20 sm:h-24 sm:w-24"}`} role="img" aria-label={`${pct}% submission ready`}>
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
        <circle cx="42" cy="42" r={r} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" />
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--lime)" strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c - (pct / 100) * c}
          style={{ transition: "stroke-dashoffset 0.6s ease" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className={`font-mono font-extrabold leading-none text-white ${small ? "text-base" : "text-xl sm:text-2xl"}`}>{pct}%</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-white/60">ready</p>
        </div>
      </div>
    </div>
  );
}

const SLIDE_GRADIENTS = [
  "linear-gradient(130deg, var(--ink2) 0%, var(--ink) 55%, #241536 100%)",
  "linear-gradient(130deg, #2a1503 0%, var(--ink) 55%, #3a0d02 100%)",
  "linear-gradient(130deg, #032a2a 0%, var(--ink) 55%, #0b2a12 100%)",
  "linear-gradient(130deg, #2a0320 0%, var(--ink) 55%, #12033a 100%)",
  "linear-gradient(130deg, #0d2a03 0%, var(--ink) 55%, #2a2403 100%)",
];

function Carousel({ slides, now, pausedExternal, onOpen }) {
  const [index, setIndex] = useState(0);
  const [hoverPause, setHoverPause] = useState(false);
  const [focusPause, setFocusPause] = useState(false);
  const [manualPause, setManualPause] = useState(false);
  const [failedCovers, setFailedCovers] = useState({});
  const touchX = useRef(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const count = slides.length;
  const safeIndex = count ? Math.min(index, count - 1) : 0;
  const paused = pausedExternal || hoverPause || focusPause || manualPause || reducedMotion;

  useEffect(() => { if (index > count - 1) setIndex(0); }, [count, index]);

  useEffect(() => {
    if (paused || count < 2) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") setIndex((i) => (i + 1) % count);
    }, 6000);
    return () => clearInterval(t);
  }, [paused, count, safeIndex]);

  if (!count) return null;
  const go = (dir) => setIndex((i) => (i + dir + count) % count);

  function onTouchStart(e) {
    touchX.current = e.touches[0]?.clientX ?? null;
    setHoverPause(true);
  }
  function onTouchEnd(e) {
    const start = touchX.current;
    const end = e.changedTouches[0]?.clientX;
    touchX.current = null;
    setHoverPause(false);
    if (start == null || end == null) return;
    const dx = end - start;
    if (Math.abs(dx) > 48) go(dx < 0 ? 1 : -1);
  }

  return (
    <section aria-label="Your saved hackathons" aria-roledescription="carousel"
      className="hq-rise relative overflow-hidden rounded-[28px]"
      style={{ background: "var(--ink)" }}
      onMouseEnter={() => setHoverPause(true)}
      onMouseLeave={() => setHoverPause(false)}
      onFocus={() => setFocusPause(true)}
      onBlur={() => setFocusPause(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(1);
        if (e.key === "ArrowLeft") go(-1);
      }}>
      <div className="relative min-h-[368px] sm:min-h-[360px]">
        {slides.map((h, i) => {
          const cd = countdown(h.deadline, now);
          const activeSlide = i === safeIndex;
          const cover = h.coverImageUrl || h.coverUrl;
          const showCover = !!cover && !failedCovers[h.id];
          return (
            <article key={h.id} aria-hidden={!activeSlide}
              aria-label={`${i + 1} of ${count}: ${h.name}`}
              className="absolute inset-0 cursor-pointer"
              style={{
                background: SLIDE_GRADIENTS[i % SLIDE_GRADIENTS.length],
                opacity: activeSlide ? 1 : 0,
                transform: reducedMotion ? undefined : activeSlide ? "translateX(0)" : "translateX(24px)",
                transition: reducedMotion ? undefined : "opacity 0.55s ease, transform 0.55s ease",
                pointerEvents: activeSlide ? "auto" : "none",
              }}
              onClick={() => onOpen(h)}>
              {showCover && (
                <img src={cover} alt="" aria-hidden
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{ filter: "blur(3px) saturate(1.05)", transform: "scale(1.08)" }}
                  onError={() => setFailedCovers((s) => ({ ...s, [h.id]: true }))} />
              )}
              <div aria-hidden className="absolute inset-0"
                style={{ background: "linear-gradient(102deg, rgba(7,12,22,0.96) 0%, rgba(7,12,22,0.88) 42%, rgba(7,12,22,0.52) 74%, rgba(7,12,22,0.34) 100%)" }} />
              <div aria-hidden className="absolute inset-0"
                style={{ background: "linear-gradient(0deg, rgba(7,12,22,0.72) 0%, rgba(7,12,22,0) 42%)" }} />
              <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full opacity-20 blur-3xl" style={{ background: "#ff6a4d" }} />
              <div className="relative flex h-full flex-col justify-start p-4 pb-11 sm:justify-center sm:p-8 sm:pb-16">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold uppercase tracking-wide" style={{ color: "var(--lime)" }}>
                  <span className="hq-live-dot h-2 w-2 rounded-full" style={{ background: "#ff6a4d" }} aria-hidden />
                  {i === 0 ? "Next deadline" : `Coming up · ${i + 1} of ${count}`}
                  <span className="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold normal-case tracking-normal"
                    style={{ background: "rgba(255,255,255,0.14)", color: "#fff" }}>
                    {STATUS_LABEL[h.status]}
                  </span>
                </p>
                <h2 className="mt-1.5 max-w-2xl text-[22px] font-extrabold leading-tight tracking-tight text-white sm:mt-2 sm:text-4xl">{h.name}</h2>
                {(h.organizer || h.track) && (
                  <p className="mt-1 max-w-2xl truncate text-sm font-semibold leading-normal text-white/75">
                    {[h.organizer, h.track].filter(Boolean).join(" · ")}
                  </p>
                )}
                <div className="mt-2.5 flex items-center gap-3 sm:mt-4 sm:gap-5">
                  <div className="flex min-w-0 flex-1 items-stretch gap-2 sm:max-w-md" aria-label={`Time left: ${cd.text}`}>
                    {[{ v: cd.d, l: "days" }, { v: cd.hrs, l: "hours" }, { v: cd.m, l: "mins" }].map((u) => (
                      <div key={u.l} className="min-w-0 flex-1 rounded-2xl px-2 py-2 text-center"
                        style={{ background: "rgba(255,255,255,0.10)", border: "1px solid rgba(255,255,255,0.18)", backdropFilter: "blur(4px)" }}>
                        <p className="font-mono text-[22px] font-extrabold leading-none text-white sm:text-3xl">{pad(u.v)}</p>
                        <p className="mt-1 text-[11px] font-semibold uppercase tracking-widest text-white/60">{u.l}</p>
                      </div>
                    ))}
                  </div>
                  <ReadinessRing pct={readiness(h)} small />
                </div>
                <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-white/85 sm:mt-3 sm:text-sm">
                  <span className="inline-flex items-center gap-1"><CalendarClock size={15} aria-hidden /> {fmtDeadline(h.deadline)}</span>
                  {h.prize && <span className="inline-flex items-center gap-1"><Trophy size={15} aria-hidden /> {h.prize}</span>}
                  {h.projectName && <span>Building: <strong className="text-white">{h.projectName}</strong></span>}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2 sm:mt-4">
                  <button type="button" tabIndex={activeSlide ? 0 : -1}
                    onClick={(e) => { e.stopPropagation(); onOpen(h); }}
                    aria-label={`Open full details for ${h.name}`}
                    className="rounded-full px-5 py-2.5 font-bold" style={{ background: "var(--lime)", color: "#16210f" }}>
                    Full details
                  </button>
                  {h.url && (
                    <a href={h.url} target="_blank" rel="noreferrer" tabIndex={activeSlide ? 0 : -1}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Open ${h.name} official page`}
                      className="inline-flex min-h-10 items-center gap-1 rounded-full px-4 py-2.5 font-bold text-white"
                      style={{ background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.25)" }}>
                      Official page <ExternalLink size={14} aria-hidden />
                    </a>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {count > 1 && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 px-4 pb-3 sm:px-6">
          <div className="flex items-center gap-1.5" role="group" aria-label="Choose a hackathon banner">
            {slides.map((h, i) => (
              <button key={h.id} type="button" onClick={() => setIndex(i)}
                aria-label={`Show ${h.name}`} aria-current={i === safeIndex}
                className="grid h-8 min-w-8 place-items-center rounded-full px-1">
                <span aria-hidden className="block h-2 rounded-full"
                  style={{
                    width: i === safeIndex ? 26 : 8,
                    background: i === safeIndex ? "var(--lime)" : "rgba(255,255,255,0.45)",
                    transition: reducedMotion ? undefined : "width 0.3s ease",
                  }} />
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setManualPause((v) => !v)}
              aria-label={manualPause ? "Resume automatic banner switching" : "Pause automatic banner switching"}
              aria-pressed={manualPause}
              className="grid h-10 w-10 place-items-center rounded-full text-white"
              style={{ background: "rgba(7,12,22,0.55)", border: "1px solid rgba(255,255,255,0.3)" }}>
              {manualPause ? <Play size={17} aria-hidden /> : <Pause size={17} aria-hidden />}
            </button>
            <button type="button" onClick={() => go(-1)} aria-label="Previous hackathon banner"
              className="grid h-10 w-10 place-items-center rounded-full text-white"
              style={{ background: "rgba(7,12,22,0.55)", border: "1px solid rgba(255,255,255,0.3)" }}>
              <ChevronLeft size={19} aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next hackathon banner"
              className="grid h-10 w-10 place-items-center rounded-full text-white"
              style={{ background: "rgba(7,12,22,0.55)", border: "1px solid rgba(255,255,255,0.3)" }}>
              <ChevronRight size={19} aria-hidden />
            </button>
          </div>
        </div>
      )}
      <p className="sr-only" role="status">
        {slides[safeIndex] ? `Showing ${slides[safeIndex].name}, banner ${safeIndex + 1} of ${count}.` : ""}
      </p>
    </section>
  );
}

function ChecklistBlock({ h, newLabel, onNewLabel, onToggle, onAdd, onRemoveItem }) {
  return (
    <div>
      <ul className="space-y-1">
        {h.checklist.map((item) => (
          <li key={item.id} className="flex items-center gap-2">
            <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-[var(--surface2)]">
              <input type="checkbox" checked={item.done} className="h-5 w-5 shrink-0 accent-[#65a30d]"
                aria-label={item.label}
                onChange={(e) => onToggle(item.id, e.target.checked)} />
              <span className={item.done ? "text-[var(--dim)] line-through" : ""}>{item.label}</span>
            </label>
            <button type="button" aria-label={`Delete checklist item: ${item.label}`}
              onClick={() => onRemoveItem(item.id)} className="shrink-0 p-2 text-[var(--dim)]">
              <X size={16} aria-hidden />
            </button>
          </li>
        ))}
        {h.checklist.length === 0 && (
          <li className="px-2 py-2 text-sm text-[var(--dim)]">No checklist items left, add the first one below.</li>
        )}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); onAdd(newLabel.trim()); }}>
        <input aria-label={`New checklist item for ${h.name}`} placeholder="Add your own item…"
          value={newLabel} onChange={(e) => onNewLabel(e.target.value)}
          className="w-full rounded-full bg-[var(--surface2)] px-4 py-2.5 outline-none placeholder:text-[var(--dim)]" />
        <button type="submit"
          className="shrink-0 rounded-full px-4 py-2.5 font-bold" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>Add</button>
      </form>
    </div>
  );
}

export default function Home() {
  const [hackathons, setHackathons] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [admin, setAdmin] = useState(null);
  const [storageNote, setStorageNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [step, setStep] = useState("search");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [newItem, setNewItem] = useState({});
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [queryError, setQueryError] = useState("");
  const [candidates, setCandidates] = useState([]);
  const [sourceNotes, setSourceNotes] = useState([]);
  const [lookup, setLookup] = useState(null);
  const [searching, setSearching] = useState(false);
  const [lookingUp, setLookingUp] = useState(null);
  const [pendingImport, setPendingImport] = useState(null);
  const [importing, setImporting] = useState(false);
  const importInput = useRef(null);
  const userRef = useRef(null);
  userRef.current = user;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);

  async function loadRemote() {
    const { data, error } = await supabase
      .from("hackathons").select("*")
      .order("deadline", { ascending: true, nullsFirst: false });
    if (error) {
      setNotice("You are signed in, but your saved board could not be loaded from the database yet. Please refresh, and check the Supabase table setup if this continues.");
      return [];
    }
    const board = (data || []).map(fromRow).filter(Boolean);
    setHackathons(board);
    return board;
  }

  useEffect(() => {
    if (!supabaseConfigured) {
      setHackathons(loadBoard());
      setLoaded(true);
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      const u = data.session?.user || null;
      setUser(u);
      if (u) await loadRemote();
      else setHackathons(loadBoard());
      setLoaded(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, session) => {
      const u = session?.user || null;
      const was = userRef.current;
      setUser(u);
      if (u && u.id !== was?.id) {
        const board = await loadRemote();
        const local = loadBoard();
        if (board.length === 0 && local.length > 0) {
          setNotice(`Welcome back. Your account board is empty, and this device still has ${local.length} saved hackathon${local.length === 1 ? "" : "s"}. Use Import in the board panel below with an exported file, or add them again, so they are saved to your account.`);
        }
        setLoaded(true);
      } else if (!u && was) {
        setAdmin(null);
        setHackathons(loadBoard());
      }
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guest board persists on this device only, exactly like the original.
  useEffect(() => {
    if (!loaded || user) return;
    try {
      window.localStorage.setItem(BOARD_KEY, JSON.stringify({
        app: "hackathon-hq", version: 1, hackathons,
      }));
      setStorageNote("");
    } catch {
      setStorageNote("This browser could not save your board just now, so changes may be lost when you close the page. Export your board below to keep a copy.");
    }
  }, [hackathons, loaded, user]);

  // Admin view is checked on the server against the owner allowlist.
  useEffect(() => {
    if (!user || !supabaseConfigured) { setAdmin(null); return; }
    (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      const res = await fetch("/api/admin", { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => ({}));
      if (body.isAdmin) setAdmin(body);
    })();
  }, [user, hackathons.length]);

  async function signIn(e) {
    e.preventDefault();
    if (!supabaseConfigured || authBusy) return;
    setAuthBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
    });
    setAuthBusy(false);
    setNotice(error ? error.message : "Check your email for a sign in link. It brings you straight back here, and your board will be saved to your account.");
  }
  async function signOut() {
    await supabase.auth.signOut();
    setNotice("Signed out. You are browsing as a guest, so saves stay on this device until you sign in again.");
  }

  async function persistRemote(entry, isNew) {
    const run = async (row) => isNew
      ? supabase.from("hackathons").insert(row).select().single()
      : supabase.from("hackathons").update(row).eq("id", entry.id).select().single();
    let { data, error } = await run(toRow(entry, user.id));
    if (error && isSchemaMismatch(error)) {
      ({ data, error } = await run(toLegacyRow(entry, user.id)));
    }
    if (error) throw error;
    return fromRow(data) || entry;
  }

  async function saveHackathon() {
    setSaving(true);
    try {
      const fields = {
        name: form.name.trim(), organizer: form.organizer.trim(),
        deadline: new Date(form.deadline).toISOString(),
        prize: form.prize.trim(), url: form.url.trim(), track: form.track.trim(),
        projectName: form.projectName.trim(), status: form.status, notes: form.notes.trim(),
        summary: editing?.summary || "",
        coverUrl: form.coverUrl.trim(), coverImageUrl: form.coverUrl.trim(),
      };
      if (editing) {
        const next = { ...editing, ...fields };
        setHackathons((board) => board.map((h) => (h.id === editing.id ? next : h)));
        if (user) {
          const saved = await persistRemote(next, false);
          setHackathons((board) => board.map((h) => (h.id === saved.id ? saved : h)));
        }
      } else {
        const entry = {
          id: uid(), ...fields,
          checklist: DEFAULT_CHECKLIST.map((label) => ({ id: uid(), label, done: false })),
        };
        if (user) {
          const saved = await persistRemote(entry, true);
          setHackathons((board) => [...board, saved]);
        } else {
          setHackathons((board) => [...board, entry]);
        }
      }
      const wasEditing = !!editing;
      setSheetOpen(false); setEditing(null); setForm(emptyForm); setLookup(null);
      setNotice(wasEditing
        ? "Hackathon updated on your board."
        : "Hackathon added to your board, with its submission checklist ready.");
    } catch (err) {
      setFormError(err?.message || "Could not save just now, please check the deadline and try again.");
      if (user) loadRemote();
    } finally {
      setSaving(false);
    }
  }

  async function updateHackathon(id, patch) {
    const current = hackathons.find((h) => h.id === id);
    if (!current) return;
    const next = { ...current, ...patch };
    setHackathons((board) => board.map((h) => (h.id === id ? next : h)));
    if (user) {
      try {
        const saved = await persistRemote(next, false);
        setHackathons((board) => board.map((h) => (h.id === saved.id ? saved : h)));
      } catch (err) {
        setNotice(err?.message || "That change could not be saved to your account. Please try again.");
        loadRemote();
      }
    }
  }

  async function removeHackathon(id) {
    const target = hackathons.find((h) => h.id === id);
    setHackathons((board) => board.filter((h) => h.id !== id));
    setConfirmDelete(null); setDetailId(null); setExpanded(null);
    if (user) {
      const { error } = await supabase.from("hackathons").delete().eq("id", id);
      if (error) {
        setNotice(error.message || "Could not remove it from your account. Please try again.");
        loadRemote();
        return;
      }
    }
    setNotice(`Removed ${target ? target.name : "it"} from your board.`);
  }

  function toggleItem(hackathonId, itemId, done) {
    const h = hackathons.find((x) => x.id === hackathonId);
    if (!h) return;
    updateHackathon(hackathonId, {
      checklist: h.checklist.map((i) => (i.id === itemId ? { ...i, done } : i)),
    });
  }
  function addItem(hackathonId, label) {
    if (!label) { setNotice("Write the checklist item first, then tap Add."); return; }
    const h = hackathons.find((x) => x.id === hackathonId);
    if (!h) return;
    updateHackathon(hackathonId, { checklist: [...h.checklist, { id: uid(), label, done: false }] });
    setNewItem((state) => ({ ...state, [hackathonId]: "" }));
  }
  function removeItem(hackathonId, itemId) {
    const h = hackathons.find((x) => x.id === hackathonId);
    if (!h) return;
    updateHackathon(hackathonId, { checklist: h.checklist.filter((i) => i.id !== itemId) });
  }

  function exportBoard() {
    const payload = JSON.stringify({
      app: "hackathon-hq", version: 1, exportedAt: new Date().toISOString(),
      hackathons: hackathons.map(({ summary, coverImageUrl, ...rest }) => rest),
    }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "hackathon-hq-board.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice(hackathons.length
      ? `Exported ${hackathons.length} hackathon${hackathons.length === 1 ? "" : "s"} as a JSON file. Keep it safe, or import it on another device to carry your board over.`
      : "Exported an empty board file. Add a hackathon first if you meant to back something up.");
  }

  async function onImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const board = sanitizeBoard(parsed);
      if (!board) {
        setNotice("That file does not look like a Hackathon HQ board export, so nothing was changed.");
        return;
      }
      setPendingImport(board);
    } catch {
      setNotice("That file could not be read as JSON, so nothing was changed. Import a board file you exported from Hackathon HQ.");
    }
  }

  async function confirmImport() {
    if (!pendingImport || importing) return;
    setImporting(true);
    try {
      if (user) {
        const { error: delError } = await supabase
          .from("hackathons").delete().eq("user_id", user.id);
        if (delError) throw delError;
        const saved = [];
        for (const entry of pendingImport) {
          saved.push(await persistRemote({ ...entry, id: uid() }, true));
        }
        setHackathons(saved);
        setNotice(`Board imported to your account: ${saved.length} hackathon${saved.length === 1 ? "" : "s"}, with statuses, covers and checklists preserved. It will follow you on any device you sign in on.`);
      } else {
        setHackathons(pendingImport);
        setNotice(`Board imported: ${pendingImport.length} hackathon${pendingImport.length === 1 ? "" : "s"} now on this device. Sign in to save it to your account.`);
      }
      setDetailId(null); setExpanded(null); setConfirmDelete(null);
      setPendingImport(null);
    } catch (err) {
      setNotice(err?.message || "Import could not finish. Your board was reloaded from your account, please check it and try again.");
      if (user) loadRemote();
    } finally {
      setImporting(false);
    }
  }

  async function submitSearch(e) {
    e.preventDefault();
    if (query.trim().length < 2) { setQueryError("Type the hackathon name, or paste its official link."); return; }
    setQueryError(""); setSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
      const body = await res.json().catch(() => ({}));
      const results = body.results || [];
      setCandidates(results.map((r, i) => ({
        id: `${r.link || r.name}-${i}`,
        title: r.name || "",
        organizer: r.organizer || "",
        prize: r.prize || "",
        datesLabel: r.dates || (r.deadline ? `Deadline ${r.deadline}` : ""),
        themes: r.tracks || "",
        snippet: r.summary || "",
        coverUrl: r.cover || "",
        url: r.link || "",
        source: /^https?:\/\//i.test(query.trim()) ? "Link" : (r.source || "Web"),
        deadline: r.deadline || "",
        track: r.tracks || "",
        summary: r.summary || "",
      })));
      setSourceNotes(results.length
        ? ["Pick the edition that is really yours. Nothing is saved until you review it."]
        : []);
      setStep("results");
    } catch {
      setQueryError("Search could not run just now. Paste the official link, or fill the form in yourself.");
    } finally {
      setSearching(false);
    }
  }

  async function pickCandidate(c) {
    setLookingUp(c.id); setQueryError("");
    let merged = { ...c };
    const sourcesUsed = [];
    if (c.url) {
      sourcesUsed.push(c.url);
      try {
        const res = await fetch(`/api/lookup?url=${encodeURIComponent(c.url)}`);
        const body = await res.json().catch(() => ({}));
        const r = body.result;
        if (r) {
          merged = {
            ...merged,
            title: r.name || merged.title || "",
            organizer: (r.organizer && !r.organizer.includes(".")) ? r.organizer : (merged.organizer || r.organizer || ""),
            prize: r.prize || merged.prize || "",
            deadline: r.deadline || merged.deadline || "",
            track: r.tracks || merged.track || "",
            summary: r.summary || merged.summary || "",
            coverUrl: r.cover || merged.coverUrl || "",
          };
          if (r.xHandle) sourcesUsed.push(`Official X: ${r.xHandle}`);
          for (const src of r.sourcesUsed || []) if (!sourcesUsed.includes(src)) sourcesUsed.push(src);
          merged.uncertainFields = r.uncertainFields || [];
          merged.missingFields = r.missingFields || [];
          merged.deadlineNote = r.deadlineNote || "";
        }
      } catch { /* candidate details still fill the form */ }
    }
    const missing = [...(merged.missingFields || [])];
    if (!merged.deadline && !missing.some((x) => /deadline/i.test(x))) missing.push("Deadline could not be confirmed, please set it from the official page.");
    if (!merged.prize && !missing.some((x) => /prize/i.test(x))) missing.push("Prize could not be confirmed, add it if the official page lists one.");
    if (!merged.track && !missing.some((x) => /track/i.test(x))) missing.push("Tracks could not be confirmed from official sources.");
    setLookup({
      sourceLabel: c.source === "Link" ? "the official link, its linked pages and organiser announcements" : `${c.source}, the official page and organiser announcements`,
      sourcesUsed,
      uncertainFields: merged.uncertainFields || [],
      missingFields: missing,
      deadlineNote: merged.deadlineNote || (merged.deadline ? "Always confirm the exact closing time on the official page." : ""),
    });
    setForm({
      ...emptyForm,
      name: merged.title,
      organizer: merged.organizer,
      deadline: merged.deadline ? toLocalInput(merged.deadline) : "",
      prize: merged.prize,
      url: merged.url,
      track: merged.track,
      notes: merged.summary,
      coverUrl: merged.coverUrl,
    });
    setFormError("");
    setLookingUp(null);
    setStep("form");
  }

  const all = hackathons;
  const active = all.filter((h) => h.status === "watching" || h.status === "building");
  const byDeadline = [...active].sort(
    (a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());
  const slides = [
    ...byDeadline.filter((h) => new Date(h.deadline).getTime() >= now),
    ...byDeadline.filter((h) => new Date(h.deadline).getTime() < now),
  ];
  const detail = detailId != null ? all.find((h) => h.id === detailId) ?? null : null;
  const dueSoon = active.filter((h) => {
    const ms = new Date(h.deadline).getTime() - now;
    return ms >= 0 && ms < 7 * 86400000;
  }).length;

  const visible = all.filter((h) => {
    if (filter !== "all" && h.status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [h.name, h.organizer, h.track, h.projectName, h.prize].join(" ").toLowerCase().includes(q);
  });

  function openAdd() {
    setEditing(null); setForm(emptyForm); setFormError("");
    setQuery(""); setQueryError(""); setCandidates([]); setSourceNotes([]); setLookup(null);
    setStep("search"); setSheetOpen(true);
  }
  function openManual() {
    setLookup(null);
    setForm({ ...emptyForm, name: /^https?:\/\//i.test(query) ? "" : query.trim(), url: /^https?:\/\//i.test(query) ? query.trim() : "" });
    setFormError(""); setStep("form");
  }
  function openEdit(h) {
    setEditing(h); setLookup(null);
    setForm({
      name: h.name, organizer: h.organizer, deadline: toLocalInput(h.deadline), prize: h.prize,
      url: h.url, track: h.track, projectName: h.projectName, status: h.status,
      notes: h.notes || h.summary || "", coverUrl: h.coverUrl,
    });
    setFormError(""); setStep("form"); setSheetOpen(true);
  }
  function submitForm(e) {
    e.preventDefault();
    if (!form.name.trim()) { setFormError("Give the hackathon a name first."); return; }
    if (!form.deadline) { setFormError("Set the submission deadline, that is what the countdown runs on. If search could not confirm it, check the official page and set it here."); return; }
    if (form.url.trim() && !/^https?:\/\//i.test(form.url.trim())) {
      setFormError("The link should start with https:// so it opens properly."); return;
    }
    if (form.coverUrl.trim() && !/^https?:\/\//i.test(form.coverUrl.trim())) {
      setFormError("The cover image link should start with https:// so it can be shown on the banner."); return;
    }
    setFormError(""); void saveHackathon();
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 pt-safe backdrop-blur-md"
        style={{ background: "color-mix(in srgb, var(--bg) 88%, transparent)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
          <Wordmark />
          <div className="order-3 flex w-full flex-wrap items-center gap-2 sm:order-2 sm:w-auto">
            {user ? (
              <>
                <span className="hidden max-w-[220px] truncate text-sm font-semibold text-[var(--dim)] sm:inline">{user.email}</span>
                {admin && (
                  <a href="#admin" className="inline-flex items-center rounded-full px-3.5 py-2.5 text-sm font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>Admin</a>
                )}
                <button type="button" onClick={signOut}
                  className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2.5 text-sm font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                  <LogOut size={15} aria-hidden /> Sign out
                </button>
              </>
            ) : supabaseConfigured ? (
              <form onSubmit={signIn} className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
                <label className="sr-only" htmlFor="hq-email">Your email</label>
                <input id="hq-email" type="email" required placeholder="Your email"
                  value={email} onChange={(e) => setEmail(e.target.value)}
                  className="min-w-0 flex-1 rounded-full bg-[var(--surface)] px-4 py-2.5 text-sm outline-none placeholder:text-[var(--dim)] sm:w-52 sm:flex-none"
                  style={{ border: "1px solid var(--border)" }} />
                <button type="submit" disabled={authBusy}
                  className="rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                  style={{ background: "var(--ink)", color: "var(--lime)" }}>
                  {authBusy ? "Sending…" : "Sign in"}
                </button>
              </form>
            ) : (
              <span className="rounded-full px-3.5 py-2.5 text-sm font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>Local demo mode</span>
            )}

          </div>
            <button type="button" onClick={openAdd}
              className="order-2 ml-auto inline-flex shrink-0 sm:order-3 sm:ml-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2.5 text-sm font-bold sm:gap-2 sm:px-5 sm:text-base"
              style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
              <Plus size={18} aria-hidden /> Add hackathon
            </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-5">
        {slides.length > 0 ? (
          <Carousel slides={slides} now={now}
            pausedExternal={detailId != null || sheetOpen}
            onOpen={(h) => setDetailId(h.id)} />
        ) : (
          <section aria-label="Welcome" className="hq-rise relative overflow-hidden rounded-[28px] p-5 sm:p-8"
            style={{ background: "linear-gradient(130deg, var(--ink2) 0%, var(--ink) 55%, #241536 100%)" }}>
            <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full opacity-25 blur-3xl" style={{ background: "var(--lime)" }} />
            <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full opacity-20 blur-3xl" style={{ background: "#ff6a4d" }} />
            <div className="relative max-w-2xl">
              <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide" style={{ color: "var(--lime)" }}>
                <Sparkles size={16} aria-hidden /> Your hackathon control room
              </p>
              <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">
                Every hackathon, one countdown away from ready.
              </h1>
              <p className="mt-3 leading-relaxed text-white/70">
                Type just the name of a hackathon you are joining and Hackathon HQ searches for it,
                fills in the deadline, prize and track in simple words, and gives you a submission
                checklist so nothing is left to the last minute. You review everything before
                anything is saved, and your saved hackathons rotate here as a banner with their
                official covers.
              </p>
              <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-white/60">
                <ShieldCheck size={17} aria-hidden className="mt-0.5 shrink-0" style={{ color: "var(--lime)" }} />
                {user
                  ? "You are signed in, so your board is saved to your account and follows you across phones and computers. Only you can see or change your hackathons, notes and checklists."
                  : supabaseConfigured
                    ? "Sign in with your email above and your board is saved to your account, ready on any device. Browsing as a guest keeps saves on this device only, and you can export a backup file any time."
                    : "Login is not switched on yet, so your board is saved in this browser, on this device only. Export it as a file any time to back it up or move it to another device."}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" onClick={openAdd} className="inline-flex items-center gap-2 rounded-full px-5 py-3 font-bold" style={{ background: "var(--lime)", color: "#16210f" }}>
                  <Search size={18} aria-hidden /> Add your first hackathon
                </button>
                <button type="button" onClick={() => importInput.current?.click()}
                  className="inline-flex items-center gap-2 rounded-full px-5 py-3 font-bold text-white"
                  style={{ background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.25)" }}>
                  <Upload size={17} aria-hidden /> Import my board
                </button>
              </div>
            </div>
          </section>
        )}

        {all.length > 0 && (
          <section aria-label="Summary" className="mt-4 grid grid-cols-3 gap-3">
            {[
              { label: "Active", value: active.length, color: "var(--violet)", icon: <Flame size={16} aria-hidden /> },
              { label: "Due in 7 days", value: dueSoon, color: "var(--coral)", icon: <Timer size={16} aria-hidden /> },
              { label: "Submitted", value: all.filter((h) => h.status === "submitted" || h.status === "won").length, color: "var(--accent)", icon: <CheckCircle2 size={16} aria-hidden /> },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl bg-[var(--surface)] px-4 py-3" style={{ border: "1px solid var(--border)" }}>
                <p className="flex items-center gap-2 font-mono text-2xl font-extrabold" style={{ color: s.color }}>{s.icon}{s.value}</p>
                <p className="text-xs font-semibold text-[var(--dim)]">{s.label}</p>
              </div>
            ))}
          </section>
        )}

        {notice && <p role="status" className="mt-4 rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm font-semibold">{notice}</p>}
        {storageNote && <p role="alert" className="mt-4 rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: "var(--surface2)", color: "var(--amber)" }}>{storageNote}</p>}

        {all.length > 0 && (
          <>
            <div className="mt-6 flex items-center gap-2 rounded-full bg-[var(--surface)] px-4" style={{ border: "1px solid var(--border)" }}>
              <Search size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
              <input aria-label="Search your tracked hackathons" placeholder="Search your board by name, organizer, track, project…"
                value={search} onChange={(e) => setSearch(e.target.value)}
                className="w-full bg-transparent py-3 outline-none placeholder:text-[var(--dim)]" />
              {search && (
                <button type="button" aria-label="Clear board search" onClick={() => setSearch("")} className="shrink-0 p-1"><X size={17} aria-hidden /></button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
              {FILTERS.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
                  className="rounded-full px-4 py-2 text-sm font-bold"
                  style={filter === f
                    ? { background: "var(--ink)", color: "var(--lime)", border: "1px solid var(--ink)" }
                    : { background: "var(--surface)", color: "var(--dim)", border: "1px solid var(--border)" }}>
                  {f === "all" ? "All" : STATUS_LABEL[f]}
                </button>
              ))}
            </div>
          </>
        )}

        <section aria-label="Tracked hackathons" className="mt-5">
          {all.length > 0 && (
            <h2 className="text-lg font-extrabold tracking-tight">Your hackathons</h2>
          )}
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {all.length > 0 ? "Tap any hackathon to open its full details, tap again to close it." : ""}
          </p>
          <div className="mt-3 grid items-start gap-4 lg:grid-cols-2">
          {visible.map((h, idx) => {
            const cd = countdown(h.deadline, now);
            const pct = readiness(h);
            const isOpen = expanded === h.id;
            const cover = h.coverImageUrl || h.coverUrl;
            return (
              <article key={h.id} className="hq-card hq-rise overflow-hidden rounded-3xl bg-[var(--surface)]"
                style={{ border: "1px solid var(--border)", animationDelay: `${Math.min(idx, 6) * 60}ms` }}>
                <button type="button" onClick={() => setExpanded(isOpen ? null : h.id)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Close" : "Open"} full details for ${h.name}`}
                  className="block w-full text-left">
                  <span className="relative block h-28 sm:h-32" style={{ background: SLIDE_GRADIENTS[idx % SLIDE_GRADIENTS.length] }}>
                    {cover && (
                      <img src={cover} alt={`Official cover of ${h.name}`}
                        className="absolute inset-0 h-full w-full object-cover" loading="lazy"
                        style={{ filter: "blur(1.5px)", transform: "scale(1.05)" }}
                        onError={(e) => { e.currentTarget.style.display = "none"; }} />
                    )}
                    <span aria-hidden className="absolute inset-0"
                      style={{ background: "linear-gradient(180deg, rgba(7,12,22,0.18) 0%, rgba(7,12,22,0.82) 100%)" }} />
                    <span className="absolute left-4 top-3 rounded-full px-2.5 py-1 text-xs font-extrabold text-white"
                      style={{ background: "rgba(7,12,22,0.6)" }}>{STATUS_LABEL[h.status]}</span>
                    <span className="absolute right-4 top-3 rounded-full px-3 py-1 font-mono text-xs font-bold"
                      style={{ color: cd.tone === "ok" ? "#16210f" : "#fff", background: cd.tone === "ok" ? "var(--lime)" : cd.tone === "amber" ? "var(--amber)" : "var(--red)" }}>
                      {cd.text}
                    </span>
                    <span className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate text-lg font-extrabold leading-snug tracking-tight text-white">{h.name}</span>
                        <span className="block truncate text-sm font-semibold text-white/80">
                          {[h.organizer, h.track].filter(Boolean).join(" · ") || "No organizer noted yet"}
                        </span>
                      </span>
                      <ChevronDown size={22} aria-hidden className="shrink-0 text-white"
                        style={{ transform: isOpen ? "rotate(180deg)" : undefined, transition: "transform 0.2s ease" }} />
                    </span>
                  </span>
                  <span className="block p-4 pb-3">
                    <span className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--dim)]">
                      <span className="inline-flex items-center gap-1"><CalendarClock size={15} aria-hidden /> {fmtDeadline(h.deadline)}</span>
                      {h.prize && <span className="inline-flex items-center gap-1"><Trophy size={15} aria-hidden /> {h.prize}</span>}
                    </span>
                    <span className="mt-3 block">
                      <span className="flex items-center justify-between text-sm">
                        <span className="inline-flex items-center gap-1.5 font-bold"><CheckCircle2 size={16} aria-hidden /> Submission readiness</span>
                        <span className="font-mono font-bold">{pct}%</span>
                      </span>
                      <span className="mt-2 block h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Readiness for ${h.name}`}>
                        <span className="block h-full rounded-full" style={{
                          width: `${pct}%`,
                          background: pct === 100 ? "var(--accent-bright)" : "linear-gradient(90deg, var(--coral), var(--amber))",
                          transition: "width 0.5s ease",
                        }} />
                      </span>
                      <span className="mt-1.5 block text-xs text-[var(--dim)]">
                        {h.checklist.filter((i) => i.done).length} of {h.checklist.length} steps done
                        {isOpen ? "" : " · tap for full details, notes and checklist"}
                      </span>
                    </span>
                  </span>
                </button>

                {isOpen && (
                  <div className="hq-rise border-t px-4 pb-5 pt-4" style={{ borderColor: "var(--border)" }}>
                    {h.projectName && (
                      <p className="text-sm text-[var(--dim)]">Your project: <strong className="text-[var(--text)]">{h.projectName}</strong></p>
                    )}
                    {(h.notes || h.summary) ? (
                      <div className="mt-2">
                        <h3 className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">About it and your notes</h3>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{h.notes || h.summary}</p>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-[var(--dim)]">No notes yet. Tap Edit below to add what this hackathon is about, the rules to remember, or your idea for it.</p>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <label className="sr-only" htmlFor={`status-${h.id}`}>Status for {h.name}</label>
                      <select id={`status-${h.id}`} value={h.status}
                        onChange={(e) => updateHackathon(h.id, { status: e.target.value })}
                        className="rounded-full px-3 py-2 text-sm font-bold outline-none"
                        style={{ background: "var(--surface2)", color: STATUS_COLOR[h.status] }}>
                        {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                      </select>
                      {h.url && (
                        <a href={h.url} target="_blank" rel="noreferrer" aria-label={`Open ${h.name} page`}
                          className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                          Official page <ExternalLink size={14} aria-hidden />
                        </a>
                      )}
                      <button type="button" onClick={() => openEdit(h)} aria-label={`Edit ${h.name} or add information`}
                        className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-bold" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                        <Pencil size={14} aria-hidden /> Edit or add info
                      </button>
                      {confirmDelete === h.id ? (
                        <span className="inline-flex items-center gap-2 text-sm">
                          <span className="font-bold" style={{ color: "var(--red)" }}>Remove it?</span>
                          <button type="button" onClick={() => removeHackathon(h.id)}
                            className="rounded-full px-3 py-2 font-bold text-white" style={{ background: "var(--red)" }}>Yes, remove</button>
                          <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full px-3 py-2 font-semibold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>Keep</button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelete(h.id)} aria-label={`Remove ${h.name}`}
                          className="inline-flex items-center rounded-full px-3 py-2 text-sm text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                          <Trash2 size={15} aria-hidden />
                        </button>
                      )}
                    </div>

                    <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Submission checklist</h3>
                    <div className="mt-2">
                      <ChecklistBlock h={h}
                        newLabel={newItem[h.id] ?? ""}
                        onNewLabel={(v) => setNewItem((s) => ({ ...s, [h.id]: v }))}
                        onToggle={(id, done) => toggleItem(h.id, id, done)}
                        onAdd={(label) => addItem(h.id, label)}
                        onRemoveItem={(id) => removeItem(h.id, id)} />
                    </div>
                    <button type="button" onClick={() => setExpanded(null)}
                      aria-label={`Close full details for ${h.name}`}
                      className="mt-4 w-full rounded-full py-2.5 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                      Close details
                    </button>
                  </div>
                )}
              </article>
            );
          })}
          {all.length > 0 && visible.length === 0 && (
            <p className="rounded-3xl bg-[var(--surface)] p-6 text-center text-[var(--dim)] lg:col-span-2" style={{ border: "1px solid var(--border)" }}>
              Nothing matches that filter or search yet.
            </p>
          )}
          </div>
        </section>

        {all.length === 0 && (
          <section aria-label="How it works" className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { n: "1", t: "Type the name", d: "Just the hackathon name, or paste its official link if you have it.", c: "var(--violet)" },
              { n: "2", t: "Pick the right edition", d: "Hackathon HQ searches Devpost, Devfolio and the public web, then you choose the match that is really yours.", c: "var(--coral)" },
              { n: "3", t: "Review and save", d: "The deadline, prize and a simple summary are filled in for you. Edit anything, then save.", c: "var(--accent)" },
            ].map((s) => (
              <div key={s.n} className="rounded-3xl bg-[var(--surface)] p-5" style={{ border: "1px solid var(--border)" }}>
                <p className="grid h-9 w-9 place-items-center rounded-full font-mono font-extrabold text-white" style={{ background: s.c }}>{s.n}</p>
                <h2 className="mt-3 font-extrabold">{s.t}</h2>
                <p className="mt-1 text-sm text-[var(--dim)]">{s.d}</p>
              </div>
            ))}
          </section>
        )}

        <section aria-label="Your board and your account" className="mt-8 rounded-3xl bg-[var(--surface)] p-5 sm:p-6" style={{ border: "1px solid var(--border)" }}>
          <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
            <ShieldCheck size={20} aria-hidden style={{ color: "var(--accent)" }} />
            {user ? "Your board follows you" : "Your board lives on this device"}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--dim)]">
            {user
              ? `You are signed in as ${user.email}, so your hackathons, notes, statuses and checklists are saved to your account and follow you across phones and computers. Only you can see or change your board. Export it as a JSON file any time to keep a backup, and import a board file here to restore it exactly, statuses, covers and checklist progress included.`
              : supabaseConfigured
                ? "You are browsing as a guest, so your hackathons, notes, statuses and checklists are saved in this browser, on this device only. Sign in with your email at the top and your board is saved to your account instead, ready on any device. Export your board as a JSON file to back it up, and import that file here, including a board exported from the original Hackathon HQ, to pick up exactly where you left off."
                : "Login is not switched on yet, so your hackathons, notes, statuses and checklists are saved in this browser, on this device only. Export your board as a JSON file to back it up or move it to another device, and import that file there to pick up exactly where you left off."}
          </p>
          {pendingImport ? (
            <div className="mt-4 rounded-2xl bg-[var(--surface2)] px-4 py-3" role="alertdialog" aria-label="Confirm board import">
              <p className="text-sm font-semibold leading-relaxed">
                Importing will replace the {all.length} hackathon{all.length === 1 ? "" : "s"} on
                {user ? " your account" : " this device"} with the {pendingImport.length} hackathon{pendingImport.length === 1 ? "" : "s"} in
                that file, preserving their statuses, covers and checklist progress. Export your current board first if you want to keep it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={confirmImport} disabled={importing}
                  className="rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                  {importing ? "Importing…" : "Yes, import and replace"}
                </button>
                <button type="button" onClick={() => setPendingImport(null)} disabled={importing}
                  className="rounded-full px-4 py-2.5 text-sm font-bold text-[var(--dim)] disabled:opacity-60" style={{ border: "1px solid var(--border)" }}>
                  Keep my current board
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={exportBoard}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold"
                style={{ background: "var(--ink)", color: "var(--lime)" }}>
                <Download size={16} aria-hidden /> Export my board (JSON)
              </button>
              <button type="button" onClick={() => importInput.current?.click()}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-[var(--dim)]"
                style={{ border: "1px solid var(--border)" }}>
                <Upload size={16} aria-hidden /> Import a board file
              </button>
            </div>
          )}
          <input ref={importInput} type="file" accept="application/json,.json" className="hidden"
            aria-label="Choose a Hackathon HQ board file to import" onChange={onImportFile} />
        </section>

        {admin && (
          <section id="admin" aria-label="Admin" className="mt-8 rounded-3xl bg-[var(--surface)] p-5 sm:p-6" style={{ border: "1px solid var(--border)" }}>
            <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
              <ShieldCheck size={20} aria-hidden style={{ color: "var(--violet)" }} /> Admin
            </h2>
            <p className="mt-2 text-sm text-[var(--dim)]">Signed in as {admin.email}. This view is only for the site owner.</p>
            {admin.error && <p className="mt-3 rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm font-semibold" style={{ color: "var(--amber)" }}>{admin.error}</p>}
            {admin.stats && (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3">
                    <p className="font-mono text-2xl font-extrabold" style={{ color: "var(--violet)" }}>{admin.stats.users}</p>
                    <p className="text-xs font-semibold text-[var(--dim)]">Registered users</p>
                  </div>
                  <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3">
                    <p className="font-mono text-2xl font-extrabold" style={{ color: "var(--coral)" }}>{admin.stats.hackathons}</p>
                    <p className="text-xs font-semibold text-[var(--dim)]">Saved hackathons, all users</p>
                  </div>
                  {Object.entries(admin.stats.byStatus || {}).map(([k, v]) => (
                    <div key={k} className="rounded-2xl bg-[var(--surface2)] px-4 py-3">
                      <p className="font-mono text-2xl font-extrabold" style={{ color: STATUS_COLOR[k] || "var(--accent)" }}>{v}</p>
                      <p className="text-xs font-semibold text-[var(--dim)]">{STATUS_LABEL[k] || k}</p>
                    </div>
                  ))}
                </div>
                <h3 className="mt-6 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Users</h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs uppercase tracking-wide text-[var(--dim)]">
                      <th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Joined</th><th className="py-2">Last sign in</th>
                    </tr></thead>
                    <tbody>{(admin.users || []).map((u) => (
                      <tr key={u.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                        <td className="py-2 pr-3 font-semibold">{u.email}</td>
                        <td className="py-2 pr-3 text-[var(--dim)]">{u.created_at?.slice(0, 10)}</td>
                        <td className="py-2 text-[var(--dim)]">{u.last_sign_in_at?.slice(0, 10) || "Never"}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <h3 className="mt-6 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">All saved hackathons</h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs uppercase tracking-wide text-[var(--dim)]">
                      <th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Deadline</th><th className="py-2 pr-3">Owner</th><th className="py-2"></th>
                    </tr></thead>
                    <tbody>{(admin.hackathons || []).map((h) => (
                      <tr key={h.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                        <td className="py-2 pr-3 font-semibold">{h.name}</td>
                        <td className="py-2 pr-3" style={{ color: STATUS_COLOR[h.status] || "var(--dim)" }}>{STATUS_LABEL[h.status] || h.status}</td>
                        <td className="py-2 pr-3 text-[var(--dim)]">{h.deadline ? String(h.deadline).slice(0, 10) : ""}</td>
                        <td className="py-2 pr-3 text-[var(--dim)]">{(admin.users || []).find((u) => u.id === h.user_id)?.email || String(h.user_id).slice(0, 8)}</td>
                        <td className="py-2">
                          <button type="button" aria-label={`Delete ${h.name} for this user`}
                            className="rounded-full px-3 py-1.5 text-sm font-bold" style={{ color: "var(--red)", border: "1px solid var(--border)" }}
                            onClick={async () => {
                              if (!confirm(`Delete ${h.name} for this user?`)) return;
                              const { data } = await supabase.auth.getSession();
                              await fetch(`/api/admin?id=${h.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${data.session.access_token}` } });
                              setAdmin((a) => ({ ...a, hackathons: a.hackathons.filter((x) => x.id !== h.id) }));
                            }}>Delete</button>
                        </td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {detail && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" role="dialog" aria-modal="true"
          aria-label={`Full details for ${detail.name}`}>
          <div className="hq-sheet max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-[28px] bg-[var(--surface)] pb-safe sm:rounded-[28px]">
            <div className="relative h-44 sm:h-56" style={{ background: SLIDE_GRADIENTS[0] }}>
              {(detail.coverImageUrl || detail.coverUrl) && (
                <img src={detail.coverImageUrl || detail.coverUrl} alt={`Official cover of ${detail.name}`}
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{ filter: "blur(2px)", transform: "scale(1.06)" }}
                  onError={(e) => { e.currentTarget.style.display = "none"; }} />
              )}
              <div aria-hidden className="absolute inset-0"
                style={{ background: "linear-gradient(180deg, rgba(7,12,22,0.25) 0%, rgba(7,12,22,0.88) 100%)" }} />
              <button type="button" onClick={() => setDetailId(null)}
                aria-label="Back to the banner and list"
                className="absolute left-4 top-4 inline-flex items-center gap-1 rounded-full px-4 py-2 font-bold text-white"
                style={{ background: "rgba(7,12,22,0.65)", border: "1px solid rgba(255,255,255,0.35)" }}>
                <ArrowLeft size={16} aria-hidden /> Back
              </button>
              <button type="button" onClick={() => setDetailId(null)} aria-label="Close full details"
                className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full text-white"
                style={{ background: "rgba(7,12,22,0.65)", border: "1px solid rgba(255,255,255,0.35)" }}>
                <X size={18} aria-hidden />
              </button>
              <div className="absolute inset-x-5 bottom-4">
                <p className="flex flex-wrap items-center gap-2 text-xs font-extrabold uppercase tracking-wide" style={{ color: "var(--lime)" }}>
                  {STATUS_LABEL[detail.status]}
                  <span className="rounded-full px-2.5 py-0.5 font-mono normal-case tracking-normal text-white"
                    style={{ background: "rgba(255,255,255,0.16)" }}>{countdown(detail.deadline, now).text}</span>
                </p>
                <h2 className="mt-1 text-2xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl">{detail.name}</h2>
                {(detail.organizer || detail.track) && (
                  <p className="mt-0.5 text-sm font-semibold text-white/80">
                    {[detail.organizer, detail.track].filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            </div>

            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--dim)]">
                <span className="inline-flex items-center gap-1"><CalendarClock size={15} aria-hidden /> Deadline: <strong className="text-[var(--text)]">{fmtDeadline(detail.deadline)}</strong></span>
                {detail.prize && <span className="inline-flex items-center gap-1"><Trophy size={15} aria-hidden /> {detail.prize}</span>}
                {detail.projectName && <span>Your project: <strong className="text-[var(--text)]">{detail.projectName}</strong></span>}
              </div>

              <div className="mt-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-1.5 font-bold"><CheckCircle2 size={16} aria-hidden /> Submission readiness</span>
                  <span className="font-mono font-bold">{readiness(detail)}%</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar"
                  aria-valuenow={readiness(detail)} aria-valuemin={0} aria-valuemax={100}
                  aria-label={`Readiness for ${detail.name}`}>
                  <div className="h-full rounded-full" style={{
                    width: `${readiness(detail)}%`,
                    background: readiness(detail) === 100 ? "var(--accent-bright)" : "linear-gradient(90deg, var(--coral), var(--amber))",
                    transition: "width 0.5s ease",
                  }} />
                </div>
                <p className="mt-1.5 text-xs text-[var(--dim)]">
                  {detail.checklist.filter((i) => i.done).length} of {detail.checklist.length} steps done
                </p>
              </div>

              {(detail.notes || detail.summary) ? (
                <div className="mt-5">
                  <h3 className="text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">About it and your notes</h3>
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed">{detail.notes || detail.summary}</p>
                </div>
              ) : (
                <p className="mt-5 text-sm text-[var(--dim)]">No notes yet. Tap Edit or add info below to write what this hackathon is about, the rules to remember, or your idea for it.</p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="detail-status">Status for {detail.name}</label>
                <select id="detail-status" value={detail.status}
                  onChange={(e) => updateHackathon(detail.id, { status: e.target.value })}
                  className="rounded-full px-3 py-2 text-sm font-bold outline-none"
                  style={{ background: "var(--surface2)", color: STATUS_COLOR[detail.status] }}>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
                {detail.url && (
                  <a href={detail.url} target="_blank" rel="noreferrer" aria-label={`Open ${detail.name} official page`}
                    className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    Official page <ExternalLink size={14} aria-hidden />
                  </a>
                )}
                <button type="button" onClick={() => openEdit(detail)} aria-label={`Edit ${detail.name} or add information`}
                  className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-sm font-bold" style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                  <Pencil size={14} aria-hidden /> Edit or add info
                </button>
                {confirmDelete === detail.id ? (
                  <span className="inline-flex items-center gap-2 text-sm">
                    <span className="font-bold" style={{ color: "var(--red)" }}>Remove it?</span>
                    <button type="button" onClick={() => removeHackathon(detail.id)}
                      className="rounded-full px-3 py-2 font-bold text-white" style={{ background: "var(--red)" }}>Yes, remove</button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full px-3 py-2 font-semibold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>Keep</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(detail.id)} aria-label={`Remove ${detail.name}`}
                    className="inline-flex items-center rounded-full px-3 py-2 text-sm text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    <Trash2 size={15} aria-hidden />
                  </button>
                )}
              </div>

              <h3 className="mt-6 text-sm font-extrabold uppercase tracking-wide text-[var(--dim)]">Submission checklist</h3>
              <div className="mt-2">
                <ChecklistBlock h={detail}
                  newLabel={newItem[detail.id] ?? ""}
                  onNewLabel={(v) => setNewItem((s) => ({ ...s, [detail.id]: v }))}
                  onToggle={(id, done) => toggleItem(detail.id, id, done)}
                  onAdd={(label) => addItem(detail.id, label)}
                  onRemoveItem={(id) => removeItem(detail.id, id)} />
              </div>

              <button type="button" onClick={() => setDetailId(null)}
                className="mt-6 inline-flex w-full items-center justify-center gap-1 rounded-full py-3 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                <ArrowLeft size={16} aria-hidden /> Back to banner and list
              </button>
            </div>
          </div>
        </div>
      )}

      {sheetOpen && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" role="dialog" aria-modal="true"
          aria-label={editing ? "Edit hackathon" : "Add hackathon"}>
          <div className="hq-sheet max-h-[94vh] w-full max-w-xl overflow-y-auto rounded-t-[28px] bg-[var(--surface)] p-5 pb-safe sm:rounded-[28px] sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-extrabold tracking-tight">
                {editing ? "Edit hackathon" : step === "search" ? "Add a hackathon" : step === "results" ? "Which one is it?" : "Review and save"}
              </h2>
              <button type="button" aria-label="Close" onClick={() => setSheetOpen(false)} className="p-2 text-[var(--dim)]"><X size={20} aria-hidden /></button>
            </div>

            {!editing && (
              <ol className="mt-4 flex items-center gap-2 text-xs font-bold" aria-label="Add hackathon steps">
                {[["search", "1 · Search"], ["results", "2 · Pick"], ["form", "3 · Review"]].map(([key, label], i) => {
                  const order = ["search", "results", "form"];
                  const activeStep = order.indexOf(step) >= i;
                  return (
                    <li key={key} className="flex items-center gap-2">
                      <span className="rounded-full px-3 py-1.5"
                        style={activeStep
                          ? { background: "var(--ink)", color: "var(--lime)" }
                          : { background: "var(--surface2)", color: "var(--dim)" }}>
                        {label}
                      </span>
                      {i < 2 && <span aria-hidden className="h-px w-3 bg-[var(--border)]" />}
                    </li>
                  );
                })}
              </ol>
            )}

            {step === "search" && !editing && (
              <form onSubmit={submitSearch} className="mt-5">
                <p className="text-sm leading-relaxed text-[var(--dim)]">
                  Type only the name, like <strong className="text-[var(--text)]">Clay Hackathon IV</strong>, or paste the
                  official link. Hackathon HQ will search Devpost, Devfolio and the public web, read the official site, and if that site is thin on details it automatically checks the organiser's official X handle and announcement pages, then fills in the
                  details in simple words for you to review. Nothing is saved until you say so.
                </p>
                <label htmlFor="hq-search" className="mt-4 block text-sm font-bold">Hackathon name or official link</label>
                <div className="mt-1.5 flex items-center gap-2 rounded-2xl bg-[var(--surface2)] px-4" style={{ border: "1px solid var(--border)" }}>
                  {/^https?:\/\//i.test(query)
                    ? <Link2 size={18} aria-hidden className="shrink-0" style={{ color: "var(--violet)" }} />
                    : <Search size={18} aria-hidden className="shrink-0 text-[var(--dim)]" />}
                  <input id="hq-search" autoFocus
                    placeholder="e.g. Twilio Voice AI Hackathon"
                    value={query} onChange={(e) => setQuery(e.target.value)}
                    className="w-full bg-transparent py-3.5 outline-none placeholder:text-[var(--dim)]" />
                </div>
                {queryError && <p role="alert" className="mt-3 rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: "var(--surface2)", color: "var(--red)" }}>{queryError}</p>}
                <button type="submit" disabled={searching}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full py-3.5 font-bold disabled:opacity-60"
                  style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                  {searching
                    ? <><Loader2 size={18} className="hq-spinner" aria-hidden /> Searching Devpost and the web…</>
                    : <><Search size={18} aria-hidden /> Search</>}
                </button>
                <button type="button" onClick={openManual} className="mt-3 w-full rounded-full py-3 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                  Fill it in myself instead
                </button>
              </form>
            )}

            {step === "results" && !editing && (
              <div className="mt-5">
                {sourceNotes.length > 0 && (
                  <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3 text-sm leading-relaxed text-[var(--dim)]">
                    {sourceNotes.map((n) => <p key={n}>{n}</p>)}
                  </div>
                )}
                {queryError && <p role="alert" className="mt-3 rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: "var(--surface2)", color: "var(--red)" }}>{queryError}</p>}
                {candidates.length === 0 ? (
                  <div className="mt-4 text-center">
                    <p className="font-bold">No match found for “{query.trim()}”.</p>
                    <p className="mt-1 text-sm text-[var(--dim)]">
                      Check the spelling, try a shorter name, paste the official link, or fill the form in yourself.
                      Nothing has been saved.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {candidates.map((c) => (
                      <li key={c.id} className="rounded-2xl p-4" style={{ border: "1px solid var(--border)" }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full px-2.5 py-1 text-xs font-extrabold"
                            style={c.source === "Devpost"
                              ? { background: "var(--ink)", color: "var(--lime)" }
                              : { background: "var(--surface2)", color: "var(--violet)" }}>
                            {c.source === "Link" ? "Your link" : c.source}
                          </span>
                          {c.datesLabel && <span className="text-xs font-semibold text-[var(--dim)]">{c.datesLabel}</span>}
                        </div>
                        <h3 className="mt-2 font-extrabold leading-snug">{c.title}</h3>
                        <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-[var(--dim)]">
                          {c.organizer && <span>{c.organizer}</span>}
                          {c.prize && <span className="inline-flex items-center gap-1"><Trophy size={14} aria-hidden /> {c.prize}</span>}
                          {c.themes && <span>{c.themes}</span>}
                        </p>
                        {c.snippet && <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{c.snippet}</p>}
                        {c.coverUrl && <p className="mt-1.5 text-sm font-semibold" style={{ color: "var(--accent)" }}>Official cover found, it will be used on the banner.</p>}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button type="button" disabled={lookingUp !== null}
                            onClick={() => pickCandidate(c)}
                            className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold disabled:opacity-60"
                            style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                            {lookingUp === c.id
                              ? <><Loader2 size={16} className="hq-spinner" aria-hidden /> Reading it up…</>
                              : <><Sparkles size={16} aria-hidden /> Use this one</>}
                          </button>
                          {c.url && (
                            <a href={c.url} target="_blank" rel="noreferrer" aria-label={`Open ${c.title} page to check it`}
                              className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                              Check page <ExternalLink size={14} aria-hidden />
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {lookingUp !== null && (
                  <p role="status" className="mt-4 text-center text-sm font-semibold text-[var(--dim)]">
                    Reading the official site first, and if it is thin on details, checking the organiser's official X posts and announcement pages too. This can take a little while…
                  </p>
                )}
                <div className="mt-5 flex flex-wrap gap-2">
                  <button type="button" onClick={() => setStep("search")} className="inline-flex items-center gap-1 rounded-full px-4 py-2.5 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    <ArrowLeft size={16} aria-hidden /> Search again
                  </button>
                  <button type="button" onClick={openManual} className="rounded-full px-4 py-2.5 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    None of these, fill it in myself
                  </button>
                </div>
              </div>
            )}

            {step === "form" && (
              <form onSubmit={submitForm} className="mt-5">
                {lookup && !editing && (
                  <div className="rounded-2xl px-4 py-3 text-sm leading-relaxed"
                    style={{ background: "color-mix(in srgb, var(--violet) 12%, var(--surface))", border: "1px solid var(--border)" }}>
                    <p className="flex items-center gap-2 font-extrabold"><Sparkles size={16} aria-hidden style={{ color: "var(--violet)" }} /> Filled in for you, check it over</p>
                    <p className="mt-1 text-[var(--dim)]">Source: {lookup.sourceLabel}. Every field below is yours to edit, and nothing is saved until you tap save.</p>
                    {lookup.sourcesUsed.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-xs text-[var(--dim)]">
                        {lookup.sourcesUsed.slice(0, 5).map((src) => <li key={src} className="break-all">{src}</li>)}
                      </ul>
                    )}
                    {lookup.deadlineNote && <p className="mt-1 text-[var(--dim)]">{lookup.deadlineNote}</p>}
                    {(lookup.uncertainFields.length > 0 || lookup.missingFields.length > 0) && (
                      <ul className="mt-2 space-y-1">
                        {[...lookup.uncertainFields, ...lookup.missingFields].map((w) => (
                          <li key={w} className="flex items-start gap-2 font-semibold" style={{ color: "var(--amber)" }}>
                            <AlertTriangle size={15} aria-hidden className="mt-0.5 shrink-0" /> {w}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div className="mt-4 space-y-4">
                  {[
                    ["name", "Hackathon name *", "e.g. Clay Hackathon IV", "text"],
                    ["organizer", "Organizer", "Who is running it?", "text"],
                    ["deadline", "Submission deadline *", "", "datetime-local"],
                    ["prize", "Prize pool", "e.g. $10,000 in prizes", "text"],
                    ["track", "Theme or track", "e.g. AI tools, DeFi, gaming", "text"],
                    ["projectName", "Your project name", "What are you building for it?", "text"],
                    ["url", "Hackathon page link", "https://…", "url"],
                    ["coverUrl", "Cover image link for the banner", "https://… (official cover, optional)", "url"],
                  ].map(([key, label, placeholder, type]) => (
                    <div key={key}>
                      <label htmlFor={`f-${key}`} className="text-sm font-bold">{label}</label>
                      <input id={`f-${key}`} type={type} placeholder={placeholder} value={form[key]}
                        onChange={(e) => setForm((s) => ({ ...s, [key]: e.target.value }))}
                        className="mt-1.5 w-full rounded-xl bg-[var(--surface2)] px-4 py-3 outline-none placeholder:text-[var(--dim)]" />
                      {key === "coverUrl" && (
                        <p className="mt-1 text-sm text-[var(--dim)]">
                          {form.coverUrl
                            ? "This official cover will be shown as the banner background. Clear it to use the branded background instead."
                            : "Leave this empty and the banner uses the branded background. Paste the official cover image link if you have it."}
                        </p>
                      )}
                      {key === "deadline" && lookup && !form.deadline && (
                        <p className="mt-1 text-sm font-semibold" style={{ color: "var(--amber)" }}>
                          Search could not confirm the exact deadline, so this is left for you to set from the official page.
                        </p>
                      )}
                    </div>
                  ))}
                  <div>
                    <label htmlFor="f-status" className="text-sm font-bold">Status</label>
                    <select id="f-status" value={form.status}
                      onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))}
                      className="mt-1.5 w-full rounded-xl bg-[var(--surface2)] px-4 py-3 outline-none">
                      {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="f-notes" className="text-sm font-bold">{lookup ? "Simple summary and your notes" : "Notes"}</label>
                    <textarea id="f-notes" rows={4}
                      placeholder="What it is about, rules to remember, judging criteria, team plans…"
                      value={form.notes} onChange={(e) => setForm((s) => ({ ...s, notes: e.target.value }))}
                      className="mt-1.5 w-full rounded-xl bg-[var(--surface2)] px-4 py-3 outline-none placeholder:text-[var(--dim)]" />
                  </div>
                </div>
                {formError && <p role="alert" className="mt-4 rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: "var(--surface2)", color: "var(--red)" }}>{formError}</p>}
                <button type="submit" disabled={saving}
                  className="mt-5 w-full rounded-full py-3.5 font-bold disabled:opacity-60"
                  style={{ background: "var(--accent)", color: "var(--on-accent)" }}>
                  {saving ? "Saving to your board…" : editing ? "Save changes" : "Save it, with my checklist"}
                </button>
                {!editing && (
                  <button type="button" onClick={() => setStep(candidates.length ? "results" : "search")}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-full py-3 font-bold text-[var(--dim)]" style={{ border: "1px solid var(--border)" }}>
                    <ArrowLeft size={16} aria-hidden /> Back to search
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
