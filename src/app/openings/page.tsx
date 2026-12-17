"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Calendar, Loader2, Lock, Sunrise } from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatISTDateDisplay, getISTToday } from "@/lib/finance/date";
import { formatINR, sumMoney } from "@/lib/finance/money";
import type { OpeningResolutionResult } from "@/lib/finance/types";
import { formatAccountType } from "@/lib/finance/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

export default function MorningBalancesPage() {
  return (
    <WorkspaceGate>
      <MorningBalancesContent />
    </WorkspaceGate>
  );
}

function MorningBalancesContent() {
  const { workspace } = useWorkspace();
  const [selectedDate, setSelectedDate] = React.useState(getISTToday());
  const [loading, setLoading] = React.useState(true);
  const [result, setResult] = React.useState<OpeningResolutionResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!workspace) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    supabase
      .rpc("get_or_materialize_opening_balances", {
        p_workspace_id: workspace.id,
        p_business_date: selectedDate,
      })
      .then(
        ({
          data,
          error: rpcErr,
        }: {
          data: unknown;
          error: { message: string } | null;
        }) => {
          if (!active) return;
          if (rpcErr) {
            setError(rpcErr.message);
          } else {
            setError(null);
            setResult(data as OpeningResolutionResult);
          }
          setLoading(false);
        }
      );
    return () => {
      active = false;
    };
  }, [workspace, selectedDate]);

  const totalOpening = sumMoney(
    (result?.openings ?? []).map((item) => item.opening_balance)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sunrise className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Morning Opening Balances</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Automatically carried forward from the last finalized business day&apos;s closing balance. No manual re-entry needed.
          </p>
        </div>

        <div className="w-full sm:w-52 space-y-1">
          <Label htmlFor="openingDate" className="text-xs flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            Business Date (IST)
          </Label>
          <Input
            id="openingDate"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
        </div>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}

      {result && (result.pending_closing_dates.length > 0 || result.yesterday_not_finalized) && (
        <Alert variant="warning" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Pending Previous-Day Closing</p>
              <p className="text-xs sm:text-sm mt-0.5">
                {result.pending_closing_dates.length > 0
                  ? `Unfinalized dates: ${result.pending_closing_dates.map(formatISTDateDisplay).join(", ")}. `
                  : "Yesterday has not been finalized yet. "}
                Only confirmed &amp; finalized closing balances are carried forward.
              </p>
            </div>
          </div>
          <Link
            href={
              result.pending_closing_dates[0]
                ? `/closing?date=${result.pending_closing_dates[0]}`
                : "/closing"
            }
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 shrink-0"
          >
            Finalize Pending Day
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Alert>
      )}

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>
                Opening Balances for {formatISTDateDisplay(selectedDate)}
              </CardTitle>
              <Badge variant="secondary" className="gap-1">
                <Lock className="h-3 w-3" />
                Read-Only
              </Badge>
            </div>
            <CardDescription>
              {result?.last_finalized_date
                ? `Last finalized business day: ${formatISTDateDisplay(result.last_finalized_date)}`
                : "Using Day 1 starting balances"}
            </CardDescription>
          </div>
          <div className="rounded-xl bg-muted px-4 py-2 text-right">
            <p className="text-xs text-muted-foreground">Total Morning Balance</p>
            <p className="text-lg font-bold tabular-nums">{formatINR(totalOpening)}</p>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Source Date</TableHead>
                  <TableHead className="text-right">Opening Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(result?.openings ?? []).map((item) => (
                  <TableRow key={item.account_id}>
                    <TableCell className="font-semibold">{item.account_name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatAccountType(item.account_type)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          item.source_type === "carry_forward"
                            ? "success"
                            : item.source_type === "recalculated"
                              ? "warning"
                              : "secondary"
                        }
                      >
                        {item.source_type === "carry_forward"
                          ? "Auto Carry-Forward"
                          : item.source_type === "recalculated"
                            ? "Recalculated Correction"
                            : "Initial Balance"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatISTDateDisplay(item.source_closing_date)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-bold text-base">
                      {formatINR(item.opening_balance)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

