import { NextResponse } from "next/server";
import { z } from "zod";
import { check, parseJson, requireUser, route } from "@/lib/api";
import { cleanFilters, type LeadFilters } from "@/lib/lead-types";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const { supabase } = await requireUser();
  const saved = check(await supabase.from("saved_searches").select("*").order("created_at", { ascending: false }));
  return NextResponse.json({ saved });
});

const Body = z.object({
  name: z.string().trim().min(1).max(120),
  filters: z.record(z.string(), z.unknown()),
});

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const saved = check(
    await supabase
      .from("saved_searches")
      .insert({ name: body.name, filters: cleanFilters(body.filters as LeadFilters) as Json })
      .select("*")
      .single(),
  );
  return NextResponse.json({ saved });
});
