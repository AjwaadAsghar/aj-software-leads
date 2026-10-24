import { NextResponse } from "next/server";
import { z } from "zod";
import { check, parseJson, requireUser, route } from "@/lib/api";
import { cleanEmail, normalizeDomain, normalizePhone } from "@/lib/normalize";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const { supabase } = await requireUser();
  const items = check(await supabase.from("suppressions").select("*").order("created_at", { ascending: false }).limit(1000)) ?? [];
  return NextResponse.json({ items });
});

const Body = z.object({
  kind: z.enum(["email", "domain", "phone"]),
  value: z.string().trim().min(3).max(200),
  reason: z.string().max(300).optional(),
});

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const settings = await getSettings(supabase);
  const value =
    body.kind === "email"
      ? cleanEmail(body.value)
      : body.kind === "domain"
        ? normalizeDomain(body.value) ?? body.value.toLowerCase().replace(/^www\./, "")
        : normalizePhone(body.value, settings.default_country_code);
  if (!value) return NextResponse.json({ error: `That is not a valid ${body.kind}` }, { status: 400 });
  const item = check(
    await supabase.from("suppressions").upsert({ kind: body.kind, value, reason: body.reason ?? null }, { onConflict: "kind,value" }).select("*").single(),
  );
  return NextResponse.json({ item });
});
