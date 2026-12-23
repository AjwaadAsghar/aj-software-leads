"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleX, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, Input, Label, Skeleton, Switch, Textarea } from "@/components/ui/primitives";
import { ErrorState } from "@/components/leads/lead-bits";
import { api } from "@/lib/client-api";
import { GULF_LMS_PRESET } from "@/lib/presets";
import type { DirectorySource } from "@/lib/lead-types";
import { OutreachSettingsCard, SuppressionsCard, type OutreachForm } from "@/components/settings-outreach";

interface SettingsData {
  settings: OutreachForm & {
    offer_text: string;
    templates: { email: string; whatsapp: string; dm: string; style_notes: string; link: string };
    serper_gl: string;
    default_country_code: string;
  };
  directories: DirectorySource[];
  env: { supabase: boolean; serviceRole: boolean; serper: boolean; anthropic: boolean; cron: boolean; model: string };
}

function EnvRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {ok ? <CircleCheck className="size-3.5 text-emerald-400" /> : <CircleX className="size-3.5 text-destructive" />}
      <span>{label}</span>
      {!ok && <span className="text-muted-foreground">(missing)</span>}
    </div>
  );
}

export function SettingsView() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<SettingsData["settings"] | null>(null);
  const [saving, setSaving] = useState(false);
  // Bumped by the preset button so the outreach card re-reads its text fields.
  const [formKey, setFormKey] = useState(0);
  const [dir, setDir] = useState({ name: "", domain: "", search_url_pattern: "" });

  const load = useCallback(async () => {
    try {
      const d = await api<SettingsData>("/api/settings");
      setData(d);
      setForm(d.settings);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", body: form });
      toast.success("Settings saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  /** Fill the form with the Gulf campaign. Nothing is stored until Save settings. */
  const loadPreset = () => {
    if (!form) return;
    if (!window.confirm("Replace your offer, ideal customer profile, templates, unsubscribe line and target locations with the Gulf LMS preset? Nothing is saved until you press Save settings.")) return;
    setForm({
      ...form,
      offer_text: GULF_LMS_PRESET.offer_text,
      icp_text: GULF_LMS_PRESET.icp_text,
      templates: { ...GULF_LMS_PRESET.templates },
      unsubscribe_line: GULF_LMS_PRESET.unsubscribe_line,
      target_locations: GULF_LMS_PRESET.target_locations,
    });
    setFormKey((k) => k + 1);
    toast.success("Preset loaded. Review it, then press Save settings.");
  };

  const setTemplate = (k: keyof SettingsData["settings"]["templates"], v: string) => form && setForm({ ...form, templates: { ...form.templates, [k]: v } });

  return (
    <div className="pb-10">
      <PageHeader
        title="Settings"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" onClick={loadPreset} disabled={saving || !form}>
              Load Gulf LMS preset
            </Button>
          <Button onClick={save} disabled={saving || !form}>
            {saving && <LoaderCircle className="animate-spin" />} Save settings
          </Button>
          </div>
        }
      />
      {error && <ErrorState message={error} onRetry={load} />}
      {!form || !data ? (
        <div className="grid gap-4 p-4 md:p-5">
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
        </div>
      ) : (
        <div className="grid gap-4 p-4 md:p-5 xl:grid-cols-[1fr_380px]">
          <div className="grid h-fit gap-4">
            <OutreachSettingsCard key={formKey} form={form} setForm={setForm} />
            <Card className="grid gap-3 p-4">
              <div>
                <h2 className="text-sm font-semibold">Your offer</h2>
                <p className="text-xs text-muted-foreground">Claude uses this in every AI message draft.</p>
              </div>
              <Textarea value={form.offer_text} onChange={(e) => setForm({ ...form, offer_text: e.target.value })} className="min-h-28" />
            </Card>

            <Card className="grid gap-3 p-4">
              <div>
                <h2 className="text-sm font-semibold">Message templates</h2>
                <p className="text-xs text-muted-foreground">
                  Placeholders: {"{name}"}, {"{type}"}, {"{location}"}. The WhatsApp template also prefills click to WhatsApp links. Claude matches their tone when drafting.
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label>Cold email</Label>
                <Textarea value={form.templates.email} onChange={(e) => setTemplate("email", e.target.value)} className="min-h-40 font-mono text-xs" />
              </div>
              <div className="grid gap-1.5">
                <Label>WhatsApp</Label>
                <Textarea value={form.templates.whatsapp} onChange={(e) => setTemplate("whatsapp", e.target.value)} className="min-h-20 font-mono text-xs" />
              </div>
              <div className="grid gap-1.5">
                <Label>Social DM</Label>
                <Textarea value={form.templates.dm} onChange={(e) => setTemplate("dm", e.target.value)} className="min-h-20 font-mono text-xs" />
              </div>
              <div className="grid gap-1.5">
                <Label>Style notes for Claude</Label>
                <Input value={form.templates.style_notes} onChange={(e) => setTemplate("style_notes", e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>Link in messages</Label>
                <Input value={form.templates.link ?? ""} onChange={(e) => setTemplate("link", e.target.value)} placeholder="https://www.ajtoolbox.com/" />
                <p className="text-[11px] text-muted-foreground">
                  Emails, and WhatsApp or DM follow ups, link here with the lead&apos;s own ?ref= code. When a demo is booked from it, the code shows on the
                  Calendly booking; open crm/leads?ref=CODE to find the lead.
                </p>
              </div>
            </Card>

            <Card className="grid gap-3 p-4">
              <div>
                <h2 className="text-sm font-semibold">Directories and marketplaces</h2>
                <p className="text-xs text-muted-foreground">
                  Searched with Serper site: queries. Listing pages are read server side with Claude Haiku, respecting robots.txt. An optional search URL may use {"{query}"}, {"{type}"} and {"{location}"}.
                </p>
              </div>
              <ul className="divide-y rounded-md border">
                {data.directories.length === 0 && <li className="px-3 py-3 text-xs text-muted-foreground">No directories yet.</li>}
                {data.directories.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <Switch
                      checked={d.enabled}
                      onCheckedChange={async (enabled) => {
                        try {
                          await api(`/api/directories/${d.id}`, { method: "PATCH", body: { enabled } });
                          load();
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{d.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        site:{d.domain}
                        {d.search_url_pattern && ` · ${d.search_url_pattern}`}
                      </div>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Delete ${d.name}`}
                      onClick={async () => {
                        if (!confirm(`Remove ${d.name}?`)) return;
                        try {
                          await api(`/api/directories/${d.id}`, { method: "DELETE" });
                          load();
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
              <form
                className="grid gap-2 sm:grid-cols-[1fr_1fr_1.5fr_auto]"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api("/api/directories", { body: { ...dir, search_url_pattern: dir.search_url_pattern || null } });
                    setDir({ name: "", domain: "", search_url_pattern: "" });
                    toast.success("Directory added");
                    load();
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              >
                <Input value={dir.name} onChange={(e) => setDir({ ...dir, name: e.target.value })} placeholder="Name" required />
                <Input value={dir.domain} onChange={(e) => setDir({ ...dir, domain: e.target.value })} placeholder="edarabia.com" required />
                <Input value={dir.search_url_pattern} onChange={(e) => setDir({ ...dir, search_url_pattern: e.target.value })} placeholder="Search URL (optional)" />
                <Button type="submit">
                  <Plus /> Add
                </Button>
              </form>
            </Card>
          </div>

          <div className="grid h-fit gap-4">
            <Card className="grid gap-3 p-4">
              <h2 className="text-sm font-semibold">Search region</h2>
              <div className="grid gap-1.5">
                <Label>Google country code (Serper gl)</Label>
                <Input value={form.serper_gl} onChange={(e) => setForm({ ...form, serper_gl: e.target.value })} placeholder="ae" />
              </div>
              <div className="grid gap-1.5">
                <Label>Default phone country code</Label>
                <Input value={form.default_country_code} onChange={(e) => setForm({ ...form, default_country_code: e.target.value })} placeholder="971" />
                <p className="text-[11px] text-muted-foreground">Local numbers like 050 123 4567 become +971 50 123 4567, so duplicates match.</p>
              </div>
            </Card>

            <Card className="grid gap-2 p-4">
              <h2 className="text-sm font-semibold">Server configuration</h2>
              <p className="text-[11px] text-muted-foreground">Keys live in environment variables on the server and are never sent to the browser.</p>
              <EnvRow ok={data.env.supabase} label="Supabase URL and anon key" />
              <EnvRow ok={data.env.serviceRole} label="Supabase service role key (cron)" />
              <EnvRow ok={data.env.serper} label="Serper API key" />
              <EnvRow ok={data.env.anthropic} label={`Anthropic API key (${data.env.model})`} />
              <EnvRow ok={data.env.cron} label="CRON_SECRET" />
            </Card>

            <SuppressionsCard />
          </div>
        </div>
      )}
    </div>
  );
}
