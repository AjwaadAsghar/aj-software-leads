import "server-only";
import { extractEmails, extractPhones, extractWhatsApp, finalizeLead, normalizeDomain, type NormalizedLead } from "@/lib/normalize";
import type { SerperRequest, SerperSearchResponse } from "@/lib/serper";
import { SerperError } from "@/lib/serper";
import { placeToLead } from "./maps";
import { cleanTitle, looksLikeListicle } from "./text";
import { perType, type DiscoverySource } from "./types";

function webRequest(type: string, location: string, gl: string, page: number): SerperRequest {
  return { endpoint: "search", body: { q: `${type} ${location}`, gl, hl: "en", num: 10, page } };
}

export const webSource: DiscoverySource = {
  id: "web",
  label: "Web search",
  description: "Serper Google search to catch businesses that are not on Maps. Skips social sites, directories and \"top 10\" articles.",
  split: perType,
  unitLabel: (input) => `Web: ${input.types[0]}`,
  plannedRequests: (input) =>
    input.types.flatMap((type) =>
      Array.from({ length: input.depth }, (_, i) => webRequest(type, input.location, input.gl, i + 1)),
    ),

  async discover(input, ctx) {
    const leads: NormalizedLead[] = [];
    const warnings: string[] = [];
    let skipped = 0;

    for (const type of input.types) {
      for (let page = 1; page <= input.depth; page++) {
        let res: SerperSearchResponse;
        try {
          res = await ctx.serper.request<SerperSearchResponse>(webRequest(type, input.location, input.gl, page));
        } catch (e) {
          if (page === 1 || (e instanceof SerperError && (e.kind === "auth" || e.kind === "credits"))) throw e;
          warnings.push(`Web page ${page} for "${type}" failed: ${(e as Error).message}`);
          break;
        }

        // Local pack results carry a cid, so they dedupe against Maps leads
        for (const p of res.places ?? []) {
          const lead = placeToLead(p, {
            type,
            location: input.location,
            countryCode: input.countryCode,
            blockedDomains: ctx.blockedDomains,
            source: "web",
          });
          if (lead) leads.push(lead);
        }

        const organic = res.organic ?? [];
        for (const r of organic) {
          const domain = normalizeDomain(r.link, ctx.blockedDomains);
          if (!domain || looksLikeListicle(r.title)) {
            skipped++;
            continue;
          }
          const snippet = r.snippet ?? "";
          const lead = finalizeLead(
            {
              name: cleanTitle(r.title),
              type,
              location: input.location,
              website: r.link,
              bio: snippet,
              emails: extractEmails(snippet),
              phones: extractPhones(snippet, input.countryCode),
              whatsapp: extractWhatsApp(snippet, input.countryCode),
              sources: ["web"],
            },
            { countryCode: input.countryCode, blockedDomains: ctx.blockedDomains },
          );
          if (lead) leads.push(lead);
        }
        if (organic.length < 10) break;
      }
    }
    if (skipped) warnings.push(`Skipped ${skipped} results that were articles, directories or social pages`);
    return { leads, warnings };
  },
};
