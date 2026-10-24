import { NextResponse } from "next/server";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { STATUS_LABEL } from "@/lib/constants";

export const dynamic = "force-dynamic";

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
    ids: z.array(z.string().uuid()).min(1).max(1000),
    status: z.enum(["new", "contacted", "replied", "demo_booked", "trial", "won", "lost"]),
  }),
  z.object({
    action: z.literal("follow_up"),
    ids: z.array(z.string().uuid()).min(1).max(1000),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  }),
  z.object({
    action: z.literal("add_to_list"),
    ids: z.array(z.string().uuid()).min(1).max(1000),
    listId: z.string().uuid().optional(),
    newListName: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    action: z.literal("remove_from_list"),
    ids: z.array(z.string().uuid()).min(1).max(1000),
    listId: z.string().uuid(),
  }),
  z.object({ action: z.literal("delete"), ids: z.array(z.string().uuid()).min(1).max(1000) }),
  z.object({ action: z.literal("re_enrich"), ids: z.array(z.string().uuid()).min(1).max(1000) }),
  z.object({ action: z.literal("re_qualify"), ids: z.array(z.string().uuid()).min(1).max(1000) }),
  z.object({ action: z.literal("dnc"), ids: z.array(z.string().uuid()).min(1).max(1000), reason: z.string().max(300).optional() }),
]);

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);

  switch (body.action) {
    case "status": {
      const before = check(await supabase.from("leads").select("id, status").in("id", body.ids)) ?? [];
      check(await supabase.from("leads").update({ status: body.status }).in("id", body.ids));
      const changes = before
        .filter((l) => l.status !== body.status)
        .map((l) => ({
          lead_id: l.id,
          kind: "status_change" as const,
          text: `${STATUS_LABEL[l.status]} to ${STATUS_LABEL[body.status]}`,
        }));
      if (changes.length) check(await supabase.from("activities").insert(changes));
      return NextResponse.json({ updated: body.ids.length });
    }
    case "follow_up": {
      check(await supabase.from("leads").update({ next_follow_up: body.date }).in("id", body.ids));
      return NextResponse.json({ updated: body.ids.length });
    }
    case "add_to_list": {
      let listId = body.listId;
      if (!listId) {
        if (!body.newListName) throw new HttpError(400, "Pick a list or enter a new list name");
        const { data, error } = await supabase.from("lists").insert({ name: body.newListName }).select("id").single();
        if (error) {
          if (error.code === "23505") throw new HttpError(409, "A list with that name already exists");
          throw new HttpError(500, error.message);
        }
        listId = data.id;
      }
      check(
        await supabase
          .from("list_leads")
          .upsert(body.ids.map((lead_id) => ({ list_id: listId!, lead_id })), { onConflict: "list_id,lead_id", ignoreDuplicates: true }),
      );
      return NextResponse.json({ updated: body.ids.length, listId });
    }
    case "remove_from_list": {
      check(await supabase.from("list_leads").delete().eq("list_id", body.listId).in("lead_id", body.ids));
      return NextResponse.json({ updated: body.ids.length });
    }
    case "delete": {
      check(await supabase.from("leads").delete().in("id", body.ids));
      return NextResponse.json({ deleted: body.ids.length });
    }
    case "re_qualify": {
      check(await supabase.from("leads").update({ qualify_status: "pending", qualify_attempts: 0 }).in("id", body.ids));
      return NextResponse.json({ updated: body.ids.length });
    }
    case "dnc": {
      const reason = body.reason ?? "Do not contact";
      const leads = check(await supabase.from("leads").select("id, emails, domain, phone_normalized, whatsapp").in("id", body.ids)) ?? [];
      check(await supabase.from("leads").update({ do_not_contact: true, dnc_reason: reason }).in("id", body.ids));
      const rows = leads.flatMap((l) => [
        ...l.emails.map((value) => ({ kind: "email", value, reason })),
        ...(l.domain ? [{ kind: "domain", value: l.domain, reason }] : []),
        ...[l.phone_normalized, l.whatsapp].filter((v): v is string => !!v).map((value) => ({ kind: "phone", value, reason })),
      ]);
      if (rows.length) check(await supabase.from("suppressions").upsert(rows, { onConflict: "kind,value", ignoreDuplicates: true }));
      return NextResponse.json({ updated: body.ids.length });
    }
    case "re_enrich": {
      check(
        await supabase
          .from("leads")
          .update({ enrichment_status: "pending", enrichment_attempts: 0, enrichment_error: null })
          .in("id", body.ids)
          .not("website", "is", null),
      );
      return NextResponse.json({ updated: body.ids.length });
    }
  }
});
