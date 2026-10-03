import { NextResponse } from "next/server";
import { parseJson, requireUser, route } from "@/lib/api";
import { buildPlan } from "@/lib/search-plan";
import { SearchRequestSchema } from "@/lib/search-request";
import { CONFIRM_CREDIT_THRESHOLD } from "@/lib/constants";

export const dynamic = "force-dynamic";

/** Estimated Serper credits for a search, before anything runs. */
export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, SearchRequestSchema);
  const { estimate, tasks } = await buildPlan(supabase, body);
  return NextResponse.json({
    estimate,
    needsConfirmation: estimate.credits > CONFIRM_CREDIT_THRESHOLD,
    tasks: tasks.map((t) => ({ key: t.key, source: t.source, label: t.label })),
  });
});
