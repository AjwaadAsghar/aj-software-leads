"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, CalendarClock, Check, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { WhatsAppIcon } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/primitives";
import { EmptyState, ErrorState, LeadAvatar, StatusBadge } from "@/components/leads/lead-bits";
import { useLeadChanges, useLeadDrawer } from "@/components/leads/lead-drawer";
import { api } from "@/lib/client-api";
import type { Lead } from "@/lib/lead-types";
import { addDaysISO, cn, todayISO, waLink } from "@/lib/utils";

function daysOverdue(date: string) {
  const diff = (new Date(todayISO()).getTime() - new Date(date).getTime()) / 864e5;
  return Math.round(diff);
}

function Row({ lead, onReschedule, onOpen }: { lead: Lead; onReschedule: (days: number | null) => void; onOpen: () => void }) {
  const phone = lead.phone_normalized ?? lead.phone;
  const wa = lead.whatsapp ?? phone;
  const overdue = lead.next_follow_up ? daysOverdue(lead.next_follow_up) : 0;
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-2.5 hover:bg-accent/30">
      <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer" onClick={onOpen}>
        <LeadAvatar name={lead.name} domain={lead.domain} />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium">{lead.name}</div>
          <div className="truncate text-[11px] text-muted-foreground">{[lead.type, lead.location].filter(Boolean).join(" · ")}</div>
        </div>
      </button>
      <StatusBadge status={lead.status} />
      <span className={cn("w-24 text-[11px] tabular", overdue > 0 ? "text-amber-400" : "text-muted-foreground")}>
        {overdue > 0 ? `${overdue}d overdue` : overdue === 0 ? "Today" : lead.next_follow_up}
      </span>
      <div className="flex items-center gap-1">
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
        {lead.emails[0] && (
          <Button asChild size="icon-sm" variant="secondary" aria-label="Email">
            <a href={`mailto:${lead.emails[0]}`}>
              <Mail className="size-3.5" />
            </a>
          </Button>
        )}
        <Button size="xs" variant="outline" onClick={() => onReschedule(1)}>
          +1d
        </Button>
        <Button size="xs" variant="outline" onClick={() => onReschedule(3)}>
          +3d
        </Button>
        <Button size="xs" variant="outline" onClick={() => onReschedule(7)}>
          +1w
        </Button>
        <Button size="xs" variant="ghost" onClick={() => onReschedule(null)} title="Mark done and clear the follow up">
          <Check className="size-3" /> Done
        </Button>
      </div>
    </li>
  );
}

export function FollowUpsView() {
  const [data, setData] = useState<{ due: Lead[]; upcoming: Lead[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { openLead } = useLeadDrawer();

  const load = useCallback(async () => {
    try {
      setData(await api<{ due: Lead[]; upcoming: Lead[] }>(`/api/follow-ups?today=${todayISO()}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useLeadChanges(() => load());

  const reschedule = async (lead: Lead, days: number | null) => {
    try {
      await api(`/api/leads/${lead.id}`, { method: "PATCH", body: { next_follow_up: days === null ? null : addDaysISO(days) } });
      if (days === null) await api(`/api/leads/${lead.id}/activities`, { body: { kind: "note", text: "Follow up done" } });
      toast.success(days === null ? "Follow up done" : `Moved to ${addDaysISO(days)}`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="pb-10">
      <PageHeader title="Follow ups" description="Leads whose follow up date is today or overdue." />
      {error && <ErrorState message={error} onRetry={load} />}
      <div className="grid gap-4 p-4 md:p-5">
        <Card className="overflow-hidden">
          <div className="flex items-center gap-2 border-b px-3 py-2.5 text-xs font-semibold">
            <CalendarClock className="size-4 text-amber-400" /> Due today and overdue
            {data && <span className="text-muted-foreground">({data.due.length})</span>}
          </div>
          {!data ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : data.due.length === 0 ? (
            <EmptyState icon={<CalendarCheck />} title="All caught up" description="No follow ups due. Set dates from the lead drawer or the bulk action bar." />
          ) : (
            <ul className="divide-y">
              {data.due.map((l) => (
                <Row key={l.id} lead={l} onOpen={() => openLead(l.id)} onReschedule={(d) => reschedule(l, d)} />
              ))}
            </ul>
          )}
        </Card>

        {data && data.upcoming.length > 0 && (
          <Card className="overflow-hidden">
            <div className="border-b px-3 py-2.5 text-xs font-semibold">Next 7 days ({data.upcoming.length})</div>
            <ul className="divide-y">
              {data.upcoming.map((l) => (
                <Row key={l.id} lead={l} onOpen={() => openLead(l.id)} onReschedule={(d) => reschedule(l, d)} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
