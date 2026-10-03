import { NextResponse } from "next/server";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { buildPlan } from "@/lib/search-plan";
import { SearchRequestSchema } from "@/lib/search-request";
import { CONFIRM_CREDIT_THRESHOLD } from "@/lib/constants";

export const dynamic = "force-dynamic";

/** Search history */
export const GET = route(async () => {
  const { supabase } = await requireUser();
  const searches = check(await supabase.from("searches").select("*").order("created_at", { ascending: false }).limit(200));
  return NextResponse.json({ searches });
});

/**
 * Start a search: records it in history and returns the task list.
 * The client then runs each task through /api/search/[id]/run, so one slow
 * or failing source never blocks or fails the others.
 */
export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, SearchRequestSchema);
  const { tasks, estimate } = await buildPlan(supabase, body);

  if (tasks.length === 0) throw new HttpError(400, "Nothing to run. Check that the selected directories are enabled.");
  if (estimate.credits > CONFIRM_CREDIT_THRESHOLD && !body.confirmed) {
    throw new HttpError(409, `This search may use up to ${estimate.credits} credits. Confirm to continue.`, { estimate });
  }

  const search = check(
    await supabase
      .from("searches")
      .insert({
        location: body.location,
        types: body.types,
        sources: body.sources.flatMap((s) =>
          s === "social" ? body.socialPlatforms.map((p) => `social:${p}`) : [s],
        ),
        depth: body.depth,
        estimated_credits: estimate.credits,
        status: "running",
      })
      .select("*")
      .single(),
  );

  return NextResponse.json({ search, tasks, estimate });
});
