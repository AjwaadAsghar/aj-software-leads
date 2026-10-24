import { NextResponse } from "next/server";
import { HttpError, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

const ITEM_COLUMNS =
  "id, lead_id, channel, step, status, subject, body, due_date, skipped_reason, created_at, approved_at, sent_at, " +
  "lead:leads(id, name, kind, type, location, domain, website, whatsapp, phone_normalized, primary_email, email_quality, emails, socials, qualify_score, qualify_reason, status)";

/**
 * Queue items by tab:
 * drafts (to review), approved (to send), due (follow ups ready to write),
 * scheduled (future follow ups), sent (history)
 */
export const GET = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab") ?? "drafts";
  const today = url.searchParams.get("today") || new Date().toISOString().slice(0, 10);

  let query = supabase.from("outreach_items").select(ITEM_COLUMNS).limit(300);
  switch (tab) {
    case "drafts":
      query = query.eq("status", "draft").order("step").order("created_at");
      break;
    case "approved":
      query = query.eq("status", "approved").order("approved_at");
      break;
    case "due":
      query = query.eq("status", "scheduled").lte("due_date", today).order("due_date");
      break;
    case "scheduled":
      query = query.eq("status", "scheduled").gt("due_date", today).order("due_date");
      break;
    case "sent":
      query = query.eq("status", "sent").order("sent_at", { ascending: false });
      break;
    default:
      throw new HttpError(400, "Unknown tab");
  }
  const { data, error } = await query;
  if (error) throw new HttpError(500, error.message);
  return NextResponse.json({ items: data ?? [] });
});
