import "server-only";
import * as cheerio from "cheerio";
import robotsParser from "robots-parser";
import {
  cleanEmail,
  extractEmails,
  extractPhones,
  normalizePhone,
  normalizeSocialUrl,
  whatsappFromUrl,
} from "@/lib/normalize";
import type { Socials } from "@/lib/constants";

/**
 * Polite server-side page fetching for enrichment and directory pages.
 * Respects robots.txt, uses short timeouts, caps the download size, and
 * reports blocked pages instead of throwing.
 */

export const BOT_UA = "AJLeadFinderBot/1.0 (+lead research; respects robots.txt)";
const BOT_TOKEN = "AJLeadFinderBot";
const MAX_BYTES = 1_500_000;

export type FetchFailure = "robots" | "timeout" | "blocked" | "rate_limited" | "not_found" | "http" | "not_html" | "network";

export type FetchResult =
  | { ok: true; url: string; finalUrl: string; status: number; html: string }
  | { ok: false; url: string; reason: FetchFailure; status?: number; message: string };

type RobotsChecker = { isAllowed: (url: string, ua?: string) => boolean | undefined };
const robotsCache = new Map<string, { checker: RobotsChecker | "allow" | "deny"; at: number }>();
const ROBOTS_TTL = 30 * 60 * 1000;

async function robotsFor(origin: string, timeoutMs: number) {
  const hit = robotsCache.get(origin);
  if (hit && Date.now() - hit.at < ROBOTS_TTL) return hit.checker;

  let checker: RobotsChecker | "allow" | "deny" = "allow";
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "User-Agent": BOT_UA },
      signal: AbortSignal.timeout(Math.min(timeoutMs, 4000)),
      redirect: "follow",
      cache: "no-store",
    });
    if (res.ok) {
      const text = (await res.text()).slice(0, 500_000);
      checker = robotsParser(`${origin}/robots.txt`, text);
    } else if (res.status >= 500) {
      // Google's convention: server errors on robots.txt mean "do not crawl"
      checker = "deny";
    }
    // 4xx: no robots.txt, everything allowed
  } catch {
    checker = "allow";
  }
  robotsCache.set(origin, { checker, at: Date.now() });
  return checker;
}

export async function isAllowedByRobots(url: string, timeoutMs = 4000) {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return false;
  }
  const checker = await robotsFor(origin, timeoutMs);
  if (checker === "allow") return true;
  if (checker === "deny") return false;
  return checker.isAllowed(url, BOT_TOKEN) !== false;
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= MAX_BYTES) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c.subarray(0, Math.min(c.byteLength, total - offset)), offset);
    offset += c.byteLength;
    if (offset >= total) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

export async function fetchPage(url: string, opts: { timeoutMs?: number; respectRobots?: boolean } = {}): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? 7000;
  try {
    new URL(url);
  } catch {
    return { ok: false, url, reason: "http", message: "Invalid URL" };
  }

  if (opts.respectRobots !== false && !(await isAllowedByRobots(url, timeoutMs))) {
    return { ok: false, url, reason: "robots", message: "Blocked by robots.txt" };
  }

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent": BOT_UA,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "en",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, url, reason: "timeout", message: `Timed out after ${timeoutMs / 1000}s` };
    }
    return { ok: false, url, reason: "network", message: (e as Error).message };
  }

  if (res.status === 429) return { ok: false, url, reason: "rate_limited", status: 429, message: "Rate limited by site" };
  if (res.status === 401 || res.status === 403 || res.status === 451 || res.status === 503) {
    return { ok: false, url, reason: "blocked", status: res.status, message: `Site blocked the request (${res.status})` };
  }
  if (res.status === 404 || res.status === 410) return { ok: false, url, reason: "not_found", status: res.status, message: "Page not found" };
  if (!res.ok) return { ok: false, url, reason: "http", status: res.status, message: `HTTP ${res.status}` };

  const ctype = res.headers.get("content-type") ?? "";
  if (ctype && !/html|xml|text\/plain/i.test(ctype)) {
    return { ok: false, url, reason: "not_html", status: res.status, message: `Not an HTML page (${ctype})` };
  }

  let html: string;
  try {
    html = await readCapped(res);
  } catch (e) {
    return { ok: false, url, reason: "network", message: (e as Error).message };
  }

  if (/cf-browser-verification|cf_chl_opt|challenge-platform|<title>\s*Just a moment/i.test(html) || /captcha/i.test(html.slice(0, 3000))) {
    return { ok: false, url, reason: "blocked", status: res.status, message: "Bot protection page (captcha)" };
  }

  return { ok: true, url, finalUrl: res.url || url, status: res.status, html };
}

/** Decode Cloudflare email obfuscation (data-cfemail). */
function decodeCfEmail(hex: string) {
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    let out = "";
    for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    return out;
  } catch {
    return "";
  }
}

export interface PageContacts {
  title: string;
  text: string;
  emails: string[];
  phones: string[];
  whatsapp: string | null;
  socials: Socials;
  links: { href: string; text: string }[];
}

/** Parse HTML into readable text plus every contact signal we can find. */
export function parsePage(html: string, baseUrl: string, countryCode = "971", phonesFromText = true): PageContacts {
  const $ = cheerio.load(html);
  const title = $("title").first().text().trim();

  const emails = new Set<string>();
  const phones = new Set<string>();
  const socials: Socials = {};
  let whatsapp: string | null = null;
  const links: { href: string; text: string }[] = [];

  $("[data-cfemail]").each((_, el) => {
    const e = cleanEmail(decodeCfEmail($(el).attr("data-cfemail") ?? ""));
    if (e) emails.add(e);
  });

  $("a[href]").each((_, el) => {
    const raw = ($(el).attr("href") ?? "").trim();
    if (!raw) return;
    const text = $(el).text().replace(/\s+/g, " ").trim().slice(0, 80);
    const lower = raw.toLowerCase();
    if (lower.startsWith("mailto:")) {
      const e = cleanEmail(decodeURIComponent(raw.slice(7)));
      if (e) emails.add(e);
      return;
    }
    if (lower.startsWith("tel:")) {
      const p = normalizePhone(decodeURIComponent(raw.slice(4)), countryCode);
      if (p) phones.add(p);
      return;
    }
    let abs: string;
    try {
      abs = new URL(raw, baseUrl).toString();
    } catch {
      return;
    }
    const wa = whatsappFromUrl(abs, countryCode);
    if (wa) {
      whatsapp = whatsapp ?? wa;
      return;
    }
    const social = normalizeSocialUrl(abs);
    if (social && !socials[social.platform]) {
      socials[social.platform] = social.url;
      return;
    }
    if (/^https?:/i.test(abs)) links.push({ href: abs, text });
  });

  $("script, style, noscript, svg, iframe, template, canvas").remove();
  const text = $("body").text().replace(/[ \t\f\v]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

  for (const e of extractEmails(text)) emails.add(e);
  // Raw HTML can hide emails in attributes or JSON-LD
  for (const e of extractEmails(html.slice(0, 600_000))) emails.add(e);
  if (phonesFromText) for (const p of extractPhones(text, countryCode)) phones.add(p);

  return {
    title,
    text,
    emails: [...emails].slice(0, 15),
    phones: [...phones].slice(0, 5),
    whatsapp,
    socials,
    links,
  };
}
