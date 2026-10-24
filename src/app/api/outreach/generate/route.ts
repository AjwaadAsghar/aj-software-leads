import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, parseJson, requireUser, route } from "@/lib/api";
import { channelAvailable, chooseChannel, writeDraft, type Channel } from "@/lib/outreach";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Write drafts for the review queue. Nothing is sent here.
 * - leadIds: first messages for ready leads (channel "auto" picks the best one per lead)
 * - itemIds: text for follow ups that are due
 * At most 5 per call so each request stays well inside the time limit.
 */
const Body = z
  .object({
    leadIds: z.array(z.string().uuid()).max(5).optional(),
    itemIds: z.array(z.string().uuid()).max(5).optional(),
    channel: z.enum(["auto", "email", "whatsapp", "dm"]).default("auto"),
  })
  .refine((b) => b.leadIds?.length || b.itemIds?.length, "Pass leadIds or itemIds");

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const settings = await getSettings(supabase);
  const results: { id: string; ok: boolean; error?: string; channel?: Channel }[] = [];

  if (body.leadIds?.length) {
    const { data: leads, error } = await supabase
      .from("leads")
      .select("id, name, whatsapp, phone_normalized, primary_email, emails, socials, do_not_contact")
      .in("id", body.leadIds);
    if (error) throw new HttpError(500, error.message);

    await Promise.all(
      (leads ?? []).map(async (lead) => {
        try {
          const channel = body.channel === "auto" ? chooseChannel(lead) : channelAvailable(lead, body.channel) ? body.channel : null;
          if (!channel) throw new Error(body.channel === "auto" ? "No usable contact channel" : `No ${body.channel} for this lead`);
          const draft = await writeDraft(supabase, { leadId: lead.id, channel, step: 1, settings });
          const { error: insErr } = await supabase
            .from("outreach_items")
            .insert({ lead_id: lead.id, channel, step: 1, status: "draft", subject: draft.subject, body: draft.body });
          if (insErr) throw new Error(insErr.code === "23505" ? "Already in the queue" : insErr.message);
          results.push({ id: lead.id, ok: true, channel });
        } catch (e) {
          results.push({ id: lead.id, ok: false, error: `${lead.name}: ${(e as Error).message}` });
        }
      }),
    );
  }

  if (body.itemIds?.length) {
    const { data: items, error } = await supabase
      .from("outreach_items")
      .select("id, lead_id, channel, step, status")
      .in("id", body.itemIds);
    if (error) throw new HttpError(500, error.message);

    await Promise.all(
      (items ?? []).map(async (item) => {
        try {
          if (item.status !== "scheduled" && item.status !== "draft") throw new Error(`Item is ${item.status}`);
          const draft = await writeDraft(supabase, { leadId: item.lead_id, channel: item.channel, step: item.step, settings });
          const { error: upErr } = await supabase
            .from("outreach_items")
            .update({ status: "draft", subject: draft.subject, body: draft.body })
            .eq("id", item.id);
          if (upErr) throw new Error(upErr.message);
          results.push({ id: item.id, ok: true, channel: item.channel });
        } catch (e) {
          results.push({ id: item.id, ok: false, error: (e as Error).message });
        }
      }),
    );
  }

  return NextResponse.json({ results });
});
