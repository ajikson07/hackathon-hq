import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Treat copied placeholder values as unconfigured so the site stays in its
// clearly labelled local demo mode instead of pretending login is available.
const looksReal =
  typeof url === "string" &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) &&
  typeof anon === "string" &&
  anon.length > 20 &&
  !/your-|placeholder/i.test(anon);

export const supabaseConfigured = looksReal;
export const supabase = supabaseConfigured ? createClient(url, anon) : null;
