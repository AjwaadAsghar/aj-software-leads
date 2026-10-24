import "server-only";
import { promises as dns } from "dns";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@/types/database";
import { qualifyLead, type Qualification } from "@/lib/ai";
import { getSettings, type AppSettings } from "@/lib/settings";

/**
 * Lead qualification. Runs after enrichment, a few leads per call, using the
 * leads table as the queue (qualify_status). Claude scores fit against your
 * ideal customer profile; hard rules here then cap or reject what must never
 * be contacted, and email checks pick the best address.
 */

export type EmailQuality = "personal" | "role" | "no_mx" | "none";

const ROLE_LOCAL =
  /^(info|contact|contactus|hello|hi|hey|admin|administrator|office|support|help|enquir(y|ies)|inquir(y|ies)|sales|admissions?|registrar|reception|team|mail|email|marketing|careers?|jobs|hr|noreply|no-reply|donotreply|webmaster|accounts?|billing|finance|booking|bookings|register|registration|feedback|general)$/i;
const FREE_PROVIDERS = new Set(["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "icloud.com", "aol.com", "proton.me", "protonmail.com", "ymail.com", "msn.com"]);

const mxCache = new Map<string, boolean>();

/** True when the domain can receive mail. Network trouble counts as "probably yes". */
export async function hasMx(domain: string): Promise<boolean> {
  const d = domain.toLowerCase();
  if (FREE_PROVIDERS.has(d)) return true;
  const hit = mxCache.get(d);
  if (hit !== undefined) return hit;
  let ok = true;
  try {
    const records = await Promise.race([
      dns.resolveMx(d),
      new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 4000)),
    ]);
    ok = records.length > 0;
  } catch (e) {
    const code = (e as { code?: string }).code;
    ok = !(code === "ENOTFOUND" || code === "ENODATA" || code === "ESERVFAIL" || code === "NXDOMAIN");
  }
  mxCache.set(d, ok);
  return ok;
}

/** Pick the best address: a named person on their own domain beats info@, and dead domains are dropped. */
export async function pickEmail(emails: string[], leadDomain: string | null): Promise<{ email: string | null; quality: EmailQuality }> {
  if (!emails.length) return { email: null, quality: "none" };
  const scored: { email: string; score: number; quality: EmailQuality }[] = [];
  for (const email of emails) {
    const [local, domain] = email.split("@");
    if (!domain) continue;
    if (!(await hasMx(domain))) continue;
    const role = ROLE_LOCAL.test(local);
    const own = !!leadDomain && (domain === leadDomain || domain.endsWith(`.${leadDomain}`));
    const free = FREE_PROVIDERS.has(domain);
    let score = 0;
    if (own && !role) score = 4;
    else if (free && !role) score = 3;
    else if (own && role) score = 2;
    else score = 1;
    scored.push({ email, score, quality: role ? "role" : "personal" });
  }
  if (!scored.length) return { email: null, quality: "no_mx" };
  scored.sort((a, b) => b.score - a.score);
  return { email: scored[0].email, quality: scored[0].quality };
}

const REJECT_CATEGORIES = new Set(["school", "university", "directory_or_listing", "article_or_job_post", "unrelated"]);

/** Hard rules applied on top of Claude's score, so some leads can never slip through. */
export function applyRules(
  q: Qualification,
  ctx: { hasChannel: boolean; settings: Pick<AppSettings, "qualify_threshold" | "maybe_threshold"> },
): { score: number; reason: string; status: "qualified" | "maybe" | "rejected" } {
  let score = q.score;
  const notes: string[] = [];
  if (REJECT_CATEGORIES.has(q.category)) {
    score = Math.min(score, 15);
    notes.push(`Not a fit: ${q.category.replace(/_/g, " ")}`);
  }
  if (q.category === "chain_or_franchise" || q.size === "large") {
    score = Math.min(score, 35);
    notes.push("Large chain or brand");
  }
  if (q.already_has_lms === true) {
    score = Math.min(score, 55);
    notes.push("Seems to already use an LMS or app");
  }
  if (!ctx.hasChannel) {
    score = Math.min(score, 20);
    notes.push("No way to contact");
  }
  const status = score >= ctx.settings.qualify_threshold ? "qualified" : score >= ctx.settings.maybe_threshold ? "maybe" : "rejected";
  const reason = notes.length ? `${notes.join(". ")}. ${q.reason}` : q.reason;
  return { score, reason: reason.slice(0, 300), status };
}

type LeadRow = Tables<"leads">;

async function qualifyOne(supabase: SupabaseClient<Database>, lead: LeadRow, settings: AppSettings) {
  const socials = Object.keys((lead.socials as Record<string, string>) ?? {});
  const { email, quality } = await pickEmail(lead.emails, lead.domain);
  const hasChannel = !!(email || lead.whatsapp || lead.phone_normalized || socials.length);

  const q = await qualifyLead({
    icp: settings.icp_text,
    lead: {
      name: lead.name,
      kind: lead.kind,
      type: lead.type,
      location: lead.location,
      address: lead.address,
      website: lead.website,
      bio: lead.bio,
      rating: lead.rating,
      review_count: lead.review_count,
      sources: lead.sources,
      site_text: lead.site_text,
      has_email: !!email,
      has_phone: !!lead.phone_normalized,
      has_whatsapp: !!lead.whatsapp,
      socials,
    },
  });
  const r = applyRules(q, { hasChannel, settings });

  const { error } = await supabase
    .from("leads")
    .update({
      qualify_status: r.status,
      qualify_score: r.score,
      qualify_reason: r.reason,
      qualify_category: q.category,
      qualify_size: q.size,
      qualify_signals: q.needs_signals.slice(0, 6),
      qualified_at: new Date().toISOString(),
      primary_email: email,
      email_quality: quality,
    })
    .eq("id", lead.id);
  if (error) throw new Error(error.message);
  return r.status;
}

export interface QualifyBatchResult {
  processed: number;
  qualified: number;
  failed: number;
  results: { id: string; status?: string; error?: string }[];
}

/** Claim and qualify one small batch. Safe to call concurrently. */
export async function processQualifyBatch(supabase: SupabaseClient<Database>, limit = 5): Promise<QualifyBatchResult> {
  const { data: claimed, error } = await supabase.rpc("claim_qualify_batch", { p_limit: limit });
  if (error) throw new Error(`Could not claim leads: ${error.message}`);
  const leads = claimed ?? [];
  if (!leads.length) return { processed: 0, qualified: 0, failed: 0, results: [] };
  const settings = await getSettings(supabase);

  const results = await Promise.all(
    leads.map(async (lead) => {
      try {
        const status = await qualifyOne(supabase, lead, settings);
        return { id: lead.id, status };
      } catch (e) {
        // Back to pending so the next batch retries it (claim gives up after 3 attempts)
        await supabase.from("leads").update({ qualify_status: "pending", qualify_reason: `Last attempt failed: ${(e as Error).message}`.slice(0, 300) }).eq("id", lead.id);
        return { id: lead.id, error: (e as Error).message };
      }
    }),
  );

  return {
    processed: results.length,
    qualified: results.filter((r) => r.status === "qualified").length,
    failed: results.filter((r) => r.error).length,
    results,
  };
}

export async function qualifyCounts(supabase: SupabaseClient<Database>) {
  const { data, error } = await supabase.rpc("qualify_counts");
  if (error) throw new Error(error.message);
  return data as unknown as Record<"pending" | "waiting_enrichment" | "processing" | "qualified" | "maybe" | "rejected", number>;
}

/** Score one specific lead right now (used by Re-score in the lead drawer). */
export async function qualifyById(supabase: SupabaseClient<Database>, id: string) {
  const { data: lead, error } = await supabase.from("leads").select("*").eq("id", id).single();
  if (error || !lead) throw new Error(error?.message ?? "Lead not found");
  const settings = await getSettings(supabase);
  return qualifyOne(supabase, lead, settings);
}
