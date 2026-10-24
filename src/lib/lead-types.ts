import type { Tables } from "@/types/database";
import type { Socials } from "./constants";

/** A lead as returned by the API (no full text search column). */
export type Lead = Omit<
  Tables<"leads">,
  "fts" | "enrichment_attempts" | "enrichment_started_at" | "enriched_at" | "socials" | "site_text" | "qualify_attempts" | "qualify_started_at" | "qualified_at"
> & { socials: Socials };

export type Activity = Tables<"activities">;
export type LeadList = Tables<"lists"> & { lead_count?: number };
export type SavedSearch = Tables<"saved_searches">;
export type SearchRow = Tables<"searches">;
export type DirectorySource = Tables<"directory_sources">;

export interface LeadFilters {
  q?: string;
  locations?: string[];
  types?: string[];
  statuses?: string[];
  kinds?: string[];
  sources?: string[];
  lists?: string[];
  enrichment?: string[];
  qualify?: string[];
  score_min?: number;
  dnc?: boolean;
  has_email?: boolean;
  has_phone?: boolean;
  has_whatsapp?: boolean;
  has_social?: boolean;
  rating_min?: number;
  rating_max?: number;
  added_from?: string;
  added_to?: string;
  search_id?: string;
  follow_up?: "due" | "scheduled" | "none";
}

export interface FacetValue {
  value: string;
  count: number;
}

export interface Facets {
  total: number;
  statuses: FacetValue[];
  kinds: FacetValue[];
  enrichment: FacetValue[];
  qualify: FacetValue[];
  dnc: number;
  locations: FacetValue[];
  types: FacetValue[];
  sources: FacetValue[];
  lists: FacetValue[];
  has_email: number;
  has_phone: number;
  has_whatsapp: number;
  has_social: number;
}

/** Drop empty values so the filter JSON stays small and stable. */
export function cleanFilters(f: LeadFilters): LeadFilters {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as LeadFilters;
}

export function countActiveFilters(f: LeadFilters) {
  return Object.keys(cleanFilters(f)).length;
}
