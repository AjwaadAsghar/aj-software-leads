import { NextResponse } from "next/server";
import { z } from "zod";
import { HttpError, parseJson, requireUser, route } from "@/lib/api";
import { saveLeads } from "@/lib/leads";
import { loadDirectories } from "@/lib/search-plan";
import { SerperClient, SerperError } from "@/lib/serper";
import { SOURCES } from "@/lib/sources";
import type { TaskResult } from "@/lib/search-request";
import type { Json } from "@/types/database";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  task: z.object({
    key: z.string(),
    source: z.enum(["maps", "web", "social", "directories"]),
    label: z.string(),
    input: z.object({
      location: z.string().min(1).max(120),
      types: z.array(z.string().min(1).max(80)).min(1).max(20),
      depth: z.number().int().min(1).max(5),
      gl: z.string().min(2).max(5),
      countryCode: z.string().regex(/^\d{1,4}$/),
      params: z.record(z.string(), z.string()).optional(),
    }),
  }),
});

/** Run one task (one source x one type). Errors are reported, never thrown, so the search continues. */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const { supabase } = await requireUser();
  const { task } = await parseJson(req, Body);

  const { data: search } = await supabase.from("searches").select("id").eq("id", id).maybeSingle();
  if (!search) throw new HttpError(404, "Search not found");

  const serper = new SerperClient(supabase);
  const result: TaskResult = { found: 0, new: 0, merged: 0, failed: 0, credits: 0, cacheHits: 0, warnings: [] };

  try {
    const directories = await loadDirectories(supabase);
    const blockedDomains = directories.map((d) => d.domain);
    const source = SOURCES[task.source];
    const out = await source.discover(task.input, { supabase, serper, directories, blockedDomains });
    result.warnings = out.warnings;
    result.found = out.leads.length;
    if (out.leads.length) {
      const saved = await saveLeads(supabase, out.leads, id);
      result.new = saved.new_count;
      result.merged = saved.merged_count;
      result.failed = saved.failed_count;
      if (saved.errors.length) result.warnings.push(...saved.errors.slice(0, 5));
    }
  } catch (e) {
    result.error =
      e instanceof SerperError
        ? e.message
        : e instanceof HttpError
          ? e.message
          : `${task.label} failed: ${(e as Error).message}`;
  } finally {
    result.credits = serper.creditsUsed;
    result.cacheHits = serper.cacheHits;
    await supabase.rpc("record_search_progress", {
      p_search_id: id,
      p_credits: result.credits,
      p_found: result.found,
      p_new: result.new,
      ...(result.error ? { p_error: { task: task.label, error: result.error } as Json } : {}),
    });
  }

  return NextResponse.json(result);
});
