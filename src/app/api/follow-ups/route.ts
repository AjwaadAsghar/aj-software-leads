import { NextResponse } from "next/server";
import { HttpError, requireUser, route } from "@/lib/api";
import { LEAD_COLUMNS } from "@/lib/leads";

export const dynamic = "force-dynamic";

/** Leads whose follow up is today or overdue, plus the next 7 days. */
export const GET = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const today = new URL(req.url).searchParams.get("today") || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new HttpError(400, "Invalid date");
  const weekAhead = new Date(new Date(today).getTime() + 7 * 864e5).toISOString().slice(0, 10);

  const [due, upcoming] = await Promise.all([
    supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .lte("next_follow_up", today)
      .not("status", "in", "(won,lost)")
      .order("next_follow_up", { ascending: true })
      .limit(500),
    supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .gt("next_follow_up", today)
      .lte("next_follow_up", weekAhead)
      .order("next_follow_up", { ascending: true })
      .limit(200),
  ]);
  if (due.error) throw new HttpError(500, due.error.message);
  return NextResponse.json({ due: due.data ?? [], upcoming: upcoming.data ?? [] });
});
