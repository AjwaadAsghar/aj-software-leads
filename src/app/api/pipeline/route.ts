import { NextResponse } from "next/server";
import { HttpError, requireUser, route } from "@/lib/api";
import { LEAD_STATUSES } from "@/lib/constants";

export const dynamic = "force-dynamic";

const PIPELINE_COLUMNS =
  "id,name,kind,type,location,phone_normalized,whatsapp,emails,website,domain,socials,status,rating,next_follow_up,last_activity_at,updated_at";
const PER_COLUMN = 200;

/** Leads grouped by status for the Kanban board. */
export const GET = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const q = new URL(req.url).searchParams.get("q")?.trim();
  const results = await Promise.all(
    LEAD_STATUSES.map(async (s) => {
      let query = supabase
        .from("leads")
        .select(PIPELINE_COLUMNS, { count: "exact" })
        .eq("status", s.value)
        .order("updated_at", { ascending: false })
        .limit(PER_COLUMN);
      if (q) query = query.ilike("name", `%${q.replace(/[%_]/g, "")}%`);
      const { data, count, error } = await query;
      if (error) throw new HttpError(500, error.message);
      return { status: s.value, total: count ?? 0, leads: data ?? [] };
    }),
  );
  return NextResponse.json({ columns: results });
});
