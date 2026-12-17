"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Coins,
  FileSpreadsheet,
  HandCoins,
  Landmark,
  Loader2,
  Receipt,
  ShieldAlert,
  Sunrise,
  Sunset,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  formatISTDateDisplay,
  getISTToday,
  getPeriodBounds,
} from "@/lib/finance/date";
import { calculateDailyProfit } from "@/lib/finance/engine";
import { addMoney, formatINR, sumMoney } from "@/lib/finance/money";
import type {
  DailyClosingRecord,
  DailyReport,
  DailyServiceSummary,
  ExpenseRecord,
  LoanRecord,
  LossRecord,
  OpeningResolutionResult,
  ProfitLedgerEntry,
} from "@/lib/finance/types";
import { formatAccountType } from "@/lib/finance/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";
import { ExpenseCategoryChart, ProfitGrowthChart } from "@/components/dashboard-charts";

export default function DashboardPage() {
  return (
    <WorkspaceGate>
      <DashboardContent />
    </WorkspaceGate>
  );
}

function DashboardContent() {
  const { workspace, accounts, memberMap } = useWorkspace();
  const today = getISTToday();
  const { startDate: monthStart, endDate: monthEnd } = getPeriodBounds("monthly", today);

  const [loading, setLoading] = React.useState(true);
  const [openingInfo, setOpeningInfo] = React.useState<OpeningResolutionResult | null>(null);
  const [todaySummary, setTodaySummary] = React.useState<DailyServiceSummary | null>(null);
  const [todayExpenses, setTodayExpenses] = React.useState<ExpenseRecord[]>([]);
  const [todayLosses, setTodayLosses] = React.useState<LossRecord[]>([]);
  const [todayClosings, setTodayClosings] = React.useState<DailyClosingRecord[]>([]);
  const [todayReport, setTodayReport] = React.useState<DailyReport | null>(null);
  const [monthSummaries, setMonthSummaries] = React.useState<DailyServiceSummary[]>([]);
  const [monthExpenses, setMonthExpenses] = React.useState<ExpenseRecord[]>([]);
  const [monthLosses, setMonthLosses] = React.useState<LossRecord[]>([]);
  const [recentReports, setRecentReports] = React.useState<DailyReport[]>([]);
  const [accumulatedProfit, setAccumulatedProfit] = React.useState<number>(0);
  const [activeLoans, setActiveLoans] = React.useState<
    Pick<LoanRecord, "id" | "direction" | "lender_name" | "loan_type" | "outstanding_principal">[]
  >([]);

  const loadDashboard = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();

      const [
        openRpc,
        sumRes,
        expRes,
        lossRes,
        closeRes,
        rptRes,
        monthSumRes,
        monthExpRes,
        monthLossRes,
        recentRptRes,
        ledgerRes,
        loansRes,
      ] = await Promise.all([
        supabase.rpc("get_or_materialize_opening_balances", {
          p_workspace_id: workspace.id,
          p_business_date: today,
        }),
        supabase
          .from("daily_service_summaries")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", today)
          .maybeSingle(),
        supabase
          .from("transactions_for_expenses")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", today)
          .order("created_at", { ascending: false }),
        supabase
          .from("loss_records")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", today)
          .order("created_at", { ascending: false }),
        supabase
          .from("daily_closings")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", today),
        supabase
          .from("daily_reports")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", today)
          .maybeSingle(),
        supabase
          .from("daily_service_summaries")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", monthStart)
          .lte("business_date", monthEnd),
        supabase
          .from("transactions_for_expenses")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", monthStart)
          .lte("business_date", monthEnd),
        supabase
          .from("loss_records")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", monthStart)
          .lte("business_date", monthEnd),
        supabase
          .from("daily_reports")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("business_date", { ascending: false })
          .limit(15),
        supabase
          .from("profit_ledger")
          .select("net_profit_delta")
          .eq("workspace_id", workspace.id),
        supabase
          .from("loans")
          .select("id, direction, lender_name, loan_type, outstanding_principal")
          .eq("workspace_id", workspace.id)
          .eq("status", "active"),
      ]);

      if (openRpc.data) {
        setOpeningInfo(openRpc.data as OpeningResolutionResult);
      }
      setTodaySummary((sumRes.data as DailyServiceSummary) ?? null);
      setTodayExpenses((expRes.data as ExpenseRecord[]) ?? []);
      setTodayLosses((lossRes.data as LossRecord[]) ?? []);
      setTodayClosings((closeRes.data as DailyClosingRecord[]) ?? []);
      setTodayReport((rptRes.data as DailyReport) ?? null);
      setMonthSummaries((monthSumRes.data as DailyServiceSummary[]) ?? []);
      setMonthExpenses((monthExpRes.data as ExpenseRecord[]) ?? []);
      setMonthLosses((monthLossRes.data as LossRecord[]) ?? []);
      setRecentReports((recentRptRes.data as DailyReport[]) ?? []);

      const ledgerEntries = (ledgerRes.data as Pick<ProfitLedgerEntry, "net_profit_delta">[]) ?? [];
      setAccumulatedProfit(sumMoney(ledgerEntries.map((e) => e.net_profit_delta)));
      setActiveLoans(
        !loansRes.error && loansRes.data
          ? (loansRes.data as Pick<
              LoanRecord,
              "id" | "direction" | "lender_name" | "loan_type" | "outstanding_principal"
            >[])
          : []
      );
    } finally {
      setLoading(false);
    }
  }, [workspace, today, monthStart, monthEnd]);

  React.useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Real-time family sync across devices
  React.useEffect(() => {
    if (!workspace) return;
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`dashboard-${workspace.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "daily_reports", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "daily_service_summaries", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions_for_expenses", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "loss_records", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "daily_closings", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "loans", filter: `workspace_id=eq.${workspace.id}` },
        () => void loadDashboard()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [workspace, loadDashboard]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-7 w-7 animate-spin text-teal-700" />
      </div>
    );
  }

  const todayCalc = calculateDailyProfit({
    aepsCommission: todaySummary?.aeps_commission ?? 0,
    upiCommission: todaySummary?.upi_commission ?? 0,
    otherIncome: todaySummary?.other_income ?? 0,
    expenses: todayExpenses.map((e) => e.amount),
    losses: todayLosses.map((l) => l.amount),
  });

  // Live current balance per active account: today's actual closing if entered, else today's auto opening
  const closingByAccount: Record<string, DailyClosingRecord> = {};
  for (const c of todayClosings) {
    closingByAccount[c.account_id] = c;
  }

  const accountBalances = (openingInfo?.openings ?? []).map((openItem) => {
    const closing = closingByAccount[openItem.account_id];
    const currentBalance = closing
      ? Number(closing.actual_closing_balance)
      : Number(openItem.opening_balance);
    return {
      ...openItem,
      currentBalance,
      hasClosing: Boolean(closing),
    };
  });

  const totalCurrentBalance = sumMoney(accountBalances.map((a) => a.currentBalance));

  // Monthly totals
  const monthlyEarnings = sumMoney(
    monthSummaries.map((s) =>
      addMoney(s.aeps_commission, s.upi_commission, s.other_income)
    )
  );
  const monthlyExpenses = sumMoney(monthExpenses.map((e) => e.amount));
  const monthlyLosses = sumMoney(monthLosses.map((l) => l.amount));
  const monthlyProfit = monthlyEarnings - monthlyExpenses - monthlyLosses;

  // Expense category breakdown for chart
  const categoryTotals: Record<string, number> = {};
  for (const exp of monthExpenses) {
    categoryTotals[exp.category_name] = addMoney(
      categoryTotals[exp.category_name] ?? 0,
      exp.amount
    );
  }
  const expenseChartData = Object.entries(categoryTotals)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  // Profit growth chart from finalized recent reports (chronological)
  const profitChartData = [...recentReports]
    .filter((r) => r.status === "finalized")
    .reverse()
    .map((r) => ({
      date: formatISTDateDisplay(r.business_date).slice(0, 6),
      netProfit: Number(r.net_profit),
      accumulatedProfit: Number(r.accumulated_profit_snapshot),
    }));

  const isTodayFinalized = todayReport?.status === "finalized";
  const pendingDates = openingInfo?.pending_closing_dates ?? [];

  return (
    <div className="space-y-6">
      {/* Header & Business Date */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Shop Financial Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Business Date: <span className="font-semibold text-foreground">{formatISTDateDisplay(today)}</span> (IST)
            {openingInfo?.last_finalized_date && (
              <> · Last closed day: <span className="font-medium">{formatISTDateDisplay(openingInfo.last_finalized_date)}</span></>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={isTodayFinalized ? "success" : "warning"}>
            {isTodayFinalized ? "Day Finalized & Locked" : "Day Open"}
          </Badge>
        </div>
      </div>

      {/* Mandatory Safeguard: Prominent Pending Previous-Day Closing Alert */}
      {(pendingDates.length > 0 || openingInfo?.yesterday_not_finalized) && (
        <Alert variant="warning" className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Pending Previous-Day Closing Detected</p>
              <p className="text-xs sm:text-sm mt-0.5">
                {pendingDates.length > 0
                  ? `Unfinalized business date(s): ${pendingDates.map(formatISTDateDisplay).join(", ")}. `
                  : "Yesterday's daily report has not been finalized yet. "}
                Unconfirmed draft balances are never carried forward automatically.
              </p>
            </div>
          </div>
          <Link
            href={pendingDates[0] ? `/closing?date=${pendingDates[0]}` : "/closing"}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 shrink-0"
          >
            Complete Pending Closing
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Alert>
      )}

      {/* Quick Action Buttons (Large & Easy for Parents) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <QuickAction href="/openings" icon={Sunrise} label="View Opening Balances" />
        <QuickAction href="/earnings" icon={Coins} label="Add Daily Earnings" highlight />
        <QuickAction href="/expenses" icon={Receipt} label="Add Expenses" />
        <QuickAction href="/losses" icon={ShieldAlert} label="Add Loss" />
        <QuickAction href="/closing" icon={Sunset} label="Night Closing" />
        <QuickAction href="/reports" icon={FileSpreadsheet} label="Daily Reports" />
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          title="Today's Net Profit"
          value={formatINR(todayCalc.netProfit)}
          subtitle={isTodayFinalized ? "Finalized in profit ledger" : "Live preview (not finalized yet)"}
          tone={todayCalc.netProfit >= 0 ? "profit" : "loss"}
          icon={todayCalc.netProfit >= 0 ? TrendingUp : TrendingDown}
        />
        <KpiCard
          title="Total Accumulated Profit"
          value={formatINR(accumulatedProfit)}
          subtitle="Confirmed ledger total"
          tone={accumulatedProfit >= 0 ? "profit" : "loss"}
          icon={Landmark}
        />
        <KpiCard
          title="Total Current Account Balance"
          value={formatINR(totalCurrentBalance)}
          subtitle={`Across ${accounts.filter((a) => a.is_active).length} active accounts`}
          tone="neutral"
          icon={Landmark}
        />
        <KpiCard
          title="Today's Total Expenses + Losses"
          value={formatINR(addMoney(todayCalc.totalExpenses, todayCalc.totalLosses))}
          subtitle={`Expenses: ${formatINR(todayCalc.totalExpenses)} · Losses: ${formatINR(todayCalc.totalLosses)}`}
          tone="loss"
          icon={Receipt}
        />
      </div>

      {/* Today's Earnings & Breakdown Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <MiniStat title="Today's AEPS Commission" value={formatINR(todayCalc.aepsCommission)} tone="profit" />
        <MiniStat title="Today's UPI Earnings" value={formatINR(todayCalc.upiCommission)} tone="profit" />
        <MiniStat title="Other Income" value={formatINR(todayCalc.otherIncome)} tone="profit" />
        <MiniStat title="Today's Total Expenses" value={formatINR(todayCalc.totalExpenses)} tone="loss" />
        <MiniStat title="Today's Total Losses" value={formatINR(todayCalc.totalLosses)} tone="loss" />
      </div>

      {/* Active Loans Summary Strip */}
      <Card className="border-amber-200/80 dark:border-amber-900/60">
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
              <HandCoins className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Loans &amp; Credit Overview
              </p>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mt-0.5">
                <p className="text-base font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  Taken: {formatINR(
                    sumMoney(
                      activeLoans
                        .filter((l) => (l.direction ?? "taken") === "taken")
                        .map((l) => l.outstanding_principal)
                    )
                  )}
                </p>
                <p className="text-base font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  Given: {formatINR(
                    sumMoney(
                      activeLoans
                        .filter((l) => l.direction === "given")
                        .map((l) => l.outstanding_principal)
                    )
                  )}
                </p>
              </div>
            </div>
          </div>
          <Link
            href="/loans"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold hover:bg-muted shrink-0"
          >
            Manage Loans &amp; Interest
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </CardContent>
      </Card>

      {/* Daily Workflow Status Strip */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Today&apos;s Workflow Status</CardTitle>
          <CardDescription>Track daily steps from morning opening to night closing</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatusPill
            label="Opening Balances"
            done={(openingInfo?.openings?.length ?? 0) > 0}
            detail={
              openingInfo?.openings[0]?.source_type === "carry_forward"
                ? `Auto-carried from ${formatISTDateDisplay(openingInfo.openings[0].source_closing_date)}`
                : "Initial balances loaded"
            }
          />
          <StatusPill
            label="Daily Service Summary"
            done={Boolean(todaySummary)}
            detail={todaySummary ? `Total earnings ${formatINR(todayCalc.totalEarnings)}` : "Pending entry"}
          />
          <StatusPill
            label="Night Closing"
            done={isTodayFinalized}
            detail={
              isTodayFinalized
                ? "Balances locked & saved"
                : todayClosings.length > 0
                  ? "Draft saved (not finalized)"
                  : "Pending tonight"
            }
          />
          <StatusPill
            label="Daily Report"
            done={isTodayFinalized}
            detail={todayReport ? `${todayReport.report_number} (${todayReport.status})` : "Not generated yet"}
          />
        </CardContent>
      </Card>

      {/* Monthly Summary + Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>This Month Summary</CardTitle>
            <CardDescription>
              {formatISTDateDisplay(monthStart)} – {formatISTDateDisplay(monthEnd)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between items-center py-2 border-b border-border">
              <span className="text-sm text-muted-foreground">Monthly Earnings</span>
              <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatINR(monthlyEarnings)}
              </span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-border">
              <span className="text-sm text-muted-foreground">Monthly Expenses</span>
              <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">
                {formatINR(monthlyExpenses)}
              </span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-border">
              <span className="text-sm text-muted-foreground">Monthly Losses</span>
              <span className="font-semibold tabular-nums text-red-600 dark:text-red-400">
                {formatINR(monthlyLosses)}
              </span>
            </div>
            <div className="flex justify-between items-center pt-1">
              <span className="text-sm font-semibold">Monthly Net Profit</span>
              <span
                className={`text-lg font-bold tabular-nums ${
                  monthlyProfit >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatINR(monthlyProfit)}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Profit Growth Trend</CardTitle>
            <CardDescription>Accumulated and daily net profit across finalized days</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfitGrowthChart data={profitChartData} />
          </CardContent>
        </Card>
      </div>

      {/* Expense Category Chart + Account-wise Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Monthly Expense Categories</CardTitle>
            <CardDescription>Where shop expenses went this month</CardDescription>
          </CardHeader>
          <CardContent>
            <ExpenseCategoryChart data={expenseChartData} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Account-wise Balances</CardTitle>
              <CardDescription>Independent balances for Cash, Banks &amp; UPI</CardDescription>
            </div>
            <Link href="/accounts" className="text-xs font-semibold text-teal-700 hover:underline">
              Manage Accounts
            </Link>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Morning Opening</TableHead>
                  <TableHead className="text-right">Current Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accountBalances.map((acc) => (
                  <TableRow key={acc.account_id}>
                    <TableCell>
                      <div className="font-medium">{acc.account_name}</div>
                      <div className="text-xs text-muted-foreground">{formatAccountType(acc.account_type)}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {formatINR(acc.opening_balance)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {formatINR(acc.currentBalance)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Recent Daily Reports */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Daily Reports</CardTitle>
            <CardDescription>Finalized &amp; draft daily summaries with creator tracking</CardDescription>
          </div>
          <Link href="/reports" className="text-xs font-semibold text-teal-700 hover:underline">
            View All Reports
          </Link>
        </CardHeader>
        <CardContent>
          {recentReports.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              No daily reports generated yet. Complete Night Closing tonight to create your first report.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Report ID</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Earnings</TableHead>
                  <TableHead className="text-right">Expenses + Losses</TableHead>
                  <TableHead className="text-right">Net Profit</TableHead>
                  <TableHead>Finalized By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentReports.slice(0, 7).map((rpt) => {
                  const net = Number(rpt.net_profit);
                  return (
                    <TableRow key={rpt.id}>
                      <TableCell className="font-medium whitespace-nowrap">
                        {formatISTDateDisplay(rpt.business_date)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{rpt.report_number}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            rpt.status === "finalized"
                              ? "success"
                              : rpt.status === "reopened"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {rpt.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(rpt.total_earnings)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(addMoney(rpt.total_expenses, rpt.total_losses))}
                      </TableCell>
                      <TableCell
                        className={`text-right tabular-nums font-semibold ${
                          net >= 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {formatINR(net)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {rpt.finalized_by ? memberMap[rpt.finalized_by] ?? "Family Member" : "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function QuickAction({
  href,
  icon: Icon,
  label,
  highlight = false,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  highlight?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col items-center justify-center text-center gap-2 rounded-xl border p-3.5 transition-all hover:-translate-y-0.5 ${
        highlight
          ? "border-teal-600 bg-teal-700 text-white hover:bg-teal-800 shadow-sm"
          : "border-border bg-card hover:bg-muted/60 text-foreground"
      }`}
    >
      <Icon className="h-5 w-5" />
      <span className="text-xs sm:text-sm font-semibold leading-tight">{label}</span>
    </Link>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  tone,
  icon: Icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  tone: "profit" | "loss" | "neutral";
  icon: React.ComponentType<{ className?: string }>;
}) {
  const valueColor =
    tone === "profit"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "loss"
        ? "text-red-600 dark:text-red-400"
        : "text-foreground";
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {title}
          </p>
          <Icon className="h-4 w-4 text-muted-foreground" />
        </div>
        <p className={`text-2xl font-bold tabular-nums mt-2 ${valueColor}`}>{value}</p>
        <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

function MiniStat({
  title,
  value,
  tone,
}: {
  title: string;
  value: string;
  tone: "profit" | "loss";
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground font-medium">{title}</p>
        <p
          className={`text-lg font-bold tabular-nums mt-1 ${
            tone === "profit"
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400"
          }`}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

function StatusPill({
  label,
  done,
  detail,
}: {
  label: string;
  done: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-start gap-2.5">
      {done ? (
        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
      )}
      <div className="min-w-0">
        <p className="text-sm font-semibold">{label}</p>
        <p className="text-xs text-muted-foreground truncate">{detail}</p>
      </div>
    </div>
  );
}
