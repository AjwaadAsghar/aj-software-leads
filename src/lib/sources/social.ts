import "server-only";
import {
  extractEmails,
  extractPhones,
  extractWhatsApp,
  finalizeLead,
  inferKind,
  normalizeSocialUrl,
  type NormalizedLead,
} from "@/lib/normalize";
import type { SerperRequest, SerperSearchResponse } from "@/lib/serper";
import { SerperError } from "@/lib/serper";
import { cleanTitle } from "./text";
import type { DiscoveryInput, DiscoverySource, SocialSearchPlatform } from "./types";

/**
 * Finds public social profiles through Google (Serper) site: searches only.
 * It never visits or logs into the platforms themselves.
 */

export const SOCIAL_SEARCH_PLATFORMS: { id: SocialSearchPlatform; label: string; site: string }[] = [
  { id: "instagram", label: "Instagram", site: "instagram.com" },
  { id: "facebook", label: "Facebook", site: "facebook.com" },
  { id: "linkedin_company", label: "LinkedIn companies", site: "linkedin.com/company" },
  { id: "linkedin_in", label: "LinkedIn people", site: "linkedin.com/in" },
  { id: "x", label: "X", site: "x.com" },
];

function platformOf(input: DiscoveryInput) {
  const id = input.params?.platform as SocialSearchPlatform | undefined;
  return SOCIAL_SEARCH_PLATFORMS.find((p) => p.id === id) ?? SOCIAL_SEARCH_PLATFORMS[0];
}

function socialRequest(site: string, type: string, location: string, gl: string, page: number): SerperRequest {
  return { endpoint: "search", body: { q: `site:${site} ${type} ${location}`, gl, hl: "en", num: 10, page } };
}

export const socialSource: DiscoverySource = {
  id: "social",
  label: "Social profiles",
  description: "Google site: searches on Instagram, Facebook, LinkedIn and X. Reads only the public search snippet.",
  split(input) {
    const platforms = (input.params?.platforms ?? "instagram,facebook,linkedin_company,linkedin_in,x")
      .split(",")
      .filter((p) => SOCIAL_SEARCH_PLATFORMS.some((s) => s.id === p));
    return input.types.flatMap((type) =>
      platforms.map((platform) => ({ ...input, types: [type], params: { platform } })),
    );
  },
  unitLabel: (input) => `${platformOf(input).label}: ${input.types[0]}`,
  plannedRequests(input) {
    const units = input.params?.platform ? [input] : this.split(input, { directories: [] });
    return units.flatMap((u) =>
      u.types.flatMap((type) =>
        Array.from({ length: u.depth }, (_, i) => socialRequest(platformOf(u).site, type, u.location, u.gl, i + 1)),
      ),
    );
  },

  async discover(input, ctx) {
    const platform = platformOf(input);
    const leads: NormalizedLead[] = [];
    const warnings: string[] = [];
    let skipped = 0;

    for (const type of input.types) {
      for (let page = 1; page <= input.depth; page++) {
        let res: SerperSearchResponse;
        try {
          res = await ctx.serper.request<SerperSearchResponse>(
            socialRequest(platform.site, type, input.location, input.gl, page),
          );
        } catch (e) {
          if (page === 1 || (e instanceof SerperError && (e.kind === "auth" || e.kind === "credits"))) throw e;
          warnings.push(`${platform.label} page ${page} failed: ${(e as Error).message}`);
          break;
        }

        const organic = res.organic ?? [];
        for (const r of organic) {
          const profile = normalizeSocialUrl(r.link);
          // Posts, reels, groups and share links are not profiles
          if (!profile) {
            skipped++;
            continue;
          }
          const snippet = r.snippet ?? "";
          const name = cleanTitle(r.title) || profile.handle;
          const lead = finalizeLead(
            {
              name,
              kind: profile.isPerson ? "individual" : inferKind(type, name),
              type,
              location: input.location,
              bio: snippet,
              socials: { [profile.platform]: profile.url },
              emails: extractEmails(snippet),
              phones: extractPhones(snippet, input.countryCode),
              whatsapp: extractWhatsApp(snippet, input.countryCode),
              sources: [`social:${profile.platform}`],
              source_urls: [r.link],
            },
            { countryCode: input.countryCode, blockedDomains: ctx.blockedDomains },
          );
          if (lead) leads.push(lead);
        }
        if (organic.length < 10) break;
      }
    }
    if (skipped) warnings.push(`${platform.label}: skipped ${skipped} results that were posts or groups, not profiles`);
    return { leads, warnings };
  },
};
