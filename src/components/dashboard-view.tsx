"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, Coins, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { Card, NativeSelect, Skeleton } from "@/components/ui/primitives";
import { ErrorState } from "@/components/leads/lead-bits";
import { api } from "@/lib/client-api";
import { STATUS_LABEL, sourceLabel, type LeadStatus } from "@/lib/constants";
import { formatNumber } from "@/lib/utils";

interface Stats {
  total: number;
  new_this_week: number;
  contacted: number;
  replied: number;
  reply_rate: number;
  demos: number;
  won: number;
  follow_ups_due: number;
  by_status: { value: string; count: number }[];
  by_source: { value: string; count: number }[];
  by_location: { value: string; count: number }[];
  activity: { day: string; call: number; email: number; whatsapp: number; dm: number }[];
  enrichment: Record<string, number>;
}

interface ChannelStat {
  channel: "email" | "whatsapp" | "dm";
  first_sent: number;
  followups_sent: number;
  replied: number;
  demos: number;
  sent_today: number;
}

interface DashData {
  stats: Stats;
  serper: { balance: number | null; error?: string };
  creditsLast30: number;
  outreach: { channels: ChannelStat[]; queue: { drafts: number; approved: number; due: number; scheduled: number } } | null;
}

const CHANNEL_NAMES: Record<ChannelStat["channel"], string> = { email: "Email", whatsapp: "WhatsApp", dm: "Social DM" };

const STATUS_ORDER: LeadStatus[] = ["new", "contacted", "replied", "demo_booked", "trial", "won", "lost"];

const tooltipStyle = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    fontSize: 12,
    color: "var(--popover-foreground)",
  },
  labelStyle: { color: "var(--muted-foreground)", marginBottom: 4 },
  itemStyle: { color: "var(--popover-foreground)", padding: 0 },
  cursor: { fill: "var(--accent)", opacity: 0.5 },
};

const axisTick = { fill: "var(--muted-foreground)", fontSize: 11 };

function StatTile({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <Card className="p-3.5 transition-colors hover:bg-accent/30">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>}
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

/** One measure per category: a single hue, labeled bars, hover tooltip. */
function HBar({ title, data, height = 240, onBarHref }: { title: string; data: { label: string; count: number; key?: string }[]; height?: number; onBarHref?: (key: string) => string }) {
  return (
    <Card className="p-4">
      <h3 className="mb-3 text-xs font-semibold">{title}</h3>
      {data.length === 0 ? (
        <p className="py-10 text-center text-xs text-muted-foreground">No data yet</p>
      ) : (
        <div style={{ height: Math.max(height, data.length * 30 + 20) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 0 }} barCategoryGap={6}>
              <CartesianGrid horizontal={false} stroke="var(--border)" strokeDasharray="0" />
              <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="label" tick={axisTick} axisLine={false} tickLine={false} width={120} interval={0} />
              <Tooltip {...tooltipStyle} formatter={(v) => [formatNumber(Number(v)), "Leads"]} />
              <Bar
                dataKey="count"
                fill="var(--series-1)"
                radius={[0, 4, 4, 0]}
                maxBarSize={18}
                label={{ position: "right", fill: "var(--muted-foreground)", fontSize: 11 }}
                cursor={onBarHref ? "pointer" : undefined}
                onClick={(d) => {
                  const key = (d as unknown as { payload?: { key?: string } }).payload?.key;
                  if (onBarHref && key) window.location.href = onBarHref(key);
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export function DashboardView() {
  const [data, setData] = useState<DashData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);

  const load = useCallback(async () => {
    try {
      setData(await api<DashData>(`/api/dashboard?days=${days}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const s = data?.stats;
  const f = (filters: object) => `/leads?f=${encodeURIComponent(JSON.stringify(filters))}`;

  return (
    <div className="pb-10">
      <PageHeader
        title="Dashboard"
        actions={
          <NativeSelect value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-36">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </NativeSelect>
        }
      />
      {error && <ErrorState message={error} onRetry={load} />}

      <div className="grid gap-4 p-4 md:p-5">
        {!s ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Total leads" value={formatNumber(s.total)} href="/leads" />
            <StatTile label="New this week" value={formatNumber(s.new_this_week)} href={f({ added_from: new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10) })} />
            <StatTile label="Contacted" value={formatNumber(s.contacted)} hint="Moved past New" />
            <StatTile label="Reply rate" value={`${s.reply_rate}%`} hint={`${formatNumber(s.replied)} replied of ${formatNumber(s.contacted)}`} />
            <StatTile label="Demos booked" value={formatNumber(s.demos)} href={f({ statuses: ["demo_booked", "trial", "won"] })} />
            <StatTile label="Won" value={formatNumber(s.won)} href={f({ statuses: ["won"] })} />
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <Card className="flex items-center gap-3 p-3.5">
            <Coins className="size-5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Serper credits left</div>
              {!data ? (
                <Skeleton className="mt-1 h-6 w-20" />
              ) : data.serper.balance !== null ? (
                <div className="text-lg font-semibold tabular">{formatNumber(data.serper.balance)}</div>
              ) : (
                <div className="flex items-center gap-1 text-xs text-amber-400">
                  <TriangleAlert className="size-3" /> {data.serper.error ?? "Unavailable"}
                </div>
              )}
              {data && <div className="text-[11px] text-muted-foreground">{formatNumber(data.creditsLast30)} used in the last 30 days</div>}
            </div>
          </Card>
          <Link href="/follow-ups">
            <Card className="flex items-center gap-3 p-3.5 hover:bg-accent/30">
              <CalendarClock className="size-5 shrink-0 text-primary" />
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Follow ups due</div>
                <div className="text-lg font-semibold tabular">{s ? formatNumber(s.follow_ups_due) : "-"}</div>
              </div>
            </Card>
          </Link>
          <Card className="p-3.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Website enrichment</div>
            {s ? (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular">
                <span>{formatNumber(s.enrichment.enriched ?? 0)} enriched</span>
                <span className="text-muted-foreground">{formatNumber((s.enrichment.pending ?? 0) + (s.enrichment.processing ?? 0))} queued</span>
                <span className="text-muted-foreground">{formatNumber(s.enrichment.failed ?? 0)} failed</span>
                <span className="text-muted-foreground">{formatNumber(s.enrichment.skipped ?? 0)} no website</span>
              </div>
            ) : (
              <Skeleton className="mt-1 h-5" />
            )}
          </Card>
        </div>

        {/* Outreach results per channel: a table, since each row mixes counts and a rate */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <h3 className="text-xs font-semibold">Outreach by channel</h3>
            {data?.outreach && (
              <Link href="/outreach" className="text-[11px] text-primary hover:underline">
                {data.outreach.queue.drafts} drafts · {data.outreach.queue.approved} to send · {data.outreach.queue.due} follow ups due
              </Link>
            )}
          </div>
          {!data ? (
            <Skeleton className="m-4 h-24" />
          ) : !data.outreach ? (
            <p className="p-4 text-xs text-muted-foreground">Run the latest database migration to see outreach stats.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs">
                <thead>
                  <tr className="border-b text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Channel</th>
                    <th className="px-4 py-2 text-right font-medium">Leads messaged</th>
                    <th className="px-4 py-2 text-right font-medium">Follow ups sent</th>
                    <th className="px-4 py-2 text-right font-medium">Replied</th>
                    <th className="px-4 py-2 text-right font-medium">Reply rate</th>
                    <th className="px-4 py-2 text-right font-medium">Demos</th>
                  </tr>
                </thead>
                <tbody>
                  {data.outreach.channels.map((c) => (
                    <tr key={c.channel} className="border-b last:border-0">
                      <td className="px-4 py-2 font-medium">{CHANNEL_NAMES[c.channel]}</td>
                      <td className="px-4 py-2 text-right tabular">{formatNumber(c.first_sent)}</td>
                      <td className="px-4 py-2 text-right tabular">{formatNumber(c.followups_sent)}</td>
                      <td className="px-4 py-2 text-right tabular">{formatNumber(c.replied)}</td>
                      <td className="px-4 py-2 text-right tabular">{c.first_sent ? `${Math.round((c.replied / c.first_sent) * 100)}%` : "-"}</td>
                      <td className="px-4 py-2 text-right tabular">{formatNumber(c.demos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Outreach activity: four series, stacked, legend plus tooltip */}
        <Card className="p-4">
          <h3 className="mb-3 text-xs font-semibold">Outreach activity</h3>
          {!s ? (
            <Skeleton className="h-64" />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.activity} margin={{ top: 4, right: 8, bottom: 0, left: -18 }} barCategoryGap="20%">
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(d: string) => d.slice(5)} minTickGap={16} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "var(--muted-foreground)" }} iconType="square" iconSize={8} />
                  <Bar dataKey="call" name="Calls" stackId="a" fill="var(--series-1)" stroke="var(--card)" strokeWidth={1} />
                  <Bar dataKey="email" name="Emails" stackId="a" fill="var(--series-2)" stroke="var(--card)" strokeWidth={1} />
                  <Bar dataKey="whatsapp" name="WhatsApp" stackId="a" fill="var(--series-3)" stroke="var(--card)" strokeWidth={1} />
                  <Bar dataKey="dm" name="DMs" stackId="a" fill="var(--series-4)" stroke="var(--card)" strokeWidth={1} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <div className="grid gap-4 lg:grid-cols-3">
          {s ? (
            <>
              <HBar
                title="Leads by status"
                data={STATUS_ORDER.map((st) => ({ key: st, label: STATUS_LABEL[st], count: s.by_status.find((b) => b.value === st)?.count ?? 0 }))}
                onBarHref={(k) => `/leads?status=${k}`}
              />
              <HBar
                title="Leads by source"
                data={s.by_source.slice(0, 10).map((b) => ({ key: b.value, label: sourceLabel(b.value), count: b.count }))}
                onBarHref={(k) => f({ sources: [k] })}
              />
              <HBar
                title="Top locations"
                data={s.by_location.map((b) => ({ key: b.value, label: b.value, count: b.count }))}
                onBarHref={(k) => f({ locations: [k] })}
              />
            </>
          ) : (
            Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-64" />)
          )}
        </div>
      </div>
    </div>
  );
}
