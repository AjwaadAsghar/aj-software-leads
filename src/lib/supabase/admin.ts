import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { env } from "@/lib/env";

/**
 * Service role client. Bypasses RLS. Only used by the cron route, which has
 * no user session. The `server-only` import makes the build fail if this file
 * is ever imported from client code, so the key cannot reach the browser.
 */
export function createAdminClient() {
  return createClient<Database>(env.supabaseUrl(), env.supabaseServiceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
