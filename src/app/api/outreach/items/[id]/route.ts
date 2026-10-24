import { NextResponse } from "next/server";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import type { TablesUpdate } from "@/types/database";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  subject: z.string().max(300).nullable().optional(),
  body: z.string().min(1).max(5000).optional(),
  status: z.enum(["draft", "approved", "skipped"]).optional(),
  skipped_reason: z.string().max(300).optional(),
});

/** Edit text, approve, send back to drafts, or skip. */
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await parseJson(req, Patch);

  const current = check(await supabase.from("outreach_items").select("status").eq("id", id).maybeSingle());
  if (!current) throw new HttpError(404, "Item not found");
  if (["sent", "cancelled"].includes(current.status)) throw new HttpError(409, `This message is already ${current.status}`);

  const update: TablesUpdate<"outreach_items"> = {};
  if (body.subject !== undefined) update.subject = body.subject;
  if (body.body !== undefined) update.body = body.body;
  if (body.status) {
    update.status = body.status;
    if (body.status === "approved") update.approved_at = new Date().toISOString();
    if (body.status === "skipped") update.skipped_reason = body.skipped_reason ?? "Skipped";
  }
  const item = check(await supabase.from("outreach_items").update(update).eq("id", id).select("*").single());
  return NextResponse.json({ item });
});

/** Remove an unsent item, so the lead goes back to Ready. */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  check(await supabase.from("outreach_items").delete().eq("id", id).in("status", ["draft", "approved", "skipped", "scheduled"]));
  return NextResponse.json({ ok: true });
});
