"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Papa from "papaparse";
import { FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, Input, Label, NativeSelect, Progress } from "@/components/ui/primitives";
import { EmptyState } from "@/components/leads/lead-bits";
import { ImportSummary, ListPicker, type ImportResult } from "@/components/import/save-options";
import { api } from "@/lib/client-api";
import { formatNumber } from "@/lib/utils";

const FIELDS = [
  { key: "name", label: "Name", required: true, guess: /^(name|business|company|organi[sz]ation|institute|academy|center|centre|tutor|full ?name|title)/i },
  { key: "type", label: "Type", guess: /^(type|category|kind of|industry|subject)/i },
  { key: "location", label: "Location", guess: /^(location|city|area|emirate|region)/i },
  { key: "address", label: "Address", guess: /^(address|street)/i },
  { key: "phone", label: "Phone", guess: /(phone|mobile|tel|contact ?number|cell)/i },
  { key: "whatsapp", label: "WhatsApp", guess: /whats ?app|wa\b/i },
  { key: "emails", label: "Email", guess: /e-?mail/i },
  { key: "website", label: "Website", guess: /(website|web|url|site|domain)/i },
  { key: "instagram", label: "Instagram", guess: /insta/i },
  { key: "facebook", label: "Facebook", guess: /(facebook|fb)/i },
  { key: "linkedin", label: "LinkedIn", guess: /linked ?in/i },
  { key: "x", label: "X / Twitter", guess: /(twitter|^x$)/i },
  { key: "rating", label: "Rating", guess: /rating|stars/i },
  { key: "review_count", label: "Review count", guess: /reviews?( count)?$/i },
  { key: "bio", label: "Bio / description", guess: /(bio|description|about|summary)/i },
  { key: "notes", label: "Notes", guess: /notes?|comment/i },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];
const BATCH = 500;

export function CsvImportView() {
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [data, setData] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Partial<Record<FieldKey, string>>>({});
  const [defaultType, setDefaultType] = useState("");
  const [defaultLocation, setDefaultLocation] = useState("Dubai");
  const [listId, setListId] = useState("");
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);

  const onFile = (file: File) => {
    setResult(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        const hs = (res.meta.fields ?? []).filter(Boolean);
        if (!hs.length) return toast.error("Could not find a header row in that file");
        setFileName(file.name);
        setHeaders(hs);
        setData(res.data);
        // Guess the mapping from header names
        const m: Partial<Record<FieldKey, string>> = {};
        const used = new Set<string>();
        for (const f of FIELDS) {
          const h = hs.find((x) => !used.has(x) && f.guess.test(x));
          if (h) {
            m[f.key] = h;
            used.add(h);
          }
        }
        setMapping(m);
        if (res.errors.length) toast.warning(`${res.errors.length} rows had parse problems and may be incomplete`);
      },
      error: (err) => toast.error(err.message),
    });
  };

  const mapped = useMemo(
    () =>
      data.map((row) => {
        const out: Record<string, string | null> = {};
        for (const f of FIELDS) {
          const col = mapping[f.key];
          out[f.key] = col ? (row[col] ?? "").trim() || null : null;
        }
        return out;
      }),
    [data, mapping],
  );

  const run = async () => {
    if (!mapping.name) return toast.error("Map the Name column first");
    setImporting(true);
    setProgress(0);
    const total: ImportResult = { new_count: 0, merged_count: 0, failed_count: 0, skipped: 0, errors: [] };
    try {
      for (let i = 0; i < mapped.length; i += BATCH) {
        const chunk = mapped.slice(i, i + BATCH);
        try {
          const r = await api<ImportResult>("/api/leads/import", {
            body: { source: "csv", leads: chunk, defaultType: defaultType || null, defaultLocation: defaultLocation || null, listId: listId || null },
          });
          total.new_count += r.new_count;
          total.merged_count += r.merged_count;
          total.failed_count += r.failed_count;
          total.skipped += r.skipped;
          total.errors.push(...r.errors);
        } catch (e) {
          total.skipped += chunk.length;
          total.errors.push(`Rows ${i + 1} to ${i + chunk.length}: ${(e as Error).message}`);
        }
        setProgress(Math.min(100, ((i + chunk.length) / mapped.length) * 100));
      }
      setResult(total);
      toast.success(`Imported ${total.new_count} new leads`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader title="Import CSV" description="Upload a spreadsheet export, map its columns, and import. Duplicates are merged automatically." />
      <div className="grid gap-4 p-4 md:p-5">
        <Card className="p-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed p-8 text-center hover:bg-accent/30">
            <Upload className="size-6 text-muted-foreground" />
            <span className="text-sm font-medium">{fileName || "Choose a CSV file"}</span>
            <span className="text-xs text-muted-foreground">{data.length ? `${formatNumber(data.length)} rows, ${headers.length} columns` : "UTF-8 CSV with a header row"}</span>
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
        </Card>

        {headers.length > 0 ? (
          <>
            <Card className="p-4">
              <h2 className="mb-3 text-xs font-semibold">Column mapping</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {FIELDS.map((f) => (
                  <div key={f.key} className="grid gap-1">
                    <Label>
                      {f.label}
                      {"required" in f && f.required && <span className="text-destructive">*</span>}
                    </Label>
                    <NativeSelect value={mapping[f.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || undefined })}>
                      <option value="">Do not import</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
                <div className="grid gap-1.5">
                  <Label>Default type</Label>
                  <Input value={defaultType} onChange={(e) => setDefaultType(e.target.value)} placeholder="tuition center" className="w-44" />
                </div>
                <div className="grid gap-1.5">
                  <Label>Default location</Label>
                  <Input value={defaultLocation} onChange={(e) => setDefaultLocation(e.target.value)} className="w-36" />
                </div>
                <ListPicker value={listId} onChange={setListId} />
                <Button className="ml-auto" onClick={run} disabled={importing || !mapping.name}>
                  {importing && <LoaderCircle className="animate-spin" />} Import {formatNumber(data.length)} rows
                </Button>
              </div>
              {importing && <Progress className="mt-3" value={progress} />}
            </Card>

            {result && (
              <div className="flex flex-wrap items-center gap-3">
                <ImportSummary result={result} />
                <Button asChild size="sm" variant="outline">
                  <Link href="/leads?f=%7B%22sources%22%3A%5B%22csv%22%5D%7D">View imported leads</Link>
                </Button>
              </div>
            )}

            <Card className="overflow-hidden">
              <div className="border-b px-3 py-2 text-xs font-semibold">Preview (first 10 rows as mapped)</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                      {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                        <th key={f.key} className="px-3 py-2 font-medium whitespace-nowrap">
                          {f.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {mapped.slice(0, 10).map((r, i) => (
                      <tr key={i} className="border-b last:border-0">
                        {FIELDS.filter((f) => mapping[f.key]).map((f) => (
                          <td key={f.key} className="max-w-56 truncate px-3 py-1.5">
                            {r[f.key] ?? <span className="text-muted-foreground/40">-</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        ) : (
          <EmptyState icon={<FileSpreadsheet />} title="No file loaded" description="Columns are matched automatically by name. You can change any mapping before importing." />
        )}
      </div>
    </div>
  );
}
