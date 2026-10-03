import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export interface Templates {
  email: string;
  whatsapp: string;
  dm: string;
  style_notes: string;
}

export interface AppSettings {
  offer_text: string;
  templates: Templates;
  serper_gl: string;
  default_country_code: string;
}

const DEFAULT_TEMPLATES: Templates = { email: "", whatsapp: "", dm: "", style_notes: "" };

export async function getSettings(supabase: SupabaseClient<Database>): Promise<AppSettings> {
  const { data } = await supabase.from("settings").select("*").eq("id", 1).maybeSingle();
  const t = (data?.templates ?? {}) as Partial<Templates>;
  return {
    offer_text: data?.offer_text ?? "",
    templates: { ...DEFAULT_TEMPLATES, ...t },
    serper_gl: data?.serper_gl || "ae",
    default_country_code: data?.default_country_code || "971",
  };
}
