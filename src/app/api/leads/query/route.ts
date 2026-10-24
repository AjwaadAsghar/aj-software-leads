import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJson, requireUser, route, HttpError } from "@/lib/api";
import { LEAD_COLUMNS } from "@/lib/leads";
import { cleanFilters, type LeadFilters } from "@/lib/lead-types";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

const SORTABLE = new Set([
  "name", "type", "location", "status", "rating", "review_count", "created_at", "updated_at", "last_activity_at", "next_follow_up", "qualify_score",
]);

const Body = z.object({
  filters: z.record(z.string(), z.unknown()).default({}),
  sort: z.object({ id: z.string(), desc: z.boolean() }).optional(),
  page: z.number().int().min(0).default(0),
  pageSize: z.number().int().min(1).max(500).default(50),
  facets: z.boolean().default(true),
});

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const filters = cleanFilters(body.filters as LeadFilters) as Json;

  const sortId = body.sort && SORTABLE.has(body.sort.id) ? body.sort.id : "created_at";
  const desc = body.sort ? body.sort.desc : true;
  const from = body.page * body.pageSize;

  const rowsQuery = supabase
    .rpc("search_leads", { f: filters }, { count: "exact" })
    .select(LEAD_COLUMNS)
    .order(sortId, { ascending: !desc, nullsFirst: false })
    .order("id", { ascending: true })
    .range(from, from + body.pageSize - 1);

  const [rows, facets] = await Promise.all([
    rowsQuery,
    body.facets ? supabase.rpc("lead_facets", { f: filters }) : Promise.resolve({ data: null, error: null }),
  ]);

  if (rows.error) throw new HttpError(500, `Loading leads failed: ${rows.error.message}`);
  if (facets.error) throw new HttpError(500, `Loading filter counts failed: ${facets.error.message}`);

  return NextResponse.json({ rows: rows.data ?? [], total: rows.count ?? 0, facets: facets.data });
});
