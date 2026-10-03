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
  }),
  serper_gl: z.string().trim().toLowerCase().regex(/^[a-z]{2}$/, "Use a 2 letter country code like ae"),
  default_country_code: z.string().trim().regex(/^\d{1,4}$/, "Use digits only, like 971"),
});

export const PUT = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  check(
    await supabase
      .from("settings")
      .upsert({ id: 1, ...body, templates: body.templates as unknown as Json }, { onConflict: "id" }),
  );
  return NextResponse.json({ settings: await getSettings(supabase) });
});
