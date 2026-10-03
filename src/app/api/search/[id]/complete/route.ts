import { NextResponse } from "next/server";
import { z } from "zod";
import { check, parseJson, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({ status: z.enum(["completed", "failed"]) });

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { status } = await parseJson(req, Body);
  const search = check(
    await supabase
      .from("searches")
      .update({ status, completed_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single(),
  );
  return NextResponse.json({ search });
});
