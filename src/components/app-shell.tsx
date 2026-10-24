"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import {
  CalendarClock,
  ClipboardPaste,
  LayoutDashboard,
  List,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Search,
  Settings,
  SquareKanban,
  Sun,
  Upload,
  Users,
} from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/overlays";
import { Tooltip } from "@/components/ui/primitives";
import { LeadDrawerProvider } from "@/components/leads/lead-drawer";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/search", label: "Search", icon: Search },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/lists", label: "Lists", icon: List },
  { href: "/outreach", label: "Outreach", icon: Send },
  { href: "/pipeline", label: "Pipeline", icon: SquareKanban },
  { href: "/follow-ups", label: "Follow ups", icon: CalendarClock },
  { href: "/paste", label: "Paste and extract", icon: ClipboardPaste },
  { href: "/import", label: "Import CSV", icon: Upload },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/settings", label: "Settings", icon: Settings },
];

function NavLinks({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5 px-2">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const link = (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
              active && "bg-sidebar-accent font-medium text-foreground",
              collapsed && "justify-center px-0",
            )}
          >
            <item.icon className={cn("size-4 shrink-0", active && "text-primary")} />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
        return collapsed ? (
          <Tooltip key={item.href} content={item.label} side="right">
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function ThemeToggle({ collapsed }: { collapsed?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = !mounted || resolvedTheme === "dark";
  return (
    <Button
      variant="ghost"
      size={collapsed ? "icon-sm" : "sm"}
      className={cn("text-sidebar-foreground", !collapsed && "w-full justify-start")}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun /> : <Moon />}
      {!collapsed && (dark ? "Light mode" : "Dark mode")}
    </Button>
  );
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className={cn("flex h-12 items-center gap-2 px-4", collapsed && "justify-center px-0")}>
      <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">AJ</div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13px] font-semibold">AJ software</div>
          <div className="truncate text-[11px] text-muted-foreground">LeadFinder</div>
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("lf:sidebar") === "collapsed");
    } catch {}
  }, []);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("lf:sidebar", c ? "open" : "collapsed");
      } catch {}
      return !c;
    });
  };

  const current = NAV.find((n) => pathname.startsWith(n.href));

  return (
    <LeadDrawerProvider>
      <div className="flex h-dvh overflow-hidden">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            "hidden shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 md:flex",
            collapsed ? "w-14" : "w-52",
          )}
        >
          <Brand collapsed={collapsed} />
          <div className="flex-1 overflow-y-auto py-2">
            <NavLinks collapsed={collapsed} />
          </div>
          <div className={cn("flex flex-col gap-1 border-t p-2", collapsed && "items-center")}>
            <ThemeToggle collapsed={collapsed} />
            <form action={signOut}>
              <Button variant="ghost" size={collapsed ? "icon-sm" : "sm"} className={cn("text-sidebar-foreground", !collapsed && "w-full justify-start")} type="submit">
                <LogOut />
                {!collapsed && "Sign out"}
              </Button>
            </form>
            <Button variant="ghost" size={collapsed ? "icon-sm" : "sm"} className={cn("text-sidebar-foreground", !collapsed && "w-full justify-start")} onClick={toggle}>
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              {!collapsed && "Collapse"}
            </Button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile top bar */}
          <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-sidebar px-3 md:hidden">
            <Button variant="ghost" size="icon-sm" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <Menu />
            </Button>
            <span className="text-sm font-semibold">{current?.label ?? "LeadFinder"}</span>
          </header>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetContent side="left" className="bg-sidebar p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <Brand />
              <div className="flex-1 overflow-y-auto py-2">
                <NavLinks onNavigate={() => setMobileOpen(false)} />
              </div>
              <div className="flex flex-col gap-1 border-t p-2">
                <ThemeToggle />
                <form action={signOut}>
                  <Button variant="ghost" size="sm" className="w-full justify-start text-sidebar-foreground" type="submit">
                    <LogOut /> Sign out
                  </Button>
                </form>
              </div>
            </SheetContent>
          </Sheet>

          <main className="min-h-0 flex-1 overflow-auto">{children}</main>
        </div>
      </div>
    </LeadDrawerProvider>
  );
}

export function PageHeader({ title, description, actions, className }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 md:px-5", className)}>
      <div className="min-w-0">
        <h1 className="text-[15px] font-semibold leading-tight">{title}</h1>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
