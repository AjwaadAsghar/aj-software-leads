import { NextResponse } from "next/server";
import { check, HttpError, requireUser, route } from "@/lib/api";
import { generateDrafts } from "@/lib/ai";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** Draft a cold email, WhatsApp message and DM. Nothing is ever sent automatically. */
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const lead = check(
    await supabase
      .from("leads")
      .select("name, type, location, website, bio, rating, review_count, kind, site_text")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!lead) throw new HttpError(404, "Lead not found");
  const settings = await getSettings(supabase);
  const drafts = await generateDrafts({ lead, offerText: settings.offer_text, templates: settings.templates });
  return NextResponse.json({ drafts });
});
