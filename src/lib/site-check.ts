/**
 * Site check: reads a lead's raw website HTML and links (not just the visible
 * text) for hard evidence about whether they need an LMS.
 *
 * - systems: they already run something (an LMS platform, their own app, a
 *   student portal). These leads are not worth contacting.
 * - needs: they run classes on stopgap tools (Google Forms, WhatsApp groups,
 *   Zoom links, Google Classroom). These are the ones who need it.
 * - branches: how many branches the site claims, to spot large chains.
 * - noSolicitation: the site asks not to be contacted with offers.
 *
 * The result is stored as the first line of site_text, so Claude sees it when
 * scoring and the hard rules in qualify.ts can read it back without a new column.
 */

export interface SiteCheck {
  systems: string[];
  needs: string[];
  branches: number | null;
  noSolicitation: boolean;
}

const PREFIX = "Site check";

/** LMS and course platforms, matched against the raw HTML (scripts, generator tags, asset paths). */
const PLATFORMS: [string, RegExp][] = [
  ["Moodle", /moodle(session|\.org|\/theme|\/lib\/)|content="moodle/i],
  ["Canvas", /instructure\.com|canvaslms/i],
  ["Blackboard", /blackboard\.com/i],
  ["Teachable", /teachable\.com|teachablecdn/i],
  ["Thinkific", /thinkific/i],
  ["Kajabi", /kajabi/i],
  ["LearnWorlds", /learnworlds/i],
  ["LearnDash", /learndash/i],
  ["Tutor LMS", /wp-content\/plugins\/tutor\/|tutor-lms|tutorlms/i],
  ["LearnPress", /learnpress/i],
  ["LifterLMS", /lifterlms/i],
  ["MasterStudy", /masterstudy|stm-lms/i],
  ["Classera", /classera/i],
  ["Teachmint", /teachmint/i],
  ["Classplus", /classplus/i],
  ["Graphy", /graphy\.com/i],
  ["Podia", /podia\.com/i],
  ["TalentLMS", /talentlms/i],
  ["Docebo", /docebo/i],
  ["Schoology", /schoology/i],
  ["Edmodo", /edmodo/i],
  ["Teachery", /teachery/i],
  ["Spayee", /spayee/i],
  ["Edsys", /edsys/i],
];

/** Third party apps a site might link to that say nothing about the academy's own app. */
const OTHER_APPS = /zoom|whatsapp|teams|google|meet|telegram|instagram|facebook|tiktok|youtube|snapchat|calendly|tabby|tamara/i;

const PORTAL_HOST = /^(lms|portal|learn|learning|elearning|e-learning|student|students|my|classroom|online|app|courses|academy-portal|parents?)\./i;
const PORTAL_TEXT = /student\s*(login|portal|area|dashboard)|parent\s*(login|portal)|lms\s*login|e-?learning\s*(portal|login)|online\s*portal|login\s*to\s*(your\s*)?(portal|classes|dashboard)/i;

const NO_SOLICIT = /no\s+(unsolicited|solicitation|marketing|sales)\s*(emails?|calls?|messages?|offers?)?|we\s+do\s+not\s+accept\s+(unsolicited|vendor|sales)|not\s+interested\s+in\s+(vendors|sales\s+offers)/i;

const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const BRANCHES = /\b(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\+?\s+(branches|centres|centers|campuses|locations)\b/gi;

function hostOf(href: string): string | null {
  try {
    return new URL(href).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Run every check over the pages fetched for one lead. */
export function checkSite(pages: { htmls: string[]; texts: string[]; links: { href: string; text: string }[] }, siteHost: string): SiteCheck {
  const html = pages.htmls.join("\n");
  const text = pages.texts.join("\n");
  const links = pages.links;
  const systems = new Set<string>();
  const needs = new Set<string>();

  for (const [name, re] of PLATFORMS) if (re.test(html)) systems.add(name);

  const root = siteHost.replace(/^www\./, "").split(".").slice(-2).join(".");
  for (const l of links) {
    const href = l.href.toLowerCase();
    const h = hostOf(l.href);
    if (/apps\.apple\.com|itunes\.apple\.com\/.*app/.test(href) && !OTHER_APPS.test(href + l.text)) systems.add("Own iPhone app");
    if (/play\.google\.com\/store\/apps/.test(href) && !OTHER_APPS.test(href.replace("play.google.com", "") + l.text)) systems.add("Own Android app");
    if (h && h !== siteHost && h.endsWith(root) && PORTAL_HOST.test(h)) systems.add(`Student portal (${h})`);
    else if (PORTAL_TEXT.test(l.text)) systems.add("Student or parent login");

    if (/chat\.whatsapp\.com/.test(href)) needs.add("WhatsApp groups");
    if (/docs\.google\.com\/forms|forms\.gle/.test(href)) needs.add("Google Forms");
    if (/zoom\.us\/(j|my)\//.test(href)) needs.add("Zoom links");
    if (/classroom\.google\.com/.test(href)) needs.add("Google Classroom");
    if (/docs\.google\.com\/spreadsheets/.test(href)) needs.add("Google Sheets");
    if (/youtube\.com\/(@|c\/|channel\/|playlist)/.test(href)) needs.add("YouTube lessons");
  }
  if (/docs\.google\.com\/forms|forms\.gle/.test(html)) needs.add("Google Forms");
  if (/bank\s+transfer|pay\s+(via|by)\s+(cash|bank)|send\s+(the\s+)?receipt/i.test(text)) needs.add("Manual fee payments");
  if (/\b(online|zoom|live)\s+(classes|sessions|lectures)\b/i.test(text)) needs.add("Online classes");
  if (/\brecorded\s+(lectures|classes|sessions|videos)\b/i.test(text)) needs.add("Recorded lectures");

  let branches: number | null = null;
  for (const m of text.matchAll(BRANCHES)) {
    const n = Number(m[1]) || NUMBER_WORDS[m[1].toLowerCase()] || 0;
    if (n > 1 && n < 500) branches = Math.max(branches ?? 0, n);
  }

  return { systems: [...systems].slice(0, 6), needs: [...needs].slice(0, 8), branches, noSolicitation: NO_SOLICIT.test(text) };
}

/** One readable line, put first in site_text. */
export function formatSiteCheck(c: SiteCheck): string {
  return [
    PREFIX,
    `already uses: ${c.systems.join(", ") || "nothing found"}`,
    `signs of need: ${c.needs.join(", ") || "none found"}`,
    c.branches ? `branches: ${c.branches}` : null,
    c.noSolicitation ? "asks not to be sold to" : null,
  ]
    .filter(Boolean)
    .join(" | ");
}

/** Read the line back. Null when the lead was enriched before site checks existed. */
export function readSiteCheck(siteText: string | null | undefined): SiteCheck | null {
  const line = siteText?.split("\n", 1)[0] ?? "";
  if (!line.startsWith(`${PREFIX} | `)) return null;
  const part = (label: string) => line.split(" | ").find((p) => p.startsWith(`${label}: `))?.slice(label.length + 2);
  const list = (v: string | undefined, none: string) => (!v || v === none ? [] : v.split(", "));
  const b = Number(part("branches"));
  return {
    systems: list(part("already uses"), "nothing found"),
    needs: list(part("signs of need"), "none found"),
    branches: Number.isFinite(b) && b > 0 ? b : null,
    noSolicitation: line.includes("asks not to be sold to"),
  };
}
