"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, supabaseConfigured } from "../lib/supabase";

const STATUSES = [
  ["watching", "Watching"],
  ["building", "Building"],
  ["submitted", "Submitted"],
  ["done", "Done"],
];
const DEFAULT_CHECKLIST = [
  "Read the rules and tracks",
  "Register on the official page",
  "Build the core project",
  "Record the demo video",
  "Write the project description",
  "Push the code and README",
  "Submit before the deadline",
].map((label) => ({ label, done: false }));

const blank = () => ({
  name: "", organizer: "", link: "", cover: "", summary: "", prize: "",
  tracks: "", deadline: "", status: "watching", notes: "",
  checklist: DEFAULT_CHECKLIST.map((c) => ({ ...c })),
});
const LS_KEY = "hackathon-hq-items-v1";

function daysLeft(deadline) {
  if (!deadline) return null;
  const ms = new Date(deadline + "T23:59:59") - new Date();
  return Math.ceil(ms / 86400000);
}
function fmtDate(d) {
  if (!d) return "No deadline set";
  return new Date(d + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function readiness(item) {
  const list = item.checklist || [];
  if (!list.length) return 0;
  return Math.round((list.filter((c) => c.done).length / list.length) * 100);
}

export default function Home() {
  const [items, setItems] = useState([]);
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState("");
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(null);
  const [form, setForm] = useState(null); // null = modal closed
  const [saving, setSaving] = useState(false);
  const [admin, setAdmin] = useState(null);

  const loadLocal = useCallback(() => {
    try { setItems(JSON.parse(localStorage.getItem(LS_KEY) || "[]")); } catch { setItems([]); }
  }, []);
  const saveLocal = useCallback((next) => {
    setItems(next);
    localStorage.setItem(LS_KEY, JSON.stringify(next));
  }, []);
  const loadRemote = useCallback(async () => {
    const { data, error } = await supabase.from("hackathons").select("*").order("deadline", { ascending: true, nullsFirst: false });
    if (error) {
      setNotice("You are signed in, but your saved board could not be loaded from the database yet. Please refresh, and check the Supabase table setup if this continues.");
      return;
    }
    setItems(data || []);
  }, []);

  useEffect(() => {
    if (!supabaseConfigured) { loadLocal(); return; }
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user || null);
      if (data.session?.user) loadRemote(); else loadLocal();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user || null);
      if (session?.user) loadRemote(); else loadLocal();
    });
    return () => sub.subscription.unsubscribe();
  }, [loadLocal, loadRemote]);

  // Admin check happens on the server against the owner allowlist.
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
  }, [user, items.length]);

  async function signIn(e) {
    e.preventDefault();
    if (!supabaseConfigured) return;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
    });
    setNotice(error ? error.message : "Check your email for a sign in link. It brings you straight back here.");
  }
  async function signOut() { await supabase.auth.signOut(); setNotice(""); }

  async function persist(item) {
    if (user && supabaseConfigured) {
      const row = {
        name: item.name || "",
        organizer: item.organizer || "",
        link: item.link || "",
        cover: item.cover || "",
        summary: item.summary || "",
        prize: item.prize || "",
        tracks: item.tracks || "",
        deadline: item.deadline || null,
        status: item.status || "watching",
        checklist: Array.isArray(item.checklist) ? item.checklist : [],
        notes: item.notes || "",
        user_id: user.id,
      };
      if (item.id && !String(item.id).startsWith("local-")) {
        const { data, error } = await supabase.from("hackathons").update(row).eq("id", item.id).select().single();
        if (error) throw error;
        setItems((prev) => prev.map((p) => (p.id === item.id ? data : p)));
        return data;
      }
      const { data, error } = await supabase.from("hackathons").insert(row).select().single();
      if (error) throw error;
      setItems((prev) => [...prev, data]);
      return data;
    }
    const withId = { ...item, id: item.id || `local-${Date.now()}` };
    const exists = items.some((p) => p.id === withId.id);
    saveLocal(exists ? items.map((p) => (p.id === withId.id ? withId : p)) : [...items, withId]);
    return withId;
  }

  async function remove(item) {
    if (!confirm(`Remove ${item.name} from your board?`)) return;
    if (user && supabaseConfigured && !String(item.id).startsWith("local-")) {
      const { error } = await supabase.from("hackathons").delete().eq("id", item.id);
      if (error) { alert(error.message || "Could not remove it. Please try again."); return; }
      setItems((prev) => prev.filter((p) => p.id !== item.id));
    } else saveLocal(items.filter((p) => p.id !== item.id));
  }

  async function search(e) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true); setSearchMsg(""); setResults([]);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`);
      const body = await res.json();
      if (!body.results?.length) setSearchMsg("Nothing came back for that search. Try the full official name, or paste the hackathon link instead. You can also add it yourself below.");
      setResults(body.results || []);
    } catch {
      setSearchMsg("Search could not reach the public sources just now. Try again, or paste the official link.");
    } finally { setSearching(false); }
  }

  async function pick(result) {
    setSearching(true);
    let merged = { ...blank(), ...result };
    if (result.link) {
      try {
        const res = await fetch(`/api/lookup?url=${encodeURIComponent(result.link)}`);
        const body = await res.json();
        if (body.result) {
          for (const k of ["name", "organizer", "summary", "cover", "prize", "deadline", "tracks"]) {
            if (!merged[k] && body.result[k]) merged[k] = body.result[k];
          }
          if (body.result.xHandle) merged.notes = `Official X: ${body.result.xHandle}`;
        }
      } catch {}
    }
    delete merged.source; delete merged.dates; delete merged.xHandle;
    setSearching(false); setResults([]);
    setForm(merged);
  }

  async function saveForm(e) {
    e.preventDefault();
    setSaving(true);
    try { await persist(form); setForm(null); }
    catch (err) { alert(err.message || "Could not save. Please try again."); }
    finally { setSaving(false); }
  }

  const visible = useMemo(() => {
    const list = filter === "all" ? items : items.filter((i) => i.status === filter);
    return [...list].sort((a, b) => (a.deadline || "9999") < (b.deadline || "9999") ? -1 : 1);
  }, [items, filter]);
  const upcoming = items.filter((i) => { const d = daysLeft(i.deadline); return d !== null && d >= 0 && d <= 30; }).length;
  const avgReady = items.length ? Math.round(items.reduce((s, i) => s + readiness(i), 0) / items.length) : 0;

  function card(item, inCarousel) {
    const d = daysLeft(item.deadline);
    const open = expanded === item.id;
    return (
      <article className="card" key={item.id}>
        <div className="cover">
          {item.cover ? <img src={item.cover} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : null}
          {d !== null && <span className={`days ${d < 0 ? "over" : d <= 7 ? "urgent" : ""}`}>
            {d < 0 ? "Deadline passed" : d === 0 ? "Due today" : `${d} day${d === 1 ? "" : "s"} left`}
          </span>}
        </div>
        <div className="cardBody">
          <div><span className="pill">{STATUSES.find(([v]) => v === item.status)?.[1] || item.status}</span></div>
          <h3>{item.name}</h3>
          <div className="meta">
            {item.organizer && <>{item.organizer} · </>}Deadline {fmtDate(item.deadline)}
            {item.prize && <><br />Prize: {item.prize}</>}
            {item.tracks && <><br />Tracks: {item.tracks}</>}
          </div>
          {item.summary && <p className="summary">{open || !inCarousel ? item.summary : item.summary.slice(0, 140) + (item.summary.length > 140 ? "…" : "")}</p>}
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>Submission readiness: {readiness(item)}%</div>
            <div className="progress"><i style={{ width: readiness(item) + "%" }} /></div>
          </div>
          {open && (
            <div>
              {(item.checklist || []).map((c, idx) => (
                <label className="check" key={idx}>
                  <input type="checkbox" checked={Boolean(c.done)} onChange={() => {
                    const next = { ...item, checklist: item.checklist.map((x, j) => j === idx ? { ...x, done: !x.done } : x) };
                    persist(next).catch(() => {});
                  }} />
                  <span style={{ textDecoration: c.done ? "line-through" : "none", color: c.done ? "var(--muted)" : "inherit" }}>{c.label}</span>
                </label>
              ))}
              {item.notes && <p className="meta" style={{ marginTop: 10 }}>{item.notes}</p>}
            </div>
          )}
          <div className="cardFoot">
            <button className="btn small" onClick={() => setExpanded(open ? null : item.id)}>{open ? "Close" : "Checklist"}</button>
            {item.link && <a className="btn small" href={item.link} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>Official page</a>}
            <button className="btn small" onClick={() => setForm({ ...blank(), ...item })}>Edit</button>
            <button className="btn small danger" onClick={() => remove(item)}>Remove</button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <>
      <header className="top"><div className="topin">
        <div className="logo"><span className="logoMark">🏆</span> Hackathon HQ</div>
        <nav>
          {user ? (
            <>
              <span className="meta">{user.email}</span>
              {admin && <a className="btn small" href="#admin" style={{ textDecoration: "none" }}>Admin</a>}
              <button className="btn small" onClick={signOut}>Sign out</button>
            </>
          ) : supabaseConfigured ? (
            <form className="authBox" onSubmit={signIn}>
              <input type="email" required placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn small primary" type="submit">Sign in</button>
            </form>
          ) : <span className="pill">Local demo mode</span>}
          <button className="btn small primary" onClick={() => setForm(blank())}>Add hackathon</button>
        </nav>
      </div></header>

      <main className="wrap">
        <section className="hero">
          <h1>Every hackathon you care about,<br /><span className="grad">one clear board.</span></h1>
          <p>Search by name or paste a link and we fill in the deadline, prize, tracks and summary for you. Then track your progress to submission, on any device.</p>
          <form className="searchbar" onSubmit={search}>
            <input value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Try Clay Hackathon, or paste an official link" aria-label="Search hackathons" />
            <button className="btn primary" type="submit" disabled={searching}>{searching ? "Searching…" : "Search"}</button>
          </form>
          <div className="hint">Search runs on public sources like Devpost, Devfolio and official pages, so it works the same for everyone.</div>
          {notice && <div className="banner" style={{ borderColor: "rgba(52,211,153,.4)", background: "rgba(52,211,153,.08)", color: "#a7f3d0" }}>{notice}</div>}
          {!supabaseConfigured && (
            <div className="banner"><b>Local demo mode.</b> Login is not switched on yet, so anything you save stays in this browser only. Once the owner connects the database, you will sign in with your email and your board will follow you across phones and computers.</div>
          )}
          {supabaseConfigured && !user && (
            <div className="banner">You are browsing as a guest, so saves stay on this browser. Sign in with your email above and your board is saved to your account, ready on any device.</div>
          )}
          {searchMsg && <div className="banner">{searchMsg}</div>}
          {results.length > 0 && (
            <div className="results">
              {results.map((r, i) => (
                <button className="result" key={i} onClick={() => pick(r)}>
                  {r.cover ? <img src={r.cover} alt="" /> : <img alt="" />}
                  <span>
                    <span className="rname">{r.name}</span> <span className="pill">{r.source}</span>
                    <span className="rmeta" style={{ display: "block" }}>
                      {[r.organizer, r.prize, r.dates || (r.deadline && `Deadline ${fmtDate(r.deadline)}`)].filter(Boolean).join(" · ")}
                      {r.summary && <><br />{r.summary.slice(0, 140)}</>}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="stats">
          <div className="stat"><b>{items.length}</b><span>hackathons on your board</span></div>
          <div className="stat"><b>{upcoming}</b><span>deadlines in the next 30 days</span></div>
          <div className="stat"><b>{avgReady}%</b><span>average submission readiness</span></div>
          <div className="stat"><b>{items.filter((i) => i.status === "submitted").length}</b><span>already submitted</span></div>
        </section>

        {items.length > 0 && (
          <>
            <div className="sectionHead"><div><h2>Coming up first</h2><p>Sorted by deadline, soonest first. Swipe or scroll sideways.</p></div></div>
            <div className="carousel">{visible.slice(0, 8).map((i) => card(i, true))}</div>
          </>
        )}

        <div className="sectionHead">
          <div><h2>Your board</h2><p>{user ? "Saved to your account." : "Saved on this browser for now."}</p></div>
          <div className="filters">
            {[["all", "All"], ...STATUSES].map(([v, label]) => (
              <button key={v} className={`chip ${filter === v ? "on" : ""}`} onClick={() => setFilter(v)}>{label}</button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="empty">
            <b>Nothing here yet</b>
            Search for a hackathon above, pick the right result, check the filled details, and save it. That is all it takes to start your board.
          </div>
        ) : <div className="grid">{visible.map((i) => card(i, false))}</div>}

        {admin && (
          <section className="admin" id="admin">
            <h2 style={{ marginTop: 0 }}>Admin</h2>
            <p className="meta">Signed in as {admin.email}. This view is only for the site owner.</p>
            {admin.error && <p className="banner">{admin.error}</p>}
            {admin.stats && (
              <>
                <div className="stats" style={{ marginTop: 16 }}>
                  <div className="stat"><b>{admin.stats.users}</b><span>registered users</span></div>
                  <div className="stat"><b>{admin.stats.hackathons}</b><span>saved hackathons, all users</span></div>
                  {Object.entries(admin.stats.byStatus || {}).map(([k, v]) => (
                    <div className="stat" key={k}><b>{v}</b><span>{k}</span></div>
                  ))}
                </div>
                <h3>Users</h3>
                <div className="tableWrap"><table><thead><tr><th>Email</th><th>Joined</th><th>Last sign in</th></tr></thead>
                  <tbody>{(admin.users || []).map((u) => (
                    <tr key={u.id}><td>{u.email}</td><td>{u.created_at?.slice(0, 10)}</td><td>{u.last_sign_in_at?.slice(0, 10) || "Never"}</td></tr>
                  ))}</tbody></table></div>
                <h3>All saved hackathons</h3>
                <div className="tableWrap"><table><thead><tr><th>Name</th><th>Status</th><th>Deadline</th><th>Owner</th><th></th></tr></thead>
                  <tbody>{(admin.hackathons || []).map((h) => (
                    <tr key={h.id}><td>{h.name}</td><td>{h.status}</td><td>{h.deadline || ""}</td>
                      <td>{(admin.users || []).find((u) => u.id === h.user_id)?.email || h.user_id.slice(0, 8)}</td>
                      <td><button className="btn small danger" onClick={async () => {
                        if (!confirm(`Delete ${h.name} for this user?`)) return;
                        const { data } = await supabase.auth.getSession();
                        await fetch(`/api/admin?id=${h.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${data.session.access_token}` } });
                        setAdmin((a) => ({ ...a, hackathons: a.hackathons.filter((x) => x.id !== h.id) }));
                      }}>Delete</button></td></tr>
                  ))}</tbody></table></div>
              </>
            )}
          </section>
        )}
      </main>

      <footer>Hackathon HQ. Find it, track it, ship it before the deadline.</footer>

      {form && (
        <div className="modalBg" onClick={() => setForm(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveForm}>
            <h2>{form.id ? "Edit hackathon" : "Review and save"}</h2>
            <p className="sub">We filled what we could find from public sources. Read it over, change anything into words you understand, then save.</p>
            {form.cover && <img src={form.cover} alt="" style={{ width: "100%", height: 170, objectFit: "cover", borderRadius: 16, marginBottom: 16 }} />}
            <div className="formGrid">
              <div className="field full"><label>Name</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field"><label>Organizer</label>
                <input value={form.organizer} onChange={(e) => setForm({ ...form, organizer: e.target.value })} /></div>
              <div className="field"><label>Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
              <div className="field"><label>Deadline</label>
                <input type="date" value={form.deadline || ""} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
                <small>Always confirm the exact closing time on the official page.</small></div>
              <div className="field"><label>Prize</label>
                <input value={form.prize} placeholder="For example $5,000" onChange={(e) => setForm({ ...form, prize: e.target.value })} /></div>
              <div className="field full"><label>Tracks or themes</label>
                <input value={form.tracks} onChange={(e) => setForm({ ...form, tracks: e.target.value })} /></div>
              <div className="field full"><label>What is it about, in simple words?</label>
                <textarea rows={4} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></div>
              <div className="field full"><label>Official link</label>
                <input type="url" value={form.link} placeholder="https://" onChange={(e) => setForm({ ...form, link: e.target.value })} /></div>
              <div className="field full"><label>Cover image link</label>
                <input type="url" value={form.cover} placeholder="https://" onChange={(e) => setForm({ ...form, cover: e.target.value })} /></div>
              <div className="field full"><label>Your notes</label>
                <textarea rows={3} value={form.notes} placeholder="Your idea, team mates, anything you want to remember" onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            </div>
            <div className="modalFoot">
              <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" className="btn primary" disabled={saving}>{saving ? "Saving…" : "Save to my board"}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
