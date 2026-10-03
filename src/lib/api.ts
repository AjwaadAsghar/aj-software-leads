import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { createClient, type SupabaseServer } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/utils";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Defense in depth: middleware already blocks signed-out requests. */
export async function requireUser(): Promise<{ supabase: SupabaseServer; userId: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new HttpError(401, "Not signed in");
  return { supabase, userId: user.id };
}

export async function parseJson<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Request body must be JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, "Invalid request", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  return parsed.data;
}

/** Wrap a route handler so every failure becomes a JSON error with a sensible status. */
export function route<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: e.message, details: e.details }, { status: e.status });
      }
      console.error("[api]", e);
      return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
    }
  };
}

/** Throw on Supabase errors with a readable message. */
export function check<T>(result: { data: T; error: { message: string } | null }, what = "Database error"): T {
  if (result.error) throw new HttpError(500, `${what}: ${result.error.message}`);
  return result.data;
}
