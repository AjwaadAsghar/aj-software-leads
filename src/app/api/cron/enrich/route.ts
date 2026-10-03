import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { enrichmentCounts, processEnrichmentBatch } from "@/lib/enrich";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = env.cronSecret();
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Vercel Cron: processes leftover pending enrichments in small batches until
 * the time budget runs out. Secured with CRON_SECRET (Vercel sends it as a
 * Bearer token). Uses the service role key because there is no user session.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const started = Date.now();
  const budgetMs = 45_000;
  const supabase = createAdminClient();
  let processed = 0;
  let enriched = 0;
  let failed = 0;
  let batches = 0;

  try {
    while (Date.now() - started < budgetMs) {
      const batch = await processEnrichmentBatch(supabase);
      batches++;
      processed += batch.processed;
      enriched += batch.enriched;
      failed += batch.failed;
      if (batch.processed === 0) break;
    }
    const counts = await enrichmentCounts(supabase);
    return NextResponse.json({ ok: true, batches, processed, enriched, failed, counts, ms: Date.now() - started });
  } catch (e) {
    console.error("[cron/enrich]", e);
    return NextResponse.json({ ok: false, error: (e as Error).message, processed }, { status: 500 });
  }
}
