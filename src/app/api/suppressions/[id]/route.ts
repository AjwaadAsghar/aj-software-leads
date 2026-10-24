import { NextResponse } from "next/server";
import { check, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  check(await supabase.from("suppressions").delete().eq("id", id));
  return NextResponse.json({ ok: true });
});
