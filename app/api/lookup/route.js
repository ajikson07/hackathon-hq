import { NextResponse } from "next/server";
import { lookupUrl } from "../../../lib/search.mjs";
export const runtime = "nodejs";
export async function GET(req) {
  const url = new URL(req.url).searchParams.get("url") || "";
  if (!/^https?:\/\//i.test(url)) return NextResponse.json({ error: "Give a full link starting with https://" }, { status: 400 });
  const result = await lookupUrl(url);
  if (!result) return NextResponse.json({ error: "Could not read that page. You can still fill the form yourself." }, { status: 502 });
  return NextResponse.json({ result });
}
