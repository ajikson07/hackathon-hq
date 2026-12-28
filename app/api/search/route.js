import { NextResponse } from "next/server";
import { searchHackathons } from "../../../lib/search.mjs";
export const runtime = "nodejs";
export async function GET(req) {
  const q = new URL(req.url).searchParams.get("q") || "";
  const results = await searchHackathons(q);
  return NextResponse.json({ results });
}
