/**
 * Countries the CRM knows how to search and dial. A search or a lead's location
 * ("Doha", "Salmiya, Kuwait", "Muscat") picks the country, which sets the Serper
 * region (gl) and the dialing code used to normalize local phone numbers.
 * Anything not recognized falls back to the defaults in Settings.
 */

export interface Country {
  name: string;
  /** Serper / Google region code. */
  gl: string;
  /** Dialing code, digits only. */
  dial: string;
  /** Mobile numbers (the national number after the dialing code) match this. Landlines cannot receive WhatsApp. */
  mobile: RegExp;
  /** Shown as quick picks on the Search page, biggest market first. */
  cities: string[];
  /** Extra place names that also mean this country. */
  aliases?: string[];
}

export const COUNTRIES: Country[] = [
  {
    name: "United Arab Emirates",
    gl: "ae",
    dial: "971",
    mobile: /^5\d{8}$/,
    cities: ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Al Ain", "Ras Al Khaimah", "Fujairah", "Umm Al Quwain"],
    aliases: ["UAE", "Emirates", "Jumeirah", "Deira", "Bur Dubai", "Al Barsha", "Al Nahda", "Mirdif", "Khalifa City"],
  },
  {
    name: "Qatar",
    gl: "qa",
    dial: "974",
    mobile: /^[3567]\d{7}$/,
    cities: ["Doha", "Al Rayyan", "Al Wakrah", "Lusail", "Al Khor"],
    aliases: ["West Bay", "Al Sadd", "Al Waab", "Ain Khaled"],
  },
  {
    name: "Oman",
    gl: "om",
    dial: "968",
    mobile: /^[79]\d{7}$/,
    cities: ["Muscat", "Seeb", "Salalah", "Sohar", "Nizwa", "Sur", "Barka"],
    aliases: ["Al Khuwair", "Ruwi", "Qurum", "Bawshar", "Al Amerat"],
  },
  {
    name: "Kuwait",
    gl: "kw",
    dial: "965",
    mobile: /^[569]\d{7}$/,
    cities: ["Kuwait City", "Salmiya", "Hawalli", "Farwaniya", "Jahra", "Fahaheel", "Mangaf", "Ahmadi"],
    aliases: ["Jabriya", "Mishref", "Salwa", "Abbasiya", "Khaitan"],
  },
  {
    name: "Saudi Arabia",
    gl: "sa",
    dial: "966",
    mobile: /^5\d{8}$/,
    cities: ["Riyadh", "Jeddah", "Dammam", "Khobar", "Mecca", "Medina"],
    aliases: ["KSA", "Saudi"],
  },
  {
    name: "Bahrain",
    gl: "bh",
    dial: "973",
    mobile: /^[36]\d{7}$/,
    cities: ["Manama", "Muharraq", "Riffa", "Isa Town", "Hamad Town"],
  },
];

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim()} `;

/**
 * The country a free-text location is in, or null. Checks country names first, then
 * cities and districts, whole words only ("Sur" must not match "Surrey").
 */
export function countryForLocation(location: string | null | undefined): Country | null {
  if (!location) return null;
  const text = norm(location);
  for (const c of COUNTRIES) if (text.includes(norm(c.name)) || text.includes(` ${c.gl} `)) return c;
  for (const c of COUNTRIES) {
    for (const place of [...c.cities, ...(c.aliases ?? [])]) {
      if (text.includes(norm(place))) return c;
    }
  }
  return null;
}

/** Dialing code for a location, or the fallback (Settings default) when it isn't recognized. */
export function dialFor(location: string | null | undefined, fallback: string) {
  return countryForLocation(location)?.dial ?? fallback;
}

export function countryForPhone(e164: string | null | undefined): Country | null {
  if (!e164?.startsWith("+")) return null;
  return COUNTRIES.find((c) => e164.startsWith(`+${c.dial}`)) ?? null;
}

/**
 * True when a normalized number can probably receive WhatsApp. Gulf landlines cannot;
 * numbers from countries not in the table get the benefit of the doubt.
 */
export function isLikelyMobile(e164: string | null | undefined) {
  if (!e164) return false;
  const c = countryForPhone(e164);
  if (!c) return true;
  return c.mobile.test(e164.slice(1 + c.dial.length));
}
