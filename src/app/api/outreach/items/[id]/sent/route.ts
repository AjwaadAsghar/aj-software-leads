import { NextResponse } from "next/server";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { capFor, sentToday } from "@/lib/outreach";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ override: z.boolean().optional() });

/**
 * Record that you sent this message yourself (WhatsApp, mail app or DM).
 * Enforces the daily cap per channel, logs the activity, moves the lead to
 * Contacted and schedules the next follow up.
 */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { override } = await parseJson(req, Body);

  const item = check(await supabase.from("outreach_items").select("channel, status, lead:leads(do_not_contact)").eq("id", id).maybeSingle());
  if (!item) throw new HttpError(404, "Item not found");
  if ((item.lead as unknown as { do_not_contact: boolean } | null)?.do_not_contact) throw new HttpError(409, "This lead is marked do not contact");
  if (item.status !== "approved" && item.status !== "draft") throw new HttpError(409, `This message is ${item.status}`);

  const settings = await getSettings(supabase);
  const cap = capFor(settings, item.channel);
  const today = await sentToday(supabase, item.channel);
  if (!override && today >= cap) {
    throw new HttpError(429, `Daily ${item.channel} limit reached (${today}/${cap}). Raise it in Settings or continue tomorrow.`, { cap, today });
  }

  const { data, error } = await supabase.rpc("mark_outreach_sent", { p_item: id });
  if (error) throw new HttpError(500, error.message);
  return NextResponse.json({ result: data, sentToday: today + 1, cap });
});
