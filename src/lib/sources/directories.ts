import "server-only";
import { extractLeadsFromText, extractedToRaw } from "@/lib/ai";
import { fetchPage, parsePage } from "@/lib/fetch-page";
import { finalizeLead, hostOf, type NormalizedLead } from "@/lib/normalize";
import type { SerperOrganic, SerperRequest, SerperSearchResponse } from "@/lib/serper";
import { SerperError } from "@/lib/serper";
import type { Tables } from "@/types/database";
import type { DiscoveryInput, DiscoverySource } from "./types";

/**
 * Directories and marketplaces (Edarabia, Yellow Pages, Superprof, ...).
 * 1. Serper site: search finds listing pages for the type and location.
 * 2. Public listing pages are fetched server side, respecting robots.txt.
 * 3. Claude Haiku extracts structured leads from the page text, since every
 *    directory has a different HTML structure.
 * Pages that block bots fall back to the search snippets only.
 */

const MAX_PAGES_PER_UNIT = 4;
/** Cost and latency guard: Haiku reads at most this many characters per page. */
const MAX_PAGE_CHARS = 40_000;

function dirOf(input: DiscoveryInput, directories: Tables<"directory_sources">[]) {
  return directories.find((d) => d.id === input.params?.directoryId) ?? null;
}

function cleanDomain(domain: string) {
  return domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
}

function dirRequest(domain: string, type: string, location: string, gl: string, page: number): SerperRequest {
  return { endpoint: "search", body: { q: `site:${cleanDomain(domain)} ${type} ${location}`, gl, hl: "en", num: 10, page } };
}

function fillPattern(pattern: string, type: string, location: string) {
  return pattern
    .replace(/\{query\}/g, encodeURIComponent(`${type} ${location}`))
    .replace(/\{type\}/g, encodeURIComponent(type))
    .replace(/\{location\}/g, encodeURIComponent(location));
}

export const directoriesSource: DiscoverySource = {
  id: "directories",
  label: "Directories",
  description: "Site searches on the directories in Settings, then reads the public listing pages with Claude Haiku.",
  split(input, ctx) {
    const wanted = input.params?.directoryIds?.split(",").filter(Boolean);
    const dirs = ctx.directories.filter((d) => d.enabled && (!wanted?.length || wanted.includes(d.id)));
    return input.types.flatMap((type) =>
      dirs.map((d) => ({ ...input, types: [type], params: { directoryId: d.id } })),
    );
  },
  unitLabel(input, ctx) {
    const dir = dirOf(input, ctx.directories);
    return `${dir?.name ?? "Directory"}: ${input.types[0]}`;
  },
  plannedRequests(input, ctx) {
    const units = input.params?.directoryId ? [input] : this.split(input, ctx);
    return units.flatMap((u) => {
      const dir = dirOf(u, ctx.directories);
      if (!dir) return [];
      return u.types.flatMap((type) =>
        Array.from({ length: u.depth }, (_, i) => dirRequest(dir.domain, type, u.location, u.gl, i + 1)),
      );
    });
  },

  async discover(input, ctx) {
    const dir = dirOf(input, ctx.directories);
    if (!dir) throw new Error("Directory source not found or disabled");
    const type = input.types[0];
    const domain = cleanDomain(dir.domain);
    const source = `directory:${domain}`;
    const warnings: string[] = [];

    // 1. Find listing pages
    const results: SerperOrganic[] = [];
    for (let page = 1; page <= input.depth; page++) {
      try {
        const res = await ctx.serper.request<SerperSearchResponse>(dirRequest(domain, type, input.location, input.gl, page));
        const organic = (res.organic ?? []).filter((r) => {
          const host = hostOf(r.link);
          return host === domain || host?.endsWith(`.${domain}`);
        });
        results.push(...organic);
        if ((res.organic ?? []).length < 10) break;
      } catch (e) {
        if (page === 1 || (e instanceof SerperError && (e.kind === "auth" || e.kind === "credits"))) throw e;
        warnings.push(`${dir.name} search page ${page} failed: ${(e as Error).message}`);
        break;
      }
    }

    const urls: string[] = [];
    if (dir.search_url_pattern) urls.push(fillPattern(dir.search_url_pattern, type, input.location));
    for (const r of results) if (!urls.includes(r.link)) urls.push(r.link);
    const toFetch = urls.slice(0, MAX_PAGES_PER_UNIT);
    if (toFetch.length === 0) {
      warnings.push(`${dir.name}: no listing pages found for "${type}"`);
      return { leads: [], warnings };
    }

    const blocked = [...ctx.blockedDomains, domain];
    const leads: NormalizedLead[] = [];
    const unreadable: SerperOrganic[] = [];

    // 2 + 3. Fetch pages in parallel and extract with Haiku
    const settled = await Promise.allSettled(
      toFetch.map(async (url) => {
        const page = await fetchPage(url, { timeoutMs: 8000 });
        if (!page.ok) {
          warnings.push(`${dir.name}: ${page.message} at ${url}`);
          const r = results.find((x) => x.link === url);
          if (r) unreadable.push(r);
          return;
        }
        const parsed = parsePage(page.html, page.finalUrl, input.countryCode, false);
        let text = `${parsed.title}\n${parsed.text}`;
        if (text.length > MAX_PAGE_CHARS) {
          text = text.slice(0, MAX_PAGE_CHARS);
          warnings.push(`${dir.name}: long page, read the first ${MAX_PAGE_CHARS / 1000}k characters of ${url}`);
        }
        const extracted = await extractLeadsFromText(text, {
          sourceDescription: `Listing page on the ${dir.name} directory (${url}). Ignore ${dir.name}'s own contact details.`,
          defaultType: type,
          location: input.location,
        });
        for (const e of extracted) {
          const lead = finalizeLead(
            { ...extractedToRaw(e), sources: [source], source_urls: [url] },
            { countryCode: input.countryCode, blockedDomains: blocked, defaultType: type, defaultLocation: input.location },
          );
          if (lead) leads.push(lead);
        }
      }),
    );
    for (const s of settled) {
      if (s.status === "rejected") warnings.push(`${dir.name}: extraction failed: ${(s.reason as Error)?.message ?? s.reason}`);
    }

    // Fallback for blocked pages: extract from the public search snippets only
    if (unreadable.length) {
      try {
        const snippetText = unreadable.map((r) => `${r.title}\n${r.snippet ?? ""}\n${r.link}`).join("\n\n");
        const extracted = await extractLeadsFromText(snippetText, {
          sourceDescription: `Google search snippets of ${dir.name} listing pages`,
          defaultType: type,
          location: input.location,
        });
        for (const e of extracted) {
          const lead = finalizeLead(
            { ...extractedToRaw(e), sources: [source], source_urls: unreadable.map((r) => r.link) },
            { countryCode: input.countryCode, blockedDomains: blocked, defaultType: type, defaultLocation: input.location },
          );
          if (lead) leads.push(lead);
        }
      } catch (e) {
        warnings.push(`${dir.name}: snippet extraction failed: ${(e as Error).message}`);
      }
    }

    return { leads, warnings };
  },
};
