import { NextResponse } from "next/server";
import { DirectoryBody } from "@/lib/directory-schema";
import { HttpError, parseJson, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, DirectoryBody);
  const { data, error } = await supabase
    .from("directory_sources")
    .insert({ ...body, search_url_pattern: body.search_url_pattern || null })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "That domain is already in the list");
    throw new HttpError(500, error.message);
  }
  return NextResponse.json({ directory: data });
});
