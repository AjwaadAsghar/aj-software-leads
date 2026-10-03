import { NextResponse } from "next/server";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ name: z.string().trim().min(1).max(120) });

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { name } = await parseJson(req, Body);
  const { data, error } = await supabase.from("lists").update({ name }).eq("id", id).select("*").single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "A list with that name already exists");
    throw new HttpError(500, error.message);
  }
  return NextResponse.json({ list: data });
});

/** Deletes the list only. Leads stay in the database. */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  check(await supabase.from("lists").delete().eq("id", id));
  return NextResponse.json({ ok: true });
});
