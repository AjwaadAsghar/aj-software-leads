import { z } from "zod";

const name = z.string().trim().min(1).max(120);
const domain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^site:/, "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""))
  .refine((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d), "Enter a domain like edarabia.com");
const searchUrlPattern = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .refine((v) => !v || /^https?:\/\/.+/.test(v), "Search URL must start with http(s)://");

export const DirectoryBody = z.object({
  name,
  domain,
  search_url_pattern: searchUrlPattern.optional(),
  enabled: z.boolean().default(true),
});

/** PATCH: every field optional, no defaults (so a rename never re-enables a source). */
export const DirectoryPatch = z.object({
  name: name.optional(),
  domain: domain.optional(),
  search_url_pattern: searchUrlPattern.optional(),
  enabled: z.boolean().optional(),
});
