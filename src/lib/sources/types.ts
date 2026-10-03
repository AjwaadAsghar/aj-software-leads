import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import type { NormalizedLead } from "@/lib/normalize";
import type { SerperClient, SerperRequest } from "@/lib/serper";

/**
 * Common interface for every discovery source.
 *
 * Input: a location and target types. Output: normalized leads.
 * To add a new source, implement DiscoverySource and register it in
 * src/lib/sources/index.ts. Nothing else needs to change.
 */

export type SourceId = "maps" | "web" | "social" | "directories";

export type SocialSearchPlatform = "instagram" | "x" | "linkedin_in" | "linkedin_company" | "facebook";

export interface DiscoveryInput {
  location: string;
  types: string[];
  /** Pages per query. 1 page = 10 results = 1 Serper credit. */
  depth: number;
  /** Serper country code, e.g. "ae" */
  gl: string;
  /** Default phone country code, e.g. "971" */
  countryCode: string;
  /** Source specific options, e.g. { platform: "instagram" } or { directoryId } */
  params?: Record<string, string>;
}

export interface SourceContext {
  supabase: SupabaseClient<Database>;
  serper: SerperClient;
  directories: Tables<"directory_sources">[];
  /** Domains that must never be treated as a lead's own website */
  blockedDomains: string[];
}

export interface DiscoveryResult {
  leads: NormalizedLead[];
  /** Non fatal problems: blocked pages, failed pages, skipped results */
  warnings: string[];
}

export interface DiscoverySource {
  id: SourceId;
  label: string;
  description: string;
  /**
   * Split one search into units small enough for one serverless call.
   * Default: one unit per target type.
   */
  split(input: DiscoveryInput, ctx: Pick<SourceContext, "directories">): DiscoveryInput[];
  /** Human readable label for one unit, shown in search progress */
  unitLabel(input: DiscoveryInput, ctx: Pick<SourceContext, "directories">): string;
  /** Every Serper request this unit may make, for credit estimates */
  plannedRequests(input: DiscoveryInput, ctx: Pick<SourceContext, "directories">): SerperRequest[];
  discover(input: DiscoveryInput, ctx: SourceContext): Promise<DiscoveryResult>;
}

export function perType(input: DiscoveryInput): DiscoveryInput[] {
  return input.types.map((type) => ({ ...input, types: [type] }));
}
