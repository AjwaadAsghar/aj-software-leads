import { NextResponse } from "next/server";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const { supabase } = await requireUser();
  const lists = check(await supabase.from("lists").select("id, name, created_at, list_leads(count)").order("created_at", { ascending: false })) ?? [];
  return NextResponse.json({
    lists: lists.map((l) => ({
      id: l.id,
      name: l.name,
      created_at: l.created_at,
      lead_count: (l.list_leads as unknown as { count: number }[])?.[0]?.count ?? 0,
    })),
  });
});

const Body = z.object({ name: z.string().trim().min(1).max(120) });

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const { name } = await parseJson(req, Body);
  const { data, error } = await supabase.from("lists").insert({ name }).select("*").single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "A list with that name already exists");
    throw new HttpError(500, error.message);
  }
  return NextResponse.json({ list: { ...data, lead_count: 0 } });
});
