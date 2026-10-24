import { NextResponse } from "next/server";
import { HttpError, requireUser, route } from "@/lib/api";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** Queue counts, sent today per channel, and the daily caps. */
export const GET = route(async () => {
  const { supabase } = await requireUser();
  const [stats, settings, ready] = await Promise.all([
    supabase.rpc("outreach_stats"),
    getSettings(supabase),
    supabase.rpc("outreach_ready", {}, { count: "exact", head: true }),
  ]);
  if (stats.error) throw new HttpError(500, stats.error.message);
  return NextResponse.json({
    stats: stats.data,
    ready: ready.count ?? 0,
    caps: { email: settings.email_daily_cap, whatsapp: settings.whatsapp_daily_cap, dm: settings.dm_daily_cap },
    whatsappTemplate: settings.templates.whatsapp,
  });
});
