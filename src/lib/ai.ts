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

export function wordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const DRAFT_SYSTEM = `You write short cold outreach messages for a small software business owner who sells an LMS (learning management system) to tuition academies, coaching centers and tutors.

Hard rules for every message:
- Sound like a real person typing, warm and direct. No marketing buzzwords, no hype, no exclamation overload.
- Each message body must be under 90 words. Aim for 40 to 70.
- Never use any dash character: no hyphens, en dashes or em dashes. Use commas or full stops instead. Write "14 day" not "14-day".
- Mention one specific, true detail about the lead when the data provides one (their subjects, area, rating, bio). Never invent facts.
- End with one low pressure question.
- No placeholders like [Name]. If the contact person is unknown, address the business by name.
- Plain text only. No markdown, no emojis in the email, at most one emoji in WhatsApp or DM.`;

export async function generateDrafts(input: {
  lead: { name: string; type: string | null; location: string | null; website: string | null; bio: string | null; rating: number | null; review_count: number | null; kind: string };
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
