import { NextResponse } from "next/server";
import { requireUser, route } from "@/lib/api";
import { processQualifyBatch, qualifyById, qualifyCounts } from "@/lib/qualify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Queue counts for the progress bar */
export const GET = route(async () => {
  const { supabase } = await requireUser();
  return NextResponse.json({ counts: await qualifyCounts(supabase) });
});

/**
 * Qualify one small batch (about 5 leads); the client calls this repeatedly.
 * With ?id=<lead id>, scores that one lead immediately instead.
 */
export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    const status = await qualifyById(supabase, id);
    return NextResponse.json({ status });
  }
  const batch = await processQualifyBatch(supabase);
  return NextResponse.json({ batch, counts: await qualifyCounts(supabase) });
});
