import { NextResponse } from "next/server";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { DirectoryPatch } from "@/lib/directory-schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await parseJson(req, DirectoryPatch);
  const { data, error } = await supabase
    .from("directory_sources")
    .update({ ...body, ...(body.search_url_pattern !== undefined ? { search_url_pattern: body.search_url_pattern || null } : {}) })
    .eq("id", id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "That domain is already in the list");
    throw new HttpError(500, error.message);
  }
  return NextResponse.json({ directory: data });
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  check(await supabase.from("directory_sources").delete().eq("id", id));
  return NextResponse.json({ ok: true });
});
