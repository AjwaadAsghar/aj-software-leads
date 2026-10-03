import "server-only";
import { directoriesSource } from "./directories";
import { mapsSource } from "./maps";
import { socialSource } from "./social";
import type { DiscoveryInput, DiscoverySource, SourceContext, SourceId } from "./types";
import { webSource } from "./web";

/** Registry of discovery sources. Add new modules here. */
export const SOURCES: Record<SourceId, DiscoverySource> = {
  maps: mapsSource,
  web: webSource,
  social: socialSource,
  directories: directoriesSource,
};

export const SOURCE_IDS = Object.keys(SOURCES) as SourceId[];

export interface SearchTask {
  key: string;
  source: SourceId;
  label: string;
  input: DiscoveryInput;
}

/** Split a search into small tasks; each task is one serverless call. */
export function planTasks(
  sourceIds: SourceId[],
  base: DiscoveryInput,
  sourceParams: Partial<Record<SourceId, Record<string, string>>>,
  ctx: Pick<SourceContext, "directories">,
): SearchTask[] {
  const tasks: SearchTask[] = [];
  for (const id of sourceIds) {
    const source = SOURCES[id];
    const units = source.split({ ...base, params: sourceParams[id] ?? {} }, ctx);
    units.forEach((input, i) => {
      tasks.push({ key: `${id}:${i}`, source: id, label: source.unitLabel(input, ctx), input });
    });
  }
  return tasks;
}

export function plannedRequestsFor(tasks: SearchTask[], ctx: Pick<SourceContext, "directories">) {
  return tasks.flatMap((t) => SOURCES[t.source].plannedRequests(t.input, ctx).map((r) => ({ task: t, req: r })));
}

export type { DiscoveryInput, SourceId, SearchTask as Task };
