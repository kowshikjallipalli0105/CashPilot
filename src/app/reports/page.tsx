"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import {
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Share2,
  Unlock,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  formatISTDateDisplay,
  formatISTDateTime,
  getISTToday,
  getPeriodBounds,
} from "@/lib/finance/date";
import { formatINR, sumMoney } from "@/lib/finance/money";
import { exportDailyReportToExcel, exportDailyReportToPDF } from "@/lib/export/reports";
import type { DailyReport, ProfitLedgerEntry } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

type FilterMode = "daily" | "weekly" | "monthly" | "yearly" | "custom";

export default function ReportsPage() {
  return (
    <WorkspaceGate>
      <React.Suspense
        fallback={
          <div className="flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-teal-700" />
          </div>
        }
      >
        <ReportsContent />
      </React.Suspense>
    </WorkspaceGate>
  );
}

function ReportsContent() {
  const searchParams = useSearchParams();
  const requestedDate = searchParams.get("date");
  const { workspace, isAdmin, memberMap } = useWorkspace();
  const today = getISTToday();

  const [filterMode, setFilterMode] = React.useState<FilterMode>("monthly");
  const [startDate, setStartDate] = React.useState(
    getPeriodBounds("monthly", today).startDate
  );
  const [endDate, setEndDate] = React.useState(
    getPeriodBounds("monthly", today).endDate
  );
  const [reports, setReports] = React.useState<DailyReport[]>([]);
  const [ledger, setLedger] = React.useState<ProfitLedgerEntry[]>([]);
  const [selectedReport, setSelectedReport] = React.useState<DailyReport | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [shareMsg, setShareMsg] = React.useState<string | null>(null);

  // Admin reopen
  const [reopenOpen, setReopenOpen] = React.useState(false);
  const [reopenReason, setReopenReason] = React.useState("");
  const [reopening, setReopening] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleModeChange = (mode: FilterMode) => {
    setFilterMode(mode);
    if (mode !== "custom") {
      const bounds = getPeriodBounds(mode, today);
      setStartDate(bounds.startDate);
      setEndDate(bounds.endDate);
    }
  };

  const loadReports = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [rptRes, ledRes] = await Promise.all([
        supabase
          .from("daily_reports")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", startDate)
          .lte("business_date", endDate)
          .order("business_date", { ascending: false }),
        supabase
          .from("profit_ledger")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("created_at", { ascending: false })
          .limit(60),
      ]);

      const rptList = (rptRes.data as DailyReport[]) ?? [];
      setReports(rptList);
      setLedger((ledRes.data as ProfitLedgerEntry[]) ?? []);

      if (requestedDate) {
        const match = rptList.find((r) => r.business_date === requestedDate);
        if (match) setSelectedReport(match);
      } else if (rptList.length > 0 && !selectedReport) {
        setSelectedReport(rptList[0]);
      }
    } finally {
      setLoading(false);
    }
  }, [workspace, startDate, endDate, requestedDate, selectedReport]);

  React.useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const finalizedReports = reports.filter((r) => r.status === "finalized");
  const totalAepsComm = sumMoney(finalizedReports.map((r) => r.aeps_commission));
  const totalUpiComm = sumMoney(finalizedReports.map((r) => r.upi_commission));
  const totalOther = sumMoney(finalizedReports.map((r) => r.other_income));
  const totalEarnings = sumMoney(finalizedReports.map((r) => r.total_earnings));
  const totalExpenses = sumMoney(finalizedReports.map((r) => r.total_expenses));
  const totalLosses = sumMoney(finalizedReports.map((r) => r.total_losses));
  const totalNetProfit = sumMoney(finalizedReports.map((r) => r.net_profit));
  const accumulatedProfit = sumMoney(ledger.map((l) => l.net_profit_delta));

  const trendData = [...finalizedReports].reverse().map((r) => ({
    date: formatISTDateDisplay(r.business_date).slice(0, 6),
    earnings: Number(r.total_earnings),
    expenses: Number(r.total_expenses),
    losses: Number(r.total_losses),
    netProfit: Number(r.net_profit),
    closingTotal: sumMoney(
      r.closing_balances_json.map((c) => c.actual_closing_balance)
    ),
  }));

  const handleShare = async (rpt: DailyReport) => {
    const text = [
      `${workspace?.name ?? "Family Shop"} — Daily Financial Report (${rpt.report_number})`,
      `Date: ${formatISTDateDisplay(rpt.business_date)}`,
      `AEPS Commission: ${formatINR(rpt.aeps_commission)}`,
      `UPI Commission: ${formatINR(rpt.upi_commission)}`,
      `Other Income: ${formatINR(rpt.other_income)}`,
      `Total Earnings: ${formatINR(rpt.total_earnings)}`,
      `Total Expenses: ${formatINR(rpt.total_expenses)}`,
      `Total Losses: ${formatINR(rpt.total_losses)}`,
      `Net Profit: ${formatINR(rpt.net_profit)}`,
      `Accumulated Profit: ${formatINR(rpt.accumulated_profit_snapshot)}`,
    ].join("\n");

    if (navigator.share) {
      try {
        await navigator.share({ title: `Report ${rpt.report_number}`, text });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(text);
    setShareMsg("Daily report summary copied! You can paste and share it on WhatsApp with family.");
    setTimeout(() => setShareMsg(null), 4000);
  };

  const handleReopenReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !selectedReport) return;
    setReopening(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("reopen_daily_report", {
        p_workspace_id: workspace.id,
        p_business_date: selectedReport.business_date,
        p_reason: reopenReason.trim(),
      });
      if (rpcErr) throw rpcErr;
      setReopenOpen(false);
      setReopenReason("");
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reopen report.");
    } finally {
      setReopening(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Financial Reports &amp; Analytics</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Daily, weekly, monthly, yearly &amp; custom reports with printable PDF &amp; Excel exports.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Select
            value={filterMode}
            onChange={(e) => handleModeChange(e.target.value as FilterMode)}
            className="w-36"
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
            <option value="custom">Custom Range</option>
          </Select>
          <Input
            type="date"
            value={startDate}
            onChange={(e) => {
              setFilterMode("custom");
              setStartDate(e.target.value);
            }}
            className="w-40"
          />
          <Input
            type="date"
            value={endDate}
            onChange={(e) => {
              setFilterMode("custom");
              setEndDate(e.target.value);
            }}
            className="w-40"
          />
        </div>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {shareMsg && (
        <Alert variant="success" className="no-print flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          <span>{shareMsg}</span>
        </Alert>
      )}

      {/* Period Aggregate KPIs */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <MetricTile label="AEPS Comm." value={formatINR(totalAepsComm)} />
        <MetricTile label="UPI Comm." value={formatINR(totalUpiComm)} />
        <MetricTile label="Other Income" value={formatINR(totalOther)} />
        <MetricTile label="Total Earnings" value={formatINR(totalEarnings)} tone="profit" />
        <MetricTile label="Total Expenses" value={formatINR(totalExpenses)} tone="loss" />
        <MetricTile label="Total Losses" value={formatINR(totalLosses)} tone="loss" />
        <MetricTile
          label="Period Profit"
          value={formatINR(totalNetProfit)}
          tone={totalNetProfit >= 0 ? "profit" : "loss"}
        />
        <MetricTile
          label="Accumulated"
          value={formatINR(accumulatedProfit)}
          tone={accumulatedProfit >= 0 ? "profit" : "loss"}
        />
      </div>

      {/* Charts */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Profit, Expense &amp; Loss Trends</CardTitle>
            <CardDescription>Finalized business days in selected range</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No finalized reports in this date range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: unknown) => formatINR(Number(v))} />
                  <Legend />
                  <Bar dataKey="earnings" name="Earnings" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="losses" name="Losses" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Total Account Balance History</CardTitle>
            <CardDescription>Combined closing balance trend across days</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No closing balance history in this date range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: unknown) => formatINR(Number(v))} />
                  <Line
                    type="monotone"
                    dataKey="closingTotal"
                    name="Closing Balance"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Previous Reports List + Selected Official Printable Daily Report */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="no-print">
          <CardHeader>
            <CardTitle>Daily Reports ({reports.length})</CardTitle>
            <CardDescription>Select any day to view or download</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[560px] overflow-y-auto">
            {loading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
              </div>
            ) : reports.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reports found in this period.</p>
            ) : (
              reports.map((rpt) => {
                const active = selectedReport?.id === rpt.id;
                const net = Number(rpt.net_profit);
                return (
                  <button
                    key={rpt.id}
                    type="button"
                    onClick={() => setSelectedReport(rpt)}
                    className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                      active
                        ? "border-teal-600 bg-teal-50/60 dark:bg-teal-950/30"
                        : "border-border hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm">
                        {formatISTDateDisplay(rpt.business_date)}
                      </span>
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
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-xs">
                      <span className="font-mono text-muted-foreground">{rpt.report_number}</span>
                      <span
                        className={`font-bold tabular-nums ${
                          net >= 0 ? "text-emerald-700" : "text-red-600"
                        }`}
                      >
                        {formatINR(net)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Official Daily Financial Report Sheet */}
        <div className="lg:col-span-2">
          {!selectedReport ? (
            <Card>
              <CardContent className="p-10 text-center text-sm text-muted-foreground">
                Select a daily report on the left to view its full financial breakdown, PDF, Excel, or print layout.
              </CardContent>
            </Card>
          ) : (
            <Card className="print-card">
              <CardHeader className="border-b border-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                      {workspace?.name}
                    </p>
                    <CardTitle className="text-xl mt-0.5">
                      Daily Financial Report — {formatISTDateDisplay(selectedReport.business_date)}
                    </CardTitle>
                    <p className="text-xs font-mono text-muted-foreground mt-1">
                      Report ID: {selectedReport.report_number} · Version {selectedReport.version}
                    </p>
                  </div>
                  <div className="no-print flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        exportDailyReportToPDF(
                          workspace?.name ?? "Family Shop",
                          selectedReport,
                          memberMap
                        )
                      }
                    >
                      <FileText className="h-4 w-4" />
                      PDF
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void exportDailyReportToExcel(
                          workspace?.name ?? "Family Shop",
                          selectedReport,
                          memberMap
                        )
                      }
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      Excel
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => window.print()}>
                      <Printer className="h-4 w-4" />
                      Print
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleShare(selectedReport)}
                    >
                      <Share2 className="h-4 w-4" />
                      Share
                    </Button>
                    {isAdmin && selectedReport.status === "finalized" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setReopenOpen(true)}
                      >
                        <Unlock className="h-4 w-4" />
                        Reopen
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-muted-foreground pt-1">
                  <div>
                    Prepared by:{" "}
                    <strong className="text-foreground">
                      {memberMap[selectedReport.prepared_by] ?? "Family Member"}
                    </strong>
                  </div>
                  <div>
                    Finalized by:{" "}
                    <strong className="text-foreground">
                      {selectedReport.finalized_by
                        ? (memberMap[selectedReport.finalized_by] ?? "Family Member")
                        : "—"}
                    </strong>
                  </div>
                  <div>
                    Closed at:{" "}
                    <strong className="text-foreground">
                      {formatISTDateTime(selectedReport.finalized_at)}
                    </strong>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-6">
                {/* Service Volumes & Earnings */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                    <h4 className="font-semibold text-xs uppercase text-muted-foreground">
                      AEPS &amp; UPI Activity (Daily Aggregates)
                    </h4>
                    <ReportRow
                      label="AEPS Withdrawals (Volume)"
                      value={
                        selectedReport.aeps_withdrawals !== null
                          ? formatINR(selectedReport.aeps_withdrawals)
                          : "—"
                      }
                    />
                    <ReportRow
                      label="AEPS Deposits (Volume)"
                      value={
                        selectedReport.aeps_deposits !== null
                          ? formatINR(selectedReport.aeps_deposits)
                          : "—"
                      }
                    />
                    <ReportRow
                      label="AEPS Commission (Revenue)"
                      value={formatINR(selectedReport.aeps_commission)}
                      strong
                    />
                    <ReportRow
                      label="UPI Payment Volume"
                      value={
                        selectedReport.upi_volume !== null
                          ? formatINR(selectedReport.upi_volume)
                          : "—"
                      }
                    />
                    <ReportRow
                      label="UPI Commission (Revenue)"
                      value={formatINR(selectedReport.upi_commission)}
                      strong
                    />
                    <ReportRow
                      label="Other Income"
                      value={formatINR(selectedReport.other_income)}
                      strong
                    />
                  </div>

                  <div className="rounded-xl border border-border p-4 space-y-2 text-sm">
                    <h4 className="font-semibold text-xs uppercase text-muted-foreground">
                      Profit &amp; Loss Statement
                    </h4>
                    <ReportRow
                      label="Total Business Earnings"
                      value={formatINR(selectedReport.total_earnings)}
                      tone="profit"
                      strong
                    />
                    <ReportRow
                      label="Total Expenses"
                      value={formatINR(selectedReport.total_expenses)}
                      tone="loss"
                    />
                    <ReportRow
                      label="Total Losses"
                      value={formatINR(selectedReport.total_losses)}
                      tone="loss"
                    />
                    <div className="border-t border-border pt-2">
                      <ReportRow
                        label="Net Profit (Day)"
                        value={formatINR(selectedReport.net_profit)}
                        tone={Number(selectedReport.net_profit) >= 0 ? "profit" : "loss"}
                        strong
                      />
                    </div>
                    <ReportRow
                      label="Accumulated Profit (After Day)"
                      value={formatINR(selectedReport.accumulated_profit_snapshot)}
                      tone={
                        Number(selectedReport.accumulated_profit_snapshot) >= 0
                          ? "profit"
                          : "loss"
                      }
                      strong
                    />
                  </div>
                </div>

                {/* Account Opening, Closing & Reconciliation */}
                <div>
                  <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-2">
                    Account-wise Opening, Closing &amp; Reconciliation
                  </h4>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Account</TableHead>
                        <TableHead className="text-right">Opening</TableHead>
                        <TableHead className="text-right">Expected</TableHead>
                        <TableHead className="text-right">Actual Closing</TableHead>
                        <TableHead className="text-right">Difference</TableHead>
                        <TableHead>Reconciliation Note</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedReport.reconciliation_json.map((r) => (
                        <TableRow key={r.account_id}>
                          <TableCell className="font-medium">{r.account_name}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatINR(r.opening_balance)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {r.expected_closing_balance !== null
                              ? formatINR(r.expected_closing_balance)
                              : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold">
                            {formatINR(r.actual_closing_balance)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatINR(r.discrepancy_amount, { showSign: true })}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {r.discrepancy_note || r.discrepancy_type}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Expense & Loss Breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border p-4">
                    <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-2">
                      Expense Category Breakdown
                    </h4>
                    {selectedReport.expense_breakdown_json.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No expenses on this day.</p>
                    ) : (
                      <div className="space-y-1.5 text-sm">
                        {selectedReport.expense_breakdown_json.map((e) => (
                          <ReportRow
                            key={e.category}
                            label={e.category}
                            value={formatINR(e.amount)}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-border p-4">
                    <h4 className="font-semibold text-xs uppercase text-muted-foreground mb-2">
                      Loss Category Breakdown
                    </h4>
                    {selectedReport.loss_breakdown_json.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No losses on this day.</p>
                    ) : (
                      <div className="space-y-1.5 text-sm">
                        {selectedReport.loss_breakdown_json.map((l) => (
                          <ReportRow
                            key={l.category}
                            label={l.category}
                            value={formatINR(l.amount)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Profit Ledger History */}
      <Card className="no-print">
        <CardHeader>
          <CardTitle>Profit Ledger History</CardTitle>
          <CardDescription>
            Every finalized day and correction adjustment recorded immutably
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Business Date</TableHead>
                <TableHead>Entry Type</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead className="text-right">Profit Delta</TableHead>
                <TableHead className="text-right">Accumulated Profit</TableHead>
                <TableHead>Recorded At</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ledger.map((entry) => {
                const delta = Number(entry.net_profit_delta);
                return (
                  <TableRow key={entry.id}>
                    <TableCell>{formatISTDateDisplay(entry.business_date)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          entry.entry_type === "daily_finalization" ? "success" : "warning"
                        }
                      >
                        {entry.entry_type === "daily_finalization"
                          ? "Daily Finalization"
                          : "Correction Adjustment"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{entry.reason}</TableCell>
                    <TableCell
                      className={`text-right tabular-nums font-semibold ${
                        delta >= 0 ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {formatINR(delta, { showSign: true })}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-bold">
                      {formatINR(entry.accumulated_profit_after)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatISTDateTime(entry.created_at)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Admin Reopen Modal */}
      <Modal
        open={reopenOpen}
        onClose={() => setReopenOpen(false)}
        title="Reopen Finalized Report"
        description="Reopening unlocks the day for edits. Re-finalizing will post a profit adjustment entry."
      >
        <form onSubmit={handleReopenReport} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Mandatory Correction Reason</Label>
            <Textarea
              placeholder="Explain why this report is being reopened..."
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              minLength={5}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReopenOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={reopening || reopenReason.trim().length < 5}>
              {reopening ? "Reopening..." : "Confirm Reopen"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function MetricTile({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "profit" | "loss" | "neutral";
}) {
  const color =
    tone === "profit"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "loss"
        ? "text-red-600 dark:text-red-400"
        : "text-foreground";
  return (
    <Card>
      <CardContent className="p-3.5">
        <p className="text-[11px] font-medium text-muted-foreground truncate">{label}</p>
        <p className={`text-sm sm:text-base font-bold tabular-nums mt-1 ${color}`}>{value}</p>
      </CardContent>
    </Card>
  );
}

function ReportRow({
  label,
  value,
  tone,
  strong = false,
}: {
  label: string;
  value: string;
  tone?: "profit" | "loss";
  strong?: boolean;
}) {
  const color =
    tone === "profit"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "loss"
        ? "text-red-600 dark:text-red-400"
        : "text-foreground";
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={strong ? "font-semibold" : "text-muted-foreground"}>{label}</span>
      <span className={`tabular-nums ${strong ? "font-bold" : "font-medium"} ${color}`}>
        {value}
      </span>
    </div>
  );
}

