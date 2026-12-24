import "server-only";
import { dialFor } from "@/lib/countries";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json, Tables } from "@/types/database";
import { fetchPage, parsePage, type PageContacts } from "@/lib/fetch-page";
import type { Socials } from "@/lib/constants";
import { hostOf } from "@/lib/normalize";
import { checkSite, formatSiteCheck } from "@/lib/site-check";
import { ENRICH_BATCH_SIZE } from "@/lib/constants";

/**
 * Website enrichment. For each lead with a website, fetch the homepage plus a
 * contact and an about page, then extract emails, WhatsApp, phones and social
 * links. The leads table is the queue (enrichment_status), so each API call
 * only handles a small batch and never runs into serverless time limits.
 */

const FETCH_TIMEOUT = 6000;

interface EnrichPatch {
  emails: string[];
  whatsapp: string | null;
  phone: string | null;
  phone_normalized: string | null;
  socials: Socials;
  source_urls: string[];
  /** Short homepage and about text for qualification (stored separately, not merged) */
  site_text: string;
}

function pickPageLink(contacts: PageContacts, host: string, words: RegExp) {
  return contacts.links.find((l) => {
    const h = hostOf(l.href);
    if (h !== host) return false;
    return words.test(l.text) || words.test(new URL(l.href).pathname);
  })?.href;
}

export async function enrichOne(
  lead: Pick<Tables<"leads">, "id" | "website" | "phone_normalized">,
  countryCode: string,
): Promise<{ ok: true; patch: EnrichPatch } | { ok: false; error: string }> {
  if (!lead.website) return { ok: false, error: "No website" };
  const home = await fetchPage(lead.website, { timeoutMs: FETCH_TIMEOUT });
  if (!home.ok) return { ok: false, error: home.message };

  const host = hostOf(home.finalUrl) ?? hostOf(lead.website) ?? "";
  const homeContacts = parsePage(home.html, home.finalUrl, countryCode, true);
  const origin = new URL(home.finalUrl).origin;

  // Prefer the site's own contact/about links, fall back to /contact and /about
  const contactUrl = pickPageLink(homeContacts, host, /contact|get in touch|reach us/i) ?? `${origin}/contact`;
  const aboutUrl = pickPageLink(homeContacts, host, /about/i) ?? `${origin}/about`;

  const htmls: string[] = [home.html];
  const extra = await Promise.all(
    [...new Set([contactUrl, aboutUrl])].map(async (url) => {
      const page = await fetchPage(url, { timeoutMs: FETCH_TIMEOUT });
      if (!page.ok && page.reason === "not_found" && url === `${origin}/contact`) {
        const alt = await fetchPage(`${origin}/contact-us`, { timeoutMs: FETCH_TIMEOUT });
        if (!alt.ok) return null;
        htmls.push(alt.html);
        return parsePage(alt.html, alt.finalUrl, countryCode, true);
      }
      if (!page.ok) return null;
      htmls.push(page.html);
      return parsePage(page.html, page.finalUrl, countryCode, true);
    }),
  );

  const all = [homeContacts, ...extra.filter((x): x is PageContacts => !!x)];
  const siteCheck = checkSite(
    { htmls, texts: all.map((c) => `${c.title}. ${c.text}`), links: all.flatMap((c) => c.links) },
    host.replace(/^www\./, ""),
  );
  const emails = [...new Set(all.flatMap((c) => c.emails))].slice(0, 10);
  const phones = [...new Set(all.flatMap((c) => c.phones))];
  const whatsapp = all.map((c) => c.whatsapp).find(Boolean) ?? null;
  const socials: Socials = {};
  for (const c of all) for (const [k, v] of Object.entries(c.socials)) socials[k as keyof Socials] ??= v;

  const firstPhone = lead.phone_normalized ? null : phones[0] ?? null;
  const clip = (t: string, n: number) => t.replace(/\s+/g, " ").trim().slice(0, n);
  const siteText = [
    formatSiteCheck(siteCheck),
    clip(`${homeContacts.title}. ${homeContacts.text}`, 2500),
    ...extra.filter((x): x is PageContacts => !!x).map((c) => clip(`${c.title}. ${c.text}`, 1000)),
  ].join("\n\n");
  return {
    ok: true,
    patch: {
      emails,
      whatsapp,
      phone: firstPhone,
      phone_normalized: firstPhone,
      socials,
      source_urls: [],
      site_text: siteText,
    },
  };
}

export interface BatchResult {
  processed: number;
  enriched: number;
  failed: number;
  results: { id: string; ok: boolean; error?: string }[];
}

async function getCountryCode(supabase: SupabaseClient<Database>) {
  const { data } = await supabase.from("settings").select("default_country_code").eq("id", 1).maybeSingle();
  return data?.default_country_code || "971";
}

/** Claim and enrich one small batch. Safe to call concurrently. */
export async function processEnrichmentBatch(
  supabase: SupabaseClient<Database>,
  limit = ENRICH_BATCH_SIZE,
): Promise<BatchResult> {
  const { data: claimed, error } = await supabase.rpc("claim_enrichment_batch", { p_limit: limit });
  if (error) throw new Error(`Could not claim leads: ${error.message}`);
  const leads = claimed ?? [];
  const defaultCode = await getCountryCode(supabase);

  const results = await Promise.all(
    leads.map(async (lead) => {
      try {
        const r = await enrichOne(lead, dialFor(lead.location, defaultCode));
        const { error: completeError } = await supabase.rpc("complete_enrichment", {
          p_id: lead.id,
          p: (r.ok ? r.patch : {}) as unknown as Json,
          p_ok: r.ok,
          p_error: r.ok ? undefined : r.error,
        });
        if (completeError) throw new Error(completeError.message);
        if (r.ok && r.patch.site_text) await supabase.from("leads").update({ site_text: r.patch.site_text }).eq("id", lead.id);
        return { id: lead.id, ok: r.ok, error: r.ok ? undefined : r.error };
      } catch (e) {
        const msg = (e as Error).message;
        await supabase.rpc("complete_enrichment", { p_id: lead.id, p: {} as Json, p_ok: false, p_error: msg });
        return { id: lead.id, ok: false, error: msg };
      }
    }),
  );

  return {
    processed: results.length,
    enriched: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}

export async function enrichmentCounts(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc("enrichment_counts");
  if (error) throw new Error(error.message);
  return data as unknown as Record<"pending" | "processing" | "enriched" | "failed" | "skipped", number>;
}
