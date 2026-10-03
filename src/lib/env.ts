import "server-only";

/**
 * Server-only environment access. Nothing here uses the NEXT_PUBLIC_ prefix,
 * so none of these values are ever bundled into client JavaScript.
 */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export const env = {
  supabaseUrl: () => required("SUPABASE_URL"),
  supabaseAnonKey: () => required("SUPABASE_ANON_KEY"),
  supabaseServiceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  serperKey: () => required("SERPER_API_KEY"),
  anthropicKey: () => required("ANTHROPIC_API_KEY"),
  anthropicModel: () => process.env.ANTHROPIC_MODEL || "claude-haiku-4-5",
  cronSecret: () => process.env.CRON_SECRET || "",
};

/** Which integrations are configured, for the Settings page (never the values). */
export function envStatus() {
  return {
    supabase: !!process.env.SUPABASE_URL && !!process.env.SUPABASE_ANON_KEY,
    serviceRole: !!process.env.SUPABASE_SERVICE_ROLE_KEY,
    serper: !!process.env.SERPER_API_KEY,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    cron: !!process.env.CRON_SECRET,
    model: process.env.ANTHROPIC_MODEL || "claude-haiku-4-5",
  };
}
