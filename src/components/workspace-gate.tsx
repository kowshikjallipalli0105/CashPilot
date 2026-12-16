"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Store, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { AppFooter } from "./app-footer";
import { useWorkspace } from "./workspace-provider";
import { AppShell } from "./app-shell";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getISTToday } from "@/lib/finance/date";
import { formatINR } from "@/lib/finance/money";
import { Button } from "./ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Input, Label } from "./ui/input";
import { Alert } from "./ui/data-display";

const DEFAULT_INITIAL_ACCOUNTS = [
  { name: "Cash in Hand", account_type: "cash", initial_balance: "0" },
  { name: "Bank Account 1", account_type: "bank", initial_balance: "0" },
  { name: "Bank Account 2", account_type: "bank", initial_balance: "0" },
  { name: "UPI Account", account_type: "upi", initial_balance: "0" },
  { name: "Other Accounts", account_type: "other", initial_balance: "0" },
];

export function WorkspaceGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { loading, workspaceError, user, workspace, refreshWorkspace, signOut } = useWorkspace();
  const [shopName, setShopName] = React.useState("");
  const [firstDate, setFirstDate] = React.useState(getISTToday());
  const [balances, setBalances] = React.useState(DEFAULT_INITIAL_ACCOUNTS);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin text-teal-700" />
          <p className="text-sm font-medium">Loading your shop workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardHeader>
            <CardTitle>Session Check</CardTitle>
            <CardDescription>
              Your browser session needs to be refreshed or signed in again.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button className="w-full" onClick={() => void refreshWorkspace()}>
              Refresh Session
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={async () => {
                await signOut();
                router.push("/login");
              }}
            >
              Sign Out &amp; Go to Sign In
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!workspace) {
    const handleCreateWorkspace = async (e: React.FormEvent) => {
      e.preventDefault();
      setError(null);
      if (shopName.trim().length < 2) {
        setError("Please enter your shop or business name.");
        return;
      }

      setSubmitting(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const payload = balances.map((b) => ({
          name: b.name,
          account_type: b.account_type,
          initial_balance: Number(b.initial_balance || 0),
        }));

        const { error: rpcErr } = await supabase.rpc("create_family_workspace", {
          p_workspace_name: shopName.trim(),
          p_first_business_date: firstDate,
          p_initial_balances: payload,
        });

        if (rpcErr) throw rpcErr;
        await refreshWorkspace();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === "object" && err !== null && "message" in err
              ? String((err as { message: unknown }).message)
              : "Failed to initialize shop workspace.";
        setError(msg);
      } finally {
        setSubmitting(false);
      }
    };

    const totalOpening = balances.reduce(
      (sum, item) => sum + Number(item.initial_balance || 0),
      0
    );

    return (
      <div className="min-h-screen bg-background py-8 px-4">
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                Welcome, {user.full_name}
              </p>
              <h1 className="text-2xl font-bold mt-1">Set Up Your Family Shop Workspace</h1>
              <p className="text-sm text-muted-foreground mt-1">
                Signed in as <span className="font-medium text-foreground">{user.email}</span>
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void refreshWorkspace()}>
                <RefreshCw className="h-4 w-4" />
                Check Invite
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void signOut()}>
                Sign Out
              </Button>
            </div>
          </div>

          <Alert>
            <p className="font-medium">Joining an existing family shop?</p>
            <p className="text-muted-foreground mt-1">
              Ask the shop Admin to invite <span className="font-semibold text-foreground">{user.email}</span> from
              <strong> Team &amp; Audit</strong>, then tap <strong>Check Invite</strong> above.
              If you are setting up the shop for the first time, enter your Day 1 opening balances below.
            </p>
          </Alert>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Store className="h-5 w-5 text-teal-700" />
                <CardTitle>First-Day Shop Setup &amp; Initial Balances</CardTitle>
              </div>
              <CardDescription>
                Enter today&apos;s starting balance for each account once. From tomorrow onwards,
                morning opening balances will carry forward automatically after night closing.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateWorkspace} className="space-y-5">
                {error && <Alert variant="destructive">{error}</Alert>}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="shopName">Shop / Business Name</Label>
                    <Input
                      id="shopName"
                      placeholder="e.g., Digital Seva & AEPS Kendra"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="firstDate">First Business Date (IST)</Label>
                    <Input
                      id="firstDate"
                      type="date"
                      value={firstDate}
                      onChange={(e) => setFirstDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <Label>Day 1 Starting Account Balances (INR)</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {balances.map((acc, idx) => (
                      <div
                        key={acc.name}
                        className="rounded-xl border border-border p-3 bg-muted/30 space-y-1.5"
                      >
                        <Label htmlFor={`bal-${idx}`} className="text-xs font-semibold">
                          {acc.name}
                        </Label>
                        <Input
                          id={`bal-${idx}`}
                          type="number"
                          step="0.01"
                          min="0"
                          value={acc.initial_balance}
                          onChange={(e) => {
                            const next = [...balances];
                            next[idx] = { ...next[idx], initial_balance: e.target.value };
                            setBalances(next);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {(error || workspaceError) && (
                  <Alert variant="destructive">{error || workspaceError}</Alert>
                )}

                <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 p-4 flex items-center justify-between">
                  <span className="text-sm font-medium">Total Day 1 Starting Balance</span>
                  <span className="text-lg font-bold tabular-nums text-teal-800 dark:text-teal-300">
                    {formatINR(totalOpening)}
                  </span>
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creating Shop Workspace...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Save Initial Balances &amp; Open Dashboard
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
          <AppFooter className="border-t-0 pt-2" />
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}

