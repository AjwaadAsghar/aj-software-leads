import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export interface Templates {
  email: string;
  whatsapp: string;
  dm: string;
  style_notes: string;
  /** Your website. Outreach messages link to it with ?ref=<lead ref>, so demo bookings can be matched to leads. */
  link: string;
}

export interface OutreachSettings {
  icp_text: string;
  qualify_threshold: number;
  maybe_threshold: number;
  email_daily_cap: number;
  whatsapp_daily_cap: number;
  dm_daily_cap: number;
  followup_days: number[];
  unsubscribe_line: string;
  target_locations: string[];
}

export interface AppSettings extends OutreachSettings {
  offer_text: string;
  templates: Templates;
  serper_gl: string;
  default_country_code: string;
}

const DEFAULT_TEMPLATES: Templates = { email: "", whatsapp: "", dm: "", style_notes: "", link: "" };

export async function getSettings(supabase: SupabaseClient<Database>): Promise<AppSettings> {
  const { data } = await supabase.from("settings").select("*").eq("id", 1).maybeSingle();
  const t = (data?.templates ?? {}) as Partial<Templates>;
  return {
    offer_text: data?.offer_text ?? "",
    templates: { ...DEFAULT_TEMPLATES, ...t },
    serper_gl: data?.serper_gl || "ae",
    default_country_code: data?.default_country_code || "971",
    icp_text: data?.icp_text ?? "",
    qualify_threshold: data?.qualify_threshold ?? 70,
    maybe_threshold: data?.maybe_threshold ?? 40,
    email_daily_cap: data?.email_daily_cap ?? 30,
    whatsapp_daily_cap: data?.whatsapp_daily_cap ?? 40,
    dm_daily_cap: data?.dm_daily_cap ?? 30,
    followup_days: data?.followup_days ?? [3, 7],
    unsubscribe_line: data?.unsubscribe_line ?? "",
    target_locations: data?.target_locations ?? [],
  };
}
