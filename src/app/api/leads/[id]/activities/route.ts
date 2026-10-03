import { NextResponse } from "next/server";
import { z } from "zod";
import { check, parseJson, requireUser, route } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  kind: z.enum(["call", "email", "whatsapp", "dm", "note"]),
  text: z.string().max(5000).optional(),
  /** Moving a "new" lead to "contacted" when outreach is logged */
  markContacted: z.boolean().optional(),
});

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);

  const activity = check(
    await supabase.from("activities").insert({ lead_id: id, kind: body.kind, text: body.text ?? null }).select("*").single(),
  );

  if (body.markContacted && body.kind !== "note") {
    const { data } = await supabase.from("leads").update({ status: "contacted" }).eq("id", id).eq("status", "new").select("id");
    if (data?.length) {
      await supabase.from("activities").insert({ lead_id: id, kind: "status_change", text: "New to Contacted" });
    }
  }
  return NextResponse.json({ activity });
});
