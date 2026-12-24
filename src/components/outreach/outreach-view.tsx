"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Ban, Check, CircleCheck, Inbox, LoaderCircle, Mail, RefreshCw, Send, Sparkles, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { WhatsAppIcon } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { Badge, Card, Checkbox, Input, NativeSelect, Progress, Skeleton, Textarea } from "@/components/ui/primitives";
import { ContactIcons, EmptyState, ErrorState, LeadAvatar, ScoreBadge } from "@/components/leads/lead-bits";
import { useLeadChanges, useLeadDrawer } from "@/components/leads/lead-drawer";
import { ReplyActions } from "@/components/leads/reply-actions";
import { api, ApiError } from "@/lib/client-api";
import { CHANNEL_LABEL, type LeadStatus, type OutreachChannel, type Socials } from "@/lib/constants";
import type { Lead } from "@/lib/lead-types";
import { cn, formatNumber, todayISO, waLink } from "@/lib/utils";

type Tab = "ready" | "drafts" | "approved" | "due" | "scheduled" | "sent";

interface ItemLead {
  id: string;
  name: string;
  kind: string;
  type: string | null;
  location: string | null;
  domain: string | null;
  website: string | null;
  whatsapp: string | null;
  phone_normalized: string | null;
  primary_email: string | null;
  email_quality: string;
  emails: string[];
  socials: Socials;
  qualify_score: number | null;
  qualify_reason: string | null;
  status: string;
}

interface Item {
  id: string;
  lead_id: string;
  channel: OutreachChannel;
  step: number;
  status: string;
  subject: string | null;
  body: string | null;
  due_date: string;
  skipped_reason: string | null;
  sent_at: string | null;
  lead: ItemLead | null;
}

interface Stats {
  stats: {
    channels: { channel: OutreachChannel; first_sent: number; followups_sent: number; replied: number; demos: number; sent_today: number }[];
    queue: { drafts: number; approved: number; due: number; scheduled: number };
  };
  ready: number;
  caps: Record<OutreachChannel, number>;
}

const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: "ready", label: "Ready", hint: "Qualified leads that passed every filter and were never contacted" },
  { id: "drafts", label: "Review drafts", hint: "Edit, approve or skip. Nothing is sent without approval." },
  { id: "approved", label: "To send", hint: "Approved messages. Click to open WhatsApp, your mail app or the profile." },
  { id: "due", label: "Follow ups due", hint: "No reply yet and the follow up date has arrived" },
  { id: "scheduled", label: "Scheduled", hint: "Future follow ups. They stop automatically when a lead replies." },
  { id: "sent", label: "Sent", hint: "Everything you have sent" },
];

const stepLabel = (step: number) => (step === 1 ? "First message" : `Follow up ${step - 1}`);

function ChannelIcon({ channel, className }: { channel: OutreachChannel; className?: string }) {
  if (channel === "whatsapp") return <WhatsAppIcon className={cn("size-3.5 text-green-500", className)} />;
  if (channel === "email") return <Mail className={cn("size-3.5 text-sky-400", className)} />;
  return <Send className={cn("size-3.5 text-pink-400", className)} />;
}

function words(t: string | null) {
  return (t ?? "").trim().split(/\s+/).filter(Boolean).length;
}

/** Run an async job over items in groups, reporting progress. */
async function inBatches<T>(items: T[], size: number, fn: (batch: T[]) => Promise<void>, onProgress: (done: number) => void) {
  let done = 0;
  for (let i = 0; i < items.length; i += size) {
    await fn(items.slice(i, i + size));
    done = Math.min(items.length, i + size);
    onProgress(done);
  }
}

export function OutreachView() {
  const [tab, setTab] = useState<Tab>("ready");
  const [stats, setStats] = useState<Stats | null>(null);

  const loadStats = useCallback(() => {
    api<Stats>("/api/outreach/stats").then(setStats).catch(() => {});
  }, []);
  useEffect(loadStats, [loadStats]);

  const counts: Record<Tab, number | undefined> = {
    ready: stats?.ready,
    drafts: stats?.stats.queue.drafts,
    approved: stats?.stats.queue.approved,
    due: stats?.stats.queue.due,
    scheduled: stats ? stats.stats.queue.scheduled - stats.stats.queue.due : undefined,
    sent: undefined,
  };

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Outreach"
        description="Qualified leads only. Claude writes, you review and approve, you send from your own WhatsApp, email or social account."
        actions={
          stats && (
            <div className="flex flex-wrap gap-1.5">
              {stats.stats.channels.map((c) => {
                const cap = stats.caps[c.channel];
                const full = c.sent_today >= cap;
                return (
                  <Badge key={c.channel} variant="muted" className={cn("h-6 gap-1.5 px-2", full && "bg-amber-500/15 text-amber-400")}>
                    <ChannelIcon channel={c.channel} className="size-3" />
                    <span className="tabular">
                      {c.sent_today}/{cap} today
                    </span>
                  </Badge>
                );
              })}
            </div>
          )
        }
      />
      <div className="flex gap-1 overflow-x-auto border-b px-3 md:px-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[13px] text-muted-foreground hover:text-foreground cursor-pointer",
              tab === t.id && "font-medium text-foreground after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded after:bg-primary",
            )}
          >
            {t.label}
            {counts[t.id] !== undefined && counts[t.id]! > 0 && (
              <span className={cn("rounded px-1.5 text-[10px] font-semibold tabular", t.id === "due" || t.id === "approved" ? "bg-primary text-primary-foreground" : "bg-muted")}>
                {formatNumber(counts[t.id]!)}
              </span>
            )}
          </button>
        ))}
      </div>
      <p className="border-b px-4 py-1.5 text-[11px] text-muted-foreground">{TABS.find((t) => t.id === tab)?.hint}</p>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "ready" ? (
          <ReadyTab onChanged={loadStats} goTo={setTab} />
        ) : (
          <ItemsTab key={tab} tab={tab} onChanged={loadStats} goTo={setTab} caps={stats?.caps} />
        )}
      </div>
    </div>
  );
}

// Ready -------------------------------------------------------------------------------

function ReadyTab({ onChanged, goTo }: { onChanged: () => void; goTo: (t: Tab) => void }) {
  const [rows, setRows] = useState<Lead[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [channel, setChannel] = useState<"auto" | OutreachChannel>("auto");
  const [minScore, setMinScore] = useState<number | "">("");
  const [working, setWorking] = useState<{ done: number; total: number } | null>(null);
  const { openLead } = useLeadDrawer();

  const load = useCallback(async () => {
    try {
      const r = await api<{ rows: Lead[]; total: number }>("/api/outreach/ready", { body: { pageSize: 200, minScore: minScore === "" ? null : minScore } });
      setRows(r.rows);
      setTotal(r.total);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [minScore]);
  useEffect(() => {
    load();
  }, [load]);
  useLeadChanges(() => load());

  const generate = async (ids: string[]) => {
    if (!ids.length) return;
    setWorking({ done: 0, total: ids.length });
    let ok = 0;
    const errors: string[] = [];
    await inBatches(
      ids,
      5,
      async (batch) => {
        try {
          const r = await api<{ results: { ok: boolean; error?: string }[] }>("/api/outreach/generate", { body: { leadIds: batch, channel } });
          for (const x of r.results) {
            if (x.ok) ok++;
            else errors.push(x.error ?? "Failed");
          }
        } catch (e) {
          errors.push((e as Error).message);
        }
      },
      (done) => setWorking({ done, total: ids.length }),
    );
    setWorking(null);
    setSelected(new Set());
    if (ok) toast.success(`${ok} drafts ready for review`, { action: { label: "Review", onClick: () => goTo("drafts") } });
    if (errors.length) toast.error(errors.slice(0, 3).join("\n"));
    load();
    onChanged();
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!rows)
    return (
      <div className="space-y-2 p-4">
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
        <Skeleton className="h-10" />
      </div>
    );

  const allSelected = rows.length > 0 && selected.size === rows.length;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Checkbox
          checked={allSelected}
          indeterminate={selected.size > 0 && !allSelected}
          onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())}
          aria-label="Select all"
        />
        <span className="text-xs text-muted-foreground">
          {selected.size ? `${selected.size} selected` : `${formatNumber(total)} ready`}
          {total > rows.length && ` (showing top ${rows.length} by score)`}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-muted-foreground">Min score</span>
          <Input type="number" min={0} max={100} value={minScore} onChange={(e) => setMinScore(e.target.value === "" ? "" : Number(e.target.value))} className="h-7 w-16 text-xs" />
          <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} className="h-7 w-40 text-xs">
            <option value="auto">Best channel per lead</option>
            <option value="whatsapp">WhatsApp only</option>
            <option value="email">Email only</option>
            <option value="dm">Social DM only</option>
          </NativeSelect>
          <Button size="sm" disabled={!selected.size || !!working} onClick={() => generate([...selected])}>
            {working ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            Write drafts{selected.size ? ` (${selected.size})` : ""}
          </Button>
        </div>
      </div>
      {working && (
        <div className="flex items-center gap-2 border-b px-4 py-2">
          <Progress value={(working.done / working.total) * 100} />
          <span className="shrink-0 text-[11px] tabular text-muted-foreground">
            {working.done}/{working.total}
          </span>
        </div>
      )}
      {rows.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title="No qualified leads waiting"
          description="Run a search, enrich websites, then click Qualify on the Leads page. Leads scoring at or above your threshold in Settings show up here."
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/leads">Go to Leads</Link>
            </Button>
          }
        />
      ) : (
        <ul className="divide-y">
          {rows.map((l) => (
            <li key={l.id} className={cn("flex items-center gap-3 px-4 py-2.5 hover:bg-accent/30", selected.has(l.id) && "bg-primary/5")}>
              <Checkbox
                checked={selected.has(l.id)}
                onCheckedChange={(v) => {
                  const next = new Set(selected);
                  if (v) next.add(l.id);
                  else next.delete(l.id);
                  setSelected(next);
                }}
              />
              <ScoreBadge score={l.qualify_score} status={l.qualify_status} />
              <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer" onClick={() => openLead(l.id)}>
                <LeadAvatar name={l.name} domain={l.domain} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{l.name}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{l.qualify_reason ?? [l.type, l.location].filter(Boolean).join(" · ")}</div>
                </div>
              </button>
              <div className="hidden sm:block">
                <ContactIcons emails={l.primary_email ? [l.primary_email] : []} phone={l.phone_normalized} whatsapp={l.whatsapp} socials={l.socials} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Queue items ---------------------------------------------------------------------------

function ItemsTab({ tab, onChanged, goTo, caps }: { tab: Exclude<Tab, "ready">; onChanged: () => void; goTo: (t: Tab) => void; caps?: Record<OutreachChannel, number> }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ items: Item[] }>(`/api/outreach/items?tab=${tab}&today=${todayISO()}`);
      setItems(r.items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [tab]);
  useEffect(() => {
    load();
  }, [load]);
  useLeadChanges(() => load());

  const refresh = () => {
    load();
    onChanged();
  };
  const remove = (id: string) => setItems((xs) => xs?.filter((x) => x.id !== id) ?? null);

  const writeFollowUps = async (ids: string[]) => {
    setWorking({ done: 0, total: ids.length });
    const errors: string[] = [];
    let ok = 0;
    await inBatches(
      ids,
      5,
      async (batch) => {
        try {
          const r = await api<{ results: { ok: boolean; error?: string }[] }>("/api/outreach/generate", { body: { itemIds: batch } });
          for (const x of r.results) {
            if (x.ok) ok++;
            else errors.push(x.error ?? "Failed");
          }
        } catch (e) {
          errors.push((e as Error).message);
        }
      },
      (done) => setWorking({ done, total: ids.length }),
    );
    setWorking(null);
    if (ok) toast.success(`${ok} follow up drafts ready`, { action: { label: "Review", onClick: () => goTo("drafts") } });
    if (errors.length) toast.error(errors.slice(0, 3).join("\n"));
    refresh();
  };

  const approveAll = async () => {
    if (!items?.length) return;
    setWorking({ done: 0, total: items.length });
    let done = 0;
    for (const it of items) {
      await api(`/api/outreach/items/${it.id}`, { method: "PATCH", body: { status: "approved" } }).catch(() => {});
      setWorking({ done: ++done, total: items.length });
    }
    setWorking(null);
    toast.success(`${done} messages approved`, { action: { label: "Send", onClick: () => goTo("approved") } });
    refresh();
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!items)
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
    );

  const toolbar =
    tab === "drafts" && items.length > 1 ? (
      <Button size="sm" variant="outline" onClick={approveAll} disabled={!!working}>
        <Check /> Approve all {items.length}
      </Button>
    ) : tab === "due" && items.length > 0 ? (
      <Button size="sm" onClick={() => writeFollowUps(items.map((i) => i.id))} disabled={!!working}>
        {working ? <LoaderCircle className="animate-spin" /> : <Sparkles />} Write {items.length} follow up drafts
      </Button>
    ) : null;

  return (
    <div>
      {(toolbar || working) && (
        <div className="flex items-center gap-3 border-b px-4 py-2">
          {toolbar}
          {working && (
            <>
              <Progress value={(working.done / working.total) * 100} className="max-w-xs" />
              <span className="text-[11px] tabular text-muted-foreground">
                {working.done}/{working.total}
              </span>
            </>
          )}
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState icon={<CircleCheck />} title="Nothing here" description={TABS.find((t) => t.id === tab)?.hint} />
      ) : tab === "drafts" ? (
        <div className="grid gap-3 p-3 md:p-4 xl:grid-cols-2">
          {items.map((it) => (
            <DraftCard key={it.id} item={it} onDone={() => { remove(it.id); onChanged(); }} />
          ))}
        </div>
      ) : tab === "approved" ? (
        <div className="grid gap-3 p-3 md:p-4 xl:grid-cols-2">
          {items.map((it) => (
            <SendCard key={it.id} item={it} caps={caps} onDone={() => { remove(it.id); onChanged(); }} />
          ))}
        </div>
      ) : (
        <ItemList items={items} tab={tab} onChanged={refresh} />
      )}
    </div>
  );
}

function LeadLine({ lead, item }: { lead: ItemLead | null; item: Item }) {
  const { openLead } = useLeadDrawer();
  if (!lead) return null;
  return (
    <button className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer" onClick={() => openLead(lead.id)}>
      <LeadAvatar name={lead.name} domain={lead.domain} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium">{lead.name}</span>
          <ScoreBadge score={lead.qualify_score} status="qualified" />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ChannelIcon channel={item.channel} className="size-3" />
          {CHANNEL_LABEL[item.channel]} · {stepLabel(item.step)}
          {item.channel === "email" && lead.primary_email && <span className="truncate">· {lead.primary_email}</span>}
        </div>
      </div>
    </button>
  );
}

function DraftCard({ item, onDone }: { item: Item; onDone: () => void }) {
  const [subject, setSubject] = useState(item.subject ?? "");
  const [body, setBody] = useState(item.body ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = subject !== (item.subject ?? "") || body !== (item.body ?? "");

  const save = async (extra: Record<string, unknown>, msg?: string) => {
    setBusy(true);
    try {
      await api(`/api/outreach/items/${item.id}`, { method: "PATCH", body: { ...(dirty ? { subject: subject || null, body } : {}), ...extra } });
      if (msg) toast.success(msg);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    setBusy(true);
    try {
      await api("/api/outreach/generate", { body: { itemIds: [item.id] } });
      const r = await api<{ items: Item[] }>(`/api/outreach/items?tab=drafts`);
      const fresh = r.items.find((x) => x.id === item.id);
      if (fresh) {
        setSubject(fresh.subject ?? "");
        setBody(fresh.body ?? "");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const n = words(body);
  return (
    <Card className="flex flex-col gap-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <LeadLine lead={item.lead} item={item} />
        <Button size="icon-xs" variant="ghost" onClick={regenerate} disabled={busy} title="Rewrite">
          <RefreshCw className={cn("size-3", busy && "animate-spin")} />
        </Button>
      </div>
      {item.lead?.qualify_reason && <p className="text-[11px] text-muted-foreground">{item.lead.qualify_reason}</p>}
      {item.channel === "email" && item.step === 1 && <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />}
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-32" />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={cn("mr-auto text-[11px] tabular", n >= 90 ? "text-destructive" : "text-muted-foreground")}>{n} words</span>
        <Button
          size="xs"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={async () => {
            if (!item.lead || !confirm(`Mark ${item.lead.name} as do not contact? It will never come back in outreach.`)) return;
            await api(`/api/leads/${item.lead.id}`, { method: "PATCH", body: { do_not_contact: true, dnc_reason: "Rejected during review" } }).catch((e) => toast.error(e.message));
            onDone();
          }}
        >
          <Ban className="size-3" /> Never
        </Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => save({ status: "skipped", skipped_reason: "Skipped in review" }, "Skipped")}>
          Skip
        </Button>
        <Button size="xs" disabled={busy || !body.trim()} onClick={() => save({ status: "approved" }, "Approved")}>
          <Check className="size-3" /> Approve
        </Button>
      </div>
    </Card>
  );
}

function SendCard({ item, caps, onDone }: { item: Item; caps?: Record<OutreachChannel, number>; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const lead = item.lead;
  const socials = lead?.socials ?? {};
  const profile = socials.instagram ?? socials.facebook ?? socials.linkedin ?? socials.x ?? null;
  const email = lead?.primary_email ?? lead?.emails[0] ?? null;
  const phone = lead?.whatsapp ?? lead?.phone_normalized ?? null;

  const href = useMemo(() => {
    if (!lead) return null;
    if (item.channel === "whatsapp" && phone) return waLink(phone, item.body ?? "");
    if (item.channel === "email" && email) {
      const subj = item.subject ?? (item.step > 1 ? "Following up" : "");
      return `mailto:${email}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(item.body ?? "")}`;
    }
    if (item.channel === "dm" && profile) return profile;
    return null;
  }, [lead, item, phone, email, profile]);

  const markSent = async (override = false): Promise<void> => {
    setBusy(true);
    try {
      await api(`/api/outreach/items/${item.id}/sent`, { body: { override } });
      toast.success(`Logged as sent to ${lead?.name}`);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) {
        if (confirm(`${e.message}\n\nSend anyway?`)) return markSent(true);
      } else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    if (item.channel === "dm" && item.body) {
      try {
        await navigator.clipboard.writeText(item.body);
        toast.success("Message copied. Paste it in the DM.");
      } catch {}
    }
    if (href) window.open(href, "_blank", "noopener");
    markSent();
  };

  return (
    <Card className="flex flex-col gap-2 p-3">
      <LeadLine lead={lead} item={item} />
      {item.subject && <p className="text-xs font-medium">{item.subject}</p>}
      <p className="max-h-40 overflow-y-auto rounded-md bg-muted/40 p-2.5 text-xs whitespace-pre-wrap">{item.body}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {caps && <span className="mr-auto text-[11px] text-muted-foreground">Daily limit {caps[item.channel]}</span>}
        <Button
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            await api(`/api/outreach/items/${item.id}`, { method: "PATCH", body: { status: "draft" } }).catch((e) => toast.error(e.message));
            onDone();
          }}
        >
          <Undo2 className="size-3" /> Edit
        </Button>
        <Button size="xs" variant="outline" disabled={busy} onClick={() => markSent()} title="You already sent it another way">
          Mark sent
        </Button>
        <Button size="xs" disabled={busy || !href} onClick={open}>
          <ChannelIcon channel={item.channel} className="size-3 text-current" />
          {item.channel === "whatsapp" ? "Open WhatsApp" : item.channel === "email" ? "Open email" : "Copy and open profile"}
        </Button>
      </div>
      {!href && <p className="text-[11px] text-destructive">No {CHANNEL_LABEL[item.channel]} contact for this lead. Edit the lead or skip.</p>}
    </Card>
  );
}

function ItemList({ items, tab, onChanged }: { items: Item[]; tab: Tab; onChanged: () => void }) {
  return (
    <ul className="divide-y">
      {items.map((it) => (
        <li key={it.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 hover:bg-accent/30">
          <div className="min-w-0 flex-1">
            <LeadLine lead={it.lead} item={it} />
          </div>
          {tab === "sent" ? (
            <>
              <span className="max-w-sm truncate text-[11px] text-muted-foreground" title={it.body ?? ""}>
                {it.sent_at && new Date(it.sent_at).toLocaleDateString()} · {it.body}
              </span>
              {it.lead && <ReplyActions leadId={it.lead.id} leadName={it.lead.name} status={it.lead.status as LeadStatus} onDone={onChanged} />}
            </>
          ) : (
            <>
              <span className="text-[11px] tabular text-muted-foreground">Due {it.due_date}</span>
              <Button
                size="icon-xs"
                variant="ghost"
                title="Cancel this follow up"
                onClick={async () => {
                  await api(`/api/outreach/items/${it.id}`, { method: "DELETE" }).catch((e) => toast.error(e.message));
                  onChanged();
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
