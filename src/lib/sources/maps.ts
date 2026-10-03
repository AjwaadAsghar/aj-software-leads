import "server-only";
import { finalizeLead, type NormalizedLead } from "@/lib/normalize";
import type { SerperMapsResponse, SerperPlace, SerperRequest } from "@/lib/serper";
import { SerperError } from "@/lib/serper";
import { perType, type DiscoverySource } from "./types";

function mapsRequest(type: string, location: string, gl: string, page: number): SerperRequest {
  return { endpoint: "maps", body: { q: `${type} in ${location}`, gl, hl: "en", page } };
}

function placesRequest(type: string, location: string, gl: string, page: number): SerperRequest {
  return { endpoint: "places", body: { q: `${type} in ${location}`, gl, hl: "en", page } };
}

export function placeToLead(
  p: SerperPlace,
  ctx: { type: string; location: string; countryCode: string; blockedDomains: string[]; source: string },
): NormalizedLead | null {
  return finalizeLead(
    {
      name: p.title,
      type: ctx.type,
      location: ctx.location,
      address: p.address,
      phone: p.phoneNumber,
      website: p.website,
      rating: p.rating,
      review_count: p.ratingCount,
      cid: p.cid,
      maps_url: p.cid ? `https://www.google.com/maps?cid=${p.cid}` : null,
      bio: p.description ?? (p.type || p.category ? `${p.type ?? p.category} on Google Maps` : null),
      sources: [ctx.source],
    },
    { countryCode: ctx.countryCode, blockedDomains: ctx.blockedDomains },
  );
}

export const mapsSource: DiscoverySource = {
  id: "maps",
  label: "Google Maps",
  description: "Serper Maps search for \"{type} in {location}\". Name, address, phone, website, rating, reviews.",
  split: perType,
  unitLabel: (input) => `Maps: ${input.types[0]}`,
  plannedRequests: (input) =>
    input.types.flatMap((type) =>
      Array.from({ length: input.depth }, (_, i) => mapsRequest(type, input.location, input.gl, i + 1)),
    ),

  async discover(input, ctx) {
    const leads: NormalizedLead[] = [];
    const warnings: string[] = [];

    for (const type of input.types) {
      let useEndpoint: "maps" | "places" = "maps";
      for (let page = 1; page <= input.depth; page++) {
        let places: SerperPlace[] = [];
        try {
          const req = useEndpoint === "maps"
            ? mapsRequest(type, input.location, input.gl, page)
            : placesRequest(type, input.location, input.gl, page);
          const res = await ctx.serper.request<SerperMapsResponse>(req);
          places = res.places ?? [];
          // The Maps endpoint occasionally returns nothing without coordinates; Places is the fallback
          if (page === 1 && places.length === 0 && useEndpoint === "maps") {
            useEndpoint = "places";
            const fallback = await ctx.serper.request<SerperMapsResponse>(placesRequest(type, input.location, input.gl, 1));
            places = fallback.places ?? [];
          }
        } catch (e) {
          if (e instanceof SerperError && (e.kind === "auth" || e.kind === "credits")) throw e;
          if (page === 1) throw e;
          warnings.push(`Maps page ${page} for "${type}" failed: ${(e as Error).message}`);
          break;
        }

        for (const p of places) {
          const lead = placeToLead(p, {
            type,
            location: input.location,
            countryCode: input.countryCode,
            blockedDomains: ctx.blockedDomains,
            source: "maps",
          });
          if (lead) leads.push(lead);
        }
        // Fewer than a full page means there are no more results
        if (places.length < 10) break;
      }
    }
    return { leads, warnings };
  },
};
