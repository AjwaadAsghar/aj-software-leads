import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import { dedupeBatch, type NormalizedLead } from "@/lib/normalize";

export interface SaveResult {
  new_count: number;
  merged_count: number;
  failed_count: number;
  ids: string[];
  newIds: string[];
  errors: string[];
}

interface MergeResponse {
  results: ({ id: string; is_new: boolean } | { error: string; name?: string })[];
  new_count: number;
  merged_count: number;
  failed_count: number;
}

/**
 * Upsert leads through the merge_leads database function. Duplicates within the
 * batch are collapsed first; duplicates against the database are merged into the
 * existing record (new contact info and the extra source are added, status untouched).
 */
export async function saveLeads(
  supabase: SupabaseClient<Database>,
  leads: NormalizedLead[],
  searchId: string | null = null,
): Promise<SaveResult> {
  const batch = dedupeBatch(leads);
  const out: SaveResult = { new_count: 0, merged_count: 0, failed_count: 0, ids: [], newIds: [], errors: [] };

  for (let i = 0; i < batch.length; i += 200) {
    const chunk = batch.slice(i, i + 200);
    const { data, error } = await supabase.rpc("merge_leads", {
      items: chunk as unknown as Json,
      ...(searchId ? { p_search_id: searchId } : {}),
    });
    if (error) throw new Error(`Saving leads failed: ${error.message}`);
    const res = data as unknown as MergeResponse;
    out.new_count += res.new_count;
    out.merged_count += res.merged_count;
    out.failed_count += res.failed_count;
    for (const r of res.results) {
      if ("id" in r) {
        out.ids.push(r.id);
        if (r.is_new) out.newIds.push(r.id);
      } else {
        out.errors.push(`${r.name ?? "Lead"}: ${r.error}`);
      }
    }
  }
  return out;
}

/** Columns returned to the Leads table (excludes the tsvector). */
export const LEAD_COLUMNS =
  "id,name,kind,type,location,address,phone,phone_normalized,whatsapp,emails,website,domain,socials,bio,rating,review_count,sources,source_urls,cid,maps_url,status,notes,next_follow_up,enrichment_status,enrichment_error,first_search_id,last_activity_at,created_at,updated_at,qualify_status,qualify_score,qualify_reason,qualify_category,qualify_size,qualify_signals,primary_email,email_quality,do_not_contact,dnc_reason";
