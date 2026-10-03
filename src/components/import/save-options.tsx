"use client";

import { useEffect, useState } from "react";
import { Label, NativeSelect } from "@/components/ui/primitives";
import { api } from "@/lib/client-api";
import type { LeadList } from "@/lib/lead-types";

/** Optional "also add to list" picker used by Paste and CSV import. */
export function ListPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [lists, setLists] = useState<LeadList[]>([]);
  useEffect(() => {
    api<{ lists: LeadList[] }>("/api/lists").then((r) => setLists(r.lists)).catch(() => {});
  }, []);
  return (
    <div className="grid gap-1.5">
      <Label>Add to list (optional)</Label>
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)} className="w-56">
        <option value="">No list</option>
        {lists.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export interface ImportResult {
  new_count: number;
  merged_count: number;
  failed_count: number;
  skipped: number;
  errors: string[];
}

export function ImportSummary({ result }: { result: ImportResult }) {
  return (
    <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
      <p className="font-medium text-emerald-400">
        Saved {result.new_count} new leads. {result.merged_count} were already in your database and were merged.
      </p>
      {(result.skipped > 0 || result.failed_count > 0) && (
        <p className="mt-1 text-muted-foreground">
          {result.skipped} rows skipped (no name or no contact info){result.failed_count ? `, ${result.failed_count} failed` : ""}.
        </p>
      )}
      {result.errors.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-destructive">
          {result.errors.slice(0, 5).map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
