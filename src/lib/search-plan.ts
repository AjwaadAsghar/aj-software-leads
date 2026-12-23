import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { countryForLocation } from "@/lib/countries";
import { countCached, queryHash } from "@/lib/serper";
import { getSettings } from "@/lib/settings";
import { planTasks, plannedRequestsFor, type SourceId } from "@/lib/sources";
import type { PlannedTask, SearchEstimate, SearchRequest } from "@/lib/search-request";

export async function loadDirectories(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.from("directory_sources").select("*").order("name");
  if (error) throw new Error(`Could not load directory sources: ${error.message}`);
  return data ?? [];
}

/** Build tasks and a credit estimate (cached queries are free). */
export async function buildPlan(supabase: SupabaseClient<Database>, req: SearchRequest) {
  const [settings, directories] = await Promise.all([getSettings(supabase), loadDirectories(supabase)]);
  // "Doha" searches Google Qatar and reads local numbers as +974; unknown places use the Settings defaults.
  const country = countryForLocation(req.location);
  const base = {
    location: req.location,
    types: [...new Set(req.types.map((t) => t.trim()).filter(Boolean))],
    depth: req.depth,
    gl: country?.gl ?? settings.serper_gl,
    countryCode: country?.dial ?? settings.default_country_code,
  };
  const params: Partial<Record<SourceId, Record<string, string>>> = {
    social: { platforms: req.socialPlatforms.join(",") },
    directories: { directoryIds: req.directoryIds.join(",") },
  };
  const tasks = planTasks(req.sources as SourceId[], base, params, { directories });
  const planned = plannedRequestsFor(tasks, { directories });

  // Dedupe identical requests, then see which are already cached
  const unique = new Map<string, { source: string; req: (typeof planned)[number]["req"] }>();
  for (const p of planned) unique.set(queryHash(p.req), { source: p.task.source, req: p.req });
  const cachedSet = new Set<string>();
  const hashes = [...unique.keys()];
  if (hashes.length) {
    for (let i = 0; i < hashes.length; i += 200) {
      const { data } = await supabase.from("serper_cache").select("query_hash").in("query_hash", hashes.slice(i, i + 200));
      for (const r of data ?? []) cachedSet.add(r.query_hash);
    }
  }

  const bySourceMap = new Map<string, { calls: number; cached: number }>();
  for (const [hash, { source }] of unique) {
    const s = bySourceMap.get(source) ?? { calls: 0, cached: 0 };
    s.calls++;
    if (cachedSet.has(hash)) s.cached++;
    bySourceMap.set(source, s);
  }

  const totalCalls = unique.size;
  const cachedCalls = cachedSet.size;
  const estimate: SearchEstimate = {
    totalCalls,
    cachedCalls,
    // Upper bound: paging stops early when a page has fewer than 10 results
    credits: totalCalls - cachedCalls,
    bySource: [...bySourceMap.entries()].map(([source, v]) => ({ source, ...v })),
    taskCount: tasks.length,
    usesAi: req.sources.includes("directories"),
  };

  return { tasks: tasks as PlannedTask[], estimate, settings, directories };
}

export { countCached };
