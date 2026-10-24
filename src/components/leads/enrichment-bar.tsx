"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, Pause, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Progress, Tooltip } from "@/components/ui/primitives";
import { api } from "@/lib/client-api";
import { formatNumber } from "@/lib/utils";

type Counts = Record<"pending" | "processing" | "enriched" | "failed" | "skipped", number>;

/**
 * Drives the enrichment queue from the browser: keeps calling /api/enrich
 * (one small batch per call) while pending leads remain, with a progress bar.
 * The Vercel cron job picks up anything left when the tab is closed.
 */
export function EnrichmentBar({ autoStart, onProgress, onDone, compact }: { autoStart?: boolean; onProgress?: () => void; onDone?: () => void; compact?: boolean }) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startTotal, setStartTotal] = useState(0);
  const stopRef = useRef(false);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ counts: Counts }>("/api/enrich");
      setCounts(r.counts);
      return r.counts;
    } catch {
      return null;
    }
  }, []);

  const run = useCallback(async () => {
    stopRef.current = false;
    setRunning(true);
    setError(null);
    const initial = (await refresh()) ?? counts;
    setStartTotal((initial?.pending ?? 0) + (initial?.processing ?? 0));
    let failures = 0;
    let batches = 0;
    while (!stopRef.current) {
      try {
        const r = await api<{ batch: { processed: number }; counts: Counts }>("/api/enrich", { method: "POST" });
        setCounts(r.counts);
        failures = 0;
        batches++;
        if (batches % 3 === 0) onProgressRef.current?.();
        if (r.batch.processed === 0) {
          // Others may still be processing in parallel; stop when nothing is left to claim
          break;
        }
      } catch (e) {
        failures++;
        if (failures >= 3) {
          setError((e as Error).message);
          break;
        }
        await new Promise((res) => setTimeout(res, 1500 * failures));
      }
    }
    setRunning(false);
    onProgressRef.current?.();
    await refresh();
    onDoneRef.current?.();
  }, [counts, refresh]);

  useEffect(() => {
    refresh().then((c) => {
      if (autoStart && c && c.pending > 0) run();
      else if (autoStart) onDoneRef.current?.();
    });
    return () => {
      stopRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!counts) return null;
  const remaining = counts.pending + counts.processing;
  const done = Math.max(0, startTotal - remaining);
  const pct = startTotal ? (done / startTotal) * 100 : 0;

  if (!running && remaining === 0 && counts.failed === 0 && compact) return null;

  return (
    <div className="flex min-w-0 items-center gap-2">
      {running ? (
        <>
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" />
          <div className="w-28 sm:w-40">
            <Progress value={pct} />
          </div>
          <span className="shrink-0 text-[11px] tabular text-muted-foreground">
            {formatNumber(done)}/{formatNumber(startTotal)} websites
          </span>
          <Button size="xs" variant="ghost" onClick={() => (stopRef.current = true)}>
            <Pause className="size-3" /> Stop
          </Button>
        </>
      ) : (
        <>
          {remaining > 0 && (
            <Tooltip content="Visit each website and its contact and about pages to find emails, WhatsApp and social links">
              <Button size="sm" variant="outline" onClick={run}>
                <Sparkles className="size-3.5 text-primary" /> Enrich {formatNumber(remaining)} websites
              </Button>
            </Tooltip>
          )}
          {counts.failed > 0 && (
            <Tooltip content="Sites that blocked us, timed out or were down">
              <Button
                size="sm"
                variant="ghost"
                className="text-muted-foreground"
                onClick={async () => {
                  try {
                    const r = await api<{ counts: Counts }>("/api/enrich/retry", { method: "POST" });
                    setCounts(r.counts);
                    toast.success("Failed sites queued again");
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <RefreshCw className="size-3.5" /> Retry {formatNumber(counts.failed)} failed
              </Button>
            </Tooltip>
          )}
        </>
      )}
      {error && (
        <span className="truncate text-[11px] text-destructive" title={error}>
          Enrichment paused: {error}
        </span>
      )}
    </div>
  );
}
