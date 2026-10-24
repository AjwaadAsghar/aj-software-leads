import { NextResponse } from "next/server";
import { HttpError, requireUser, route } from "@/lib/api";
import { getSerperBalance } from "@/lib/serper";

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const days = Math.min(Math.max(Number(new URL(req.url).searchParams.get("days")) || 30, 7), 180);
  const [stats, serper, credits, outreach] = await Promise.all([
    supabase.rpc("dashboard_stats", { p_days: days }),
    process.env.SERPER_API_KEY ? getSerperBalance() : Promise.resolve({ balance: null, error: "SERPER_API_KEY not set" }),
    supabase.from("searches").select("credits_used").gte("created_at", new Date(Date.now() - 30 * 864e5).toISOString()),
    supabase.rpc("outreach_stats"),
  ]);
  if (stats.error) throw new HttpError(500, stats.error.message);
  const creditsLast30 = (credits.data ?? []).reduce((s, r) => s + (r.credits_used ?? 0), 0);
  return NextResponse.json({ stats: stats.data, serper, creditsLast30, outreach: outreach.data });
});
