import { z } from "zod";

export const SOURCE_OPTIONS = [
  { id: "maps", label: "Google Maps", hint: "Businesses with address, phone, rating" },
  { id: "web", label: "Web search", hint: "Sites not listed on Maps" },
  { id: "social", label: "Social profiles", hint: "Instagram, Facebook, LinkedIn, X via Google" },
  { id: "directories", label: "Directories", hint: "Edarabia, Yellow Pages and others from Settings" },
] as const;

export const SOCIAL_OPTIONS = [
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
  { id: "linkedin_company", label: "LinkedIn companies" },
  { id: "linkedin_in", label: "LinkedIn people" },
  { id: "x", label: "X" },
] as const;

export const SearchRequestSchema = z.object({
  location: z.string().trim().min(2, "Enter a location").max(120),
  types: z.array(z.string().trim().min(2).max(80)).min(1, "Add at least one target type").max(20),
  sources: z.array(z.enum(["maps", "web", "social", "directories"])).min(1, "Pick at least one source"),
  depth: z.number().int().min(1).max(5).default(1),
  socialPlatforms: z
    .array(z.enum(["instagram", "facebook", "linkedin_company", "linkedin_in", "x"]))
    .default(["instagram", "facebook", "linkedin_company", "linkedin_in", "x"]),
  directoryIds: z.array(z.string().uuid()).default([]),
  confirmed: z.boolean().optional(),
});

export type SearchRequest = z.infer<typeof SearchRequestSchema>;

export interface SearchEstimate {
  totalCalls: number;
  cachedCalls: number;
  credits: number;
  bySource: { source: string; calls: number; cached: number }[];
  taskCount: number;
  usesAi: boolean;
}

export interface PlannedTask {
  key: string;
  source: "maps" | "web" | "social" | "directories";
  label: string;
  input: {
    location: string;
    types: string[];
    depth: number;
    gl: string;
    countryCode: string;
    params?: Record<string, string>;
  };
}

export interface TaskResult {
  found: number;
  new: number;
  merged: number;
  failed: number;
  credits: number;
  cacheHits: number;
  warnings: string[];
  error?: string;
}
