"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Coins,
  FileSpreadsheet,
  HandCoins,
  Home,
  Landmark,
  LogOut,
  Menu,
  Moon,
  Receipt,
  Settings,
  ShieldAlert,
  Sun,
  Sunrise,
  Sunset,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme } from "./theme-provider";
import { useWorkspace } from "./workspace-provider";
import { BrandLogo } from "./brand-logo";
import { AppFooter } from "./app-footer";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { formatISTDateDisplay, getISTToday } from "@/lib/finance/date";
import { getSupabaseConfig } from "@/lib/supabase/env";
import {
  disableLocalPreviewCookie,
  resetLocalPreviewDB,
  switchLocalPreviewRole,
} from "@/lib/supabase/local-preview";
import { useRouter } from "next/navigation";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: Home },
  { href: "/openings", label: "Morning Balances", icon: Sunrise },
  { href: "/earnings", label: "Daily Earnings", icon: Coins },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/losses", label: "Losses", icon: ShieldAlert },
  { href: "/closing", label: "Night Closing", icon: Sunset },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/loans", label: "Loans", icon: HandCoins },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/settings", label: "Team & Audit", icon: Settings },
];

const MOBILE_BOTTOM_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/earnings", label: "Earnings", icon: Coins },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/closing", label: "Closing", icon: Sunset },
  { href: "/reports", label: "Reports", icon: FileSpreadsheet },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const { user, workspace, role, signOut, refreshWorkspace } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const isLocalPreview = !getSupabaseConfig().isConfigured;

  const todayDisplay = formatISTDateDisplay(getISTToday());

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card">
        <div className="p-5 border-b border-border">
          <Link
            href="/"
            className="block rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            title="Go to Dashboard"
          >
            <BrandLogo subtitle={workspace?.name ?? "Every Rupee. In Control."} />
          </Link>
          <p className="text-xs text-muted-foreground mt-3">
            IST Date: <span className="font-medium text-foreground">{todayDisplay}</span>
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950 shadow-xs"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">
                {user?.full_name || user?.email}
              </p>
              <Badge variant={role === "admin" ? "default" : "secondary"} className="mt-1">
                {role === "admin" ? "Admin" : "Family Member"}
              </Badge>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              title="Toggle light/dark mode"
              className="rounded-lg p-2 border border-border hover:bg-muted cursor-pointer"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="no-print lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-border bg-card/95 backdrop-blur px-4 py-3">
        <Link
          href="/"
          onClick={() => setMobileMenuOpen(false)}
          className="min-w-0 rounded-lg transition-opacity hover:opacity-85"
          title="Go to Dashboard"
        >
          <BrandLogo compact subtitle={`${workspace?.name ?? "CashPilot"} · ${todayDisplay}`} />
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="rounded-lg p-2 border border-border hover:bg-muted cursor-pointer"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Open menu"
            className="rounded-lg p-2 border border-border hover:bg-muted cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Slide-down Menu */}
      {mobileMenuOpen && (
        <div className="no-print lg:hidden fixed inset-x-0 top-[61px] bottom-16 z-40 overflow-y-auto bg-card border-b border-border p-4 space-y-2 shadow-lg">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-4 py-3 text-base font-medium",
                  active
                    ? "bg-teal-700 text-white"
                    : "bg-muted/60 text-foreground hover:bg-muted"
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <div className="pt-3 border-t border-border flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">{user?.full_name}</p>
              <Badge variant={role === "admin" ? "default" : "secondary"}>
                {role === "admin" ? "Admin" : "Family Member"}
              </Badge>
            </div>
            <Button variant="outline" size="sm" onClick={() => void signOut()}>
              <LogOut className="h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-20 lg:pb-6 flex flex-col min-h-screen">
        {isLocalPreview && (
          <div className="no-print border-b border-amber-300 bg-amber-50 dark:bg-amber-950/50 dark:border-amber-800 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-amber-950 dark:text-amber-200">
              Local Preview Mode (Browser Sandbox) — Connect Supabase in <code>.env.local</code> before live use.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  switchLocalPreviewRole(role === "admin" ? "member" : "admin");
                  await refreshWorkspace();
                }}
                className="rounded-md border border-amber-400 bg-white/80 dark:bg-slate-900 px-2.5 py-1 font-semibold hover:bg-white cursor-pointer"
              >
                Switch to {role === "admin" ? "Dad (Member)" : "Admin"} View
              </button>
              <button
                type="button"
                onClick={async () => {
                  resetLocalPreviewDB("sample");
                  await refreshWorkspace();
                  router.refresh();
                }}
                className="rounded-md border border-amber-400 bg-white/80 dark:bg-slate-900 px-2.5 py-1 font-semibold hover:bg-white cursor-pointer"
              >
                Reset Sample Data
              </button>
              <button
                type="button"
                onClick={() => {
                  disableLocalPreviewCookie();
                  router.push("/setup");
                  router.refresh();
                }}
                className="rounded-md bg-amber-700 text-white px-2.5 py-1 font-semibold hover:bg-amber-800 cursor-pointer"
              >
                Supabase Setup
              </button>
            </div>
          </div>
        )}
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
          {children}
        </div>
        <AppFooter />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur grid grid-cols-5">
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center py-2 text-[11px] font-medium gap-1",
                active
                  ? "text-teal-700 dark:text-teal-400 font-semibold"
                  : "text-muted-foreground"
              )}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

