import type { Enums } from "@/types/database";

export type LeadStatus = Enums<"lead_status">;
export type LeadKind = Enums<"lead_kind">;
export type EnrichmentStatus = Enums<"enrichment_status">;
export type ActivityKind = Enums<"activity_kind">;

export const APP_NAME = "AJ software LeadFinder";

export const LEAD_STATUSES: { value: LeadStatus; label: string; className: string; dot: string }[] = [
  { value: "new", label: "New", className: "bg-sky-500/15 text-sky-400 border-sky-500/30", dot: "bg-sky-400" },
  { value: "contacted", label: "Contacted", className: "bg-violet-500/15 text-violet-400 border-violet-500/30", dot: "bg-violet-400" },
  { value: "replied", label: "Replied", className: "bg-amber-500/15 text-amber-400 border-amber-500/30", dot: "bg-amber-400" },
  { value: "demo_booked", label: "Demo Booked", className: "bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/30", dot: "bg-fuchsia-400" },
  { value: "trial", label: "Trial", className: "bg-teal-500/15 text-teal-400 border-teal-500/30", dot: "bg-teal-400" },
  { value: "won", label: "Won", className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30", dot: "bg-emerald-400" },
  { value: "lost", label: "Lost", className: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30", dot: "bg-zinc-400" },
];

export const STATUS_LABEL: Record<LeadStatus, string> = Object.fromEntries(
  LEAD_STATUSES.map((s) => [s.value, s.label]),
) as Record<LeadStatus, string>;

export const ENRICHMENT_LABEL: Record<EnrichmentStatus, string> = {
  pending: "Pending",
  processing: "Processing",
  enriched: "Enriched",
  failed: "Failed",
  skipped: "No website",
};

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  call: "Call",
  email: "Email",
  whatsapp: "WhatsApp",
  dm: "Social DM",
  note: "Note",
  status_change: "Status change",
};

export const SOCIAL_PLATFORMS = ["instagram", "facebook", "linkedin", "x"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export type Socials = Partial<Record<SocialPlatform, string>>;

export const DEFAULT_TARGET_TYPES = [
  "tuition center",
  "coaching academy",
  "IELTS institute",
  "online tutor",
  "learning center",
  "home tutor",
  "test prep center",
  "language institute",
];

/** Display label for a stored source key like "social:instagram" or "directory:edarabia.com". */
export function sourceLabel(source: string) {
  const [kind, detail] = source.split(":");
  switch (kind) {
    case "maps":
      return "Maps";
    case "web":
      return "Web";
    case "social":
      return detail === "x" ? "X" : detail ? detail[0].toUpperCase() + detail.slice(1) : "Social";
    case "directory":
      return detail ?? "Directory";
    case "paste":
      return "Paste";
    case "csv":
      return "CSV";
    case "manual":
      return "Manual";
    default:
      return source;
  }
}

export function sourceClass(source: string) {
  const kind = source.split(":")[0];
  switch (kind) {
    case "maps":
      return "bg-emerald-500/10 text-emerald-400 border-emerald-500/25";
    case "web":
      return "bg-sky-500/10 text-sky-400 border-sky-500/25";
    case "social":
      return "bg-pink-500/10 text-pink-400 border-pink-500/25";
    case "directory":
      return "bg-amber-500/10 text-amber-400 border-amber-500/25";
    default:
      return "bg-zinc-500/10 text-zinc-400 border-zinc-500/25";
  }
}

/** Serper charges 1 credit per call at up to 10 results. */
export const SERPER_RESULTS_PER_CALL = 10;
export const CONFIRM_CREDIT_THRESHOLD = 50;
export const ENRICH_BATCH_SIZE = 5;

export type QualifyStatus = Enums<"qualify_status">;
export type OutreachChannel = Enums<"outreach_channel">;

export const QUALIFY_LABEL: Record<QualifyStatus, string> = {
  pending: "Not scored",
  processing: "Scoring",
  qualified: "Qualified",
  maybe: "Maybe",
  rejected: "Rejected",
};

export const CHANNEL_LABEL: Record<OutreachChannel, string> = {
  email: "Email",
  whatsapp: "WhatsApp",
  dm: "Social DM",
};

export const EMAIL_QUALITY_LABEL: Record<string, string> = {
  personal: "Named person",
  role: "Generic inbox (info@)",
  no_mx: "Domain cannot receive mail",
  none: "No email",
  unknown: "Not checked",
};
