import { NextResponse } from "next/server";
import { check, HttpError, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Find a lead by the ref code in outreach links (?ref=abcd1234, the first 8 characters of its id),
 * e.g. from the utm_term on a Calendly booking.
 */
export const GET = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const ref = (new URL(req.url).searchParams.get("ref") ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(ref)) throw new HttpError(400, "A ref code is 8 characters, 0 to 9 and a to f.");
  const rows = check(
    await supabase
      .from("leads")
      .select("id, name")
      .gte("id", `${ref}-0000-0000-0000-000000000000`)
      .lte("id", `${ref}-ffff-ffff-ffff-ffffffffffff`)
      .limit(2),
  );
  if (!rows?.length) throw new HttpError(404, `No lead has ref ${ref}.`);
  return NextResponse.json({ leads: rows });
});
