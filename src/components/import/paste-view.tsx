"use client";

import { useState } from "react";
import Link from "next/link";
import { ClipboardPaste, LoaderCircle, Sparkles, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, Checkbox, Input, Label, NativeSelect, Progress, Textarea, Tooltip } from "@/components/ui/primitives";
import { EmptyState } from "@/components/leads/lead-bits";
import { ImportSummary, ListPicker, type ImportResult } from "@/components/import/save-options";
import { api } from "@/lib/client-api";
import { cn, formatNumber } from "@/lib/utils";

interface Extracted {
  name: string;
  kind: "business" | "individual";
  type: string | null;
  location: string | null;
  address: string | null;
  phones: string[];
  whatsapp: string | null;
  emails: string[];
  website: string | null;
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  x: string | null;
  bio: string | null;
}

interface Row {
  id: string;
  include: boolean;
  name: string;
  kind: "business" | "individual";
  type: string;
  location: string;
  phone: string;
  whatsapp: string;
  emails: string;
  website: string;
  instagram: string;
  facebook: string;
  linkedin: string;
  x: string;
  bio: string;
  address: string;
}

const SOURCE_HINTS = [
  "Facebook group posts",
  "Member list",
  "WhatsApp group export",
  "Copied directory page",
  "Instagram comments or followers",
  "Other text",
];

const CHUNK = 12000;

/** Split on line boundaries so no lead is cut in half. */
function chunkText(text: string) {
  const lines = text.split(/\r?\n/);
  const chunks: string[] = [];
  let cur = "";
  for (const line of lines) {
    if (cur.length + line.length + 1 > CHUNK && cur) {
      chunks.push(cur);
      cur = "";
    }
    if (line.length > CHUNK) {
      for (let i = 0; i < line.length; i += CHUNK) chunks.push(line.slice(i, i + CHUNK));
      continue;
    }
    cur += (cur ? "\n" : "") + line;
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

function toRow(e: Extracted, i: number): Row {
  return {
    id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    include: true,
    name: e.name ?? "",
    kind: e.kind ?? "business",
    type: e.type ?? "",
    location: e.location ?? "",
    phone: (e.phones ?? []).join(", "),
    whatsapp: e.whatsapp ?? "",
    emails: (e.emails ?? []).join(", "),
    website: e.website ?? "",
    instagram: e.instagram ?? "",
    facebook: e.facebook ?? "",
    linkedin: e.linkedin ?? "",
    x: e.x ?? "",
    bio: e.bio ?? "",
    address: e.address ?? "",
  };
}

function hasContact(r: Row) {
  return !!(r.phone || r.whatsapp || r.emails || r.website || r.instagram || r.facebook || r.linkedin || r.x);
}

const COLS: { key: keyof Row; label: string; width: string }[] = [
  { key: "name", label: "Name", width: "w-48" },
  { key: "type", label: "Type", width: "w-32" },
  { key: "location", label: "Location", width: "w-28" },
  { key: "phone", label: "Phone", width: "w-36" },
  { key: "whatsapp", label: "WhatsApp", width: "w-36" },
  { key: "emails", label: "Emails", width: "w-48" },
  { key: "website", label: "Website", width: "w-40" },
  { key: "instagram", label: "Instagram", width: "w-36" },
  { key: "facebook", label: "Facebook", width: "w-36" },
  { key: "linkedin", label: "LinkedIn", width: "w-36" },
  { key: "x", label: "X", width: "w-28" },
  { key: "bio", label: "Bio", width: "w-64" },
];

export function PasteView() {
  const [text, setText] = useState("");
  const [defaultType, setDefaultType] = useState("");
  const [location, setLocation] = useState("Dubai");
  const [hint, setHint] = useState(SOURCE_HINTS[0]);
  const [rows, setRows] = useState<Row[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [errors, setErrors] = useState<string[]>([]);
  const [listId, setListId] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const extract = async () => {
    const chunks = chunkText(text.trim());
    if (!chunks.length) return toast.error("Paste some text first");
    setExtracting(true);
    setErrors([]);
    setResult(null);
    setProgress({ done: 0, total: chunks.length });
    const found: Row[] = [];
    for (let i = 0; i < chunks.length; i++) {
      try {
        const r = await api<{ leads: Extracted[] }>("/api/extract/paste", {
          body: { text: chunks[i], defaultType: defaultType || null, location: location || null, sourceHint: hint },
        });
        found.push(...r.leads.map(toRow));
        setRows([...dedupe([...rows, ...found])]);
      } catch (e) {
        setErrors((prev) => [...prev, `Part ${i + 1}: ${(e as Error).message}`]);
      }
      setProgress({ done: i + 1, total: chunks.length });
    }
    setExtracting(false);
    if (found.length === 0) toast.message("No leads found in that text");
    else toast.success(`Found ${found.length} leads. Review them before saving.`);
  };

  const save = async () => {
    const selected = rows.filter((r) => r.include);
    if (!selected.length) return;
    setSaving(true);
    try {
      const res = await api<ImportResult>("/api/leads/import", {
        body: {
          source: "paste",
          defaultType: defaultType || null,
          defaultLocation: location || null,
          listId: listId || null,
          leads: selected.map((r) => ({
            name: r.name,
            kind: r.kind,
            type: r.type || null,
            location: r.location || null,
            address: r.address || null,
            phones: r.phone.split(/[,;]+/).map((p) => p.trim()).filter(Boolean),
            whatsapp: r.whatsapp || null,
            emails: r.emails.split(/[,;\s]+/).filter(Boolean),
            website: r.website || null,
            instagram: r.instagram || null,
            facebook: r.facebook || null,
            linkedin: r.linkedin || null,
            x: r.x || null,
            bio: r.bio || null,
          })),
        },
      });
      setResult(res);
      setRows([]);
      toast.success(`${res.new_count} new leads saved`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const update = (id: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const included = rows.filter((r) => r.include).length;

  return (
    <div className="pb-10">
      <PageHeader title="Paste and extract" description="Paste Facebook group posts, a member list, a WhatsApp export or a copied directory page. Claude Haiku pulls out the leads." />
      <div className="grid gap-4 p-4 md:p-5">
        <Card className="grid gap-3 p-4">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste raw text here..."
            className="min-h-56 font-mono text-xs"
            disabled={extracting}
          />
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label>What is this text?</Label>
              <NativeSelect value={hint} onChange={(e) => setHint(e.target.value)} className="w-56">
                {SOURCE_HINTS.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label>Default type</Label>
              <Input value={defaultType} onChange={(e) => setDefaultType(e.target.value)} placeholder="e.g. online tutor" className="w-44" />
            </div>
            <div className="grid gap-1.5">
              <Label>Default location</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} className="w-36" />
            </div>
            <span className="text-[11px] text-muted-foreground tabular">{formatNumber(text.length)} characters</span>
            <Button className="ml-auto" onClick={extract} disabled={extracting || !text.trim()}>
              {extracting ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
              Extract leads
            </Button>
          </div>
          {extracting && (
            <div className="flex items-center gap-2">
              <Progress value={(progress.done / Math.max(1, progress.total)) * 100} />
              <span className="shrink-0 text-[11px] text-muted-foreground tabular">
                part {progress.done}/{progress.total}
              </span>
            </div>
          )}
          {errors.map((e, i) => (
            <p key={i} className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
              {e}
            </p>
          ))}
        </Card>

        {result && (
          <div className="flex flex-wrap items-center gap-3">
            <ImportSummary result={result} />
            <Button asChild size="sm" variant="outline">
              <Link href="/leads?f=%7B%22sources%22%3A%5B%22paste%22%5D%7D">View pasted leads</Link>
            </Button>
          </div>
        )}

        {rows.length > 0 ? (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b px-3 py-2">
              <span className="text-xs font-semibold">Preview: {rows.length} leads</span>
              <span className="text-[11px] text-muted-foreground">Edit any cell. Untick rows you do not want.</span>
              <div className="ml-auto flex flex-wrap items-end gap-2">
                <ListPicker value={listId} onChange={setListId} />
                <Button variant="ghost" size="sm" onClick={() => setRows([])}>
                  <X className="size-3.5" /> Discard
                </Button>
                <Button size="sm" onClick={save} disabled={saving || included === 0}>
                  {saving && <LoaderCircle className="animate-spin" />} Save {included} leads
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="text-xs">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="w-8 px-2 py-2">
                      <Checkbox
                        checked={included === rows.length}
                        indeterminate={included > 0 && included < rows.length}
                        onCheckedChange={(v) => setRows(rows.map((r) => ({ ...r, include: !!v })))}
                      />
                    </th>
                    {COLS.map((c) => (
                      <th key={c.key} className="px-1 py-2 font-medium">
                        {c.label}
                      </th>
                    ))}
                    <th className="px-1 py-2 font-medium">Kind</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={cn("border-b last:border-0", !r.include && "opacity-40")}>
                      <td className="px-2">
                        <div className="flex items-center gap-1">
                          <Checkbox checked={r.include} onCheckedChange={(v) => update(r.id, { include: !!v })} />
                          {!hasContact(r) && (
                            <Tooltip content="No contact info. This row will be skipped.">
                              <TriangleAlert className="size-3 text-amber-400" />
                            </Tooltip>
                          )}
                        </div>
                      </td>
                      {COLS.map((c) => (
                        <td key={c.key} className="px-0.5 py-0.5">
                          <input
                            value={r[c.key] as string}
                            onChange={(e) => update(r.id, { [c.key]: e.target.value })}
                            className={cn("h-7 rounded border border-transparent bg-transparent px-1.5 outline-none hover:border-border focus:border-ring", c.width)}
                          />
                        </td>
                      ))}
                      <td className="px-1">
                        <select
                          value={r.kind}
                          onChange={(e) => update(r.id, { kind: e.target.value as Row["kind"] })}
                          className="h-7 rounded border border-transparent bg-transparent text-xs hover:border-border [&>option]:bg-popover"
                        >
                          <option value="business">Business</option>
                          <option value="individual">Individual</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          !extracting &&
          !result && (
            <EmptyState
              icon={<ClipboardPaste />}
              title="Nothing extracted yet"
              description="Long text is split into parts automatically. Leads that already exist are merged, never duplicated."
            />
          )
        )}
      </div>
    </div>
  );
}

function dedupe(rows: Row[]) {
  const seen = new Set<string>();
  return rows.filter((r) => {
    const key = `${r.name.toLowerCase().trim()}|${r.phone.replace(/\D/g, "")}|${r.emails.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
