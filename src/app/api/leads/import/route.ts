import { NextResponse } from "next/server";
import { dialFor } from "@/lib/countries";
import { z } from "zod";
import { check, HttpError, parseJson, requireUser, route } from "@/lib/api";
import { saveLeads } from "@/lib/leads";
import { finalizeLead, socialHandleToUrl, type NormalizedLead } from "@/lib/normalize";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RawLeadSchema = z.object({
  name: z.string().max(300).nullable().optional(),
  kind: z.string().max(20).nullable().optional(),
  type: z.string().max(200).nullable().optional(),
  location: z.string().max(200).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  phone: z.string().max(100).nullable().optional(),
  phones: z.array(z.string().max(100)).max(10).optional(),
  whatsapp: z.string().max(200).nullable().optional(),
  emails: z.union([z.array(z.string().max(200)).max(20), z.string().max(1000)]).nullable().optional(),
  website: z.string().max(500).nullable().optional(),
  instagram: z.string().max(300).nullable().optional(),
  facebook: z.string().max(300).nullable().optional(),
  linkedin: z.string().max(300).nullable().optional(),
  x: z.string().max(300).nullable().optional(),
  bio: z.string().max(3000).nullable().optional(),
  rating: z.union([z.number(), z.string()]).nullable().optional(),
  review_count: z.union([z.number(), z.string()]).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});

const Body = z.object({
  source: z.enum(["paste", "csv", "manual"]),
  leads: z.array(RawLeadSchema).min(1).max(1000),
  defaultType: z.string().max(100).nullable().optional(),
  defaultLocation: z.string().max(120).nullable().optional(),
  listId: z.string().uuid().nullable().optional(),
});

/** Save leads from Paste and extract, CSV import or manual entry, with dedupe. */
export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const settings = await getSettings(supabase);
  const { data: dirs } = await supabase.from("directory_sources").select("domain");
  const blockedDomains = (dirs ?? []).map((d) => d.domain);

  const normalized: NormalizedLead[] = [];
  let skipped = 0;
  for (const raw of body.leads) {
    const emails = typeof raw.emails === "string" ? raw.emails.split(/[;,\s]+/) : raw.emails ?? [];
    const lead = finalizeLead(
      {
        name: raw.name,
        kind: raw.kind,
        type: raw.type,
        location: raw.location,
        address: raw.address,
        phone: raw.phone,
        phones: raw.phones,
        whatsapp: raw.whatsapp,
        emails,
        website: raw.website,
        socialUrls: [
          socialHandleToUrl("instagram", raw.instagram),
          socialHandleToUrl("facebook", raw.facebook),
          socialHandleToUrl("linkedin", raw.linkedin),
          socialHandleToUrl("x", raw.x),
        ],
        bio: raw.bio,
        rating: raw.rating,
        review_count: raw.review_count,
        sources: [body.source],
      },
      {
        countryCode: dialFor(raw.location ?? body.defaultLocation, settings.default_country_code),
        blockedDomains,
        defaultType: body.defaultType ?? null,
        defaultLocation: body.defaultLocation ?? null,
      },
    );
    if (lead) normalized.push(lead);
    else skipped++;
  }

  if (normalized.length === 0) {
    throw new HttpError(400, "None of the rows had a name plus at least one phone, email, website or social profile.");
  }

  const result = await saveLeads(supabase, normalized);

  // Notes from CSV go onto new leads only, so existing notes are never overwritten
  const notesByName = new Map(body.leads.filter((l) => l.notes && l.name).map((l) => [l.name!.trim(), l.notes!]));
  if (notesByName.size && result.newIds.length) {
    const { data: created } = await supabase.from("leads").select("id, name").in("id", result.newIds);
    for (const c of created ?? []) {
      const note = notesByName.get(c.name);
      if (note) await supabase.from("leads").update({ notes: note }).eq("id", c.id);
    }
  }

  if (body.listId && result.ids.length) {
    check(
      await supabase
        .from("list_leads")
        .upsert(result.ids.map((lead_id) => ({ list_id: body.listId!, lead_id })), { onConflict: "list_id,lead_id", ignoreDuplicates: true }),
    );
  }

  return NextResponse.json({
    new_count: result.new_count,
    merged_count: result.merged_count,
    failed_count: result.failed_count,
    skipped,
    errors: result.errors.slice(0, 20),
  });
});
