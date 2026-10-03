import type { LeadKind, SocialPlatform, Socials } from "./constants";

/**
 * Normalization is what makes dedupe work. Every lead from every source goes
 * through finalizeLead() so cid, domain, social URLs and phones are compared
 * in one canonical form by the database unique constraints.
 */

export interface NormalizedLead {
  name: string;
  kind: LeadKind;
  type: string | null;
  location: string | null;
  address: string | null;
  phone: string | null;
  phone_normalized: string | null;
  whatsapp: string | null;
  emails: string[];
  website: string | null;
  domain: string | null;
  socials: Socials;
  bio: string | null;
  rating: number | null;
  review_count: number | null;
  sources: string[];
  source_urls: string[];
  cid: string | null;
  maps_url: string | null;
}

export interface RawLead {
  name?: string | null;
  kind?: LeadKind | string | null;
  type?: string | null;
  location?: string | null;
  address?: string | null;
  phone?: string | null;
  phones?: (string | null | undefined)[];
  whatsapp?: string | null;
  emails?: (string | null | undefined)[] | string | null;
  website?: string | null;
  socials?: Partial<Record<SocialPlatform, string | null | undefined>>;
  socialUrls?: (string | null | undefined)[];
  bio?: string | null;
  rating?: number | string | null;
  review_count?: number | string | null;
  sources?: string[];
  source_urls?: (string | null | undefined)[];
  cid?: string | number | null;
  maps_url?: string | null;
}

/** Hosts that are never a business's own website. */
const NON_WEBSITE_HOSTS = [
  "instagram.com", "facebook.com", "fb.com", "fb.me", "linkedin.com", "x.com", "twitter.com",
  "wa.me", "whatsapp.com", "google.com", "google.ae", "goo.gl", "g.page", "youtube.com", "youtu.be",
  "tiktok.com", "linktr.ee", "linktree.com", "bit.ly", "t.me", "telegram.me", "pinterest.com",
  "snapchat.com", "threads.net", "wikipedia.org", "tripadvisor.com", "yelp.com", "quora.com",
  "reddit.com", "medium.com", "gulfnews.com", "khaleejtimes.com", "thenationalnews.com",
  "timeoutdubai.com", "bayut.com", "dubizzle.com", "propertyfinder.ae", "indeed.com", "glassdoor.com",
  "naukrigulf.com", "bayt.com", "apps.apple.com", "play.google.com", "wix.com", "wordpress.com",
  "blogger.com", "edarabia.com", "yellowpages.ae", "superprof.ae", "superprof.com",
  "myprivatetutor.ae", "myprivatetutor.com", "connect.ae", "yello.ae", "2gis.ae", "justdial.com",
  "sulekha.com", "whatclinic.com", "teacheron.com", "preply.com", "italki.com", "cambly.com",
];

export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);
    return u.hostname.toLowerCase().replace(/^(www\d?|m|mobile)\./, "");
  } catch {
    return null;
  }
}

export function isBlockedHost(host: string, extraBlocked: string[] = []) {
  const all = [...NON_WEBSITE_HOSTS, ...extraBlocked.map((d) => d.toLowerCase().replace(/^www\./, ""))];
  return all.some((b) => host === b || host.endsWith(`.${b}`));
}

/** Canonical domain for dedupe, or null when the URL is a social/directory/aggregator page. */
export function normalizeDomain(url: string | null | undefined, extraBlocked: string[] = []) {
  const host = hostOf(url);
  if (!host || !host.includes(".")) return null;
  if (isBlockedHost(host, extraBlocked)) return null;
  return host;
}

export function normalizeWebsite(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);
    if (!u.hostname.includes(".")) return null;
    return u.origin;
  } catch {
    return null;
  }
}

const IG_RESERVED = new Set(["p", "reel", "reels", "explore", "stories", "tv", "accounts", "about", "developer", "legal", "direct", "web", "s"]);
const X_RESERVED = new Set(["home", "search", "hashtag", "i", "intent", "share", "explore", "settings", "login", "signup", "messages", "notifications", "tos", "privacy"]);
const FB_RESERVED = new Set([
  "sharer", "sharer.php", "share", "share.php", "groups", "events", "watch", "photo", "photo.php", "photos",
  "story.php", "permalink.php", "hashtag", "login", "login.php", "marketplace", "help", "policies",
  "privacy", "reel", "reels", "dialog", "plugins", "tr", "gaming", "business", "ads",
]);

export interface SocialProfile {
  platform: SocialPlatform;
  url: string;
  handle: string;
  /** LinkedIn /in/ profiles are people. */
  isPerson: boolean;
}

/** Canonical social profile URL, or null for posts, groups, share links, etc. */
export function normalizeSocialUrl(raw: string | null | undefined): SocialProfile | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    return null;
  }
  const fullHost = u.hostname.toLowerCase();
  // Strip www., m., and country prefixes like ae.linkedin.com, but never the registrable part (fb.com)
  const stripped = fullHost.replace(/^(www|m|mobile|web|[a-z]{2}(-[a-z]{2})?)\./, "");
  const host = stripped.includes(".") ? stripped : fullHost;
  const segs = u.pathname.split("/").filter(Boolean).map((s) => decodeURIComponent(s));

  if (host === "instagram.com") {
    const h = segs[0]?.toLowerCase();
    if (!h || IG_RESERVED.has(h) || !/^[a-z0-9._]{1,30}$/.test(h)) return null;
    return { platform: "instagram", url: `https://instagram.com/${h}`, handle: h, isPerson: false };
  }
  if (host === "x.com" || host === "twitter.com") {
    const h = segs[0]?.toLowerCase();
    if (!h || X_RESERVED.has(h) || !/^[a-z0-9_]{1,15}$/.test(h)) return null;
    return { platform: "x", url: `https://x.com/${h}`, handle: h, isPerson: false };
  }
  if (host === "linkedin.com") {
    const section = segs[0]?.toLowerCase();
    const h = segs[1]?.toLowerCase();
    if (!h || !["in", "company", "school"].includes(section ?? "")) return null;
    return { platform: "linkedin", url: `https://linkedin.com/${section}/${h}`, handle: h, isPerson: section === "in" };
  }
  if (host === "facebook.com" || host === "fb.com") {
    const first = segs[0]?.toLowerCase();
    if (!first) return null;
    if (first === "profile.php") {
      const id = u.searchParams.get("id");
      return id ? { platform: "facebook", url: `https://facebook.com/profile.php?id=${id}`, handle: id, isPerson: false } : null;
    }
    if (first === "pages" || first === "people") {
      const id = segs.find((s) => /^\d{6,}$/.test(s));
      if (!id) return null;
      return { platform: "facebook", url: `https://facebook.com/${id}`, handle: id, isPerson: first === "people" };
    }
    if (FB_RESERVED.has(first) || !/^[a-z0-9.\-]{2,80}$/.test(first)) return null;
    return { platform: "facebook", url: `https://facebook.com/${first}`, handle: first, isPerson: false };
  }
  return null;
}

/** E.164-style phone. Local numbers get the default country code (971 for UAE). */
export function normalizePhone(raw: string | null | undefined, countryCode = "971") {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!/\d/.test(trimmed)) return null;
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) {
    digits = digits.slice(1).replace(/\+/g, "");
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = countryCode + digits.slice(1);
  } else if (!digits.startsWith(countryCode) && digits.length <= 9) {
    digits = countryCode + digits;
  }
  if (digits.length < 8 || digits.length > 15) return null;
  if (/^(\d)\1+$/.test(digits)) return null;
  return `+${digits}`;
}

/** Phone number from a wa.me or api.whatsapp.com link. */
export function whatsappFromUrl(url: string | null | undefined, countryCode = "971") {
  if (!url) return null;
  const m =
    url.match(/wa\.me\/\+?(\d{7,15})/i) ??
    url.match(/whatsapp\.com\/send\/?\?(?:[^#]*&)?phone=\+?(\d{7,15})/i) ??
    url.match(/whatsapp:\/\/send\?(?:[^#]*&)?phone=\+?(\d{7,15})/i);
  return m ? normalizePhone(`+${m[1]}`, countryCode) : null;
}

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}/gi;
const JUNK_EMAIL_DOMAINS = [
  "example.com", "example.org", "example.net", "domain.com", "email.com", "yourdomain.com", "yoursite.com",
  "sentry.io", "wixpress.com", "sentry-next.wixpress.com", "sentry.wixpress.com", "godaddy.com",
  "mysite.com", "website.com", "company.com", "test.com", "site.com", "address.com",
];
const JUNK_EMAIL_LOCAL = /^(name|your|yourname|user|username|email|someone|john\.?doe|jane\.?doe|test|example|xxx+|abc)$/i;
const FILE_EXT = /\.(png|jpe?g|gif|svg|webp|ico|bmp|tiff?|css|js|mjs|json|woff2?|ttf|eot|mp4|webm|pdf|avif)$/i;

export function extractEmails(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) {
    const email = cleanEmail(m[0]);
    if (email) found.add(email);
  }
  return [...found];
}

export function cleanEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let e = raw.trim().toLowerCase().replace(/^mailto:/, "").split("?")[0];
  e = e.replace(/^(u003e|u003c|%20|x22|3e)+/, "").replace(/[.,;:)>\]]+$/, "");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,24}$/.test(e)) return null;
  if (e.length > 100 || e.includes("..")) return null;
  const [local, domain] = e.split("@");
  if (FILE_EXT.test(e) || /@\d+x\./.test(e)) return null;
  if (JUNK_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))) return null;
  if (JUNK_EMAIL_LOCAL.test(local)) return null;
  if (/^[0-9a-f]{16,}$/.test(local)) return null; // tracking hashes
  return e;
}

const PHONE_RE = /(?:\+|00)\d[\d\s\-().]{6,17}\d|\b0\d{1,2}[\s\-]?\d{3}[\s\-]?\d{3,4}\b|\b800[\s\-]?\d{3,7}\b/g;

export function extractPhones(text: string | null | undefined, countryCode = "971"): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const m of text.matchAll(PHONE_RE)) {
    const p = normalizePhone(m[0], countryCode);
    if (p) found.add(p);
  }
  return [...found].slice(0, 5);
}

export function extractWhatsApp(text: string | null | undefined, countryCode = "971") {
  if (!text) return null;
  const m = text.match(/(?:wa\.me\/\+?\d{7,15}|whatsapp\.com\/send\/?\?[^\s"'<>]*phone=\+?\d{7,15})/i);
  return m ? whatsappFromUrl(m[0], countryCode) : null;
}

function cleanText(v: string | null | undefined, max = 500) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

function toNumber(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function inferKind(type: string | null | undefined, name?: string | null): LeadKind {
  const t = `${type ?? ""} ${name ?? ""}`.toLowerCase();
  const business = /(cent(er|re)|academy|institute|school|institution|college|training|classes|education|llc|fz|l\.l\.c|group|hub|studio)/;
  if (/(tutor|teacher|coach|trainer|instructor|mentor)\b/.test(t) && !business.test(t)) return "individual";
  return "business";
}

export interface FinalizeOptions {
  countryCode?: string;
  /** Directory domains so listing URLs are never treated as a business website. */
  blockedDomains?: string[];
  defaultType?: string | null;
  defaultLocation?: string | null;
}

/** Turn any raw lead shape into the canonical NormalizedLead. Returns null when unusable. */
export function finalizeLead(raw: RawLead, opts: FinalizeOptions = {}): NormalizedLead | null {
  const cc = opts.countryCode ?? "971";
  const socials: Socials = {};
  const sourceUrls = new Set<string>((raw.source_urls ?? []).filter((u): u is string => !!u));
  let isPerson = false;

  const socialCandidates = [
    ...Object.values(raw.socials ?? {}),
    ...(raw.socialUrls ?? []),
  ];

  let website = raw.website?.trim() || null;
  let whatsapp = raw.whatsapp ? normalizePhone(raw.whatsapp, cc) ?? whatsappFromUrl(raw.whatsapp, cc) : null;

  if (website) {
    const wa = whatsappFromUrl(website, cc);
    const social = normalizeSocialUrl(website);
    if (wa) {
      whatsapp = whatsapp ?? wa;
      website = null;
    } else if (social) {
      socialCandidates.push(website);
      website = null;
    }
  }

  for (const c of socialCandidates) {
    const p = normalizeSocialUrl(c ?? null);
    if (p && !socials[p.platform]) {
      socials[p.platform] = p.url;
      if (p.isPerson) isPerson = true;
    }
  }

  let domain: string | null = null;
  if (website) {
    domain = normalizeDomain(website, opts.blockedDomains);
    if (domain) {
      website = normalizeWebsite(website);
    } else {
      sourceUrls.add(website);
      website = null;
    }
  }

  const emailInput = Array.isArray(raw.emails) ? raw.emails : raw.emails ? [raw.emails] : [];
  const emails = [...new Set(emailInput.flatMap((e) => extractEmails(e ?? "")))];

  const phoneCandidates = [raw.phone, ...(raw.phones ?? [])].filter((p): p is string => !!p && !!p.trim());
  let phone: string | null = null;
  let phoneNormalized: string | null = null;
  for (const p of phoneCandidates) {
    const n = normalizePhone(p, cc);
    if (n) {
      phone = p.trim();
      phoneNormalized = n;
      break;
    }
  }

  const name = cleanText(raw.name, 200);
  if (!name) return null;
  const cid = raw.cid !== null && raw.cid !== undefined && String(raw.cid).trim() ? String(raw.cid).trim() : null;

  // A lead with no identity at all cannot be deduped or contacted, so skip it
  const hasIdentity = cid || domain || phoneNormalized || whatsapp || emails.length || Object.keys(socials).length;
  if (!hasIdentity) return null;

  let rating = toNumber(raw.rating);
  if (rating !== null && (rating < 0 || rating > 5)) rating = null;
  const reviewCount = toNumber(raw.review_count);
  const type = cleanText(raw.type, 100) ?? opts.defaultType ?? null;

  let kind: LeadKind;
  if (raw.kind === "business" || raw.kind === "individual") kind = raw.kind;
  else kind = isPerson ? "individual" : inferKind(type, name);

  return {
    name,
    kind,
    type,
    location: cleanText(raw.location, 120) ?? opts.defaultLocation ?? null,
    address: cleanText(raw.address, 300),
    phone,
    phone_normalized: phoneNormalized,
    whatsapp,
    emails,
    website,
    domain,
    socials,
    bio: cleanText(raw.bio, 1000),
    rating: rating === null ? null : Math.round(rating * 10) / 10,
    review_count: reviewCount === null ? null : Math.round(reviewCount),
    sources: [...new Set(raw.sources ?? [])],
    source_urls: [...sourceUrls].slice(0, 20),
    cid,
    maps_url: raw.maps_url?.trim() || null,
  };
}

/** Collapse duplicates inside one batch before it reaches the database. */
export function dedupeBatch(leads: NormalizedLead[]): NormalizedLead[] {
  const out: NormalizedLead[] = [];
  const index = new Map<string, NormalizedLead>();
  for (const lead of leads) {
    const keys = [
      lead.cid && `cid:${lead.cid}`,
      lead.domain && `domain:${lead.domain}`,
      ...Object.values(lead.socials).map((u) => u && `social:${u}`),
      lead.phone_normalized && `phone:${lead.phone_normalized}`,
      lead.whatsapp && `phone:${lead.whatsapp}`,
    ].filter((k): k is string => !!k);
    const existing = keys.map((k) => index.get(k)).find(Boolean);
    if (existing) {
      existing.emails = [...new Set([...existing.emails, ...lead.emails])];
      existing.sources = [...new Set([...existing.sources, ...lead.sources])];
      existing.source_urls = [...new Set([...existing.source_urls, ...lead.source_urls])].slice(0, 20);
      existing.socials = { ...lead.socials, ...existing.socials };
      existing.phone = existing.phone ?? lead.phone;
      existing.phone_normalized = existing.phone_normalized ?? lead.phone_normalized;
      existing.whatsapp = existing.whatsapp ?? lead.whatsapp;
      existing.website = existing.website ?? lead.website;
      existing.domain = existing.domain ?? lead.domain;
      existing.bio = existing.bio ?? lead.bio;
      existing.address = existing.address ?? lead.address;
      for (const k of keys) index.set(k, existing);
    } else {
      out.push(lead);
      for (const k of keys) index.set(k, lead);
    }
  }
  return out;
}

/** Accept a profile URL or a bare @handle and return a URL for normalizeSocialUrl. */
export function socialHandleToUrl(platform: SocialPlatform, v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s) || /\.(com|net)\//i.test(s)) return s;
  const h = s.replace(/^@/, "");
  if (!/^[\w.\-]{2,60}$/.test(h)) return null;
  switch (platform) {
    case "instagram":
      return `https://instagram.com/${h}`;
    case "x":
      return `https://x.com/${h}`;
    case "facebook":
      return `https://facebook.com/${h}`;
    case "linkedin":
      return null; // a bare LinkedIn handle is ambiguous (person or company)
  }
}
