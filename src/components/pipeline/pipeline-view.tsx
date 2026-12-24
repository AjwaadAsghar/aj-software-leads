"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarClock, Search as SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Input, Skeleton } from "@/components/ui/primitives";
import { ContactIcons, ErrorState, LeadAvatar } from "@/components/leads/lead-bits";
import { useLeadChanges, useLeadDrawer } from "@/components/leads/lead-drawer";
import { ReplyActions } from "@/components/leads/reply-actions";
import { api } from "@/lib/client-api";
import { LEAD_STATUSES, type LeadStatus, type Socials } from "@/lib/constants";
import { cn, formatNumber, todayISO } from "@/lib/utils";

interface Card {
  id: string;
  name: string;
  type: string | null;
  location: string | null;
  phone_normalized: string | null;
  whatsapp: string | null;
  emails: string[];
  domain: string | null;
  socials: Socials;
  status: LeadStatus;
  next_follow_up: string | null;
}

interface Column {
  status: LeadStatus;
  total: number;
  leads: Card[];
}

function LeadCard({ lead, overlay, onChanged }: { lead: Card; overlay?: boolean; onChanged?: () => void }) {
  const due = lead.next_follow_up && lead.next_follow_up <= todayISO();
  return (
    <div className={cn("rounded-md border bg-card p-2.5 text-xs shadow-xs", overlay && "rotate-2 shadow-xl ring-2 ring-primary/40")}>
      <div className="flex items-center gap-2">
        <LeadAvatar name={lead.name} domain={lead.domain} className="size-6" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{lead.name}</div>
          <div className="truncate text-[11px] text-muted-foreground">{[lead.type, lead.location].filter(Boolean).join(" · ")}</div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between">
        <ContactIcons emails={lead.emails} phone={lead.phone_normalized} whatsapp={lead.whatsapp} socials={lead.socials ?? {}} />
        {lead.next_follow_up && (
          <span className={cn("inline-flex items-center gap-1 text-[10px]", due ? "text-amber-400" : "text-muted-foreground")}>
            <CalendarClock className="size-3" />
            {lead.next_follow_up.slice(5)}
          </span>
        )}
      </div>
      {!overlay && lead.status === "contacted" && (
        <ReplyActions compact leadId={lead.id} leadName={lead.name} status={lead.status} onDone={onChanged} className="mt-2 border-t pt-2" />
      )}
    </div>
  );
}

function DraggableCard({ lead, onOpen, onChanged }: { lead: Card; onOpen: () => void; onChanged?: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id, data: { lead } });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} onClick={onOpen} className={cn("cursor-grab touch-manipulation active:cursor-grabbing", isDragging && "opacity-30")}>
      <LeadCard lead={lead} onChanged={onChanged} />
    </div>
  );
}

function DroppableColumn({ column, children }: { column: Column; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.status });
  const meta = LEAD_STATUSES.find((s) => s.value === column.status)!;
  return (
    <div className="flex w-64 shrink-0 flex-col rounded-lg bg-muted/40 sm:w-72">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <span className={cn("size-2 rounded-full", meta.dot)} />
        <span className="text-xs font-semibold">{meta.label}</span>
        <span className="ml-auto text-[11px] tabular text-muted-foreground">{formatNumber(column.total)}</span>
      </div>
      <div ref={setNodeRef} className={cn("flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto rounded-b-lg px-2 pb-2 transition-colors", isOver && "bg-primary/10")}>
        {children}
      </div>
    </div>
  );
}

export function PipelineView() {
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [active, setActive] = useState<Card | null>(null);
  const { openLead } = useLeadDrawer();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const load = useCallback(async () => {
    try {
      const r = await api<{ columns: Column[] }>(`/api/pipeline${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      setColumns(r.columns);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useLeadChanges(() => load());

  const onDragStart = (e: DragStartEvent) => setActive((e.active.data.current as { lead: Card }).lead);

  const onDragEnd = async (e: DragEndEvent) => {
    setActive(null);
    const to = e.over?.id as LeadStatus | undefined;
    const lead = (e.active.data.current as { lead: Card } | undefined)?.lead;
    if (!to || !lead || lead.status === to || !columns) return;

    // Optimistic move
    const prev = columns;
    setColumns(
      columns.map((c) =>
        c.status === lead.status
          ? { ...c, total: c.total - 1, leads: c.leads.filter((l) => l.id !== lead.id) }
          : c.status === to
            ? { ...c, total: c.total + 1, leads: [{ ...lead, status: to }, ...c.leads] }
            : c,
      ),
    );
    try {
      await api(`/api/leads/${lead.id}`, { method: "PATCH", body: { status: to } });
    } catch (err) {
      setColumns(prev);
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Pipeline"
        description="Drag cards between stages. Click a card for details."
        actions={
          <div className="relative w-56">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name" className="pl-8" />
          </div>
        }
      />
      {error && <ErrorState message={error} onRetry={load} />}
      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden p-3 md:p-4">
        {!columns ? (
          <div className="flex gap-3">
            {LEAD_STATUSES.map((s) => (
              <Skeleton key={s.value} className="h-96 w-64 shrink-0 sm:w-72" />
            ))}
          </div>
        ) : (
          <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
            <div className="flex h-full gap-3">
              {columns.map((col) => (
                <DroppableColumn key={col.status} column={col}>
                  {col.leads.map((l) => (
                    <DraggableCard key={l.id} lead={l} onOpen={() => openLead(l.id)} onChanged={load} />
                  ))}
                  {col.total > col.leads.length && (
                    <p className="py-1 text-center text-[11px] text-muted-foreground">
                      Showing {col.leads.length} of {formatNumber(col.total)}
                    </p>
                  )}
                  {col.leads.length === 0 && <p className="py-6 text-center text-[11px] text-muted-foreground/60">Drop leads here</p>}
                </DroppableColumn>
              ))}
            </div>
            <DragOverlay>{active ? <LeadCard lead={active} overlay /> : null}</DragOverlay>
          </DndContext>
        )}
      </div>
    </div>
  );
}
