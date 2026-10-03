import { NextResponse } from "next/server";
import { requireUser, route } from "@/lib/api";
import { enrichmentCounts, processEnrichmentBatch } from "@/lib/enrich";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Queue counts for the progress bar */
export const GET = route(async () => {
  const { supabase } = await requireUser();
  return NextResponse.json({ counts: await enrichmentCounts(supabase) });
});

/** Process one small batch (about 5 leads). The client calls this repeatedly. */
export const POST = route(async () => {
  const { supabase } = await requireUser();
  const batch = await processEnrichmentBatch(supabase);
  const counts = await enrichmentCounts(supabase);
  return NextResponse.json({ batch, counts });
});
