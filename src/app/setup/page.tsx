"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Database, KeyRound, Play, RotateCcw, Terminal } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import { AppFooter } from "@/components/app-footer";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/data-display";
import { Button } from "@/components/ui/button";
import {
  enableLocalPreviewCookie,
  resetLocalPreviewDB,
} from "@/lib/supabase/local-preview";
import { useWorkspace } from "@/components/workspace-provider";

export default function SetupPage() {
  const router = useRouter();
  const { refreshWorkspace } = useWorkspace();

  const launchPreview = async (mode: "sample" | "fresh") => {
    resetLocalPreviewDB(mode);
    enableLocalPreviewCookie();
    await refreshWorkspace();
    router.push("/");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-background py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <BrandMark className="h-12 w-12" />
          </div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            CashPilot · Every Rupee. In Control.
          </p>
          <h1 className="text-3xl font-bold">Test Locally or Connect Supabase</h1>
          <p className="text-sm text-muted-foreground">
            Explore every workflow locally right now, or connect your Supabase PostgreSQL database for cloud sync.
          </p>
        </div>

        {/* Local Interactive Preview Card */}
        <Card className="border-teal-500/50 bg-teal-50/40 dark:bg-teal-950/20">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Play className="h-5 w-5 text-teal-700" />
              <CardTitle>Option A: Check &amp; Test Locally (No Supabase Required Yet)</CardTitle>
            </div>
            <CardDescription>
              Runs a local sandbox in your browser using the exact same financial calculation,
              opening carry-forward, night closing, reconciliation, and PDF/Excel export logic.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row gap-3">
            <Button size="lg" className="flex-1" onClick={() => void launchPreview("sample")}>
              <Play className="h-4 w-4" />
              Launch with Sample Shop Data
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="flex-1"
              onClick={() => void launchPreview("fresh")}
            >
              <RotateCcw className="h-4 w-4" />
              Test Fresh Day 1 Setup Wizard
            </Button>
          </CardContent>
        </Card>

        <Alert variant="warning">
          <strong>Supabase Cloud Status:</strong> <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> are not configured yet. Connect Supabase before
          production use so all family devices sync in real time.
        </Alert>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-teal-700" />
              <CardTitle>Option B: Step 1 — Run Migrations in Supabase</CardTitle>
            </div>
            <CardDescription>
              Open your Supabase project → SQL Editor and run the 3 migration files in order:
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="rounded-lg bg-muted p-3 font-mono text-xs space-y-1">
              <div>1. supabase/migrations/0001_initial_schema.sql</div>
              <div>2. supabase/migrations/0002_rls_policies.sql</div>
              <div>3. supabase/migrations/0003_financial_functions.sql</div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-teal-700" />
              <CardTitle>Step 2 — Configure Environment Variables</CardTitle>
            </div>
            <CardDescription>
              Copy <code>.env.example</code> to <code>.env.local</code> (or add in Vercel Project Settings):
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto">
{`NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY`}
            </pre>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Terminal className="h-4 w-4" />
              <span>Restart the dev server after saving <code>.env.local</code>.</span>
            </div>
            <div className="pt-2">
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
              >
                Continue to Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
        <AppFooter className="border-t-0 pt-2" />
      </div>
    </div>
  );
}
