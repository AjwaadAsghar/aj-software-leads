import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-base font-bold text-primary-foreground">AJ</div>
          <div>
            <h1 className="text-base font-semibold leading-tight">AJ software LeadFinder</h1>
            <p className="text-xs text-muted-foreground">Sign in to your workspace</p>
          </div>
        </div>
        <LoginForm next={next ?? "/leads"} />
        <p className="mt-6 text-center text-[11px] text-muted-foreground">
          No public signup. The admin user is created in the Supabase dashboard.
        </p>
      </div>
    </main>
  );
}
