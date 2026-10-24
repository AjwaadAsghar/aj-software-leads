import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Enums, Tables } from "@/types/database";
import { draftOutreachMessage } from "@/lib/ai";
import { getSettings, type AppSettings } from "@/lib/settings";

export type Channel = Enums<"outreach_channel">;

/** UAE landlines (+9712, +9713, ...) cannot receive WhatsApp; mobiles start with +9715. */
function looksLikeMobile(phone: string | null) {
  if (!phone) return false;
  if (phone.startsWith("+971")) return phone.startsWith("+9715");
  return true;
}

/** Best channel for a lead: WhatsApp first in the UAE, then email, then social DM. */
export function chooseChannel(lead: Pick<Tables<"leads">, "whatsapp" | "phone_normalized" | "primary_email" | "emails" | "socials">): Channel | null {
  const socials = (lead.socials ?? {}) as Record<string, string>;
  if (lead.whatsapp) return "whatsapp";
  if (lead.primary_email) return "email";
  if (looksLikeMobile(lead.phone_normalized)) return "whatsapp";
  if (socials.instagram || socials.facebook || socials.linkedin || socials.x) return "dm";
  if (lead.emails.length) return "email";
  return null;
}

export function channelAvailable(lead: Pick<Tables<"leads">, "whatsapp" | "phone_normalized" | "primary_email" | "emails" | "socials">, channel: Channel) {
  const socials = (lead.socials ?? {}) as Record<string, string>;
  if (channel === "whatsapp") return !!(lead.whatsapp || lead.phone_normalized);
  if (channel === "email") return !!(lead.primary_email || lead.emails.length);
  return !!(socials.instagram || socials.facebook || socials.linkedin || socials.x);
}

const LEAD_FIELDS =
  "id,name,kind,type,location,website,bio,rating,review_count,qualify_reason,qualify_signals,whatsapp,phone_normalized,primary_email,emails,socials,do_not_contact,status";

/** Write the text for a queue item (a new first message, or a due follow up). */
export async function writeDraft(
  supabase: SupabaseClient<Database>,
  opts: { leadId: string; channel: Channel; step: number; settings?: AppSettings },
) {
  const settings = opts.settings ?? (await getSettings(supabase));
  const { data: lead, error } = await supabase.from("leads").select(LEAD_FIELDS).eq("id", opts.leadId).single();
  if (error || !lead) throw new Error(error?.message ?? "Lead not found");
  if (lead.do_not_contact) throw new Error(`${lead.name} is marked do not contact`);

  const { data: previous } = await supabase
    .from("outreach_items")
    .select("channel, body, sent_at")
    .eq("lead_id", opts.leadId)
    .eq("status", "sent")
    .order("sent_at", { ascending: true });

  return draftOutreachMessage({
    channel: opts.channel,
    step: opts.step,
    previous: (previous ?? []).filter((p) => p.body).map((p) => ({ channel: p.channel, body: p.body!, sent_at: p.sent_at })),
    lead: { ...lead, qualify_signals: lead.qualify_signals ?? [] },
    offerText: settings.offer_text,
    templates: settings.templates,
    unsubscribeLine: settings.unsubscribe_line,
  });
}

export function capFor(settings: AppSettings, channel: Channel) {
  return channel === "email" ? settings.email_daily_cap : channel === "whatsapp" ? settings.whatsapp_daily_cap : settings.dm_daily_cap;
}

export async function sentToday(supabase: SupabaseClient<Database>, channel: Channel) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const { count } = await supabase
    .from("outreach_items")
    .select("id", { count: "exact", head: true })
    .eq("channel", channel)
    .eq("status", "sent")
    .gte("sent_at", start.toISOString());
  return count ?? 0;
}
