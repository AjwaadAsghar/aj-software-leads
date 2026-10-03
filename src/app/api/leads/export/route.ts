import Papa from "papaparse";
import { z } from "zod";
import { HttpError, parseJson, requireUser, route } from "@/lib/api";
import { LEAD_COLUMNS } from "@/lib/leads";
import { cleanFilters, type Lead, type LeadFilters } from "@/lib/lead-types";
import { STATUS_LABEL } from "@/lib/constants";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";

const Body = z.object({
  ids: z.array(z.string().uuid()).max(10000).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
});

const MAX_ROWS = 20000;

export const POST = route(async (req: Request) => {
  const { supabase } = await requireUser();
  const body = await parseJson(req, Body);
  const rows: Lead[] = [];

  if (body.ids?.length) {
    for (let i = 0; i < body.ids.length; i += 500) {
      const { data, error } = await supabase.from("leads").select(LEAD_COLUMNS).in("id", body.ids.slice(i, i + 500));
      if (error) throw new HttpError(500, error.message);
      rows.push(...((data ?? []) as unknown as Lead[]));
    }
  } else {
    const f = cleanFilters((body.filters ?? {}) as LeadFilters) as Json;
    for (let from = 0; from < MAX_ROWS; from += 1000) {
      const { data, error } = await supabase
        .rpc("search_leads", { f })
        .select(LEAD_COLUMNS)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + 999);
      if (error) throw new HttpError(500, error.message);
      rows.push(...((data ?? []) as unknown as Lead[]));
      if (!data || data.length < 1000) break;
    }
  }

  const csv = Papa.unparse(
    rows.map((l) => ({
      Name: l.name,
      Kind: l.kind,
      Type: l.type ?? "",
      Location: l.location ?? "",
      Address: l.address ?? "",
      Phone: l.phone_normalized ?? l.phone ?? "",
      WhatsApp: l.whatsapp ?? "",
      Emails: l.emails.join("; "),
      Website: l.website ?? "",
      Instagram: l.socials?.instagram ?? "",
      Facebook: l.socials?.facebook ?? "",
      LinkedIn: l.socials?.linkedin ?? "",
      X: l.socials?.x ?? "",
      Rating: l.rating ?? "",
      Reviews: l.review_count ?? "",
      Status: STATUS_LABEL[l.status],
      "Next follow up": l.next_follow_up ?? "",
      Sources: l.sources.join("; "),
      "Maps URL": l.maps_url ?? "",
      Bio: l.bio ?? "",
      Notes: l.notes ?? "",
      "Date added": l.created_at.slice(0, 10),
    })),
  );

  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
