"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Gauge, LoaderCircle, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress, Tooltip } from "@/components/ui/primitives";
import { api } from "@/lib/client-api";
import { formatNumber } from "@/lib/utils";

type Counts = Record<"pending" | "waiting_enrichment" | "processing" | "qualified" | "maybe" | "rejected", number>;

/**
 * Drives qualification from the browser, one small batch per call, while
 * leads remain. Leads still waiting for website enrichment are scored after it.
 */
export function QualifyBar({ autoStart, onProgress }: { autoStart?: boolean; onProgress?: () => void }) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startTotal, setStartTotal] = useState(0);
  const stopRef = useRef(false);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ counts: Counts }>("/api/qualify");
      setCounts(r.counts);
      return r.counts;
    } catch {
      return null;
    }
  }, []);

  const ready = (c: Counts | null) => (c ? c.pending - c.waiting_enrichment + c.processing : 0);

  const run = useCallback(async () => {
    stopRef.current = false;
    setRunning(true);
    setError(null);
    const initial = await refresh();
    setStartTotal(ready(initial));
    let failures = 0;
    let batches = 0;
    while (!stopRef.current) {
      try {
        const r = await api<{ batch: { processed: number }; counts: Counts }>("/api/qualify", { method: "POST" });
        setCounts(r.counts);
        failures = 0;
        batches++;
        if (batches % 2 === 0) onProgressRef.current?.();
        if (r.batch.processed === 0) break;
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
  }, [refresh]);

  useEffect(() => {
    refresh().then((c) => {
      if (autoStart && ready(c) > 0) run();
    });
    return () => {
      stopRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!counts) return null;
  const remaining = ready(counts);
  const done = Math.max(0, startTotal - remaining);

  if (!running && remaining === 0) return null;

  return (
    <div className="flex min-w-0 items-center gap-2">
      {running ? (
        <>
          <LoaderCircle className="size-3.5 shrink-0 animate-spin text-primary" />
          <div className="w-24 sm:w-32">
            <Progress value={startTotal ? (done / startTotal) * 100 : 0} />
          </div>
          <span className="shrink-0 text-[11px] tabular text-muted-foreground">
            {formatNumber(done)}/{formatNumber(startTotal)} scored
          </span>
          <Button size="xs" variant="ghost" onClick={() => (stopRef.current = true)}>
            <Pause className="size-3" /> Stop
          </Button>
        </>
      ) : (
        <Tooltip content="Claude scores each lead 0 to 100 against your ideal customer profile and checks its email">
          <Button size="sm" variant="outline" onClick={run}>
            <Gauge className="size-3.5 text-primary" /> Qualify {formatNumber(remaining)} leads
          </Button>
        </Tooltip>
      )}
      {error && (
        <span className="truncate text-[11px] text-destructive" title={error}>
          Qualification paused: {error}
        </span>
      )}
    </div>
  );
}
