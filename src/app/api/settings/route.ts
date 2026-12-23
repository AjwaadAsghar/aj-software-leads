import { NextResponse } from "next/server";
import { z } from "zod";
import { check, parseJson, requireUser, route } from "@/lib/api";
import { envStatus } from "@/lib/env";
import { getSettings } from "@/lib/settings";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const { supabase } = await requireUser();
  const [settings, directories] = await Promise.all([
    getSettings(supabase),
    supabase.from("directory_sources").select("*").order("name"),
  ]);
  return NextResponse.json({ settings, directories: directories.data ?? [], env: envStatus() });
});

const Body = z.object({
  offer_text: z.string().max(5000),
  templates: z.object({
    email: z.string().max(5000),
    whatsapp: z.string().max(2000),
    dm: z.string().max(2000),
    style_notes: z.string().max(2000),
    link: z
      .string()
      .trim()
      .max(300)
      .refine((v) => v === "" || /^https?:\/\/[^\s]+$/.test(v), "The message link must start with https://")
      .default(""),
  }),
  serper_gl: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/, "Use a 2 letter country code like ae"),
  default_country_code: z.string().trim().regex(/^\d{1,4}$/, "Use digits only, like 971"),
  icp_text: z.string().max(5000),
  qualify_threshold: z.number().int().min(0).max(100),
  maybe_threshold: z.number().int().min(0).max(100),
  email_daily_cap: z.number().int().min(0).max(2000),
  whatsapp_daily_cap: z.number().int().min(0).max(2000),
  dm_daily_cap: z.number().int().min(0).max(2000),
  followup_days: z.array(z.number().int().min(1).max(60)).max(4),
  unsubscribe_line: z.string().max(500),
  target_locations: z.array(z.string().trim().min(1).max(120)).max(50),
});

export const PUT = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  if (body.maybe_threshold > body.qualify_threshold) {
    return NextResponse.json({ error: "The maybe threshold must be lower than the qualified threshold" }, { status: 400 });
  }
  // Follow up days must increase (days after the first message)
  body.followup_days = [...new Set(body.followup_days)].sort((a, b) => a - b);
  check(
    await supabase
      .from("settings")
      .upsert({ id: 1, ...body, templates: body.templates as unknown as Json }, { onConflict: "id" }),
  );
  return NextResponse.json({ settings: await getSettings(supabase) });
});
