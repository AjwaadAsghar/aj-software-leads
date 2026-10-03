"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, List, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, Input, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState } from "@/components/leads/lead-bits";
import { api } from "@/lib/client-api";
import type { LeadFilters, LeadList, SavedSearch } from "@/lib/lead-types";
import { formatNumber, timeAgo } from "@/lib/utils";

function describeFilters(f: LeadFilters) {
  const parts: string[] = [];
  if (f.q) parts.push(`"${f.q}"`);
  if (f.locations?.length) parts.push(f.locations.join(", "));
  if (f.types?.length) parts.push(f.types.join(", "));
  if (f.statuses?.length) parts.push(`status: ${f.statuses.join(", ")}`);
  if (f.sources?.length) parts.push(`source: ${f.sources.join(", ")}`);
  if (f.has_email) parts.push("has email");
  if (f.has_phone) parts.push("has phone");
  if (f.has_whatsapp) parts.push("has WhatsApp");
  if (f.has_social) parts.push("has social");
  if (f.rating_min) parts.push(`rating ${f.rating_min}+`);
  return parts.join(" · ") || "All leads";
}

export function ListsView() {
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [saved, setSaved] = useState<SavedSearch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const load = useCallback(async () => {
    try {
      const [l, s] = await Promise.all([api<{ lists: LeadList[] }>("/api/lists"), api<{ saved: SavedSearch[] }>("/api/saved-searches")]);
      setLists(l.lists);
      setSaved(s.saved);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="pb-10">
      <PageHeader title="Lists" description="Named lists of leads and saved filter combinations." />
      {error && <ErrorState message={error} onRetry={load} />}
      <div className="grid gap-4 p-4 md:p-5 lg:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-3 py-2.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <List className="size-4" /> Lists
            </span>
          </div>
          <form
            className="flex gap-2 border-b p-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              try {
                await api("/api/lists", { body: { name: name.trim() } });
                setName("");
                toast.success("List created");
                load();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dubai IELTS batch 1" />
            <Button type="submit" size="default">
              <Plus /> Create
            </Button>
          </form>
          {!lists ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-9" />
              <Skeleton className="h-9" />
            </div>
          ) : lists.length === 0 ? (
            <EmptyState icon={<List />} title="No lists yet" description="Create one here, or select leads on the Leads page and use Add to list." />
          ) : (
            <ul className="divide-y">
              {lists.map((l) => (
                <li key={l.id} className="flex items-center gap-2 px-3 py-2 hover:bg-accent/30">
                  {editing === l.id ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          await api(`/api/lists/${l.id}`, { method: "PATCH", body: { name: editName } });
                          setEditing(null);
                          load();
                        } catch (err) {
                          toast.error((err as Error).message);
                        }
                      }}
                    >
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus className="h-7" />
                      <Button size="sm" type="submit">
                        Save
                      </Button>
                      <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <>
                      <Link href={`/leads?list=${l.id}`} className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium hover:text-primary">{l.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {formatNumber(l.lead_count ?? 0)} leads · created {timeAgo(l.created_at)}
                        </div>
                      </Link>
                      <Button size="icon-sm" variant="ghost" onClick={() => { setEditing(l.id); setEditName(l.name); }} aria-label="Rename">
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete list"
                        onClick={async () => {
                          if (!confirm(`Delete the list "${l.name}"? The leads stay in your database.`)) return;
                          try {
                            await api(`/api/lists/${l.id}`, { method: "DELETE" });
                            load();
                          } catch (err) {
                            toast.error((err as Error).message);
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="h-fit overflow-hidden">
          <div className="flex items-center gap-1.5 border-b px-3 py-2.5 text-xs font-semibold">
            <Bookmark className="size-4" /> Saved searches
          </div>
          {!saved ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-9" />
            </div>
          ) : saved.length === 0 ? (
            <EmptyState icon={<Bookmark />} title="No saved searches" description="On the Leads page, set filters and click Save search." />
          ) : (
            <ul className="divide-y">
              {saved.map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-3 py-2 hover:bg-accent/30">
                  <Link href={`/leads?f=${encodeURIComponent(JSON.stringify(s.filters))}`} className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium hover:text-primary">{s.name}</div>
                    <div className="truncate text-[11px] text-muted-foreground">{describeFilters(s.filters as LeadFilters)}</div>
                  </Link>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Delete saved search"
                    onClick={async () => {
                      try {
                        await api(`/api/saved-searches/${s.id}`, { method: "DELETE" });
                        load();
                      } catch (err) {
                        toast.error((err as Error).message);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
