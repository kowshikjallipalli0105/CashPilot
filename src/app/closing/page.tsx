"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Lock,
  Save,
  Sunset,
  Trash2,
  Unlock,
} from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import { formatISTDateDisplay, getISTToday } from "@/lib/finance/date";
import {
  calculateAccountReconciliation,
  calculateDailyProfit,
  summarizeAccountTransfers,
  validateNightClosingReadiness,
} from "@/lib/finance/engine";
import { formatINR, sumMoney } from "@/lib/finance/money";
import type {
  AccountTransfer,
  DailyClosingRecord,
  DailyReport,
  DailyServiceSummary,
  DiscrepancyType,
  ExpenseRecord,
  LossRecord,
  OpeningResolutionResult,
} from "@/lib/finance/types";
import { formatAccountType } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/data-display";

interface ClosingDraftInput {
  account_id: string;
  money_received: string;
  money_paid: string;
  actual_closing_balance: string;
  discrepancy_type: DiscrepancyType;
  discrepancy_note: string;
}

export default function NightClosingPage() {
  return (
    <WorkspaceGate>
      <React.Suspense
        fallback={
          <div className="flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-teal-700" />
          </div>
        }
      >
        <NightClosingContent />
      </React.Suspense>
    </WorkspaceGate>
  );
}

function NightClosingContent() {
  const searchParams = useSearchParams();
  const initialDate = searchParams.get("date") || getISTToday();
  const { workspace, user, isAdmin, accounts } = useWorkspace();

  const [businessDate, setBusinessDate] = React.useState(initialDate);
  const [loading, setLoading] = React.useState(true);
  const [openings, setOpenings] = React.useState<OpeningResolutionResult | null>(null);
  const [serviceSummary, setServiceSummary] = React.useState<DailyServiceSummary | null>(null);
  const [expenses, setExpenses] = React.useState<ExpenseRecord[]>([]);
  const [losses, setLosses] = React.useState<LossRecord[]>([]);
  const [transfers, setTransfers] = React.useState<AccountTransfer[]>([]);
  const [report, setReport] = React.useState<DailyReport | null>(null);
  const [drafts, setDrafts] = React.useState<Record<string, ClosingDraftInput>>({});

  // Transfer modal
  const [transferModal, setTransferModal] = React.useState(false);
  const [fromAcc, setFromAcc] = React.useState("");
  const [toAcc, setToAcc] = React.useState("");
  const [transferAmount, setTransferAmount] = React.useState("");
  const [transferNotes, setTransferNotes] = React.useState("");

  // Review & Finalize modal
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [reopenOpen, setReopenOpen] = React.useState(false);
  const [reopenReason, setReopenReason] = React.useState("");

  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const loadNightData = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [openRpc, sumRes, expRes, lossRes, closeRes, trfRes, rptRes] =
        await Promise.all([
          supabase.rpc("get_or_materialize_opening_balances", {
            p_workspace_id: workspace.id,
            p_business_date: businessDate,
          }),
          supabase
            .from("daily_service_summaries")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate)
            .maybeSingle(),
          supabase
            .from("transactions_for_expenses")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate),
          supabase
            .from("loss_records")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate),
          supabase
            .from("daily_closings")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate),
          supabase
            .from("account_transfers")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate)
            .order("created_at", { ascending: false }),
          supabase
            .from("daily_reports")
            .select("*")
            .eq("workspace_id", workspace.id)
            .eq("business_date", businessDate)
            .maybeSingle(),
        ]);

      setError(null);

      const openData = openRpc.data as OpeningResolutionResult | null;
      setOpenings(openData);
      setServiceSummary((sumRes.data as DailyServiceSummary) ?? null);
      setExpenses((expRes.data as ExpenseRecord[]) ?? []);
      setLosses((lossRes.data as LossRecord[]) ?? []);
      setTransfers((trfRes.data as AccountTransfer[]) ?? []);
      setReport((rptRes.data as DailyReport) ?? null);

      const closeRows = (closeRes.data as DailyClosingRecord[]) ?? [];
      const closeMap: Record<string, DailyClosingRecord> = {};
      for (const row of closeRows) {
        closeMap[row.account_id] = row;
      }

      const nextDrafts: Record<string, ClosingDraftInput> = {};
      for (const o of openData?.openings ?? []) {
        const existing = closeMap[o.account_id];
        nextDrafts[o.account_id] = {
          account_id: o.account_id,
          money_received:
            existing?.money_received !== null && existing?.money_received !== undefined
              ? String(existing.money_received)
              : "",
          money_paid:
            existing?.money_paid !== null && existing?.money_paid !== undefined
              ? String(existing.money_paid)
              : "",
          actual_closing_balance:
            existing?.actual_closing_balance !== undefined
              ? String(existing.actual_closing_balance)
              : "",
          discrepancy_type: existing?.discrepancy_type ?? "none",
          discrepancy_note: existing?.discrepancy_note ?? "",
        };
      }
      setDrafts(nextDrafts);
    } finally {
      setLoading(false);
    }
  }, [workspace, businessDate]);

  React.useEffect(() => {
    void loadNightData();
  }, [loadNightData]);

  const isLocked = report?.status === "finalized";
  const transferSummary = React.useMemo(
    () => summarizeAccountTransfers(transfers),
    [transfers]
  );

  const profitCalc = calculateDailyProfit({
    aepsCommission: serviceSummary?.aeps_commission ?? 0,
    upiCommission: serviceSummary?.upi_commission ?? 0,
    otherIncome: serviceSummary?.other_income ?? 0,
    expenses: expenses.map((e) => e.amount),
    losses: losses.map((l) => l.amount),
  });

  const activeClosingAccounts = accounts.filter(
    (a) => a.is_active && a.effective_from_date <= businessDate
  );

  const readiness = validateNightClosingReadiness({
    businessDate,
    activeAccounts: activeClosingAccounts,
    closingsByAccountId: drafts,
    serviceSummary,
    reportStatus: report?.status ?? null,
  });

  const handleDraftChange = (
    accountId: string,
    field: keyof ClosingDraftInput,
    value: string
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [accountId]: {
        ...prev[accountId],
        account_id: accountId,
        [field]: value,
      },
    }));
  };

  const buildReconciliationRows = () => {
    return (openings?.openings ?? []).map((openItem) => {
      const draft = drafts[openItem.account_id];
      const trf = transferSummary[openItem.account_id] ?? {
        transfersIn: 0,
        transfersOut: 0,
        netTransfer: 0,
      };
      const recon = calculateAccountReconciliation({
        openingBalance: openItem.opening_balance,
        moneyReceived: draft?.money_received,
        moneyPaid: draft?.money_paid,
        actualClosingBalance: draft?.actual_closing_balance || openItem.opening_balance,
        discrepancyType: draft?.discrepancy_type,
        discrepancyNote: draft?.discrepancy_note,
        transfersIn: trf.transfersIn,
        transfersOut: trf.transfersOut,
      });
      return {
        openItem,
        draft,
        recon,
      };
    });
  };

  const handleSaveDraft = async () => {
    if (!workspace || !user || isLocked) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const rows = buildReconciliationRows()
        .filter((r) => r.draft?.actual_closing_balance.trim() !== "")
        .map((r) => ({
          workspace_id: workspace.id,
          business_date: businessDate,
          account_id: r.openItem.account_id,
          opening_balance: r.recon.openingBalance,
          money_received: r.recon.moneyReceived,
          money_paid: r.recon.moneyPaid,
          expected_closing_balance: r.recon.expectedClosingBalance,
          actual_closing_balance: r.recon.actualClosingBalance,
          discrepancy_amount: r.recon.difference,
          discrepancy_type: r.recon.discrepancyType,
          discrepancy_note: r.draft?.discrepancy_note ?? "",
          is_finalized: false,
          created_by: user.id,
          updated_by: user.id,
        }));

      if (rows.length === 0) {
        setError("Enter at least one closing balance before saving a draft.");
        return;
      }

      const { error: upsertErr } = await supabase
        .from("daily_closings")
        .upsert(rows, { onConflict: "workspace_id,business_date,account_id" });

      if (upsertErr) throw upsertErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "daily_closing",
        action: "closing_draft_saved",
        businessDate,
        actorId: user.id,
        actorName: user.full_name,
        reason: "Saved draft night closing (not finalized; will not carry forward yet)",
        newValues: { count: rows.length },
      });

      setSuccess(
        "Draft closing saved! Note: Draft balances are NOT carried forward to tomorrow until you Finalize."
      );
      await loadNightData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setSaving(false);
    }
  };

  const handleFinalize = async () => {
    if (!workspace) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const payload = (openings?.openings ?? []).map((openItem) => {
        const draft = drafts[openItem.account_id];
        return {
          account_id: openItem.account_id,
          money_received: draft?.money_received ?? "",
          money_paid: draft?.money_paid ?? "",
          actual_closing_balance: draft?.actual_closing_balance ?? "",
          discrepancy_type: draft?.discrepancy_type ?? "none",
          discrepancy_note: draft?.discrepancy_note ?? "",
        };
      });

      const { data, error: rpcErr } = await supabase.rpc("finalize_daily_report", {
        p_workspace_id: workspace.id,
        p_business_date: businessDate,
        p_closings: payload,
        p_expected_version: report?.version ?? null,
      });

      if (rpcErr) throw rpcErr;
      setConfirmOpen(false);
      setSuccess(
        `Day finalized! Report ${data.report_number} generated. Net Profit: ${formatINR(
          data.net_profit
        )} · Accumulated Profit: ${formatINR(data.accumulated_profit)}. Tomorrow's opening balances are now ready.`
      );
      await loadNightData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to finalize daily report.");
    } finally {
      setSaving(false);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("reopen_daily_report", {
        p_workspace_id: workspace.id,
        p_business_date: businessDate,
        p_reason: reopenReason.trim(),
      });
      if (rpcErr) throw rpcErr;
      setReopenOpen(false);
      setReopenReason("");
      setSuccess("Daily report reopened for correction. Update figures and Finalize again.");
      await loadNightData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reopen report.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || isLocked) return;
    if (fromAcc === toAcc) {
      setError("From and To accounts must be different.");
      return;
    }
    const amt = Number(transferAmount);
    if (!amt || amt <= 0) {
      setError("Enter a valid transfer amount.");
      return;
    }
    const supabase = createSupabaseBrowserClient();
    const { error: insErr } = await supabase.from("account_transfers").insert({
      workspace_id: workspace.id,
      business_date: businessDate,
      from_account_id: fromAcc,
      to_account_id: toAcc,
      amount: amt,
      notes: transferNotes.trim(),
      created_by: user.id,
    });
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setTransferModal(false);
    setTransferAmount("");
    setTransferNotes("");
    await loadNightData();
  };

  const handleDeleteTransfer = async (id: string) => {
    if (isLocked) return;
    const supabase = createSupabaseBrowserClient();
    await supabase.from("account_transfers").delete().eq("id", id);
    await loadNightData();
  };

  const reconRows = buildReconciliationRows();
  const totalOpening = sumMoney(reconRows.map((r) => r.recon.openingBalance));
  const totalActualClosing = sumMoney(
    reconRows.map((r) =>
      r.draft?.actual_closing_balance ? Number(r.draft.actual_closing_balance) : 0
    )
  );
  const unexplainedRows = reconRows.filter((r) => r.recon.needsReview);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Sunset className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Night Closing &amp; Reconciliation</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Enter actual night closing balances, review earnings &amp; expenses, and finalize the day.
          </p>
        </div>

        <div className="w-full sm:w-52 space-y-1">
          <Label htmlFor="closeDate" className="text-xs flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            Business Date (IST)
          </Label>
          <Input
            id="closeDate"
            type="date"
            value={businessDate}
            onChange={(e) => setBusinessDate(e.target.value)}
          />
        </div>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      {isLocked && report && (
        <Alert variant="success" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Lock className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {formatISTDateDisplay(businessDate)} is Finalized &amp; Locked ({report.report_number})
              </p>
              <p className="text-xs mt-0.5">
                Net Profit: <strong>{formatINR(report.net_profit)}</strong> · Closing balances have
                been saved for automatic next-day opening carry-forward.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/reports?date=${businessDate}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              View Daily Report
            </Link>
            {isAdmin && (
              <Button variant="outline" size="sm" onClick={() => setReopenOpen(true)}>
                <Unlock className="h-3.5 w-3.5" />
                Reopen (Admin)
              </Button>
            )}
          </div>
        </Alert>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-7 w-7 animate-spin text-teal-700" />
        </div>
      ) : (
        <>
          {/* Daily P&L Review Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Daily Service Earnings</span>
                  {!serviceSummary && (
                    <Link href="/earnings" className="text-xs text-red-600 font-semibold underline">
                      Add Now
                    </Link>
                  )}
                </div>
                <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatINR(profitCalc.totalEarnings)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  AEPS {formatINR(serviceSummary?.aeps_commission ?? 0)} + UPI{" "}
                  {formatINR(serviceSummary?.upi_commission ?? 0)} + Other{" "}
                  {formatINR(serviceSummary?.other_income ?? 0)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Daily Expenses</span>
                  <Link href="/expenses" className="text-xs text-teal-700 hover:underline">
                    {expenses.length} items
                  </Link>
                </div>
                <p className="text-xl font-bold tabular-nums text-red-600 mt-1">
                  {formatINR(profitCalc.totalExpenses)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Daily Losses</span>
                  <Link href="/losses" className="text-xs text-teal-700 hover:underline">
                    {losses.length} items
                  </Link>
                </div>
                <p className="text-xl font-bold tabular-nums text-red-600 mt-1">
                  {formatINR(profitCalc.totalLosses)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-muted-foreground">Calculated Net Profit</span>
                <p
                  className={`text-xl font-bold tabular-nums mt-1 ${
                    profitCalc.netProfit >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-red-600"
                  }`}
                >
                  {formatINR(profitCalc.netProfit)}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Earnings − Expenses − Losses
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Inter-Account Transfers (Non-Revenue / Non-Expense) */}
          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-teal-700" />
                  <CardTitle>Own-Account Transfers (Today)</CardTitle>
                </div>
                <CardDescription>
                  e.g., Cash deposited into Bank Account 1. Transfers do NOT count as income or expenses.
                </CardDescription>
              </div>
              {!isLocked && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const active = accounts.filter((a) => a.is_active);
                    setFromAcc(active[0]?.id ?? "");
                    setToAcc(active[1]?.id ?? active[0]?.id ?? "");
                    setTransferModal(true);
                  }}
                >
                  Record Account Transfer
                </Button>
              )}
            </CardHeader>
            {transfers.length > 0 && (
              <CardContent className="space-y-2">
                {transfers.map((trf) => {
                  const fromName = accounts.find((a) => a.id === trf.from_account_id)?.name ?? "Account";
                  const toName = accounts.find((a) => a.id === trf.to_account_id)?.name ?? "Account";
                  return (
                    <div
                      key={trf.id}
                      className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <div>
                        <span className="font-medium">{fromName}</span> →{" "}
                        <span className="font-medium">{toName}</span>
                        {trf.notes && (
                          <span className="text-xs text-muted-foreground ml-2">({trf.notes})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums">{formatINR(trf.amount)}</span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteTransfer(trf.id)}
                            className="text-red-600 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            )}
          </Card>

          {/* Per-Account Closing & Reconciliation Cards */}
          <Card>
            <CardHeader>
              <CardTitle>Account Night Closing &amp; Reconciliation</CardTitle>
              <CardDescription>
                Enter the actual closing balance for each account. Optional Received / Paid totals
                help check expected balances; unexplained differences are flagged for review without
                altering profit.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {reconRows.map(({ openItem, draft, recon }) => (
                <div
                  key={openItem.account_id}
                  className={`rounded-xl border p-4 space-y-4 ${
                    recon.needsReview
                      ? "border-amber-400 bg-amber-50/40 dark:bg-amber-950/20"
                      : "border-border bg-muted/20"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-base">{openItem.account_name}</h3>
                        <Badge variant="outline">
                          {formatAccountType(openItem.account_type)}
                        </Badge>
                        {recon.needsReview && (
                          <Badge variant="warning">Discrepancy Review</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Morning Opening:{" "}
                        <strong className="text-foreground tabular-nums">
                          {formatINR(openItem.opening_balance)}
                        </strong>
                        {(recon.transfersIn > 0 || recon.transfersOut > 0) && (
                          <>
                            {" "}
                            · Transfers In: {formatINR(recon.transfersIn)} · Transfers Out:{" "}
                            {formatINR(recon.transfersOut)}
                          </>
                        )}
                      </p>
                    </div>
                    {recon.expectedClosingBalance !== null && (
                      <div className="text-xs sm:text-right">
                        <div>
                          Expected Closing:{" "}
                          <strong className="tabular-nums">
                            {formatINR(recon.expectedClosingBalance)}
                          </strong>
                        </div>
                        <div>
                          Difference:{" "}
                          <strong
                            className={`tabular-nums ${
                              recon.difference === 0
                                ? "text-emerald-700"
                                : "text-amber-700 dark:text-amber-400"
                            }`}
                          >
                            {formatINR(recon.difference, { showSign: true })}
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Actual Night Closing (INR) *</Label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="Enter closing balance"
                        value={draft?.actual_closing_balance ?? ""}
                        onChange={(e) =>
                          handleDraftChange(
                            openItem.account_id,
                            "actual_closing_balance",
                            e.target.value
                          )
                        }
                        disabled={isLocked}
                        className="font-semibold"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Money Received (optional)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Optional aggregate"
                        value={draft?.money_received ?? ""}
                        onChange={(e) =>
                          handleDraftChange(openItem.account_id, "money_received", e.target.value)
                        }
                        disabled={isLocked}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Money Paid (optional)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Optional aggregate"
                        value={draft?.money_paid ?? ""}
                        onChange={(e) =>
                          handleDraftChange(openItem.account_id, "money_paid", e.target.value)
                        }
                        disabled={isLocked}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Movement / Difference Reason</Label>
                      <Select
                        value={draft?.discrepancy_type ?? "none"}
                        onChange={(e) =>
                          handleDraftChange(openItem.account_id, "discrepancy_type", e.target.value)
                        }
                        disabled={isLocked}
                      >
                        <option value="none">Matched / Normal</option>
                        <option value="customer_funds">Customer AEPS/UPI Funds</option>
                        <option value="other_deposit_withdrawal">Owner Deposit / Withdrawal</option>
                        <option value="account_transfer">Own Account Transfer</option>
                        <option value="unexplained">Unexplained (Flag for Review)</option>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Input
                      placeholder="Optional explanation note (recommended if there is a difference)"
                      value={draft?.discrepancy_note ?? ""}
                      onChange={(e) =>
                        handleDraftChange(openItem.account_id, "discrepancy_note", e.target.value)
                      }
                      disabled={isLocked}
                    />
                  </div>
                </div>
              ))}

              <div className="rounded-xl bg-muted/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Total Morning Opening</p>
                  <p className="text-base font-bold tabular-nums">{formatINR(totalOpening)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total Actual Night Closing</p>
                  <p className="text-lg font-bold tabular-nums text-teal-800 dark:text-teal-300">
                    {formatINR(totalActualClosing)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Readiness Checklist & Action Bar */}
          {!isLocked && (
            <Card>
              <CardContent className="p-5 space-y-4">
                {!readiness.isReady && (
                  <Alert variant="warning">
                    <p className="font-semibold mb-1">Before you can finalize:</p>
                    <ul className="list-disc pl-5 text-xs space-y-0.5">
                      {readiness.missingItems.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </Alert>
                )}

                {unexplainedRows.length > 0 && (
                  <Alert variant="warning" className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span className="text-xs">
                      {unexplainedRows.length} account(s) have an unexplained balance difference.
                      Please verify or add a note before finalizing.
                    </span>
                  </Alert>
                )}

                <div className="flex flex-col sm:flex-row justify-end gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => void handleSaveDraft()}
                    disabled={saving}
                  >
                    <Save className="h-4 w-4" />
                    Save Draft (Do Not Close Yet)
                  </Button>
                  <Button
                    type="button"
                    variant="success"
                    size="lg"
                    disabled={saving || !readiness.isReady}
                    onClick={() => setConfirmOpen(true)}
                  >
                    <FileCheck2 className="h-4 w-4" />
                    Review &amp; Finalize Daily Report
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Confirm Finalization Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Finalize Daily Report — ${formatISTDateDisplay(businessDate)}`}
        description="Please review today's final figures. Once finalized, the day is locked, accumulated profit updates, and balances carry forward to tomorrow."
      >
        <div className="space-y-4 text-sm">
          <div className="rounded-xl border border-border p-3 space-y-2">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Business Earnings</span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {formatINR(profitCalc.totalEarnings)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Expenses</span>
              <span className="font-semibold text-red-600 tabular-nums">
                {formatINR(profitCalc.totalExpenses)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total Losses</span>
              <span className="font-semibold text-red-600 tabular-nums">
                {formatINR(profitCalc.totalLosses)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-border">
              <span className="font-bold">Daily Net Profit</span>
              <span
                className={`font-bold tabular-nums ${
                  profitCalc.netProfit >= 0 ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {formatINR(profitCalc.netProfit)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-border p-3 space-y-1.5">
            <p className="font-semibold text-xs uppercase text-muted-foreground">
              Closing Balances (Carried Forward Tomorrow)
            </p>
            {reconRows.map(({ openItem, draft }) => (
              <div key={openItem.account_id} className="flex justify-between text-xs">
                <span>{openItem.account_name}</span>
                <span className="font-semibold tabular-nums">
                  {formatINR(draft?.actual_closing_balance ?? 0)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Back to Edit
            </Button>
            <Button variant="success" onClick={() => void handleFinalize()} disabled={saving}>
              <CheckCircle2 className="h-4 w-4" />
              {saving ? "Finalizing..." : "Confirm & Finalize Day"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Admin Reopen Modal */}
      <Modal
        open={reopenOpen}
        onClose={() => setReopenOpen(false)}
        title="Reopen Finalized Daily Report"
        description="Only an Admin can reopen a finalized report. A detailed correction reason is permanently recorded in the Audit Log."
      >
        <form onSubmit={handleReopen} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Mandatory Correction Reason</Label>
            <Textarea
              placeholder="Explain why this finalized day needs to be reopened (min 5 chars)..."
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
            <Button type="submit" disabled={saving || reopenReason.trim().length < 5}>
              {saving ? "Reopening..." : "Reopen Report"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Account Transfer Modal */}
      <Modal
        open={transferModal}
        onClose={() => setTransferModal(false)}
        title="Record Own-Account Transfer"
        description="Move funds between your own shop accounts (does not affect profit)."
      >
        <form onSubmit={handleAddTransfer} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>From Account</Label>
              <Select value={fromAcc} onChange={(e) => setFromAcc(e.target.value)}>
                {accounts
                  .filter((a) => a.is_active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>To Account</Label>
              <Select value={toAcc} onChange={(e) => setToAcc(e.target.value)}>
                {accounts
                  .filter((a) => a.is_active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Amount (INR)</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={transferAmount}
              onChange={(e) => setTransferAmount(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Input
              placeholder="e.g., Cash deposited at SBI CDM"
              value={transferNotes}
              onChange={(e) => setTransferNotes(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setTransferModal(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Transfer</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

