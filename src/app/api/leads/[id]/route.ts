import { NextResponse } from "next/server";
import { dialFor } from "@/lib/countries";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { LEAD_COLUMNS } from "@/lib/leads";
import { STATUS_LABEL } from "@/lib/constants";
import { cleanEmail, normalizeDomain, normalizePhone, normalizeSocialUrl, normalizeWebsite, whatsappFromUrl } from "@/lib/normalize";
import type { TablesUpdate } from "@/types/database";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const [lead, activities, lists] = await Promise.all([
    supabase.from("leads").select(LEAD_COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("activities").select("*").eq("lead_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("list_leads").select("list_id, lists(id, name)").eq("lead_id", id),
  ]);
  if (lead.error) throw new HttpError(500, lead.error.message);
  if (!lead.data) throw new HttpError(404, "Lead not found");
  return NextResponse.json({
    lead: lead.data,
    activities: activities.data ?? [],
    lists: (lists.data ?? []).map((l) => l.lists).filter(Boolean),
  });
});

const Patch = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(["business", "individual"]).optional(),
  type: z.string().trim().max(100).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  whatsapp: z.string().trim().max(60).nullable().optional(),
  emails: z.array(z.string()).max(20).optional(),
  website: z.string().trim().max(300).nullable().optional(),
  socials: z.record(z.enum(["instagram", "facebook", "linkedin", "x"]), z.string().nullable()).optional(),
  bio: z.string().max(2000).nullable().optional(),
  status: z.enum(["new", "contacted", "replied", "demo_booked", "trial", "won", "lost"]).optional(),
  notes: z.string().max(20000).nullable().optional(),
  next_follow_up: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  do_not_contact: z.boolean().optional(),
  dnc_reason: z.string().max(300).nullable().optional(),
});

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const body = await parseJson(req, Patch);

  const current = check(await supabase.from("leads").select("status, location, socials, phone_normalized, whatsapp, emails, domain, do_not_contact").eq("id", id).maybeSingle());
  if (!current) throw new HttpError(404, "Lead not found");

  const { data: settings } = await supabase.from("settings").select("default_country_code").eq("id", 1).maybeSingle();
  const cc = dialFor(body.location ?? current.location, settings?.default_country_code || "971");

  const update: TablesUpdate<"leads"> = {};
  for (const key of ["name", "kind", "type", "location", "address", "bio", "status", "notes", "next_follow_up", "do_not_contact", "dnc_reason"] as const) {
    if (body[key] !== undefined) (update as Record<string, unknown>)[key] = body[key] === "" ? null : body[key];
  }
  if (body.phone !== undefined) {
    update.phone = body.phone || null;
    update.phone_normalized = normalizePhone(body.phone, cc);
  }
  if (body.whatsapp !== undefined) {
    update.whatsapp = body.whatsapp ? normalizePhone(body.whatsapp, cc) ?? whatsappFromUrl(body.whatsapp, cc) : null;
  }
  if (body.emails !== undefined) {
    update.emails = [...new Set(body.emails.map((e) => cleanEmail(e)).filter((e): e is string => !!e))];
  }
  if (body.website !== undefined) {
    update.website = body.website ? normalizeWebsite(body.website) : null;
    update.domain = body.website ? normalizeDomain(body.website) : null;
    if (update.website && update.domain) {
      update.enrichment_status = "pending";
      update.qualify_status = "pending";
    }
  }
  if (body.socials !== undefined) {
    const socials = { ...((current.socials as Record<string, string>) ?? {}) };
    for (const [k, v] of Object.entries(body.socials)) {
      if (!v) delete socials[k];
      else {
        const p = normalizeSocialUrl(v);
        if (!p || p.platform !== k) throw new HttpError(400, `That does not look like a ${k} profile URL`);
        socials[k] = p.url;
      }
    }
    update.socials = socials;
  }

  const { data, error } = await supabase.from("leads").update(update).eq("id", id).select(LEAD_COLUMNS).single();
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "Another lead already has that website or social profile.");
    throw new HttpError(500, error.message);
  }

  // Do not contact: also suppress every identity, so the business stays blocked if it is found again
  if (body.do_not_contact === true && !current.do_not_contact) {
    const reason = body.dnc_reason ?? "Do not contact";
    const rows = [
      ...data.emails.map((value) => ({ kind: "email", value, reason })),
      ...(data.domain ? [{ kind: "domain", value: data.domain, reason }] : []),
      ...[data.phone_normalized, data.whatsapp].filter((v): v is string => !!v).map((value) => ({ kind: "phone", value, reason })),
    ];
    if (rows.length) await supabase.from("suppressions").upsert(rows, { onConflict: "kind,value", ignoreDuplicates: true });
    await supabase.from("activities").insert({ lead_id: id, kind: "note", text: `Marked do not contact: ${reason}` });
  }

  if (body.status && body.status !== current.status) {
    await supabase.from("activities").insert({
      lead_id: id,
      kind: "status_change",
      text: `${STATUS_LABEL[current.status]} to ${STATUS_LABEL[body.status]}`,
    });
  }
  return NextResponse.json({ lead: data });
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  check(await supabase.from("leads").delete().eq("id", id));
  return NextResponse.json({ ok: true });
});
