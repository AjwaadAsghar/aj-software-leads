import "server-only";
import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import { env } from "@/lib/env";

/**
 * Serper.dev client with a permanent Supabase cache. The same endpoint + body
 * never costs credits twice. Credits are counted only for uncached calls.
 */

export type SerperEndpoint = "search" | "maps" | "places";

export interface SerperRequest {
  endpoint: SerperEndpoint;
  body: Record<string, string | number | boolean | undefined>;
}

export interface SerperOrganic {
  title: string;
  link: string;
  snippet?: string;
  position?: number;
}

export interface SerperPlace {
  title: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  ratingCount?: number;
  type?: string;
  category?: string;
  website?: string;
  phoneNumber?: string;
  cid?: string;
  placeId?: string;
  description?: string;
}

export interface SerperSearchResponse {
  organic?: SerperOrganic[];
  places?: SerperPlace[];
  credits?: number;
}

export interface SerperMapsResponse {
  places?: SerperPlace[];
  credits?: number;
}

export class SerperError extends Error {
  constructor(
    message: string,
    public status: number,
    public kind: "rate_limit" | "auth" | "credits" | "http" | "network",
  ) {
    super(message);
  }
}

function stableStringify(obj: Record<string, unknown>): string {
  return JSON.stringify(
    Object.keys(obj)
      .filter((k) => obj[k] !== undefined && obj[k] !== "")
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        const v = obj[k];
        acc[k] = typeof v === "string" ? v.trim().toLowerCase() : v;
        return acc;
      }, {}),
  );
}

export function queryHash(req: SerperRequest) {
  return createHash("sha256").update(`${req.endpoint}|${stableStringify(req.body)}`).digest("hex");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SerperClient {
  creditsUsed = 0;
  calls = 0;
  cacheHits = 0;

  constructor(private supabase: SupabaseClient<Database>) {}

  async request<T>(req: SerperRequest): Promise<T> {
    const hash = queryHash(req);
    const cached = await this.supabase.from("serper_cache").select("response").eq("query_hash", hash).maybeSingle();
    if (cached.data?.response) {
      this.cacheHits++;
      return cached.data.response as T;
    }

    const json = await this.fetchWithRetry<T & { credits?: number }>(req);
    this.calls++;
    this.creditsUsed += typeof json.credits === "number" ? json.credits : 1;

    const { error } = await this.supabase.from("serper_cache").upsert(
      {
        endpoint: req.endpoint,
        query_hash: hash,
        query: req.body as Json,
        response: json as unknown as Json,
      },
      { onConflict: "query_hash" },
    );
    if (error) console.warn("[serper] cache write failed:", error.message);
    return json;
  }

  private async fetchWithRetry<T>(req: SerperRequest, attempt = 1): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`https://google.serper.dev/${req.endpoint}`, {
        method: "POST",
        headers: { "X-API-KEY": env.serperKey(), "Content-Type": "application/json" },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(20000),
        cache: "no-store",
      });
    } catch (e) {
      if (attempt < 2) {
        await sleep(800);
        return this.fetchWithRetry<T>(req, attempt + 1);
      }
      throw new SerperError(`Serper unreachable: ${(e as Error).message}`, 0, "network");
    }

    if (res.status === 429) {
      if (attempt < 3) {
        const retryAfter = Number(res.headers.get("retry-after")) || attempt * 2;
        await sleep(Math.min(retryAfter, 5) * 1000);
        return this.fetchWithRetry<T>(req, attempt + 1);
      }
      throw new SerperError("Serper rate limit reached. Wait a minute and try again.", 429, "rate_limit");
    }
    if (res.status === 401 || res.status === 403) {
      const text = await res.text().catch(() => "");
      const outOfCredits = /credit|balance|quota/i.test(text);
      throw new SerperError(
        outOfCredits ? "Serper account is out of credits." : "Serper rejected the API key. Check SERPER_API_KEY.",
        res.status,
        outOfCredits ? "credits" : "auth",
      );
    }
    if (res.status === 400 && /credit/i.test(await res.clone().text().catch(() => ""))) {
      throw new SerperError("Serper account is out of credits.", 400, "credits");
    }
    if (!res.ok) {
      if (res.status >= 500 && attempt < 2) {
        await sleep(1000);
        return this.fetchWithRetry<T>(req, attempt + 1);
      }
      const text = await res.text().catch(() => "");
      throw new SerperError(`Serper error ${res.status}: ${text.slice(0, 200)}`, res.status, "http");
    }
    return (await res.json()) as T;
  }
}

/** How many of these planned requests are already cached (free). */
export async function countCached(supabase: SupabaseClient<Database>, reqs: SerperRequest[]) {
  if (reqs.length === 0) return 0;
  const hashes = [...new Set(reqs.map(queryHash))];
  let cached = 0;
  for (let i = 0; i < hashes.length; i += 200) {
    const { count } = await supabase
      .from("serper_cache")
      .select("id", { count: "exact", head: true })
      .in("query_hash", hashes.slice(i, i + 200));
    cached += count ?? 0;
  }
  return cached;
}

export async function getSerperBalance(): Promise<{ balance: number | null; error?: string }> {
  try {
    const res = await fetch("https://google.serper.dev/account", {
      headers: { "X-API-KEY": env.serperKey() },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) return { balance: null, error: `Serper returned ${res.status}` };
    const json = (await res.json()) as { balance?: number };
    return { balance: typeof json.balance === "number" ? json.balance : null };
  } catch (e) {
    return { balance: null, error: (e as Error).message };
  }
}
