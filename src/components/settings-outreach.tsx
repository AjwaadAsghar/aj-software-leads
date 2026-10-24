"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, Input, Label, NativeSelect, Textarea } from "@/components/ui/primitives";
import { api } from "@/lib/client-api";

export interface OutreachForm {
  icp_text: string;
  qualify_threshold: number;
  maybe_threshold: number;
  email_daily_cap: number;
  whatsapp_daily_cap: number;
  dm_daily_cap: number;
  followup_days: number[];
  unsubscribe_line: string;
  target_locations: string[];
}

function NumberField({ label, value, onChange, hint }: { label: string; value: number; onChange: (n: number) => void; hint?: string }) {
  return (
    <div className="grid gap-1">
      <Label>{label}</Label>
      <Input type="number" min={0} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Ideal customer profile, scoring thresholds, daily caps and follow up timing. */
export function OutreachSettingsCard<T extends OutreachForm>({ form, setForm }: { form: T; setForm: (f: T) => void }) {
  const [days, setDays] = useState(form.followup_days.join(", "));
  const [locations, setLocations] = useState(form.target_locations.join(", "));
  const set = (patch: Partial<OutreachForm>) => setForm({ ...form, ...patch });

  return (
    <Card className="grid gap-4 p-4">
      <div>
        <h2 className="text-sm font-semibold">Qualification and outreach</h2>
        <p className="text-xs text-muted-foreground">Claude scores every lead against this profile. Only leads at or above the qualified score reach the Outreach page.</p>
      </div>
      <div className="grid gap-1.5">
        <Label>Ideal customer profile</Label>
        <Textarea value={form.icp_text} onChange={(e) => set({ icp_text: e.target.value })} className="min-h-28" />
        <p className="text-[11px] text-muted-foreground">Be specific: who fits, what size, what signs show they need an LMS, and who never fits.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberField label="Qualified at score" value={form.qualify_threshold} onChange={(n) => set({ qualify_threshold: Math.min(100, n) })} hint="Goes to Outreach" />
        <NumberField label="Maybe at score" value={form.maybe_threshold} onChange={(n) => set({ maybe_threshold: Math.min(100, n) })} hint="Kept for manual review, never auto queued" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <NumberField label="Emails per day" value={form.email_daily_cap} onChange={(n) => set({ email_daily_cap: n })} />
        <NumberField label="WhatsApps per day" value={form.whatsapp_daily_cap} onChange={(n) => set({ whatsapp_daily_cap: n })} />
        <NumberField label="DMs per day" value={form.dm_daily_cap} onChange={(n) => set({ dm_daily_cap: n })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <Label>Follow up after (days from first message)</Label>
          <Input
            value={days}
            onChange={(e) => {
              setDays(e.target.value);
              const nums = e.target.value
                .split(/[,\s]+/)
                .map(Number)
                .filter((n) => Number.isInteger(n) && n > 0 && n <= 60)
                .slice(0, 4);
              set({ followup_days: nums });
            }}
            placeholder="3, 7"
          />
          <p className="text-[11px] text-muted-foreground">Up to 4 follow ups. Leave empty for none. Sequences stop the moment a lead replies.</p>
        </div>
        <div className="grid gap-1">
          <Label>Only contact these locations</Label>
          <Input
            value={locations}
            onChange={(e) => {
              setLocations(e.target.value);
              set({ target_locations: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) });
            }}
            placeholder="Dubai, Sharjah (empty = all)"
          />
          <p className="text-[11px] text-muted-foreground">Matches the lead&apos;s Location field exactly.</p>
        </div>
      </div>
      <div className="grid gap-1">
        <Label>Opt out line added to every email</Label>
        <Input value={form.unsubscribe_line} onChange={(e) => set({ unsubscribe_line: e.target.value })} />
      </div>
    </Card>
  );
}

interface Suppression {
  id: string;
  kind: "email" | "domain" | "phone";
  value: string;
  reason: string | null;
  created_at: string;
}

/** Emails, domains and phones that are never contacted, even if found again. */
export function SuppressionsCard() {
  const [items, setItems] = useState<Suppression[] | null>(null);
  const [kind, setKind] = useState<Suppression["kind"]>("domain");
  const [value, setValue] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(() => {
    api<{ items: Suppression[] }>("/api/suppressions").then((r) => setItems(r.items)).catch(() => setItems([]));
  }, []);
  useEffect(load, [load]);

  const shown = (items ?? []).filter((i) => !q || i.value.includes(q.toLowerCase()));

  return (
    <Card className="grid gap-3 p-4">
      <div>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Ban className="size-4 text-destructive" /> Do not contact list
        </h2>
        <p className="text-xs text-muted-foreground">Marking a lead do not contact adds its emails, domain and phones here automatically. Bounces and &quot;not interested&quot; replies belong here too.</p>
      </div>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/suppressions", { body: { kind, value, reason: "Added manually" } });
            setValue("");
            load();
          } catch (err) {
            toast.error((err as Error).message);
          }
        }}
      >
        <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as Suppression["kind"])} className="w-28 shrink-0">
          <option value="domain">Domain</option>
          <option value="email">Email</option>
          <option value="phone">Phone</option>
        </NativeSelect>
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "domain" ? "example.ae" : kind === "email" ? "name@example.ae" : "+971 50 123 4567"} required />
        <Button type="submit">
          <Plus />
        </Button>
      </form>
      {items && items.length > 8 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." className="h-7 text-xs" />}
      <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
        {items?.length === 0 && <li className="px-3 py-3 text-xs text-muted-foreground">Nobody blocked yet.</li>}
        {shown.map((s) => (
          <li key={s.id} className="flex items-center gap-2 px-3 py-1.5 text-xs">
            <span className="w-14 shrink-0 text-[11px] text-muted-foreground capitalize">{s.kind}</span>
            <span className="min-w-0 flex-1 truncate">{s.value}</span>
            {s.reason && <span className="hidden max-w-40 truncate text-[11px] text-muted-foreground sm:inline">{s.reason}</span>}
            <button
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              aria-label={`Unblock ${s.value}`}
              onClick={async () => {
                await api(`/api/suppressions/${s.id}`, { method: "DELETE" }).catch((e) => toast.error(e.message));
                load();
              }}
            >
              <Trash2 className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
