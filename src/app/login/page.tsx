"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Lock } from "lucide-react";
import { BrandMark } from "@/components/brand-logo";
import { AppFooter } from "@/components/app-footer";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useWorkspace } from "@/components/workspace-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Alert } from "@/components/ui/data-display";

export default function LoginPage() {
  const router = useRouter();
  const { refreshWorkspace } = useWorkspace();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setStatusMessage("Verifying credentials...");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) throw authErr;
      setStatusMessage("Loading your shop workspace...");
      await refreshWorkspace();
      setStatusMessage("Opening dashboard...");
      router.push("/");
      router.refresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "Could not sign in.";
      setError(msg);
      setStatusMessage(null);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-background p-4">
      <div className="flex-1 flex items-center justify-center">
      <Card className="w-full max-w-md shadow-md">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto flex justify-center">
            <BrandMark className="h-12 w-12" />
          </div>
          <CardTitle className="text-2xl font-extrabold tracking-tight">
            Cash<span className="text-emerald-600 dark:text-emerald-400">Pilot</span>
          </CardTitle>
          <p className="text-xs font-semibold tracking-wide text-teal-700 dark:text-teal-400 uppercase">
            Every Rupee. In Control.
          </p>
          <CardDescription>
            Sign in to view daily earnings, balances, expenses, and reports
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
            {error && <Alert variant="destructive">{error}</Alert>}
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                required
                autoComplete="email"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
                autoComplete="current-password"
              />
            </div>
            {loading && statusMessage && (
              <div className="flex items-center gap-2.5 rounded-lg border border-teal-200 bg-teal-50/70 dark:border-teal-900 dark:bg-teal-950/30 px-3 py-2.5 text-xs font-medium text-teal-800 dark:text-teal-300">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {statusMessage ?? "Signing in..."}
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  Sign In
                </>
              )}
            </Button>
          </form>

          <p className="text-center text-sm text-muted-foreground mt-5">
            New family member or setting up the shop?{" "}
            <Link href="/signup" className="font-semibold text-teal-700 hover:underline">
              Create account
            </Link>
          </p>
        </CardContent>
      </Card>
      </div>
      <AppFooter className="border-t-0" />
    </div>
  );
}

