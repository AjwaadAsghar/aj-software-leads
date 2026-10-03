import { NextResponse } from "next/server";
import { check, requireUser, route } from "@/lib/api";
import { enrichmentCounts } from "@/lib/enrich";

export const dynamic = "force-dynamic";

/** Put every failed lead back in the queue. */
export const POST = route(async () => {
  const { supabase } = await requireUser();
  check(
    await supabase
      .from("leads")
      .update({ enrichment_status: "pending", enrichment_attempts: 0, enrichment_error: null })
      .eq("enrichment_status", "failed")
      .not("website", "is", null),
  );
  return NextResponse.json({ counts: await enrichmentCounts(supabase) });
});
