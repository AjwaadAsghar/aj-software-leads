"use client";

import { useMemo, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { Checkbox, Collapsible, CollapsibleContent, CollapsibleTrigger, Input, Label } from "@/components/ui/primitives";
import { ENRICHMENT_LABEL, QUALIFY_LABEL, STATUS_LABEL, sourceLabel, type EnrichmentStatus, type LeadStatus, type QualifyStatus } from "@/lib/constants";
import type { Facets, FacetValue, LeadFilters, LeadList } from "@/lib/lead-types";
import { addDaysISO, cn, formatNumber, todayISO } from "@/lib/utils";

type ArrayKey = "locations" | "types" | "statuses" | "kinds" | "sources" | "lists" | "enrichment" | "qualify";
type BoolKey = "has_email" | "has_phone" | "has_whatsapp" | "has_social";

function Group({
  title,
  count,
  defaultOpen,
  children,
  onClear,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(!!defaultOpen || !!count);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b">
      <div className="flex items-center">
        <CollapsibleTrigger className="flex h-9 flex-1 items-center gap-1.5 px-3 text-left text-xs font-medium hover:bg-accent/40 cursor-pointer">
          <ChevronRight className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-90")} />
          {title}
          {!!count && <span className="ml-1 rounded bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">{count}</span>}
        </CollapsibleTrigger>
        {!!count && onClear && (
          <button onClick={onClear} className="mr-2 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer" aria-label={`Clear ${title}`}>
            <X className="size-3" />
          </button>
        )}
      </div>
      <CollapsibleContent className="px-3 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function CheckList({
  values,
  selected,
  onToggle,
  label = (v) => v,
  searchable,
}: {
  values: FacetValue[];
  selected: string[];
  onToggle: (v: string) => void;
  label?: (v: string) => string;
  searchable?: boolean;
}) {
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);
  // Keep selected values visible even when their count drops to zero
  const merged = useMemo(() => {
    const map = new Map(values.map((v) => [v.value, v]));
    for (const s of selected) if (!map.has(s)) map.set(s, { value: s, count: 0 });
    return [...map.values()];
  }, [values, selected]);
  const filtered = q ? merged.filter((v) => label(v.value).toLowerCase().includes(q.toLowerCase())) : merged;
  const shown = showAll ? filtered : filtered.slice(0, 8);

  if (merged.length === 0) return <p className="text-[11px] text-muted-foreground">No values yet</p>;
  return (
    <div className="grid gap-0.5">
      {searchable && merged.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." className="mb-1 h-7 text-xs" />}
      {shown.map((v) => (
        <Label key={v.value} className="flex h-6 cursor-pointer items-center gap-2 rounded px-1 font-normal text-foreground hover:bg-accent/40">
          <Checkbox checked={selected.includes(v.value)} onCheckedChange={() => onToggle(v.value)} />
          <span className="min-w-0 flex-1 truncate text-xs">{label(v.value)}</span>
          <span className="text-[11px] tabular text-muted-foreground">{formatNumber(v.count)}</span>
        </Label>
      ))}
      {filtered.length > 8 && (
        <button className="mt-1 text-left text-[11px] text-primary hover:underline cursor-pointer" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show less" : `Show all ${filtered.length}`}
        </button>
      )}
    </div>
  );
}

export function FilterPanel({
  filters,
  facets,
  lists,
  onChange,
}: {
  filters: LeadFilters;
  facets: Facets | null;
  lists: LeadList[];
  onChange: (f: LeadFilters) => void;
}) {
  const toggle = (key: ArrayKey, value: string) => {
    const cur = filters[key] ?? [];
    onChange({ ...filters, [key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] });
  };
  const clear = (...keys: (keyof LeadFilters)[]) => {
    const next = { ...filters };
    for (const k of keys) delete next[k];
    onChange(next);
  };
  const setBool = (key: BoolKey, on: boolean) => {
    const next = { ...filters };
    if (on) next[key] = true;
    else delete next[key];
    onChange(next);
  };
  const listName = (id: string) => lists.find((l) => l.id === id)?.name ?? "Deleted list";
  const f = facets;

  const contactCount = (["has_email", "has_phone", "has_whatsapp", "has_social"] as const).filter((k) => filters[k] !== undefined).length;
  const ratingCount = (filters.rating_min !== undefined ? 1 : 0) + (filters.rating_max !== undefined ? 1 : 0);
  const dateCount = (filters.added_from ? 1 : 0) + (filters.added_to ? 1 : 0);

  return (
    <div className="text-[13px]">
      <Group title="Location" count={filters.locations?.length} defaultOpen onClear={() => clear("locations")}>
        <CheckList values={f?.locations ?? []} selected={filters.locations ?? []} onToggle={(v) => toggle("locations", v)} searchable />
      </Group>
      <Group title="Type" count={filters.types?.length} defaultOpen onClear={() => clear("types")}>
        <CheckList values={f?.types ?? []} selected={filters.types ?? []} onToggle={(v) => toggle("types", v)} searchable />
      </Group>
      <Group title="Source" count={filters.sources?.length} onClear={() => clear("sources")}>
        <CheckList values={f?.sources ?? []} selected={filters.sources ?? []} onToggle={(v) => toggle("sources", v)} label={sourceLabel} />
      </Group>
      <Group
        title="Qualification"
        count={(filters.qualify?.length ?? 0) + (filters.score_min !== undefined ? 1 : 0) + (filters.dnc !== undefined ? 1 : 0)}
        defaultOpen
        onClear={() => clear("qualify", "score_min", "dnc")}
      >
        <CheckList
          values={f?.qualify ?? []}
          selected={filters.qualify ?? []}
          onToggle={(v) => toggle("qualify", v)}
          label={(v) => QUALIFY_LABEL[v as QualifyStatus] ?? v}
        />
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Min score</span>
          <Input
            type="number"
            min={0}
            max={100}
            placeholder="0"
            className="h-7 w-16 text-xs"
            value={filters.score_min ?? ""}
            onChange={(e) => onChange({ ...filters, score_min: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
          {[50, 70, 85].map((s) => (
            <button key={s} className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent cursor-pointer" onClick={() => onChange({ ...filters, score_min: s })}>
              {s}+
            </button>
          ))}
        </div>
        <Label className="mt-2 flex h-6 cursor-pointer items-center gap-2 rounded px-1 font-normal text-foreground hover:bg-accent/40">
          <Checkbox checked={filters.dnc === false} onCheckedChange={(c) => onChange({ ...filters, dnc: c === true ? false : undefined })} />
          <span className="flex-1 text-xs">Hide do not contact</span>
          <span className="text-[11px] tabular text-muted-foreground">{formatNumber(f?.dnc ?? 0)}</span>
        </Label>
      </Group>
      <Group title="Status" count={filters.statuses?.length} defaultOpen onClear={() => clear("statuses")}>
        <CheckList
          values={f?.statuses ?? []}
          selected={filters.statuses ?? []}
          onToggle={(v) => toggle("statuses", v)}
          label={(v) => STATUS_LABEL[v as LeadStatus] ?? v}
        />
      </Group>
      <Group title="List" count={filters.lists?.length} onClear={() => clear("lists")}>
        <CheckList values={f?.lists ?? []} selected={filters.lists ?? []} onToggle={(v) => toggle("lists", v)} label={listName} />
      </Group>
      <Group title="Contact info" count={contactCount} defaultOpen onClear={() => clear("has_email", "has_phone", "has_whatsapp", "has_social")}>
        <div className="grid gap-0.5">
          {(
            [
              ["has_email", "Has email"],
              ["has_phone", "Has phone"],
              ["has_whatsapp", "Has WhatsApp"],
              ["has_social", "Has social profile"],
            ] as const
          ).map(([key, label]) => (
            <Label key={key} className="flex h-6 cursor-pointer items-center gap-2 rounded px-1 font-normal text-foreground hover:bg-accent/40">
              <Checkbox checked={filters[key] === true} onCheckedChange={(c) => setBool(key, c === true)} />
              <span className="flex-1 text-xs">{label}</span>
              <span className="text-[11px] tabular text-muted-foreground">{formatNumber(f?.[key] ?? 0)}</span>
            </Label>
          ))}
        </div>
      </Group>
      <Group title="Rating" count={ratingCount} onClear={() => clear("rating_min", "rating_max")}>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            step="0.1"
            min={0}
            max={5}
            placeholder="Min"
            className="h-7 text-xs"
            value={filters.rating_min ?? ""}
            onChange={(e) => onChange({ ...filters, rating_min: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
          <span className="text-muted-foreground">to</span>
          <Input
            type="number"
            step="0.1"
            min={0}
            max={5}
            placeholder="Max"
            className="h-7 text-xs"
            value={filters.rating_max ?? ""}
            onChange={(e) => onChange({ ...filters, rating_max: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {[4, 4.5].map((r) => (
            <button key={r} className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent cursor-pointer" onClick={() => onChange({ ...filters, rating_min: r, rating_max: undefined })}>
              {r}+
            </button>
          ))}
        </div>
      </Group>
      <Group title="Date added" count={dateCount} onClear={() => clear("added_from", "added_to")}>
        <div className="grid gap-1.5">
          <Input type="date" className="h-7 text-xs" value={filters.added_from ?? ""} onChange={(e) => onChange({ ...filters, added_from: e.target.value || undefined })} />
          <Input type="date" className="h-7 text-xs" value={filters.added_to ?? ""} onChange={(e) => onChange({ ...filters, added_to: e.target.value || undefined })} />
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["Today", 0],
                ["7 days", -7],
                ["30 days", -30],
              ] as const
            ).map(([label, d]) => (
              <button
                key={label}
                className="rounded border px-1.5 py-0.5 text-[11px] hover:bg-accent cursor-pointer"
                onClick={() => onChange({ ...filters, added_from: d === 0 ? todayISO() : addDaysISO(d), added_to: undefined })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Group>
      <Group title="Kind" count={filters.kinds?.length} onClear={() => clear("kinds")}>
        <CheckList values={f?.kinds ?? []} selected={filters.kinds ?? []} onToggle={(v) => toggle("kinds", v)} label={(v) => (v === "business" ? "Business" : "Individual tutor")} />
      </Group>
      <Group title="Enrichment" count={filters.enrichment?.length} onClear={() => clear("enrichment")}>
        <CheckList
          values={f?.enrichment ?? []}
          selected={filters.enrichment ?? []}
          onToggle={(v) => toggle("enrichment", v)}
          label={(v) => ENRICHMENT_LABEL[v as EnrichmentStatus] ?? v}
        />
      </Group>
      <Group title="Follow up" count={filters.follow_up ? 1 : 0} onClear={() => clear("follow_up")}>
        <div className="grid gap-0.5">
          {(
            [
              ["due", "Due or overdue"],
              ["scheduled", "Scheduled"],
              ["none", "Not scheduled"],
            ] as const
          ).map(([v, label]) => (
            <Label key={v} className="flex h-6 cursor-pointer items-center gap-2 rounded px-1 font-normal text-foreground hover:bg-accent/40">
              <Checkbox checked={filters.follow_up === v} onCheckedChange={(c) => onChange({ ...filters, follow_up: c === true ? v : undefined })} />
              <span className="text-xs">{label}</span>
            </Label>
          ))}
        </div>
      </Group>
    </div>
  );
}

/** Removable chips for every active filter value. */
export function FilterChips({ filters, lists, onChange }: { filters: LeadFilters; lists: LeadList[]; onChange: (f: LeadFilters) => void }) {
  const chips: { key: string; label: string; remove: () => void }[] = [];
  const removeValue = (key: ArrayKey, v: string) => onChange({ ...filters, [key]: (filters[key] ?? []).filter((x) => x !== v) });
  const removeKey = (...keys: (keyof LeadFilters)[]) => {
    const next = { ...filters };
    for (const k of keys) delete next[k];
    onChange(next);
  };

  if (filters.q) chips.push({ key: "q", label: `"${filters.q}"`, remove: () => removeKey("q") });
  const arr: [ArrayKey, string, (v: string) => string][] = [
    ["locations", "Location", (v) => v],
    ["types", "Type", (v) => v],
    ["sources", "Source", sourceLabel],
    ["statuses", "Status", (v) => STATUS_LABEL[v as LeadStatus] ?? v],
    ["lists", "List", (v) => lists.find((l) => l.id === v)?.name ?? "List"],
    ["kinds", "Kind", (v) => v],
    ["enrichment", "Enrichment", (v) => ENRICHMENT_LABEL[v as EnrichmentStatus] ?? v],
    ["qualify", "Qualification", (v) => QUALIFY_LABEL[v as QualifyStatus] ?? v],
  ];
  for (const [key, name, label] of arr) {
    for (const v of filters[key] ?? []) chips.push({ key: `${key}:${v}`, label: `${name}: ${label(v)}`, remove: () => removeValue(key, v) });
  }
  if (filters.has_email) chips.push({ key: "has_email", label: "Has email", remove: () => removeKey("has_email") });
  if (filters.has_phone) chips.push({ key: "has_phone", label: "Has phone", remove: () => removeKey("has_phone") });
  if (filters.has_whatsapp) chips.push({ key: "has_whatsapp", label: "Has WhatsApp", remove: () => removeKey("has_whatsapp") });
  if (filters.has_social) chips.push({ key: "has_social", label: "Has social", remove: () => removeKey("has_social") });
  if (filters.rating_min !== undefined || filters.rating_max !== undefined)
    chips.push({ key: "rating", label: `Rating ${filters.rating_min ?? 0} to ${filters.rating_max ?? 5}`, remove: () => removeKey("rating_min", "rating_max") });
  if (filters.added_from || filters.added_to)
    chips.push({ key: "added", label: `Added ${filters.added_from ?? "start"} to ${filters.added_to ?? "today"}`, remove: () => removeKey("added_from", "added_to") });
  if (filters.score_min !== undefined) chips.push({ key: "score", label: `Score ${filters.score_min}+`, remove: () => removeKey("score_min") });
  if (filters.dnc === false) chips.push({ key: "dnc", label: "Hide do not contact", remove: () => removeKey("dnc") });
  if (filters.dnc === true) chips.push({ key: "dnc", label: "Do not contact only", remove: () => removeKey("dnc") });
  if (filters.search_id) chips.push({ key: "search", label: "New from a search", remove: () => removeKey("search_id") });
  if (filters.follow_up) chips.push({ key: "follow_up", label: `Follow up: ${filters.follow_up}`, remove: () => removeKey("follow_up") });

  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <span key={c.key} className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 pr-1 pl-2.5 text-[11px] text-primary">
          <span className="max-w-48 truncate">{c.label}</span>
          <button onClick={c.remove} className="rounded-full p-0.5 hover:bg-primary/20 cursor-pointer" aria-label={`Remove ${c.label}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <button onClick={() => onChange({})} className="ml-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline cursor-pointer">
        Clear all
      </button>
    </div>
  );
}
