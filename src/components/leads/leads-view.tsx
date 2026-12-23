"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnSizingState,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Phone,
  Search as SearchIcon,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { WhatsAppIcon } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/overlays";
import { Checkbox, Input, NativeSelect, Skeleton } from "@/components/ui/primitives";
import { BulkBar } from "@/components/leads/bulk-bar";
import { EnrichmentBar } from "@/components/leads/enrichment-bar";
import { FilterChips, FilterPanel } from "@/components/leads/filter-panel";
import { ContactIcons, EmptyState, ErrorState, LeadAvatar, Rating, ScoreBadge, SourceBadges, StatusBadge } from "@/components/leads/lead-bits";
import { QualifyBar } from "@/components/leads/qualify-bar";
import { useLeadChanges, useLeadDrawer } from "@/components/leads/lead-drawer";
import { api, downloadPost } from "@/lib/client-api";
import { cleanFilters, countActiveFilters, type Facets, type Lead, type LeadFilters, type LeadList, type SavedSearch } from "@/lib/lead-types";
import { cn, formatNumber, timeAgo, waLink } from "@/lib/utils";

function readStore<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function filtersFromParams(params: URLSearchParams): LeadFilters {
  let f: LeadFilters = {};
  const raw = params.get("f");
  if (raw) {
    try {
      f = JSON.parse(raw) as LeadFilters;
    } catch {}
  }
  const list = params.get("list");
  if (list) f.lists = [list];
  const search = params.get("search");
  if (search) f.search_id = search;
  const status = params.get("status");
  if (status) f.statuses = [status];
  return f;
}

const COLUMN_LABELS: Record<string, string> = {
  name: "Name",
  type: "Type",
  location: "Location",
  contacts: "Contact",
  sources: "Source",
  status: "Status",
  qualify_score: "Score",
  rating: "Rating",
  last_activity_at: "Last activity",
  created_at: "Added",
  next_follow_up: "Follow up",
};

export function LeadsView() {
  const router = useRouter();
  const params = useSearchParams();
  const { openLead } = useLeadDrawer();

  const [filters, setFiltersState] = useState<LeadFilters>(() => filtersFromParams(new URLSearchParams(params.toString())));
  const [qInput, setQInput] = useState(filters.q ?? "");
  const [sorting, setSorting] = useState<SortingState>([{ id: "created_at", desc: true }]);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [rows, setRows] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [lists, setLists] = useState<LeadList[]>([]);
  const [saved, setSaved] = useState<SavedSearch[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const [saveName, setSaveName] = useState("");
  const reqId = useRef(0);

  useEffect(() => {
    setColumnVisibility(readStore("lf:cols", { next_follow_up: false }));
    setColumnSizing(readStore("lf:sizes", {}));
    setPageSize(readStore("lf:pageSize", 50));
  }, []);

  const setFilters = useCallback(
    (f: LeadFilters) => {
      const clean = cleanFilters(f);
      setFiltersState(clean);
      setPage(0);
      setRowSelection({});
      const qs = Object.keys(clean).length ? `?f=${encodeURIComponent(JSON.stringify(clean))}` : "";
      router.replace(`/leads${qs}`, { scroll: false });
    },
    [router],
  );

  // Shortcut links (/leads?list=..., ?search=..., ?status=...) while already on this page
  const shortcut = `${params.get("list") ?? ""}|${params.get("search") ?? ""}|${params.get("status") ?? ""}`;
  const lastShortcut = useRef(shortcut);
  useEffect(() => {
    if (shortcut === lastShortcut.current) return;
    lastShortcut.current = shortcut;
    if (shortcut === "||") return;
    const f = filtersFromParams(new URLSearchParams(params.toString()));
    setFilters(f);
    setQInput(f.q ?? "");
  }, [shortcut]); // eslint-disable-line react-hooks/exhaustive-deps

  // /leads?ref=abcd1234 opens the lead behind a tracked outreach link (the code shows on Calendly bookings)
  const ref = params.get("ref");
  useEffect(() => {
    if (!ref) return;
    api<{ leads: { id: string; name: string }[] }>(`/api/leads/by-ref?ref=${encodeURIComponent(ref)}`)
      .then(({ leads }) => {
        openLead(leads[0].id);
        if (leads.length > 1) toast.warning(`More than one lead matches ref ${ref}. Showing ${leads[0].name}.`);
      })
      .catch((e: Error) => toast.error(e.message));
  }, [ref, openLead]);

  // Debounced keyword search
  useEffect(() => {
    const t = setTimeout(() => {
      if ((filters.q ?? "") !== qInput.trim()) setFilters({ ...filters, q: qInput.trim() || undefined });
    }, 300);
    return () => clearTimeout(t);
  }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(
    async (opts: { facets?: boolean } = {}) => {
      const id = ++reqId.current;
      setLoading(true);
      try {
        const r = await api<{ rows: Lead[]; total: number; facets: Facets | null }>("/api/leads/query", {
          body: { filters, sort: sorting[0], page, pageSize, facets: opts.facets !== false },
        });
        if (id !== reqId.current) return;
        setRows(r.rows);
        setTotal(r.total);
        if (r.facets) setFacets(r.facets);
        setError(null);
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [filters, sorting, page, pageSize],
  );

  useEffect(() => {
    load();
  }, [load]);

  const loadLists = useCallback(() => {
    api<{ lists: LeadList[] }>("/api/lists").then((r) => setLists(r.lists)).catch(() => {});
  }, []);
  const loadSaved = useCallback(() => {
    api<{ saved: SavedSearch[] }>("/api/saved-searches").then((r) => setSaved(r.saved)).catch(() => {});
  }, []);
  useEffect(() => {
    loadLists();
    loadSaved();
  }, [loadLists, loadSaved]);

  useLeadChanges((lead, deletedId) => {
    if (deletedId) {
      load();
      return;
    }
    if (lead) setRows((rs) => rs.map((r) => (r.id === lead.id ? { ...r, ...lead } : r)));
  });

  const columns = useMemo<ColumnDef<Lead>[]>(
    () => [
      {
        id: "select",
        size: 36,
        enableResizing: false,
        enableSorting: false,
        enableHiding: false,
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            indeterminate={table.getIsSomePageRowsSelected()}
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
            aria-label="Select all on page"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(!!v)}
            onClick={(e) => e.stopPropagation()}
            aria-label="Select row"
          />
        ),
      },
      {
        id: "name",
        accessorKey: "name",
        header: "Name",
        size: 260,
        enableHiding: false,
        cell: ({ row }) => {
          const l = row.original;
          return (
            <div className="flex min-w-0 items-center gap-2">
              <LeadAvatar name={l.name} domain={l.domain} />
              <div className="min-w-0">
                <div className="truncate font-medium text-foreground">{l.name}</div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {l.domain ?? (l.kind === "individual" ? "Individual" : l.socials.instagram?.replace("https://", "") ?? "")}
                </div>
              </div>
            </div>
          );
        },
      },
      { id: "type", accessorKey: "type", header: "Type", size: 140, cell: ({ getValue }) => <span className="truncate capitalize">{(getValue() as string) ?? "-"}</span> },
      { id: "location", accessorKey: "location", header: "Location", size: 120, cell: ({ getValue }) => <span className="truncate">{(getValue() as string) ?? "-"}</span> },
      {
        id: "contacts",
        header: "Contact",
        size: 150,
        enableSorting: false,
        cell: ({ row }) => (
          <ContactIcons emails={row.original.emails} phone={row.original.phone_normalized ?? row.original.phone} whatsapp={row.original.whatsapp} socials={row.original.socials} />
        ),
      },
      { id: "sources", header: "Source", size: 150, enableSorting: false, cell: ({ row }) => <SourceBadges sources={row.original.sources} /> },
      { id: "status", accessorKey: "status", header: "Status", size: 115, cell: ({ row }) => <StatusBadge status={row.original.status} /> },
      {
        id: "qualify_score",
        accessorKey: "qualify_score",
        header: "Score",
        size: 75,
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1">
            <ScoreBadge score={row.original.qualify_score} status={row.original.qualify_status} reason={row.original.qualify_reason} />
            {row.original.do_not_contact && <span className="text-[10px] font-semibold text-destructive" title="Do not contact">DNC</span>}
          </span>
        ),
      },
      { id: "rating", accessorKey: "rating", header: "Rating", size: 95, cell: ({ row }) => <Rating rating={row.original.rating} reviews={row.original.review_count} /> },
      {
        id: "last_activity_at",
        accessorKey: "last_activity_at",
        header: "Last activity",
        size: 105,
        cell: ({ getValue }) => <span className="text-muted-foreground">{timeAgo(getValue() as string) || "-"}</span>,
      },
      {
        id: "next_follow_up",
        accessorKey: "next_follow_up",
        header: "Follow up",
        size: 100,
        cell: ({ getValue }) => <span className="tabular text-muted-foreground">{(getValue() as string) ?? "-"}</span>,
      },
      {
        id: "created_at",
        accessorKey: "created_at",
        header: "Added",
        size: 90,
        cell: ({ getValue }) => <span className="text-muted-foreground">{timeAgo(getValue() as string)}</span>,
      },
    ],
    [],
  );

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (r) => r.id,
    state: { sorting, rowSelection, columnVisibility, columnSizing },
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: false,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    columnResizeMode: "onChange",
    onSortingChange: (u) => {
      setSorting(u);
      setPage(0);
    },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: (u) =>
      setColumnVisibility((prev) => {
        const next = typeof u === "function" ? u(prev) : u;
        writeStore("lf:cols", next);
        return next;
      }),
    onColumnSizingChange: (u) =>
      setColumnSizing((prev) => {
        const next = typeof u === "function" ? u(prev) : u;
        writeStore("lf:sizes", next);
        return next;
      }),
    getCoreRowModel: getCoreRowModel(),
  });

  const selectedIds = Object.keys(rowSelection).filter((k) => rowSelection[k]);
  const activeCount = countActiveFilters({ ...filters, q: undefined });
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentListId = filters.lists?.length === 1 ? filters.lists[0] : undefined;

  const filterPanel = <FilterPanel filters={filters} facets={facets} lists={lists} onChange={setFilters} />;

  return (
    <div className="flex h-full min-h-0">
      {/* Desktop filter panel */}
      <aside className="hidden w-60 shrink-0 flex-col border-r lg:flex">
        <div className="flex h-11 items-center justify-between border-b px-3">
          <span className="text-xs font-semibold">Filters</span>
          {activeCount > 0 && (
            <button className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer" onClick={() => setFilters({ q: filters.q })}>
              Reset
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">{filterPanel}</div>
      </aside>

      {/* Mobile and tablet filter sheet */}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="p-0">
          <div className="flex items-center justify-between border-b px-4 py-3 pr-12">
            <SheetTitle>Filters</SheetTitle>
            <span className="text-xs text-muted-foreground">{formatNumber(total)} results</span>
          </div>
          <div className="flex-1 overflow-y-auto pb-6">{filterPanel}</div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
          <div className="relative min-w-40 flex-1 sm:max-w-xs">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search name, email, phone..." className="pl-8" />
          </div>
          <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setFiltersOpen(true)}>
            <SlidersHorizontal className="size-3.5" /> Filters {activeCount > 0 && <span className="rounded bg-primary px-1 text-[10px] text-primary-foreground">{activeCount}</span>}
          </Button>
          <div className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground tabular">{formatNumber(total)}</span> leads
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <EnrichmentBar compact onProgress={() => load({ facets: false })} />
            <QualifyBar onProgress={() => load()} />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Bookmark className="size-3.5" /> <span className="max-sm:hidden">Saved</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel>Saved searches</DropdownMenuLabel>
                {saved.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">Nothing saved yet</p>}
                {saved.map((s) => (
                  <DropdownMenuItem key={s.id} onSelect={() => { setFilters(s.filters as LeadFilters); setQInput((s.filters as LeadFilters).q ?? ""); }} className="group">
                    <span className="flex-1 truncate">{s.name}</span>
                    <button
                      className="opacity-0 group-hover:opacity-100 cursor-pointer"
                      onClick={async (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        await api(`/api/saved-searches/${s.id}`, { method: "DELETE" }).catch((err) => toast.error(err.message));
                        loadSaved();
                      }}
                      aria-label={`Delete ${s.name}`}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" disabled={countActiveFilters(filters) === 0}>
                  Save search
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end">
                <form
                  className="grid gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!saveName.trim()) return;
                    try {
                      await api("/api/saved-searches", { body: { name: saveName.trim(), filters } });
                      toast.success("Search saved");
                      setSaveName("");
                      loadSaved();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                >
                  <Input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Dubai IELTS with email" autoFocus />
                  <Button size="sm" type="submit">
                    Save current filters
                  </Button>
                </form>
              </PopoverContent>
            </Popover>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-sm" className="max-md:hidden" aria-label="Columns">
                  <Columns3 className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Columns</DropdownMenuLabel>
                {table
                  .getAllLeafColumns()
                  .filter((c) => c.getCanHide())
                  .map((c) => (
                    <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                      {COLUMN_LABELS[c.id] ?? c.id}
                    </DropdownMenuCheckboxItem>
                  ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    setColumnSizing({});
                    writeStore("lf:sizes", {});
                  }}
                >
                  Reset column widths
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Export all filtered leads"
              title="Export all filtered leads to CSV"
              onClick={async () => {
                try {
                  await downloadPost("/api/leads/export", { filters });
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              <Download className="size-3.5" />
            </Button>
          </div>
        </div>

        {countActiveFilters(filters) > 0 && (
          <div className="border-b px-3 py-2">
            <FilterChips
              filters={filters}
              lists={lists}
              onChange={(f) => {
                setFilters(f);
                if (!f.q) setQInput("");
              }}
            />
          </div>
        )}

        {selectedIds.length > 0 && (
          <BulkBar
            ids={selectedIds}
            lists={lists}
            currentListId={currentListId}
            onClear={() => setRowSelection({})}
            onDone={() => load()}
            onListsChanged={loadLists}
          />
        )}

        {error && <ErrorState message={error} onRetry={() => load()} />}

        {/* Desktop table */}
        <div className="relative hidden min-h-0 flex-1 overflow-auto md:block">
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]" style={{ tableLayout: "fixed" }}>
            <thead className="sticky top-0 z-10 bg-background">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => {
                    const sorted = h.column.getIsSorted();
                    return (
                      <th
                        key={h.id}
                        style={{ width: h.getSize() }}
                        className="relative h-9 border-b px-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground select-none"
                      >
                        {h.column.getCanSort() ? (
                          <button className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer" onClick={h.column.getToggleSortingHandler()}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-30" />}
                          </button>
                        ) : (
                          flexRender(h.column.columnDef.header, h.getContext())
                        )}
                        {h.column.getCanResize() && (
                          <div
                            onMouseDown={h.getResizeHandler()}
                            onTouchStart={h.getResizeHandler()}
                            onDoubleClick={() => h.column.resetSize()}
                            className={cn(
                              "absolute top-1.5 right-0 bottom-1.5 w-1 cursor-col-resize rounded bg-border opacity-0 hover:opacity-100",
                              h.column.getIsResizing() && "bg-primary opacity-100",
                            )}
                          />
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {loading && rows.length === 0
                ? Array.from({ length: 12 }).map((_, i) => (
                    <tr key={i}>
                      {table.getVisibleLeafColumns().map((c) => (
                        <td key={c.id} className="h-11 border-b px-2.5">
                          <Skeleton className="h-3.5 w-3/4" />
                        </td>
                      ))}
                    </tr>
                  ))
                : table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => openLead(row.original.id)}
                      className={cn("group cursor-pointer hover:bg-accent/40", row.getIsSelected() && "bg-primary/5")}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} style={{ width: cell.column.getSize(), maxWidth: cell.column.getSize() }} className="h-11 overflow-hidden border-b px-2.5 whitespace-nowrap">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
            </tbody>
          </table>
          {loading && rows.length > 0 && <div className="pointer-events-none absolute inset-x-0 top-9 h-0.5 animate-pulse bg-primary/60" />}
          {!loading && rows.length === 0 && !error && <NoLeads filtered={countActiveFilters(filters) > 0} onClear={() => { setFilters({}); setQInput(""); }} />}
        </div>

        {/* Mobile cards */}
        <div className="min-h-0 flex-1 overflow-auto md:hidden">
          {loading && rows.length === 0 ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          ) : rows.length === 0 && !error ? (
            <NoLeads filtered={countActiveFilters(filters) > 0} onClear={() => { setFilters({}); setQInput(""); }} />
          ) : (
            <ul className="divide-y pb-20">
              {rows.map((l) => {
                const phone = l.phone_normalized ?? l.phone;
                const wa = l.whatsapp ?? phone;
                return (
                  <li key={l.id} className={cn("flex gap-3 px-3 py-3", rowSelection[l.id] && "bg-primary/5")} onClick={() => openLead(l.id)}>
                    <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                      <Checkbox checked={!!rowSelection[l.id]} onCheckedChange={(v) => setRowSelection((s) => ({ ...s, [l.id]: !!v }))} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{l.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{[l.type, l.location].filter(Boolean).join(" · ")}</div>
                        </div>
                        <StatusBadge status={l.status} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <ContactIcons emails={l.emails} phone={phone} whatsapp={l.whatsapp} socials={l.socials} />
                        <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {phone && (
                            <Button asChild size="icon-sm" variant="secondary" aria-label="Call">
                              <a href={`tel:${phone}`}>
                                <Phone className="size-3.5" />
                              </a>
                            </Button>
                          )}
                          {wa && (
                            <Button asChild size="icon-sm" variant="secondary" aria-label="WhatsApp">
                              <a href={waLink(wa)} target="_blank" rel="noreferrer">
                                <WhatsAppIcon className="size-3.5 text-green-500" />
                              </a>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground max-md:mb-0">
          <span className="tabular">
            {formatNumber(from)} to {formatNumber(to)} of {formatNumber(total)}
          </span>
          <div className="flex items-center gap-1.5">
            <NativeSelect
              value={pageSize}
              onChange={(e) => {
                const n = Number(e.target.value);
                setPageSize(n);
                writeStore("lf:pageSize", n);
                setPage(0);
              }}
              className="h-7 w-20 text-xs"
            >
              {[25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </NativeSelect>
            <Button size="icon-sm" variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft className="size-3.5" />
            </Button>
            <span className="tabular">
              {page + 1} / {pageCount}
            </span>
            <Button size="icon-sm" variant="outline" disabled={page + 1 >= pageCount} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NoLeads({ filtered, onClear }: { filtered: boolean; onClear: () => void }) {
  return filtered ? (
    <EmptyState
      icon={<SearchIcon />}
      title="No leads match these filters"
      action={
        <Button size="sm" variant="outline" onClick={onClear}>
          Clear filters
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={<Users />}
      title="No leads yet"
      description="Run a search to discover tuition centers, academies and tutors, or paste and import your own."
      action={
        <Button asChild size="sm">
          <Link href="/search">Find leads</Link>
        </Button>
      }
    />
  );
}
