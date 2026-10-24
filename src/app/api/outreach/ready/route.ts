import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, parseJson, requireUser, route } from "@/lib/api";
import { LEAD_COLUMNS } from "@/lib/leads";

export const dynamic = "force-dynamic";

const Body = z.object({
  page: z.number().int().min(0).default(0),
  pageSize: z.number().int().min(1).max(200).default(50),
  minScore: z.number().int().min(0).max(100).nullable().optional(),
});

/** Qualified leads that passed every hard filter and have not been contacted or queued. */
export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const from = body.page * body.pageSize;
  const { data, count, error } = await supabase
    .rpc("outreach_ready", body.minScore ? { p_min_score: body.minScore } : {}, { count: "exact" })
    .select(LEAD_COLUMNS)
    .order("qualify_score", { ascending: false, nullsFirst: false })
    .order("id")
    .range(from, from + body.pageSize - 1);
  if (error) throw new HttpError(500, error.message);
  return NextResponse.json({ rows: data ?? [], total: count ?? 0 });
});
