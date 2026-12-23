"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CircleCheck,
  CircleX,
  Coins,
  History,
  Info,
  LoaderCircle,
  MapPin,
  Plus,
  Search as SearchIcon,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/overlays";
import { Badge, Card, Checkbox, Input, Label, NativeSelect, Progress, Skeleton } from "@/components/ui/primitives";
import { EnrichmentBar } from "@/components/leads/enrichment-bar";
import { QualifyBar } from "@/components/leads/qualify-bar";
import { EmptyState, ErrorState } from "@/components/leads/lead-bits";
import { api, ApiError } from "@/lib/client-api";
import { CONFIRM_CREDIT_THRESHOLD, DEFAULT_TARGET_TYPES, sourceLabel } from "@/lib/constants";
import type { DirectorySource, SearchRow } from "@/lib/lead-types";
import { SOCIAL_OPTIONS, SOURCE_OPTIONS, type PlannedTask, type SearchEstimate, type TaskResult } from "@/lib/search-request";
import { cn, formatNumber, timeAgo } from "@/lib/utils";
import { COUNTRIES, countryForLocation } from "@/lib/countries";

/** Quick picks: the biggest cities in the four target countries. */
const GULF_QUICK = COUNTRIES.filter((c) => ["ae", "qa", "om", "kw"].includes(c.gl)).flatMap((c) => c.cities.slice(0, 3));

type SourceId = (typeof SOURCE_OPTIONS)[number]["id"];
type SocialId = (typeof SOCIAL_OPTIONS)[number]["id"];

interface TaskState extends PlannedTask {
  state: "queued" | "running" | "done" | "error";
  result?: TaskResult;
}

const CONCURRENCY = 3;

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function SearchView() {
  const [location, setLocation] = useState("Dubai");
  const [types, setTypes] = useState<string[]>(["tuition center", "coaching academy", "IELTS institute", "online tutor"]);
  const [typeInput, setTypeInput] = useState("");
  const [sources, setSources] = useState<SourceId[]>(["maps", "web"]);
  const [socials, setSocials] = useState<SocialId[]>(SOCIAL_OPTIONS.map((s) => s.id));
  const [directories, setDirectories] = useState<DirectorySource[]>([]);
  const [directoryIds, setDirectoryIds] = useState<string[]>([]);
  const [depth, setDepth] = useState(1);

  const [estimate, setEstimate] = useState<SearchEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [running, setRunning] = useState(false);
  const [tasks, setTasks] = useState<TaskState[]>([]);
  const [searchId, setSearchId] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [enrichDone, setEnrichDone] = useState(false);
  const [history, setHistory] = useState<SearchRow[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const stopRef = useRef(false);

  // Restore last form
  useEffect(() => {
    const saved = load<{ location?: string; types?: string[]; sources?: SourceId[]; socials?: SocialId[]; depth?: number } | null>("lf:search", null);
    if (saved) {
      if (saved.location) setLocation(saved.location);
      if (saved.types?.length) setTypes(saved.types);
      if (saved.sources?.length) setSources(saved.sources);
      if (saved.socials?.length) setSocials(saved.socials);
      if (saved.depth) setDepth(saved.depth);
    }
    api<{ directories: DirectorySource[] }>("/api/settings")
      .then((r) => {
        setDirectories(r.directories);
        setDirectoryIds(r.directories.filter((d) => d.enabled).map((d) => d.id));
      })
      .catch(() => {});
  }, []);

  const loadHistory = useCallback(() => {
    api<{ searches: SearchRow[] }>("/api/search")
      .then((r) => {
        setHistory(r.searches);
        setHistoryError(null);
      })
      .catch((e) => setHistoryError(e.message));
  }, []);
  useEffect(loadHistory, [loadHistory]);

  const body = useCallback(
    (confirmed?: boolean) => ({
      location: location.trim(),
      types,
      sources,
      depth,
      socialPlatforms: socials,
      directoryIds,
      confirmed,
    }),
    [location, types, sources, depth, socials, directoryIds],
  );

  // Live credit estimate
  useEffect(() => {
    if (running) return;
    if (location.trim().length < 2 || types.length === 0 || sources.length === 0) {
      setEstimate(null);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setEstimating(true);
      try {
        const r = await api<{ estimate: SearchEstimate }>("/api/search/estimate", { body: body(), signal: ctrl.signal });
        setEstimate(r.estimate);
        setEstimateError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setEstimateError((e as Error).message);
      } finally {
        setEstimating(false);
      }
    }, 400);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [body, running, location, types, sources]);

  const addType = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    setTypes((t) => [...new Set([...t, ...parts])].slice(0, 20));
    setTypeInput("");
  };

  const runTasks = async (id: string, list: PlannedTask[]) => {
    const states: TaskState[] = list.map((t) => ({ ...t, state: "queued" }));
    setTasks(states);
    let cursor = 0;
    const update = (key: string, patch: Partial<TaskState>) => setTasks((ts) => ts.map((t) => (t.key === key ? { ...t, ...patch } : t)));

    const worker = async () => {
      while (cursor < list.length && !stopRef.current) {
        const task = list[cursor++];
        update(task.key, { state: "running" });
        try {
          const result = await api<TaskResult>(`/api/search/${id}/run`, { body: { task } });
          update(task.key, { state: result.error ? "error" : "done", result });
          // Out of credits or a bad key affects every task, so stop early
          if (result.error && /out of credits|API key/i.test(result.error)) {
            stopRef.current = true;
            toast.error(result.error);
          }
        } catch (e) {
          update(task.key, {
            state: "error",
            result: { found: 0, new: 0, merged: 0, failed: 0, credits: 0, cacheHits: 0, warnings: [], error: (e as Error).message },
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));
  };

  const start = async (confirmed = false) => {
    if (running) return;
    if (location.trim().length < 2) return toast.error("Enter a location");
    if (types.length === 0) return toast.error("Add at least one target type");
    if (sources.length === 0) return toast.error("Pick at least one source");
    if (!confirmed && estimate && estimate.credits > CONFIRM_CREDIT_THRESHOLD) {
      setConfirmOpen(true);
      return;
    }
    try {
      localStorage.setItem("lf:search", JSON.stringify({ location, types, sources, socials, depth }));
    } catch {}

    setRunning(true);
    setFinished(false);
    setEnrichDone(false);
    stopRef.current = false;
    try {
      const r = await api<{ search: SearchRow; tasks: PlannedTask[] }>("/api/search", { body: body(confirmed) });
      setSearchId(r.search.id);
      await runTasks(r.search.id, r.tasks);
      await api(`/api/search/${r.search.id}/complete`, { body: { status: "completed" } }).catch(() => {});
      setFinished(true);
      loadHistory();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConfirmOpen(true);
      else toast.error((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const totals = tasks.reduce(
    (acc, t) => {
      acc.found += t.result?.found ?? 0;
      acc.new += t.result?.new ?? 0;
      acc.merged += t.result?.merged ?? 0;
      acc.credits += t.result?.credits ?? 0;
      acc.done += t.state === "done" || t.state === "error" ? 1 : 0;
      acc.errors += t.state === "error" ? 1 : 0;
      return acc;
    },
    { found: 0, new: 0, merged: 0, credits: 0, done: 0, errors: 0 },
  );

  return (
    <div className="pb-10">
      <PageHeader title="Search" description="Discover tuition centers, academies and tutors. Every Serper response is cached, so repeat queries are free." />

      <div className="grid gap-4 p-4 md:p-5 xl:grid-cols-[1fr_320px]">
        <Card className="p-4">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="location">Location</Label>
              <div className="relative">
                <MapPin className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Dubai" className="h-9 pl-8 text-sm" disabled={running} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                {(() => {
                  const c = countryForLocation(location);
                  return c ? `Searches Google ${c.name} and reads local numbers as +${c.dial}.` : "Not a known Gulf place: uses the region and phone code from Settings.";
                })()}
              </p>
              <div className="flex flex-wrap gap-1">
                {GULF_QUICK.map((city) => (
                  <button
                    key={city}
                    type="button"
                    disabled={running}
                    onClick={() => setLocation(city)}
                    className={`h-6 cursor-pointer rounded border px-2 text-[11px] transition-colors hover:bg-accent ${location === city ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
                  >
                    {city}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label>Target types</Label>
              <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input px-2 py-1.5 dark:bg-input/20">
                {types.map((t) => (
                  <span key={t} className="inline-flex h-6 items-center gap-1 rounded bg-secondary pr-1 pl-2 text-xs">
                    {t}
                    <button type="button" disabled={running} onClick={() => setTypes(types.filter((x) => x !== t))} className="rounded p-0.5 hover:bg-accent cursor-pointer" aria-label={`Remove ${t}`}>
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
                <input
                  value={typeInput}
                  disabled={running}
                  onChange={(e) => setTypeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === ",") && typeInput.trim()) {
                      e.preventDefault();
                      addType(typeInput);
                    } else if (e.key === "Backspace" && !typeInput && types.length) {
                      setTypes(types.slice(0, -1));
                    }
                  }}
                  onBlur={() => typeInput.trim() && addType(typeInput)}
                  placeholder={types.length ? "Add type..." : "tuition center, IELTS institute..."}
                  className="h-6 min-w-32 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/70"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {DEFAULT_TARGET_TYPES.filter((t) => !types.includes(t)).map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={running}
                    onClick={() => setTypes([...types, t])}
                    className="inline-flex h-6 items-center gap-1 rounded border border-dashed px-2 text-[11px] text-muted-foreground hover:border-solid hover:text-foreground cursor-pointer"
                  >
                    <Plus className="size-3" /> {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label>Sources</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {SOURCE_OPTIONS.map((s) => {
                  const on = sources.includes(s.id);
                  return (
                    <div key={s.id} className={cn("rounded-md border p-2.5 transition-colors", on && "border-primary/50 bg-primary/5")}>
                      <Label className="cursor-pointer items-start font-normal text-foreground">
                        <Checkbox
                          className="mt-0.5"
                          checked={on}
                          disabled={running}
                          onCheckedChange={(v) => setSources(v ? [...sources, s.id] : sources.filter((x) => x !== s.id))}
                        />
                        <span>
                          <span className="block text-[13px] font-medium">{s.label}</span>
                          <span className="block text-[11px] text-muted-foreground">{s.hint}</span>
                        </span>
                      </Label>
                      {s.id === "social" && on && (
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 pl-5">
                          {SOCIAL_OPTIONS.map((p) => (
                            <Label key={p.id} className="cursor-pointer font-normal">
                              <Checkbox
                                checked={socials.includes(p.id)}
                                disabled={running}
                                onCheckedChange={(v) => setSocials(v ? [...socials, p.id] : socials.filter((x) => x !== p.id))}
                              />
                              {p.label}
                            </Label>
                          ))}
                        </div>
                      )}
                      {s.id === "directories" && on && (
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 pl-5">
                          {directories.length === 0 && (
                            <span className="text-[11px] text-muted-foreground">
                              No directories yet. Add them in <Link href="/settings" className="underline">Settings</Link>.
                            </span>
                          )}
                          {directories.map((d) => (
                            <Label key={d.id} className={cn("cursor-pointer font-normal", !d.enabled && "opacity-50")}>
                              <Checkbox
                                checked={directoryIds.includes(d.id)}
                                disabled={running || !d.enabled}
                                onCheckedChange={(v) => setDirectoryIds(v ? [...directoryIds, d.id] : directoryIds.filter((x) => x !== d.id))}
                              />
                              {d.name}
                            </Label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="depth">Depth per query</Label>
                <NativeSelect id="depth" value={depth} onChange={(e) => setDepth(Number(e.target.value))} disabled={running} className="w-56">
                  <option value={1}>10 results (1 credit per query)</option>
                  <option value={2}>20 results (up to 2 credits)</option>
                  <option value={3}>30 results (up to 3 credits)</option>
                  <option value={5}>50 results (up to 5 credits)</option>
                </NativeSelect>
              </div>
              <Button type="submit" size="lg" disabled={running} className="ml-auto">
                {running ? <LoaderCircle className="animate-spin" /> : <SearchIcon />}
                {running ? "Searching..." : "Run search"}
              </Button>
            </div>
            <p className="-mt-2 text-right text-[11px] text-muted-foreground">Press Enter to run</p>
          </form>
        </Card>

        {/* Estimate */}
        <Card className="h-fit p-4">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Coins className="size-4 text-amber-400" /> Estimated credits
            {estimating && <LoaderCircle className="size-3 animate-spin text-muted-foreground" />}
          </div>
          {estimateError ? (
            <p className="mt-2 text-xs text-destructive">{estimateError}</p>
          ) : !estimate ? (
            <p className="mt-2 text-xs text-muted-foreground">Fill in the form to see the cost.</p>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className={cn("text-3xl font-semibold tabular", estimate.credits > CONFIRM_CREDIT_THRESHOLD && "text-amber-400")}>{formatNumber(estimate.credits)}</span>
                <span className="text-xs text-muted-foreground">max credits</span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {formatNumber(estimate.totalCalls)} queries, {formatNumber(estimate.cachedCalls)} already cached (free). Paging stops early when results run out, so the real cost is often lower.
              </p>
              <div className="mt-3 grid gap-1">
                {estimate.bySource.map((s) => (
                  <div key={s.source} className="flex items-center justify-between text-xs">
                    <span className="capitalize">{s.source}</span>
                    <span className="tabular text-muted-foreground">
                      {s.calls - s.cached} credits{s.cached ? ` (${s.cached} cached)` : ""}
                    </span>
                  </div>
                ))}
              </div>
              {estimate.usesAi && (
                <p className="mt-3 flex gap-1.5 text-[11px] text-muted-foreground">
                  <Info className="mt-0.5 size-3 shrink-0" /> Directories also use Claude Haiku to read listing pages.
                </p>
              )}
              {estimate.credits > CONFIRM_CREDIT_THRESHOLD && (
                <p className="mt-3 flex gap-1.5 rounded-md bg-amber-500/10 p-2 text-[11px] text-amber-400">
                  <TriangleAlert className="mt-0.5 size-3 shrink-0" /> Over {CONFIRM_CREDIT_THRESHOLD} credits. You will be asked to confirm.
                </p>
              )}
            </>
          )}
        </Card>
      </div>

      {/* Progress */}
      {tasks.length > 0 && (
        <div className="px-4 md:px-5">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">{running ? "Searching..." : finished ? "Search complete" : "Search stopped"}</h2>
                <p className="text-xs text-muted-foreground tabular">
                  {formatNumber(totals.new)} new leads · {formatNumber(totals.merged)} already known (merged) · {formatNumber(totals.credits)} credits used
                  {totals.errors > 0 && <span className="text-destructive"> · {totals.errors} sources failed</span>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {running && (
                  <Button size="sm" variant="ghost" onClick={() => (stopRef.current = true)}>
                    Stop after current
                  </Button>
                )}
                {searchId && !running && totals.new > 0 && (
                  <Button asChild size="sm">
                    <Link href={`/leads?search=${searchId}`}>View {formatNumber(totals.new)} new leads</Link>
                  </Button>
                )}
              </div>
            </div>
            <Progress className="mt-3" value={(totals.done / tasks.length) * 100} />
            {finished && totals.new > 0 && (
              <div className="mt-3 rounded-md border bg-muted/30 p-2.5">
                <p className="mb-1.5 text-xs font-medium">Website enrichment, then qualification</p>
                <div className="flex flex-wrap items-center gap-3">
                  <EnrichmentBar autoStart onDone={() => setEnrichDone(true)} />
                  {enrichDone && <QualifyBar autoStart />}
                  {enrichDone && (
                    <Link href="/outreach" className="text-xs text-primary hover:underline">
                      Open Outreach
                    </Link>
                  )}
                </div>
              </div>
            )}
            <ul className="mt-3 divide-y rounded-md border">
              {tasks.map((t) => (
                <li key={t.key} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-xs">
                    {t.state === "queued" && <span className="size-3.5 rounded-full border-2 border-muted" />}
                    {t.state === "running" && <LoaderCircle className="size-3.5 animate-spin text-primary" />}
                    {t.state === "done" && <CircleCheck className="size-3.5 text-emerald-400" />}
                    {t.state === "error" && <CircleX className="size-3.5 text-destructive" />}
                    <span className="flex-1 truncate font-medium">{t.label}</span>
                    {t.result && !t.result.error && (
                      <span className="tabular text-muted-foreground">
                        {t.result.found} found · <span className="text-emerald-400">{t.result.new} new</span> · {t.result.credits} cr
                        {t.result.cacheHits > 0 && ` · ${t.result.cacheHits} cached`}
                      </span>
                    )}
                  </div>
                  {t.result?.error && <p className="mt-1 pl-5.5 text-[11px] text-destructive">{t.result.error}</p>}
                  {!!t.result?.warnings.length && (
                    <details className="mt-1 pl-5.5">
                      <summary className="cursor-pointer text-[11px] text-amber-400/90">{t.result.warnings.length} notes</summary>
                      <ul className="mt-1 space-y-0.5">
                        {t.result.warnings.map((w, i) => (
                          <li key={i} className="text-[11px] break-all text-muted-foreground">
                            {w}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {/* History */}
      <div className="px-4 pt-5 md:px-5">
        <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
          <History className="size-4" /> Search history
        </h2>
        <Card className="overflow-hidden">
          {historyError ? (
            <ErrorState message={historyError} onRetry={loadHistory} />
          ) : !history ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
          ) : history.length === 0 ? (
            <EmptyState icon={<History />} title="No searches yet" description="Your past searches, the sources used and how many new leads each produced will show here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 font-medium">When</th>
                    <th className="px-3 py-2 font-medium">Location</th>
                    <th className="px-3 py-2 font-medium">Types</th>
                    <th className="px-3 py-2 font-medium">Sources</th>
                    <th className="px-3 py-2 text-right font-medium">Found</th>
                    <th className="px-3 py-2 text-right font-medium">New</th>
                    <th className="px-3 py-2 text-right font-medium">Credits</th>
                    <th className="px-3 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {history.map((s) => {
                    const errs = Array.isArray(s.errors) ? s.errors.length : 0;
                    return (
                      <tr key={s.id} className="border-b last:border-0 hover:bg-accent/30">
                        <td className="px-3 py-2 whitespace-nowrap text-muted-foreground" title={new Date(s.created_at).toLocaleString()}>
                          {timeAgo(s.created_at)}
                        </td>
                        <td className="px-3 py-2">{s.location}</td>
                        <td className="max-w-56 truncate px-3 py-2" title={s.types.join(", ")}>
                          {s.types.join(", ")}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {s.sources.map((src) => (
                              <Badge key={src} variant="muted">
                                {sourceLabel(src.replace("linkedin_in", "linkedin").replace("linkedin_company", "linkedin"))}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular">{formatNumber(s.found_count)}</td>
                        <td className="px-3 py-2 text-right font-medium tabular text-emerald-400">{formatNumber(s.new_lead_count)}</td>
                        <td className="px-3 py-2 text-right tabular">
                          {formatNumber(s.credits_used)}
                          <span className="text-muted-foreground"> / {formatNumber(s.estimated_credits)}</span>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {s.status === "running" && <Badge variant="muted">Interrupted</Badge>}
                          {errs > 0 && (
                            <Badge className="ml-1 border-destructive/30 text-destructive" title={JSON.stringify(s.errors)}>
                              {errs} errors
                            </Badge>
                          )}
                          {s.new_lead_count > 0 && (
                            <Link href={`/leads?search=${s.id}`} className="ml-2 text-primary hover:underline">
                              View
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Use up to {formatNumber(estimate?.credits ?? 0)} credits?</DialogTitle>
            <DialogDescription>
              This search runs {formatNumber(estimate?.totalCalls ?? 0)} queries. {formatNumber(estimate?.cachedCalls ?? 0)} are cached and free. Reduce the depth, types or sources to spend less.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setConfirmOpen(false);
                start(true);
              }}
            >
              Run search
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
