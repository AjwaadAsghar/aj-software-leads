"use client";

import { useState } from "react";
import { Check, Copy, Mail, Phone, Star } from "lucide-react";
import { toast } from "sonner";
import { FacebookIcon, InstagramIcon, LinkedinIcon, WhatsAppIcon, XIcon } from "@/components/brand-icons";
import { Badge, Tooltip } from "@/components/ui/primitives";
import { LEAD_STATUSES, sourceClass, sourceLabel, type LeadStatus, type Socials } from "@/lib/constants";
import { cn, faviconUrl, initials } from "@/lib/utils";

export function LeadAvatar({ name, domain, className }: { name: string; domain?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const src = faviconUrl(domain);
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <div
      className={cn("flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md text-[10px] font-semibold text-white", className)}
      style={{ background: src && !failed ? "var(--muted)" : `oklch(0.55 0.12 ${hue})` }}
    >
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-4" loading="lazy" onError={() => setFailed(true)} referrerPolicy="no-referrer" />
      ) : (
        initials(name)
      )}
    </div>
  );
}

export function StatusBadge({ status, className }: { status: LeadStatus; className?: string }) {
  const s = LEAD_STATUSES.find((x) => x.value === status) ?? LEAD_STATUSES[0];
  return (
    <Badge className={cn(s.className, className)}>
      <span className={cn("size-1.5 rounded-full", s.dot)} />
      {s.label}
    </Badge>
  );
}

export function SourceBadges({ sources, max = 2 }: { sources: string[]; max?: number }) {
  const shown = sources.slice(0, max);
  const rest = sources.length - shown.length;
  return (
    <div className="flex items-center gap-1">
      {shown.map((s) => (
        <Badge key={s} className={cn("max-w-28 truncate", sourceClass(s))} title={s}>
          {sourceLabel(s)}
        </Badge>
      ))}
      {rest > 0 && (
        <Tooltip content={sources.slice(max).map(sourceLabel).join(", ")}>
          <Badge variant="muted">+{rest}</Badge>
        </Tooltip>
      )}
    </div>
  );
}

export function Rating({ rating, reviews }: { rating: number | null; reviews?: number | null }) {
  if (rating === null || rating === undefined) return <span className="text-muted-foreground/50">-</span>;
  return (
    <span className="inline-flex items-center gap-1 tabular">
      <Star className="size-3 fill-amber-400 text-amber-400" />
      {Number(rating).toFixed(1)}
      {reviews ? <span className="text-muted-foreground">({reviews})</span> : null}
    </span>
  );
}

const ICON = "size-3.5";

/** Contact icons that light up when the channel is available. */
export function ContactIcons({
  emails,
  phone,
  whatsapp,
  socials,
}: {
  emails: string[];
  phone: string | null;
  whatsapp: string | null;
  socials: Socials;
}) {
  const items = [
    { key: "email", on: emails.length > 0, icon: <Mail className={ICON} />, label: emails[0] ?? "No email", color: "text-sky-400" },
    { key: "phone", on: !!phone, icon: <Phone className={ICON} />, label: phone ?? "No phone", color: "text-emerald-400" },
    { key: "wa", on: !!whatsapp, icon: <WhatsAppIcon className={ICON} />, label: whatsapp ?? "No WhatsApp", color: "text-green-400" },
    { key: "ig", on: !!socials.instagram, icon: <InstagramIcon className={ICON} />, label: socials.instagram ?? "No Instagram", color: "text-pink-400" },
    { key: "li", on: !!socials.linkedin, icon: <LinkedinIcon className={ICON} />, label: socials.linkedin ?? "No LinkedIn", color: "text-blue-400" },
    { key: "x", on: !!socials.x, icon: <XIcon className={ICON} />, label: socials.x ?? "No X", color: "text-foreground" },
    { key: "fb", on: !!socials.facebook, icon: <FacebookIcon className={ICON} />, label: socials.facebook ?? "No Facebook", color: "text-blue-500" },
  ];
  return (
    <div className="flex items-center gap-1.5">
      {items.map((i) => (
        <Tooltip key={i.key} content={i.label}>
          <span className={cn("transition-colors", i.on ? i.color : "text-muted-foreground/25")}>{i.icon}</span>
        </Tooltip>
      ))}
    </div>
  );
}

export function CopyButton({ value, className, label }: { value: string; className?: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={cn("inline-flex shrink-0 items-center gap-1 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer", className)}
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        } catch {
          toast.error("Could not copy to clipboard");
        }
      }}
      aria-label={`Copy ${label ?? value}`}
    >
      {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
      {label && <span className="text-xs">{copied ? "Copied" : label}</span>}
    </button>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: React.ReactNode; title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center">
      {icon && <div className="mb-1 text-muted-foreground/60 [&_svg]:size-8">{icon}</div>}
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-sm text-xs text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      <span>{message}</span>
      {onRetry && (
        <button className="font-medium underline underline-offset-2 cursor-pointer" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/** 0 to 100 fit score from qualification, colored by verdict. */
export function ScoreBadge({ score, status, reason }: { score: number | null; status: string; reason?: string | null }) {
  if (status === "pending" || status === "processing" || score === null) {
    return <span className="text-[11px] text-muted-foreground/60">{status === "processing" ? "Scoring..." : "-"}</span>;
  }
  const cls =
    status === "qualified"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
      : status === "maybe"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-400"
        : "border-zinc-500/30 bg-zinc-500/10 text-zinc-400";
  const badge = <Badge className={cn("tabular", cls)}>{score}</Badge>;
  return reason ? <Tooltip content={reason}>{badge}</Tooltip> : badge;
}
