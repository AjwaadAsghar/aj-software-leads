"use client";

import { ReplyActions } from "@/components/leads/reply-actions";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ExternalLink,
  Globe,
  LoaderCircle,
  Mail,
  MapPin,
  Ban,
  Gauge,
  Pencil,
  Phone,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { FacebookIcon, InstagramIcon, LinkedinIcon, WhatsAppIcon, XIcon } from "@/components/brand-icons";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/overlays";
import { Badge, Input, Label, NativeSelect, Separator, Skeleton, Textarea } from "@/components/ui/primitives";
import { CopyButton, LeadAvatar, Rating, ScoreBadge, SourceBadges } from "@/components/leads/lead-bits";
import { api } from "@/lib/client-api";
import { ACTIVITY_LABEL, EMAIL_QUALITY_LABEL, ENRICHMENT_LABEL, LEAD_STATUSES, QUALIFY_LABEL, sourceLabel, type ActivityKind, type LeadStatus } from "@/lib/constants";
import type { Activity, Lead } from "@/lib/lead-types";
import { addDaysISO, cn, fillTemplate, timeAgo, waLink } from "@/lib/utils";

// Context ---------------------------------------------------------------------

type Listener = (lead: Lead | null, deletedId?: string) => void;

interface DrawerCtx {
  openLead: (id: string) => void;
  /** Subscribe to lead updates from the drawer so pages can refresh. */
  subscribe: (fn: Listener) => () => void;
}

const Ctx = createContext<DrawerCtx | null>(null);

export function useLeadDrawer() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLeadDrawer must be used inside LeadDrawerProvider");
  return ctx;
}

/** Re-run a callback whenever the drawer changes or deletes a lead. */
export function useLeadChanges(fn: Listener) {
  const { subscribe } = useLeadDrawer();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribe((lead, deleted) => ref.current(lead, deleted)), [subscribe]);
}

interface SettingsLite {
  offer_text: string;
  templates: { email: string; whatsapp: string; dm: string; style_notes: string };
}

export function LeadDrawerProvider({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const listeners = useRef(new Set<Listener>());
  const [settings, setSettings] = useState<SettingsLite | null>(null);

  const subscribe = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  const emit = useCallback((lead: Lead | null, deletedId?: string) => {
    listeners.current.forEach((fn) => fn(lead, deletedId));
  }, []);

  const openLead = useCallback(
    (id: string) => {
      setOpenId(id);
      if (!settings) {
        api<{ settings: SettingsLite }>("/api/settings")
          .then((r) => setSettings(r.settings))
          .catch(() => {});
      }
    },
    [settings],
  );

  const value = useMemo(() => ({ openLead, subscribe }), [openLead, subscribe]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={!!openId} onOpenChange={(o) => !o && setOpenId(null)}>
        <SheetContent side="right" className="sm:max-w-[560px]">
          {openId && <LeadDetail key={openId} id={openId} settings={settings} onChanged={emit} onClose={() => setOpenId(null)} />}
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}

// Detail ----------------------------------------------------------------------

interface DetailData {
  lead: Lead;
  activities: Activity[];
  lists: { id: string; name: string }[];
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="px-5 py-4">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ContactRow({ icon, value, href, onOpen, extra }: { icon: React.ReactNode; value: string; href?: string; onOpen?: () => void; extra?: React.ReactNode }) {
  return (
    <div className="group flex min-h-8 items-center gap-2.5 rounded-md px-1.5 hover:bg-accent/50">
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      {href ? (
        <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" onClick={onOpen} className="min-w-0 flex-1 truncate text-[13px] hover:text-primary hover:underline">
          {value}
        </a>
      ) : (
        <span className="min-w-0 flex-1 truncate text-[13px]">{value}</span>
      )}
      {extra}
      <CopyButton value={value} />
    </div>
  );
}

function LeadDetail({
  id,
  settings,
  onChanged,
  onClose,
}: {
  id: string;
  settings: SettingsLite | null;
  onChanged: (lead: Lead | null, deletedId?: string) => void;
  onClose: () => void;
}) {
  const [data, setData] = useState<DetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    try {
      setError(null);
      const d = await api<DetailData>(`/api/leads/${id}`);
      setData(d);
      setNotes(d.lead.notes ?? "");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (body: Record<string, unknown>, message?: string) => {
    try {
      const r = await api<{ lead: Lead }>(`/api/leads/${id}`, { method: "PATCH", body });
      onChanged(r.lead);
      await load();
      if (message) toast.success(message);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const logActivity = async (kind: ActivityKind, text?: string) => {
    try {
      await api(`/api/leads/${id}/activities`, { body: { kind, text } });
      await load();
      if (data) onChanged(data.lead);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (error) {
    return (
      <div className="p-6">
        <SheetTitle>Could not load lead</SheetTitle>
        <p className="mt-2 text-xs text-destructive">{error}</p>
        <Button className="mt-4" size="sm" variant="outline" onClick={load}>
          Retry
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-3 p-5">
        <SheetTitle className="sr-only">Loading lead</SheetTitle>
        <div className="flex gap-3">
          <Skeleton className="size-10" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
        <Skeleton className="h-24" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  const { lead, activities, lists } = data;
  const phone = lead.phone_normalized ?? lead.phone;
  const waMessage = settings?.templates.whatsapp
    ? fillTemplate(settings.templates.whatsapp, { name: lead.name, type: lead.type, location: lead.location })
    : undefined;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="border-b px-5 pt-4 pb-3 pr-12">
        <div className="flex items-start gap-3">
          <LeadAvatar name={lead.name} domain={lead.domain} className="size-10 text-xs" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-base leading-tight">{lead.name}</SheetTitle>
            <SheetDescription className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span>{[lead.type, lead.location].filter(Boolean).join(" · ") || "No type"}</span>
              <Badge variant="muted" className="capitalize">{lead.kind}</Badge>
              <Rating rating={lead.rating} reviews={lead.review_count} />
            </SheetDescription>
          </div>
        </div>

        <ReplyActions
          leadId={lead.id}
          leadName={lead.name}
          status={lead.status}
          compact
          className="mt-3"
          onDone={async (l) => {
            if (l) onChanged(l);
            await load();
          }}
        />

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label>Status</Label>
            <NativeSelect value={lead.status} onChange={(e) => patch({ status: e.target.value as LeadStatus }, "Status updated")}>
              {LEAD_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="grid gap-1">
            <Label>Next follow up</Label>
            <Input
              type="date"
              value={lead.next_follow_up ?? ""}
              onChange={(e) => patch({ next_follow_up: e.target.value || null }, e.target.value ? "Follow up set" : "Follow up cleared")}
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {[
            ["Tomorrow", 1],
            ["In 3 days", 3],
            ["Next week", 7],
            ["In 2 weeks", 14],
          ].map(([label, days]) => (
            <Button key={label} size="xs" variant="outline" onClick={() => patch({ next_follow_up: addDaysISO(days as number) }, `Follow up ${String(label).toLowerCase()}`)}>
              <CalendarDays className="size-3" /> {label}
            </Button>
          ))}
        </div>

        {lead.do_not_contact && (
          <p className="mt-3 flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
            <Ban className="size-3.5" /> Do not contact{lead.dnc_reason ? `: ${lead.dnc_reason}` : ""}
          </p>
        )}

        {/* Quick actions */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Button asChild={!!phone} variant="secondary" size="sm" disabled={!phone}>
            {phone ? (
              <a href={`tel:${phone}`} onClick={() => logActivity("call", `Called ${phone}`)}>
                <Phone /> Call
              </a>
            ) : (
              <span>
                <Phone /> Call
              </span>
            )}
          </Button>
          <Button asChild={!!(lead.whatsapp || phone)} variant="secondary" size="sm" disabled={!(lead.whatsapp || phone)}>
            {lead.whatsapp || phone ? (
              <a href={waLink((lead.whatsapp ?? phone)!, waMessage)} target="_blank" rel="noreferrer" onClick={() => logActivity("whatsapp", "Opened WhatsApp chat")}>
                <WhatsAppIcon className="size-4" /> WhatsApp
              </a>
            ) : (
              <span>
                <WhatsAppIcon className="size-4" /> WhatsApp
              </span>
            )}
          </Button>
          <Button asChild={lead.emails.length > 0} variant="secondary" size="sm" disabled={!lead.emails.length}>
            {lead.emails.length ? (
              <a href={`mailto:${lead.emails[0]}`} onClick={() => logActivity("email", `Opened email to ${lead.emails[0]}`)}>
                <Mail /> Email
              </a>
            ) : (
              <span>
                <Mail /> Email
              </span>
            )}
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {editing ? (
          <EditLead lead={lead} onCancel={() => setEditing(false)} onSave={async (body) => (await patch(body, "Lead updated")) && setEditing(false)} />
        ) : (
          <>
            <QualificationSection lead={lead} onChanged={load} patch={patch} />
            <Separator />
            <Section
              title="Contact"
              action={
                <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
                  <Pencil className="size-3" /> Edit
                </Button>
              }
            >
              <div className="grid gap-0.5">
                {phone && <ContactRow icon={<Phone />} value={phone} href={`tel:${phone}`} onOpen={() => logActivity("call", `Called ${phone}`)} />}
                {lead.whatsapp && (
                  <ContactRow
                    icon={<WhatsAppIcon />}
                    value={lead.whatsapp}
                    href={waLink(lead.whatsapp, waMessage)}
                    onOpen={() => logActivity("whatsapp", "Opened WhatsApp chat")}
                  />
                )}
                {lead.emails.map((e) => (
                  <ContactRow key={e} icon={<Mail />} value={e} href={`mailto:${e}`} onOpen={() => logActivity("email", `Opened email to ${e}`)} />
                ))}
                {lead.website && <ContactRow icon={<Globe />} value={lead.website.replace(/^https?:\/\//, "")} href={lead.website} />}
                {lead.address && (
                  <ContactRow
                    icon={<MapPin />}
                    value={lead.address}
                    href={lead.maps_url ?? `https://www.google.com/maps/search/${encodeURIComponent(lead.address)}`}
                  />
                )}
                {!phone && !lead.whatsapp && !lead.emails.length && !lead.website && (
                  <p className="px-1.5 text-xs text-muted-foreground">No direct contact details yet.</p>
                )}
              </div>
              {lead.website && (
                <p className="mt-2 flex items-center gap-2 px-1.5 text-[11px] text-muted-foreground">
                  Website enrichment: {ENRICHMENT_LABEL[lead.enrichment_status]}
                  {lead.enrichment_error && <span className="truncate text-destructive/80">({lead.enrichment_error})</span>}
                  {(lead.enrichment_status === "failed" || lead.enrichment_status === "enriched") && (
                    <button
                      className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground cursor-pointer"
                      onClick={async () => {
                        await api("/api/leads/bulk", { body: { action: "re_enrich", ids: [lead.id] } }).catch((e) => toast.error(e.message));
                        await load();
                        toast.success("Queued for enrichment");
                      }}
                    >
                      <RefreshCw className="size-3" /> Re-run
                    </button>
                  )}
                </p>
              )}
            </Section>

            <Separator />
            <Section title="Social profiles">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["instagram", "Instagram", InstagramIcon],
                    ["facebook", "Facebook", FacebookIcon],
                    ["linkedin", "LinkedIn", LinkedinIcon],
                    ["x", "X", XIcon],
                  ] as const
                ).map(([key, label, Icon]) =>
                  lead.socials[key] ? (
                    <Button key={key} asChild size="sm" variant="outline">
                      <a href={lead.socials[key]} target="_blank" rel="noreferrer" onClick={() => logActivity("dm", `Opened ${label} profile`)}>
                        <Icon className="size-3.5" /> {label} <ExternalLink className="size-3 opacity-50" />
                      </a>
                    </Button>
                  ) : null,
                )}
                {!Object.values(lead.socials).some(Boolean) && <p className="text-xs text-muted-foreground">No social profiles found.</p>}
              </div>
              {lead.bio && <p className="mt-3 rounded-md bg-muted/50 p-2.5 text-xs leading-relaxed text-muted-foreground">{lead.bio}</p>}
            </Section>

            <Separator />
            <DraftsSection leadId={lead.id} lead={lead} onLog={logActivity} />

            <Separator />
            <Section title="Notes">
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => notes !== (lead.notes ?? "") && patch({ notes }, "Notes saved")}
                placeholder="Decision maker, objections, current software..."
                className="min-h-24"
              />
            </Section>

            <Separator />
            <ActivitySection activities={activities} onAdd={logActivity} />

            <Separator />
            <Section title="Found on">
              <SourceBadges sources={lead.sources} max={10} />
              {lead.source_urls.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {lead.source_urls.map((u) => (
                    <li key={u} className="truncate text-xs">
                      <a href={u} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-primary hover:underline">
                        {u}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {lead.maps_url && (
                <a href={lead.maps_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary">
                  <MapPin className="size-3" /> Open in Google Maps
                </a>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                <span>Added {new Date(lead.created_at).toLocaleDateString()}</span>
                <span title="The ?ref= code in this lead's outreach links">· Ref {lead.id.slice(0, 8)}</span>
                {lists.length > 0 && <span>· Lists: {lists.map((l) => l.name).join(", ")}</span>}
                {lead.sources.length > 0 && <span>· {lead.sources.map(sourceLabel).join(", ")}</span>}
              </div>
            </Section>

            <Separator />
            <div className="px-5 py-4">
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={async () => {
                  if (!confirm(`Delete ${lead.name}? This also deletes its notes and activity.`)) return;
                  try {
                    await api(`/api/leads/${lead.id}`, { method: "DELETE" });
                    toast.success("Lead deleted");
                    onChanged(null, lead.id);
                    onClose();
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <Trash2 /> Delete lead
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Activity ------------------------------------------------------------------------

function ActivitySection({ activities, onAdd }: { activities: Activity[]; onAdd: (kind: ActivityKind, text?: string) => Promise<void> }) {
  const [kind, setKind] = useState<ActivityKind>("note");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <Section title="Activity">
      <form
        className="mb-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim() && kind === "note") return;
          setSaving(true);
          await onAdd(kind, text.trim() || undefined);
          setText("");
          setSaving(false);
        }}
      >
        <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)} className="w-28 shrink-0">
          {(["note", "call", "email", "whatsapp", "dm"] as const).map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_LABEL[k]}
            </option>
          ))}
        </NativeSelect>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened?" />
        <Button size="default" type="submit" disabled={saving}>
          Log
        </Button>
      </form>
      {activities.length === 0 ? (
        <p className="text-xs text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="relative space-y-3 border-l pl-4">
          {activities.map((a) => (
            <li key={a.id} className="relative">
              <span
                className={cn(
                  "absolute top-1 -left-[21px] size-2.5 rounded-full border-2 border-background",
                  a.kind === "status_change" ? "bg-primary" : a.kind === "note" ? "bg-muted-foreground" : "bg-emerald-500",
                )}
              />
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-medium">{ACTIVITY_LABEL[a.kind]}</span>
                <span className="text-[11px] text-muted-foreground" title={new Date(a.created_at).toLocaleString()}>
                  {timeAgo(a.created_at)}
                </span>
              </div>
              {a.text && <p className="mt-0.5 text-xs whitespace-pre-wrap text-muted-foreground">{a.text}</p>}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

// AI drafts -----------------------------------------------------------------------

interface Drafts {
  email_subject: string;
  email_body: string;
  whatsapp: string;
  dm: string;
}

function words(t: string) {
  return t.trim().split(/\s+/).filter(Boolean).length;
}

function DraftsSection({ leadId, lead, onLog }: { leadId: string; lead: Lead; onLog: (kind: ActivityKind, text?: string) => Promise<void> }) {
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"email" | "whatsapp" | "dm">("email");

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<{ drafts: Drafts }>(`/api/leads/${leadId}/drafts`, { method: "POST" });
      setDrafts(r.drafts);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const wa = lead.whatsapp ?? lead.phone_normalized;
  const social = lead.socials.instagram ?? lead.socials.facebook ?? lead.socials.linkedin ?? lead.socials.x;

  return (
    <Section
      title="AI message drafts"
      action={
        <Button size="xs" variant={drafts ? "ghost" : "default"} onClick={generate} disabled={loading}>
          {loading ? <LoaderCircle className="size-3 animate-spin" /> : <Sparkles className="size-3" />}
          {drafts ? "Regenerate" : "Draft messages"}
        </Button>
      }
    >
      {error && <p className="mb-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">{error}</p>}
      {!drafts && !loading && !error && (
        <p className="text-xs text-muted-foreground">Claude drafts a short email, WhatsApp message and DM using this lead and your offer. Nothing is sent automatically.</p>
      )}
      {loading && !drafts && <Skeleton className="h-28" />}
      {drafts && (
        <div className="grid gap-2">
          <div className="flex gap-1 rounded-md bg-muted p-0.5">
            {(["email", "whatsapp", "dm"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn("flex-1 rounded px-2 py-1 text-xs font-medium cursor-pointer", tab === t ? "bg-background shadow-xs" : "text-muted-foreground")}
              >
                {t === "email" ? "Email" : t === "whatsapp" ? "WhatsApp" : "Social DM"}
              </button>
            ))}
          </div>

          {tab === "email" && (
            <>
              <Input value={drafts.email_subject} onChange={(e) => setDrafts({ ...drafts, email_subject: e.target.value })} />
              <Textarea value={drafts.email_body} onChange={(e) => setDrafts({ ...drafts, email_body: e.target.value })} className="min-h-40" />
              <DraftActions
                text={`${drafts.email_body}`}
                count={words(drafts.email_body)}
                openHref={lead.emails[0] ? `mailto:${lead.emails[0]}?subject=${encodeURIComponent(drafts.email_subject)}&body=${encodeURIComponent(drafts.email_body)}` : undefined}
                openLabel="Open in mail app"
                onSent={() => onLog("email", `Sent email: ${drafts.email_subject}`)}
              />
            </>
          )}
          {tab === "whatsapp" && (
            <>
              <Textarea value={drafts.whatsapp} onChange={(e) => setDrafts({ ...drafts, whatsapp: e.target.value })} className="min-h-32" />
              <DraftActions
                text={drafts.whatsapp}
                count={words(drafts.whatsapp)}
                openHref={wa ? waLink(wa, drafts.whatsapp) : undefined}
                openLabel="Open in WhatsApp"
                onSent={() => onLog("whatsapp", `Sent WhatsApp: ${drafts.whatsapp.slice(0, 120)}`)}
              />
            </>
          )}
          {tab === "dm" && (
            <>
              <Textarea value={drafts.dm} onChange={(e) => setDrafts({ ...drafts, dm: e.target.value })} className="min-h-32" />
              <DraftActions
                text={drafts.dm}
                count={words(drafts.dm)}
                openHref={social}
                openLabel="Open profile"
                onSent={() => onLog("dm", `Sent DM: ${drafts.dm.slice(0, 120)}`)}
              />
            </>
          )}
        </div>
      )}
    </Section>
  );
}

function DraftActions({ text, count, openHref, openLabel, onSent }: { text: string; count: number; openHref?: string; openLabel: string; onSent: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={cn("mr-auto text-[11px] tabular", count >= 90 ? "text-destructive" : "text-muted-foreground")}>{count} words</span>
      <CopyButton value={text} label="Copy" className="border px-2" />
      {openHref && (
        <Button asChild size="xs" variant="outline">
          <a href={openHref} target="_blank" rel="noreferrer">
            {openLabel}
          </a>
        </Button>
      )}
      <Button size="xs" variant="secondary" onClick={onSent}>
        Log as sent
      </Button>
    </div>
  );
}

// Edit form -------------------------------------------------------------------------

function EditLead({ lead, onCancel, onSave }: { lead: Lead; onCancel: () => void; onSave: (body: Record<string, unknown>) => void }) {
  const [form, setForm] = useState({
    name: lead.name,
    kind: lead.kind,
    type: lead.type ?? "",
    location: lead.location ?? "",
    address: lead.address ?? "",
    phone: lead.phone_normalized ?? lead.phone ?? "",
    whatsapp: lead.whatsapp ?? "",
    emails: lead.emails.join(", "),
    website: lead.website ?? "",
    instagram: lead.socials.instagram ?? "",
    facebook: lead.socials.facebook ?? "",
    linkedin: lead.socials.linkedin ?? "",
    x: lead.socials.x ?? "",
    bio: lead.bio ?? "",
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  const field = (k: keyof typeof form, label: string, placeholder?: string) => (
    <div className="grid gap-1">
      <Label>{label}</Label>
      <Input value={form[k]} onChange={set(k)} placeholder={placeholder} />
    </div>
  );

  return (
    <form
      className="grid gap-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          name: form.name,
          kind: form.kind,
          type: form.type || null,
          location: form.location || null,
          address: form.address || null,
          phone: form.phone || null,
          whatsapp: form.whatsapp || null,
          emails: form.emails.split(/[,;\s]+/).filter(Boolean),
          website: form.website || null,
          socials: { instagram: form.instagram || null, facebook: form.facebook || null, linkedin: form.linkedin || null, x: form.x || null },
          bio: form.bio || null,
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        {field("name", "Name")}
        <div className="grid gap-1">
          <Label>Kind</Label>
          <NativeSelect value={form.kind} onChange={set("kind")}>
            <option value="business">Business</option>
            <option value="individual">Individual</option>
          </NativeSelect>
        </div>
        {field("type", "Type", "tuition center")}
        {field("location", "Location", "Dubai")}
        {field("phone", "Phone", "+971 50 123 4567")}
        {field("whatsapp", "WhatsApp", "+971 50 123 4567")}
      </div>
      {field("emails", "Emails (comma separated)")}
      {field("website", "Website")}
      {field("address", "Address")}
      <div className="grid grid-cols-2 gap-3">
        {field("instagram", "Instagram URL")}
        {field("facebook", "Facebook URL")}
        {field("linkedin", "LinkedIn URL")}
        {field("x", "X URL")}
      </div>
      <div className="grid gap-1">
        <Label>Bio</Label>
        <Textarea value={form.bio} onChange={set("bio")} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          Save
        </Button>
      </div>
    </form>
  );
}

// Qualification ----------------------------------------------------------------------

function QualificationSection({
  lead,
  onChanged,
  patch,
}: {
  lead: Lead;
  onChanged: () => Promise<void>;
  patch: (body: Record<string, unknown>, message?: string) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const rescore = async () => {
    setBusy(true);
    try {
      await api(`/api/qualify?id=${lead.id}`, { method: "POST" });
      await onChanged();
      toast.success("Score updated");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Qualification"
      action={
        <div className="flex gap-1">
          <Button size="xs" variant="ghost" onClick={rescore} disabled={busy}>
            {busy ? <LoaderCircle className="size-3 animate-spin" /> : <Gauge className="size-3" />} Re-score
          </Button>
          {lead.do_not_contact ? (
            <Button size="xs" variant="ghost" onClick={() => patch({ do_not_contact: false, dnc_reason: null }, "Removed from do not contact")}>
              Allow contact
            </Button>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                const reason = prompt("Why? This also blocks its email, domain and phone if found again.", "Not interested");
                if (reason !== null) patch({ do_not_contact: true, dnc_reason: reason || "Do not contact" }, "Marked do not contact");
              }}
            >
              <Ban className="size-3" /> Do not contact
            </Button>
          )}
        </div>
      }
    >
      <div className="flex items-center gap-2">
        <ScoreBadge score={lead.qualify_score} status={lead.qualify_status} />
        <span className="text-xs font-medium">{QUALIFY_LABEL[lead.qualify_status]}</span>
        {lead.qualify_category && <Badge variant="muted">{lead.qualify_category.replace(/_/g, " ")}</Badge>}
        {lead.qualify_size && lead.qualify_size !== "unknown" && <Badge variant="muted">{lead.qualify_size}</Badge>}
      </div>
      {lead.qualify_reason && <p className="mt-2 text-xs text-muted-foreground">{lead.qualify_reason}</p>}
      {lead.qualify_signals.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1">
          {lead.qualify_signals.map((sig) => (
            <li key={sig} className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[11px] text-emerald-400">
              {sig}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">
        Best email: {lead.primary_email ? <span className="text-foreground">{lead.primary_email}</span> : "none"} · {EMAIL_QUALITY_LABEL[lead.email_quality] ?? lead.email_quality}
      </p>
    </Section>
  );
}
