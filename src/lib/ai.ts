import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { env } from "@/lib/env";
import { HttpError } from "@/lib/api";
import { socialHandleToUrl, type RawLead } from "@/lib/normalize";

let client: Anthropic | null = null;
function anthropic() {
  if (!client) client = new Anthropic({ apiKey: env.anthropicKey(), maxRetries: 2, timeout: 55_000 });
  return client;
}

/** Map SDK errors to HTTP errors the UI can show. */
export function aiError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  if (e instanceof Anthropic.RateLimitError) return new HttpError(429, "Claude rate limit reached. Wait a moment and try again.");
  if (e instanceof Anthropic.AuthenticationError) return new HttpError(500, "Anthropic rejected the API key. Check ANTHROPIC_API_KEY.");
  if (e instanceof Anthropic.BadRequestError) return new HttpError(400, `Claude rejected the request: ${e.message}`);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new HttpError(504, "Claude took too long to respond. Try a smaller chunk.");
  if (e instanceof Anthropic.APIConnectionError) return new HttpError(502, "Could not reach the Anthropic API.");
  if (e instanceof Anthropic.APIError) return new HttpError(e.status && e.status >= 500 ? 502 : 500, `Claude error: ${e.message}`);
  return new HttpError(500, e instanceof Error ? e.message : "AI request failed");
}

// Lead extraction -------------------------------------------------------------

const ExtractedLead = z.object({
  name: z.string().describe("Business, academy or tutor name"),
  kind: z.enum(["business", "individual"]).describe("individual for a single tutor or teacher, business otherwise"),
  type: z.string().nullable().describe("e.g. tuition center, IELTS institute, online tutor, math tutor"),
  location: z.string().nullable().describe("City or area, e.g. Dubai, Al Barsha"),
  address: z.string().nullable(),
  phones: z.array(z.string()).describe("Phone numbers exactly as written"),
  whatsapp: z.string().nullable().describe("WhatsApp number or wa.me link if explicitly given"),
  emails: z.array(z.string()),
  website: z.string().nullable().describe("The lead's own website, not the directory page"),
  instagram: z.string().nullable().describe("Instagram profile URL or @handle"),
  facebook: z.string().nullable(),
  linkedin: z.string().nullable(),
  x: z.string().nullable().describe("X or Twitter profile URL or @handle"),
  bio: z.string().nullable().describe("One sentence about what they teach, subjects, curriculum"),
});

const ExtractionResult = z.object({ leads: z.array(ExtractedLead) });
export type ExtractedLead = z.infer<typeof ExtractedLead>;

const EXTRACT_SYSTEM = `You extract sales leads for an LMS company that sells to tuition academies, coaching centers, test prep institutes, language institutes and private tutors.

From the text, list every distinct education business or tutor that could buy an LMS. Rules:
- Only include entries that clearly are a tuition center, academy, institute, school, coaching center or tutor.
- Copy contact details exactly as they appear. Never invent or guess a phone, email, website or handle.
- If a field is not present, use null (or an empty array).
- Skip the website owner itself when the text is a directory page (for example the directory's own support email).
- Merge repeated mentions of the same lead into one entry.
- A WhatsApp group export or member list may contain people. Include a person only if the text shows they teach or run an academy.`;

export function extractedToRaw(l: ExtractedLead): RawLead {
  return {
    name: l.name,
    kind: l.kind,
    type: l.type,
    location: l.location,
    address: l.address,
    phones: l.phones,
    whatsapp: l.whatsapp,
    emails: l.emails,
    website: l.website,
    bio: l.bio,
    socialUrls: [
      socialHandleToUrl("instagram", l.instagram),
      socialHandleToUrl("facebook", l.facebook),
      socialHandleToUrl("linkedin", l.linkedin),
      socialHandleToUrl("x", l.x),
    ],
  };
}

export async function extractLeadsFromText(
  text: string,
  context: { sourceDescription: string; defaultType?: string | null; location?: string | null },
): Promise<ExtractedLead[]> {
  if (!text.trim()) return [];
  try {
    const response = await anthropic().messages.parse({
      model: env.anthropicModel(),
      max_tokens: 16000,
      system: EXTRACT_SYSTEM,
      messages: [
        {
          role: "user",
          content: `Source: ${context.sourceDescription}
Default location if none is stated: ${context.location || "unknown"}
Default lead type if none is stated: ${context.defaultType || "unknown"}

<text>
${text}
</text>`,
        },
      ],
      output_config: { format: zodOutputFormat(ExtractionResult) },
    });
    if (response.stop_reason === "refusal") throw new HttpError(422, "Claude declined to process this text.");
    if (response.stop_reason === "max_tokens") {
      throw new HttpError(413, "Too many leads in one chunk for a single extraction. Paste a smaller piece.");
    }
    return response.parsed_output?.leads ?? [];
  } catch (e) {
    throw aiError(e);
  }
}

// Message drafts --------------------------------------------------------------

const DraftsSchema = z.object({
  email_subject: z.string(),
  email_body: z.string(),
  whatsapp: z.string(),
  dm: z.string(),
});
export type Drafts = z.infer<typeof DraftsSchema>;

/** Remove dashes of every kind, but keep hyphens inside URLs and emails. */
export function stripDashes(text: string) {
  return text
    .split(/(\s+)/)
    .map((tok) => {
      if (/^(https?:\/\/|www\.)/i.test(tok) || tok.includes("@")) return tok;
      return tok
        .replace(/[‒–—―−]/g, ",")
        .replace(/(\w)-(\w)/g, "$1 $2")
        .replace(/^-+$/, ",")
        .replace(/-/g, " ");
    })
    .join("")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,/g, ",")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^\s*,\s*/gm, "")
    .trim();
}

/** The start of a lead's scraped website text, for personalising messages. */
function siteExcerpt(siteText: string | null | undefined) {
  const t = siteText?.replace(/\s+/g, " ").trim();
  return t ? `Their website says (excerpt):\n${t.slice(0, 2500)}` : null;
}

export function wordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const DRAFT_SYSTEM = `You write short cold outreach messages for a small software business owner who sells an LMS (learning management system) to tuition academies, coaching centers and tutors.

Hard rules for every message:
- Sound like a real person typing, warm and direct. No marketing buzzwords, no hype, no exclamation overload.
- Each message body must be under 90 words. Aim for 40 to 70.
- Never use any dash character: no hyphens, en dashes or em dashes. Use commas or full stops instead. Write "14 day" not "14-day".
- Open with one specific, true detail about this lead, taken from their website text or bio: a course or curriculum they teach (O Level, IGCSE, A Level, IB, SAT...), a branch or area, online or live classes, how long they have run, something they are proud of. It must be something only this lead would recognise, never a generic compliment. If the data has nothing specific, use their type and area instead. Never invent facts.
- End with one low pressure question.
- No placeholders like [Name]. If the contact person is unknown, address the business by name.
- Plain text only. No markdown, no emojis in the email, at most one emoji in WhatsApp or DM.`;

export async function generateDrafts(input: {
  lead: { name: string; type: string | null; location: string | null; website: string | null; bio: string | null; rating: number | null; review_count: number | null; kind: string; site_text?: string | null };
  offerText: string;
  templates: { email: string; whatsapp: string; dm: string; style_notes: string };
}): Promise<Drafts> {
  const { lead, offerText, templates } = input;
  const leadInfo = [
    `Name: ${lead.name}`,
    `Kind: ${lead.kind}`,
    lead.type && `Type: ${lead.type}`,
    lead.location && `Location: ${lead.location}`,
    lead.website && `Website: ${lead.website}`,
    lead.rating !== null && `Google rating: ${lead.rating}${lead.review_count ? ` from ${lead.review_count} reviews` : ""}`,
    lead.bio && `About them: ${lead.bio}`,
    siteExcerpt(lead.site_text),
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = `My offer:
${offerText || "An easy LMS for academies and tutors."}

Lead:
${leadInfo}

My example templates. Match their tone and intent, but personalize them:
<email_template>
${templates.email || "(none)"}
</email_template>
<whatsapp_template>
${templates.whatsapp || "(none)"}
</whatsapp_template>
<dm_template>
${templates.dm || "(none)"}
</dm_template>
Style notes: ${templates.style_notes || "none"}

Write a cold email (subject and body), a WhatsApp message, and a social media DM for this lead.`;

  const run = async (extra = "") => {
    const response = await anthropic().messages.parse({
      model: env.anthropicModel(),
      max_tokens: 2000,
      system: DRAFT_SYSTEM,
      messages: [{ role: "user", content: prompt + extra }],
      output_config: { format: zodOutputFormat(DraftsSchema) },
    });
    if (response.stop_reason === "refusal") throw new HttpError(422, "Claude declined to write this message.");
    if (!response.parsed_output) throw new HttpError(502, "Claude returned an unreadable draft. Try again.");
    return response.parsed_output;
  };

  try {
    let drafts = await run();
    const tooLong = [drafts.email_body, drafts.whatsapp, drafts.dm].some((t) => wordCount(t) >= 90);
    if (tooLong) drafts = await run("\n\nYour previous attempt was too long. Keep every message under 70 words.");
    return {
      email_subject: stripDashes(drafts.email_subject),
      email_body: stripDashes(drafts.email_body),
      whatsapp: stripDashes(drafts.whatsapp),
      dm: stripDashes(drafts.dm),
    };
  } catch (e) {
    throw aiError(e);
  }
}

// Qualification -----------------------------------------------------------------

const QualificationSchema = z.object({
  category: z
    .enum([
      "tuition_center",
      "coaching_academy",
      "test_prep",
      "language_institute",
      "individual_tutor",
      "online_tutoring_platform",
      "school",
      "university",
      "chain_or_franchise",
      "directory_or_listing",
      "article_or_job_post",
      "unrelated",
    ])
    .describe("What this lead actually is"),
  size: z.enum(["solo", "small", "medium", "large", "unknown"]).describe("solo = one tutor, small = 1 branch, medium = 2 to 3 branches, large = 4+ branches or a big brand"),
  already_has_lms: z.boolean().nullable().describe("true if they clearly already use an LMS or their own app or student portal, null if unknown"),
  needs_signals: z.array(z.string()).describe("Short evidence they could use an LMS, e.g. 'WhatsApp booking only', 'online classes', 'many courses', 'fee reminders by hand'"),
  score: z.number().describe("0 to 100 fit score against the ideal customer profile"),
  reason: z.string().describe("One sentence, at most 20 words, why this score"),
});
export type Qualification = z.infer<typeof QualificationSchema>;

const QUALIFY_SYSTEM = `You qualify sales leads for a small company that sells an LMS (learning management system) to education businesses. Be strict and skeptical: a wasted message costs the seller reputation, so only real, reachable, fitting businesses should score high.

Scoring guide:
- 80 to 100: clearly a fitting business from the ideal customer profile, active, right size, with signs they need an LMS.
- 60 to 79: fits the profile but evidence is thin.
- 40 to 59: unclear what they are, or partly outside the profile.
- 0 to 39: not a fit (schools, universities, large chains with their own app, directories, articles, job posts, unrelated businesses, or closed).
Judge only from the data given. Never assume facts that are not there.

The website text may start with a "Site check" line, found by reading the site's code and links:
- "already uses" lists LMS platforms, their own app or a student portal. Anyone with one of these already has a system: set already_has_lms to true and score low.
- "signs of need" lists stopgap tools (WhatsApp groups, Google Forms, Zoom links, Google Classroom, manual fee payments). These are the strongest signs they need an LMS.
- "branches" is how many branches the site claims. Four or more means a chain: score low.
- "asks not to be sold to" means score 0.`;

export async function qualifyLead(input: {
  icp: string;
  lead: {
    name: string;
    kind: string;
    type: string | null;
    location: string | null;
    address: string | null;
    website: string | null;
    bio: string | null;
    rating: number | null;
    review_count: number | null;
    sources: string[];
    site_text: string | null;
    has_email: boolean;
    has_phone: boolean;
    has_whatsapp: boolean;
    socials: string[];
  };
}): Promise<Qualification> {
  const l = input.lead;
  const data = [
    `Name: ${l.name}`,
    `Kind: ${l.kind}`,
    l.type && `Search type: ${l.type}`,
    l.location && `Location: ${l.location}`,
    l.address && `Address: ${l.address}`,
    l.website && `Website: ${l.website}`,
    l.rating !== null && `Google rating: ${l.rating}${l.review_count ? ` (${l.review_count} reviews)` : ""}`,
    `Found via: ${l.sources.join(", ") || "unknown"}`,
    `Contact channels: ${[l.has_email && "email", l.has_phone && "phone", l.has_whatsapp && "WhatsApp", ...l.socials].filter(Boolean).join(", ") || "none"}`,
    l.bio && `Snippet or bio: ${l.bio}`,
    l.site_text && `Website text (excerpt):\n${l.site_text}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await anthropic().messages.parse({
      model: env.anthropicModel(),
      max_tokens: 1000,
      system: QUALIFY_SYSTEM,
      messages: [
        {
          role: "user",
          content: `Ideal customer profile:\n${input.icp}\n\n<lead>\n${data}\n</lead>\n\nQualify this lead.`,
        },
      ],
      output_config: { format: zodOutputFormat(QualificationSchema) },
    });
    if (response.stop_reason === "refusal") throw new HttpError(422, "Claude declined to qualify this lead.");
    if (!response.parsed_output) throw new HttpError(502, "Claude returned an unreadable qualification.");
    const q = response.parsed_output;
    return { ...q, score: Math.max(0, Math.min(100, Math.round(q.score))) };
  } catch (e) {
    throw aiError(e);
  }
}

// One message for the outreach queue (first message or follow up) ------------------

const MessageSchema = z.object({ subject: z.string().nullable(), body: z.string() });

export async function draftOutreachMessage(input: {
  channel: "email" | "whatsapp" | "dm";
  step: number;
  previous: { channel: string; body: string; sent_at: string | null }[];
  lead: {
    name: string;
    kind: string;
    type: string | null;
    location: string | null;
    website: string | null;
    bio: string | null;
    rating: number | null;
    review_count: number | null;
    qualify_reason: string | null;
    qualify_signals: string[];
    site_text?: string | null;
  };
  offerText: string;
  templates: { email: string; whatsapp: string; dm: string; style_notes: string };
  unsubscribeLine: string;
  /** Full tracked URL for this lead (with ?ref=), or null for no link. */
  link?: string | null;
}): Promise<{ subject: string | null; body: string }> {
  const { lead, channel, step } = input;
  const leadInfo = [
    `Name: ${lead.name}`,
    `Kind: ${lead.kind}`,
    lead.type && `Type: ${lead.type}`,
    lead.location && `Location: ${lead.location}`,
    lead.website && `Website: ${lead.website}`,
    lead.rating !== null && `Google rating: ${lead.rating}${lead.review_count ? ` from ${lead.review_count} reviews` : ""}`,
    lead.bio && `About them: ${lead.bio}`,
    lead.qualify_reason && `Why they fit: ${lead.qualify_reason}`,
    lead.qualify_signals.length && `Signals: ${lead.qualify_signals.join("; ")}`,
    siteExcerpt(lead.site_text),
  ]
    .filter(Boolean)
    .join("\n");

  const channelName = channel === "email" ? "cold email" : channel === "whatsapp" ? "WhatsApp message" : "Instagram or Facebook DM";
  const template = input.templates[channel];
  const task =
    step === 1
      ? `Write the first ${channelName} to this lead.${channel === "email" ? " Include a short, specific subject line." : " Set subject to null."}`
      : `Write follow up number ${step - 1} as a ${channelName}. They have not replied. Keep it shorter than the first message (under 50 words), add one new small reason to reply, do not repeat the first message, never guilt trip.${channel === "email" ? ' Set subject to null (it goes in the same thread as "Re:").' : " Set subject to null."}`;

  // Cold first WhatsApps and DMs go without a link: links in a first message from a stranger read as spam.
  const useLink = !!input.link && (channel === "email" || step > 1);
  const linkRule = useLink
    ? `\nInclude the exact token {{link}} once, on its own line just before the sign off, introduced naturally (for example "You can see it here:"). Never write the URL yourself.`
    : "\nDo not include any link or URL.";

  const history = input.previous.length
    ? `\nMessages already sent to them:\n${input.previous.map((m) => `[${m.channel}] ${m.body}`).join("\n---\n")}\n`
    : "";

  const prompt = `My offer:
${input.offerText || "An easy LMS for academies and tutors."}

Lead:
${leadInfo}
${history}
My ${channelName} template. Match its tone and intent, but personalize it:
<template>
${template || "(none)"}
</template>
Style notes: ${input.templates.style_notes || "none"}

${task}${linkRule}`;

  const run = async (extra = "") => {
    const response = await anthropic().messages.parse({
      model: env.anthropicModel(),
      max_tokens: 1200,
      system: DRAFT_SYSTEM,
      messages: [{ role: "user", content: prompt + extra }],
      output_config: { format: zodOutputFormat(MessageSchema) },
    });
    if (response.stop_reason === "refusal") throw new HttpError(422, "Claude declined to write this message.");
    if (!response.parsed_output) throw new HttpError(502, "Claude returned an unreadable draft. Try again.");
    return response.parsed_output;
  };

  try {
    let msg = await run();
    if (wordCount(msg.body) >= 90) msg = await run("\n\nYour previous attempt was too long. Stay under 70 words.");
    // Dashes are stripped before the link goes in, so URLs with hyphens survive.
    let body = stripDashes(msg.body);
    if (useLink) {
      body = body.includes("{{link}}") ? body.replace(/\{\{link\}\}/g, input.link!) : `${body}\n\n${input.link}`;
    } else {
      body = body.replace(/\{\{link\}\}/g, "").trim();
    }
    if (channel === "email" && input.unsubscribeLine.trim()) body = `${body}\n\n${input.unsubscribeLine.trim()}`;
    return { subject: msg.subject ? stripDashes(msg.subject) : null, body };
  } catch (e) {
    throw aiError(e);
  }
}
