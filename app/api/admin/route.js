import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

// Admin access is controlled by the site owner through env vars on the server:
// ADMIN_EMAILS (comma separated allowlist) and SUPABASE_SERVICE_ROLE_KEY.
// Normal users never see or use these. Their own rows stay protected by RLS.
function adminEmails() {
  return (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}
async function requireAdmin(req) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!url || !anon || !token) return { error: "Sign in first.", status: 401 };
  const asUser = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await asUser.auth.getUser(token);
  if (error || !data?.user) return { error: "Sign in first.", status: 401 };
  const email = (data.user.email || "").toLowerCase();
  if (!adminEmails().includes(email)) return { error: "This account is not an admin.", status: 403, email };
  if (!service) return { error: "Admin is recognised, but SUPABASE_SERVICE_ROLE_KEY is not set on the server yet.", status: 501, email, isAdmin: true };
  return { email, isAdmin: true, admin: createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

export async function GET(req) {
  const ctx = await requireAdmin(req);
  if (!ctx.admin) return NextResponse.json({ isAdmin: Boolean(ctx.isAdmin), email: ctx.email || "", error: ctx.error }, { status: ctx.status });
  const [{ data: rows, error }, usersRes] = await Promise.all([
    ctx.admin.from("hackathons").select("*").order("created_at", { ascending: false }).limit(500),
    ctx.admin.auth.admin.listUsers({ perPage: 1000 }),
  ]);
  if (error) return NextResponse.json({ isAdmin: true, error: error.message }, { status: 500 });
  if (usersRes.error) return NextResponse.json({ isAdmin: true, error: usersRes.error.message }, { status: 500 });
  const users = usersRes.data?.users || [];
  const byStatus = {};
  for (const r of rows || []) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  return NextResponse.json({
    isAdmin: true, email: ctx.email,
    stats: { users: users.length, hackathons: (rows || []).length, byStatus },
    users: users.map((u) => ({ id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at })),
    hackathons: rows || [],
  });
}

export async function DELETE(req) {
  const ctx = await requireAdmin(req);
  if (!ctx.admin) return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });
  const { error } = await ctx.admin.from("hackathons").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
