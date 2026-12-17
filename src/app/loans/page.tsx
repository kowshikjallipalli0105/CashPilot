"use client";

import * as React from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Edit3,
  HandCoins,
  History,
  Info,
  Landmark,
  Loader2,
  Percent,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import { formatISTDateDisplay, formatISTDateTime, getISTToday } from "@/lib/finance/date";
import {
  calculateLoanInterestEstimate,
  calculateLoanSummary,
} from "@/lib/finance/engine";
import { formatINR, roundMoney, sumMoney } from "@/lib/finance/money";
import type {
  LoanDirection,
  LoanInterestPeriod,
  LoanPaymentRecord,
  LoanRecord,
  LoanType,
} from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

const LOAN_TYPE_LABELS: Record<LoanType, string> = {
  bank: "Bank Loan",
  gold: "Gold Loan",
  personal: "In-Person / Hand Loan",
  business: "Business / Mudra",
  other: "Other Loan",
};

export default function LoansPage() {
  return (
    <WorkspaceGate>
      <LoansContent />
    </WorkspaceGate>
  );
}

function LoansContent() {
  const { workspace, user, isAdmin, accounts, memberMap } = useWorkspace();
  const today = getISTToday();

  const [loading, setLoading] = React.useState(true);
  const [loans, setLoans] = React.useState<LoanRecord[]>([]);
  const [payments, setPayments] = React.useState<LoanPaymentRecord[]>([]);
  const [activeDirection, setActiveDirection] = React.useState<LoanDirection>("taken");
  const [statusFilter, setStatusFilter] = React.useState<"active" | "closed" | "all">("active");
  const [typeFilter, setTypeFilter] = React.useState<LoanType | "all">("all");
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [quickPayingLoanId, setQuickPayingLoanId] = React.useState<string | null>(null);

  // Add / Edit Loan Modal
  const [loanModalOpen, setLoanModalOpen] = React.useState(false);
  const [editingLoan, setEditingLoan] = React.useState<LoanRecord | null>(null);
  const [formDirection, setFormDirection] = React.useState<LoanDirection>("taken");
  const [lenderName, setLenderName] = React.useState("");
  const [counterpartyPhone, setCounterpartyPhone] = React.useState("");
  const [loanType, setLoanType] = React.useState<LoanType>("bank");
  const [principalAmount, setPrincipalAmount] = React.useState("");
  const [outstandingPrincipal, setOutstandingPrincipal] = React.useState("");
  const [interestRate, setInterestRate] = React.useState("");
  const [interestPeriod, setInterestPeriod] = React.useState<LoanInterestPeriod>("yearly");
  const [emiAmount, setEmiAmount] = React.useState("");
  const [startDate, setStartDate] = React.useState(today);
  const [dueDate, setDueDate] = React.useState("");
  const [collateralNotes, setCollateralNotes] = React.useState("");
  const [loanNotes, setLoanNotes] = React.useState("");

  // Record Payment Modal
  const [payTarget, setPayTarget] = React.useState<LoanRecord | null>(null);
  const [payDate, setPayDate] = React.useState(today);
  const [payPrincipal, setPayPrincipal] = React.useState("");
  const [payInterest, setPayInterest] = React.useState("0");
  const [payAccountId, setPayAccountId] = React.useState("");
  const [payNotes, setPayNotes] = React.useState("");

  // Payment History Modal
  const [historyTarget, setHistoryTarget] = React.useState<LoanRecord | null>(null);

  const loadLoansData = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [loanRes, payRes] = await Promise.all([
        supabase
          .from("loans")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("status", { ascending: true })
          .order("created_at", { ascending: false }),
        supabase
          .from("loan_payments")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("payment_date", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);

      if (loanRes.error) throw loanRes.error;
      setLoans((loanRes.data as LoanRecord[]) ?? []);
      setPayments((payRes.data as LoanPaymentRecord[]) ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "Could not load loans."
      );
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  React.useEffect(() => {
    if (!workspace) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    Promise.all([
      supabase
        .from("loans")
        .select("*")
        .eq("workspace_id", workspace.id)
        .order("status", { ascending: true })
        .order("created_at", { ascending: false }),
      supabase
        .from("loan_payments")
        .select("*")
        .eq("workspace_id", workspace.id)
        .order("payment_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]).then(([loanRes, payRes]) => {
      if (!active) return;
      if (loanRes.error) {
        setError(loanRes.error.message);
      } else {
        setError(null);
        setLoans((loanRes.data as LoanRecord[]) ?? []);
        setPayments((payRes.data as LoanPaymentRecord[]) ?? []);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [workspace]);

  const openAddModal = () => {
    setEditingLoan(null);
    setFormDirection(activeDirection);
    setLenderName("");
    setCounterpartyPhone("");
    setLoanType(activeDirection === "given" ? "personal" : "bank");
    setPrincipalAmount("");
    setOutstandingPrincipal("");
    setInterestRate("");
    setInterestPeriod(activeDirection === "given" ? "monthly" : "yearly");
    setEmiAmount("");
    setStartDate(today);
    setDueDate("");
    setCollateralNotes("");
    setLoanNotes("");
    setLoanModalOpen(true);
  };

  const openEditModal = (loan: LoanRecord) => {
    setEditingLoan(loan);
    setFormDirection(loan.direction ?? "taken");
    setLenderName(loan.lender_name);
    setCounterpartyPhone(loan.counterparty_phone ?? "");
    setLoanType(loan.loan_type);
    setPrincipalAmount(String(loan.principal_amount));
    setOutstandingPrincipal(String(loan.outstanding_principal));
    setInterestRate(loan.interest_rate !== null ? String(loan.interest_rate) : "");
    setInterestPeriod(loan.interest_period);
    setEmiAmount(loan.emi_amount !== null ? String(loan.emi_amount) : "");
    setStartDate(loan.start_date);
    setDueDate(loan.due_date ?? "");
    setCollateralNotes(loan.collateral_notes ?? "");
    setLoanNotes(loan.notes ?? "");
    setLoanModalOpen(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user) return;
    setError(null);
    setSuccess(null);

    const orig = roundMoney(principalAmount);
    const out =
      outstandingPrincipal.trim() === "" ? orig : roundMoney(outstandingPrincipal);

    if (orig <= 0) {
      setError("Loan amount must be greater than 0.");
      return;
    }
    if (out < 0 || out > orig) {
      setError("Remaining balance cannot be negative or greater than the original loan amount.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const payload = {
        workspace_id: workspace.id,
        direction: formDirection,
        lender_name: lenderName.trim(),
        counterparty_phone: counterpartyPhone.trim(),
        loan_type: loanType,
        principal_amount: orig,
        outstanding_principal: out,
        interest_rate:
          interestPeriod === "none" || interestRate.trim() === ""
            ? null
            : Number(interestRate),
        interest_period: interestPeriod,
        emi_amount: emiAmount.trim() === "" ? null : roundMoney(emiAmount),
        start_date: startDate,
        due_date: dueDate.trim() === "" ? null : dueDate,
        collateral_notes: collateralNotes.trim(),
        notes: loanNotes.trim(),
        status: out === 0 ? "closed" : "active",
        closed_at: out === 0 ? new Date().toISOString() : null,
        updated_by: user.id,
      };

      if (editingLoan) {
        const { error: updErr } = await supabase
          .from("loans")
          .update(payload)
          .eq("id", editingLoan.id);
        if (updErr) throw updErr;

        await recordAuditLog({
          workspaceId: workspace.id,
          entityType: "loan",
          entityId: editingLoan.id,
          action: "loan_updated",
          businessDate: today,
          actorId: user.id,
          actorName: user.full_name,
          oldValues: {
            lender_name: editingLoan.lender_name,
            outstanding_principal: editingLoan.outstanding_principal,
          },
          newValues: payload,
        });
        setSuccess(`Updated loan details for ${lenderName.trim()}.`);
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from("loans")
          .insert({ ...payload, created_by: user.id })
          .select("*")
          .single();
        if (insErr) throw insErr;

        await recordAuditLog({
          workspaceId: workspace.id,
          entityType: "loan",
          entityId: inserted.id,
          action: formDirection === "given" ? "loan_given_added" : "loan_added",
          businessDate: startDate,
          actorId: user.id,
          actorName: user.full_name,
          newValues: payload,
        });
        setSuccess(
          formDirection === "given"
            ? `Recorded loan given to ${lenderName.trim()}.`
            : `Added ${LOAN_TYPE_LABELS[loanType]} from ${lenderName.trim()}.`
        );
      }

      setLoanModalOpen(false);
      await loadLoansData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "Failed to save loan."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPayInterest = async (loan: LoanRecord, interestAmount: number) => {
    if (!workspace || interestAmount <= 0) return;
    setError(null);
    setSuccess(null);
    setQuickPayingLoanId(loan.id);
    const isGiven = (loan.direction ?? "taken") === "given";
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("record_loan_payment", {
        p_workspace_id: workspace.id,
        p_loan_id: loan.id,
        p_payment_date: today,
        p_principal_paid: 0,
        p_interest_paid: interestAmount,
        p_paid_from_account_id: null,
        p_notes: isGiven
          ? "Interest marked received (1-click)"
          : "Interest marked paid (1-click)",
      });
      if (rpcErr) throw rpcErr;

      setSuccess(
        isGiven
          ? `Marked ${formatINR(interestAmount)} interest received from ${loan.lender_name}.`
          : `Marked ${formatINR(interestAmount)} interest paid to ${loan.lender_name}.`
      );
      await loadLoansData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "Failed to mark interest as paid."
      );
    } finally {
      setQuickPayingLoanId(null);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !payTarget) return;
    setError(null);
    setSuccess(null);
    setSaving(true);
    const isGiven = (payTarget.direction ?? "taken") === "given";
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc("record_loan_payment", {
        p_workspace_id: workspace.id,
        p_loan_id: payTarget.id,
        p_payment_date: payDate,
        p_principal_paid: Number(payPrincipal || 0),
        p_interest_paid: Number(payInterest || 0),
        p_paid_from_account_id: payAccountId || null,
        p_notes: payNotes.trim(),
      });
      if (rpcErr) throw rpcErr;

      setSuccess(
        data?.status === "closed"
          ? `Loan with ${payTarget.lender_name} is now fully settled and marked Closed!`
          : `${isGiven ? "Collection" : "Payment"} recorded! Remaining balance for ${
              payTarget.lender_name
            }: ${formatINR(data?.outstanding_principal ?? 0)}.`
      );
      setPayTarget(null);
      setPayPrincipal("");
      setPayInterest("0");
      setPayNotes("");
      await loadLoansData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : "Failed to record payment."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUndoPayment = async (paymentId: string) => {
    if (!workspace) return;
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcErr } = await supabase.rpc("delete_loan_payment", {
      p_workspace_id: workspace.id,
      p_payment_id: paymentId,
    });
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setSuccess("Payment entry reversed and loan balance restored.");
    await loadLoansData();
  };

  const handleDeleteLoan = async (loan: LoanRecord) => {
    if (!workspace || !user || !isAdmin) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delErr } = await supabase.from("loans").delete().eq("id", loan.id);
    if (delErr) {
      setError(delErr.message);
      return;
    }
    await recordAuditLog({
      workspaceId: workspace.id,
      entityType: "loan",
      entityId: loan.id,
      action: "loan_deleted",
      businessDate: today,
      actorId: user.id,
      actorName: user.full_name,
      oldValues: {
        direction: loan.direction ?? "taken",
        lender_name: loan.lender_name,
        principal_amount: loan.principal_amount,
      },
    });
    setSuccess(`Deleted loan record for ${loan.lender_name}.`);
    await loadLoansData();
  };

  const paymentsByLoan = React.useMemo(() => {
    const map: Record<string, LoanPaymentRecord[]> = {};
    for (const p of payments) {
      if (!map[p.loan_id]) map[p.loan_id] = [];
      map[p.loan_id].push(p);
    }
    return map;
  }, [payments]);

  const directionLoans = loans.filter(
    (l) => (l.direction ?? "taken") === activeDirection
  );
  const directionLoanIds = new Set(directionLoans.map((l) => l.id));
  const directionPayments = payments.filter((p) => directionLoanIds.has(p.loan_id));

  const summary = calculateLoanSummary(directionLoans, directionPayments);

  const takenActiveTotal = sumMoney(
    loans
      .filter((l) => (l.direction ?? "taken") === "taken" && l.status === "active")
      .map((l) => l.outstanding_principal)
  );
  const givenActiveTotal = sumMoney(
    loans
      .filter((l) => l.direction === "given" && l.status === "active")
      .map((l) => l.outstanding_principal)
  );

  const filteredLoans = directionLoans.filter((loan) => {
    if (statusFilter !== "all" && loan.status !== statusFilter) return false;
    if (typeFilter !== "all" && loan.loan_type !== typeFilter) return false;
    return true;
  });

  const isGivenTab = activeDirection === "given";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <HandCoins className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Loans &amp; Credit Ledger</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Track loans you have taken (Bank, Gold, In-Person) and loans given out by the shop owner.
          </p>
        </div>

        <Button size="lg" onClick={openAddModal}>
          <Plus className="h-4 w-4" />
          {isGivenTab ? "Record Loan Given" : "Add Loan Taken"}
        </Button>
      </div>

      {/* Primary Direction Switcher: Loans Taken vs Loans Given */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveDirection("taken")}
          className={`flex items-center justify-between rounded-xl border p-4 text-left transition-all cursor-pointer ${
            activeDirection === "taken"
              ? "border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 shadow-xs"
              : "border-border bg-card hover:bg-muted/50"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              <ArrowDownLeft className="h-5 w-5" />
            </div>
            <div>
              <p className="font-bold text-sm sm:text-base">Loans Taken (You Owe)</p>
              <p className="text-xs text-muted-foreground">Bank, Gold &amp; In-Person loans taken</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Remaining</p>
            <p className="text-base sm:text-lg font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {formatINR(takenActiveTotal)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveDirection("given")}
          className={`flex items-center justify-between rounded-xl border p-4 text-left transition-all cursor-pointer ${
            activeDirection === "given"
              ? "border-teal-600 bg-teal-50/70 dark:bg-teal-950/30 shadow-xs"
              : "border-border bg-card hover:bg-muted/50"
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300">
              <ArrowUpRight className="h-5 w-5" />
            </div>
            <div>
              <p className="font-bold text-sm sm:text-base">Loans Given (Lent by Shop)</p>
              <p className="text-xs text-muted-foreground">Money lent out to people / customers</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Receivable</p>
            <p className="text-base sm:text-lg font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {formatINR(givenActiveTotal)}
            </p>
          </div>
        </button>
      </div>

      <Alert className="flex items-start gap-2.5">
        <Info className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm">
          <strong>Separate from Daily Service Profit:</strong> Loans taken or given and principal
          repayments do not distort your daily AEPS or UPI service profit.
        </div>
      </Alert>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {isGivenTab ? "Total Receivable Remaining" : "Total Remaining Loan Balance"}
            </p>
            <p
              className={`text-2xl font-bold tabular-nums mt-1 ${
                isGivenTab
                  ? "text-teal-700 dark:text-teal-400"
                  : "text-amber-700 dark:text-amber-400"
              }`}
            >
              {formatINR(summary.totalOutstandingPrincipal)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Across {summary.activeCount} active loan(s)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {isGivenTab ? "Original Total Lent" : "Original Total Borrowed"}
            </p>
            <p className="text-2xl font-bold tabular-nums mt-1">
              {formatINR(summary.totalOriginalPrincipal)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {summary.activeCount} active · {summary.closedCount} closed
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {isGivenTab ? "Total Collected So Far" : "Total Paid So Far"}
            </p>
            <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {formatINR(summary.totalPaidOverall)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Principal {formatINR(summary.totalPrincipalRepaid)} · Interest{" "}
              {formatINR(summary.totalInterestPaid)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">
              {isGivenTab ? "Total Interest Received" : "Total Interest Paid"}
            </p>
            <p
              className={`text-2xl font-bold tabular-nums mt-1 ${
                isGivenTab
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-red-600 dark:text-red-400"
              }`}
            >
              {formatINR(summary.totalInterestPaid)}
            </p>
            <p className="text-xs text-muted-foreground mt-1">Cumulative interest recorded</p>
          </CardContent>
        </Card>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-xl border border-border bg-card p-1">
          {(["active", "all", "closed"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                statusFilter === tab
                  ? "bg-teal-700 text-white"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <Select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as LoanType | "all")}
          className="w-52"
        >
          <option value="all">All Loan Types</option>
          <option value="bank">Bank Loans</option>
          <option value="gold">Gold Loans</option>
          <option value="personal">In-Person / Hand Loans</option>
          <option value="business">Business / Mudra Loans</option>
          <option value="other">Other Loans</option>
        </Select>
      </div>

      {/* Loans List */}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-7 w-7 animate-spin text-teal-700" />
        </div>
      ) : filteredLoans.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-3">
            <HandCoins className="h-10 w-10 text-muted-foreground mx-auto" />
            <p className="font-semibold">
              {isGivenTab ? "No loans given recorded yet" : "No loans taken found in this filter"}
            </p>
            <p className="text-sm text-muted-foreground">
              {isGivenTab
                ? "Record money lent out by the shop owner to track interest and repayments."
                : "Add bank loans, gold loans, or personal hand loans to track remaining balances and interest."}
            </p>
            <Button onClick={openAddModal}>
              <Plus className="h-4 w-4" />
              {isGivenTab ? "Record First Loan Given" : "Add Your First Loan"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredLoans.map((loan) => {
            const orig = Number(loan.principal_amount);
            const rem = Number(loan.outstanding_principal);
            const paidPct = orig > 0 ? Math.min(100, Math.round(((orig - rem) / orig) * 100)) : 0;
            const loanPays = paymentsByLoan[loan.id] ?? [];
            const interestPaidSoFar = sumMoney(loanPays.map((p) => p.interest_paid));
            const interestEst = calculateLoanInterestEstimate({
              totalAmount: orig,
              interestRate: loan.interest_rate,
              interestPeriod: loan.interest_period,
              startDate: loan.start_date,
              asOfDate: today,
              totalInterestPaid: interestPaidSoFar,
            });
            const hasInterest =
              loan.interest_period !== "none" && Number(loan.interest_rate ?? 0) > 0;

            return (
              <Card key={loan.id} className={loan.status === "closed" ? "opacity-80" : ""}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-lg truncate">{loan.lender_name}</CardTitle>
                        <Badge variant="outline" className="gap-1">
                          {loan.loan_type === "bank" ? (
                            <Landmark className="h-3 w-3" />
                          ) : loan.loan_type === "gold" ? (
                            <ShieldCheck className="h-3 w-3" />
                          ) : (
                            <UserCheck className="h-3 w-3" />
                          )}
                          {LOAN_TYPE_LABELS[loan.loan_type]}
                        </Badge>
                        <Badge variant={loan.status === "active" ? "warning" : "success"}>
                          {loan.status === "active" ? "Active" : "Closed"}
                        </Badge>
                      </div>
                      <CardDescription className="mt-1 flex flex-wrap items-center gap-x-2">
                        <span>Started {formatISTDateDisplay(loan.start_date)}</span>
                        {loan.due_date && <span>· Due {formatISTDateDisplay(loan.due_date)}</span>}
                        <span>
                          ·{" "}
                          {hasInterest
                            ? `${loan.interest_rate}% ${loan.interest_period}`
                            : "0% Interest"}
                        </span>
                        {loan.counterparty_phone && (
                          <span className="inline-flex items-center gap-1 text-foreground">
                            · <Phone className="h-3 w-3" /> {loan.counterparty_phone}
                          </span>
                        )}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/40 p-3">
                    <div>
                      <p className="text-xs text-muted-foreground">
                        {isGivenTab ? "Remaining Receivable" : "Remaining Balance"}
                      </p>
                      <p
                        className={`text-xl font-bold tabular-nums ${
                          isGivenTab
                            ? "text-teal-700 dark:text-teal-400"
                            : "text-amber-700 dark:text-amber-400"
                        }`}
                      >
                        {formatINR(rem)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Original Loan Total</p>
                      <p className="text-base font-semibold tabular-nums">{formatINR(orig)}</p>
                      {loan.emi_amount !== null && Number(loan.emi_amount) > 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          EMI: {formatINR(loan.emi_amount)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Calculated Interest on Total Amount + 1-Click Mark Interest Paid */}
                  {hasInterest && (
                    <div className="rounded-xl border border-teal-200/80 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="space-y-0.5 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                          <Percent className="h-3.5 w-3.5 text-teal-700" />
                          <span>
                            Interest on Total ({formatINR(orig)}):{" "}
                            <strong className="tabular-nums">
                              {formatINR(interestEst.monthlyInterest)}/month
                            </strong>
                          </span>
                        </div>
                        <div className="text-muted-foreground flex flex-wrap items-center gap-x-2">
                          <span>
                            Accrued ({interestEst.daysElapsed}d):{" "}
                            {formatINR(interestEst.totalAccruedInterest)}
                          </span>
                          <span>
                            · {isGivenTab ? "Received" : "Paid"}: {formatINR(interestPaidSoFar)}
                          </span>
                          {interestEst.pendingInterestDue > 0 ? (
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                              · Due: {formatINR(interestEst.pendingInterestDue)}
                            </span>
                          ) : (
                            <Badge variant="success" className="text-[10px] py-0 px-1.5">
                              Interest Up to Date
                            </Badge>
                          )}
                        </div>
                      </div>

                      {loan.status === "active" && interestEst.quickPayInterestAmount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant={interestEst.pendingInterestDue > 0 ? "default" : "outline"}
                          disabled={quickPayingLoanId === loan.id}
                          onClick={() =>
                            void handleQuickPayInterest(loan, interestEst.quickPayInterestAmount)
                          }
                          className="shrink-0 h-8 text-xs"
                        >
                          {quickPayingLoanId === loan.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          {interestEst.pendingInterestDue > 0
                            ? isGivenTab
                              ? `Mark Interest Received (${formatINR(interestEst.pendingInterestDue)})`
                              : `Mark Interest Paid (${formatINR(interestEst.pendingInterestDue)})`
                            : isGivenTab
                              ? `Receive 1 Mo Interest (${formatINR(interestEst.monthlyInterest)})`
                              : `Pay 1 Mo Interest (${formatINR(interestEst.monthlyInterest)})`}
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{isGivenTab ? "Collection Progress" : "Repayment Progress"}</span>
                      <span className="font-semibold text-foreground">{paidPct}% settled</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all"
                        style={{ width: `${paidPct}%` }}
                      />
                    </div>
                  </div>

                  {(loan.collateral_notes || loan.notes) && (
                    <div className="text-xs text-muted-foreground space-y-0.5">
                      {loan.collateral_notes && (
                        <div>
                          <strong className="text-foreground">Collateral / Security:</strong>{" "}
                          {loan.collateral_notes}
                        </div>
                      )}
                      {loan.notes && <div>{loan.notes}</div>}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <span className="text-[11px] text-muted-foreground">
                      Added by {memberMap[loan.created_by] ?? "Member"}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {loan.status === "active" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPayTarget(loan);
                            setPayDate(today);
                            setPayPrincipal(
                              loan.emi_amount ? String(Math.min(Number(loan.emi_amount), rem)) : ""
                            );
                            setPayInterest(
                              interestEst.pendingInterestDue > 0
                                ? String(interestEst.pendingInterestDue)
                                : "0"
                            );
                            setPayAccountId("");
                            setPayNotes("");
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isGivenTab ? "Record Collection" : "Record Payment"}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setHistoryTarget(loan)}
                      >
                        <History className="h-3.5 w-3.5" />
                        Payments ({loanPays.length})
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => openEditModal(loan)}>
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleDeleteLoan(loan)}
                          title="Delete loan (Admin)"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Loan Modal */}
      <Modal
        open={loanModalOpen}
        onClose={() => setLoanModalOpen(false)}
        title={
          editingLoan
            ? `Edit Loan — ${editingLoan.lender_name}`
            : formDirection === "given"
              ? "Record New Loan Given by Shop"
              : "Add New Loan Taken"
        }
        description={
          formDirection === "given"
            ? "Record money lent out by the shop owner to customers, friends, or others."
            : "Track loans taken from banks, gold loans, or personal lenders."
        }
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveLoan} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-border p-1 bg-muted/30">
            <button
              type="button"
              onClick={() => setFormDirection("taken")}
              className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                formDirection === "taken"
                  ? "bg-amber-600 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Loan Taken (You Owe)
            </button>
            <button
              type="button"
              onClick={() => setFormDirection("given")}
              className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                formDirection === "given"
                  ? "bg-teal-700 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Loan Given (Lent by Shop)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="lenderName">
                {formDirection === "given"
                  ? "Borrower / Person Name *"
                  : "Lender / Bank / Person Name *"}
              </Label>
              <Input
                id="lenderName"
                placeholder={
                  formDirection === "given"
                    ? "e.g., Vikram Traders, Kiran"
                    : "e.g., SBI Gold Loan, Ramesh Bhai"
                }
                value={lenderName}
                onChange={(e) => setLenderName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loanType">Loan Type *</Label>
              <Select
                id="loanType"
                value={loanType}
                onChange={(e) => setLoanType(e.target.value as LoanType)}
              >
                <option value="bank">Bank Loan</option>
                <option value="gold">Gold Loan</option>
                <option value="personal">In-Person / Hand Loan</option>
                <option value="business">Business / Mudra Loan</option>
                <option value="other">Other</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="origPrin">
                {formDirection === "given" ? "Total Loan Given (INR) *" : "Total Loan Taken (INR) *"}
              </Label>
              <Input
                id="origPrin"
                type="number"
                step="0.01"
                min="1"
                placeholder="100000"
                value={principalAmount}
                onChange={(e) => {
                  setPrincipalAmount(e.target.value);
                  if (!editingLoan) setOutstandingPrincipal(e.target.value);
                }}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="outPrin">Current Remaining Balance (INR) *</Label>
              <Input
                id="outPrin"
                type="number"
                step="0.01"
                min="0"
                placeholder="Same as total if brand new"
                value={outstandingPrincipal}
                onChange={(e) => setOutstandingPrincipal(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="intPeriod">Interest Type</Label>
              <Select
                id="intPeriod"
                value={interestPeriod}
                onChange={(e) => setInterestPeriod(e.target.value as LoanInterestPeriod)}
              >
                <option value="yearly">Yearly (% p.a.)</option>
                <option value="monthly">Monthly (% p.m.)</option>
                <option value="none">No Interest (0%)</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="intRate">Interest Rate (%)</Label>
              <Input
                id="intRate"
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g., 9.5 or 2"
                value={interestRate}
                onChange={(e) => setInterestRate(e.target.value)}
                disabled={interestPeriod === "none"}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="emiAmt">Monthly EMI (optional)</Label>
              <Input
                id="emiAmt"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={emiAmount}
                onChange={(e) => setEmiAmount(e.target.value)}
              />
            </div>
          </div>

          {interestPeriod !== "none" && Number(principalAmount || 0) > 0 && Number(interestRate || 0) > 0 && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 p-3 text-xs flex items-center justify-between">
              <span>Calculated Monthly Interest (on Total Amount):</span>
              <strong className="text-sm tabular-nums text-teal-800 dark:text-teal-300">
                {formatINR(
                  calculateLoanInterestEstimate({
                    totalAmount: principalAmount,
                    interestRate,
                    interestPeriod,
                    startDate,
                    asOfDate: today,
                    totalInterestPaid: 0,
                  }).monthlyInterest
                )}
                /month
              </strong>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="loanStart" className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                Start Date *
              </Label>
              <Input
                id="loanStart"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="loanDue">Due Date (optional)</Label>
              <Input
                id="loanDue"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partyPhone">Phone (optional)</Label>
              <Input
                id="partyPhone"
                type="tel"
                placeholder="9876543210"
                value={counterpartyPhone}
                onChange={(e) => setCounterpartyPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="collateral">Gold / Collateral / Security Details (optional)</Label>
            <Input
              id="collateral"
              placeholder="e.g., 22g Gold Necklace, Promissory note"
              value={collateralNotes}
              onChange={(e) => setCollateralNotes(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="loanNotes">Notes (optional)</Label>
            <Textarea
              id="loanNotes"
              placeholder="Account number, agreement, or extra remarks..."
              value={loanNotes}
              onChange={(e) => setLoanNotes(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setLoanModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : editingLoan ? "Save Changes" : "Save Loan"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Repayment / Collection Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={
          (payTarget?.direction ?? "taken") === "given"
            ? `Record Collection — ${payTarget?.lender_name ?? ""}`
            : `Record Payment — ${payTarget?.lender_name ?? ""}`
        }
        description={`Remaining principal balance: ${formatINR(
          payTarget?.outstanding_principal ?? 0
        )}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Payment Date</Label>
              <Input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>
                {(payTarget?.direction ?? "taken") === "given"
                  ? "Received Into Account (optional)"
                  : "Paid From Account (optional)"}
              </Label>
              <Select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
                <option value="">Not specified</option>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>
                {(payTarget?.direction ?? "taken") === "given"
                  ? "Principal Collected (INR)"
                  : "Principal Paid (INR)"}
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                max={Number(payTarget?.outstanding_principal ?? 0)}
                value={payPrincipal}
                onChange={(e) => setPayPrincipal(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>
                {(payTarget?.direction ?? "taken") === "given"
                  ? "Interest Received (INR)"
                  : "Interest Paid (INR)"}
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={payInterest}
                onChange={(e) => setPayInterest(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <Input
              placeholder="e.g., December EMI / Part payment"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
            />
          </div>

          <div className="rounded-xl bg-muted/40 p-3 flex justify-between text-sm">
            <span>Total Amount</span>
            <strong className="tabular-nums">
              {formatINR(Number(payPrincipal || 0) + Number(payInterest || 0))}
            </strong>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Confirm"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Payment History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Payment History — ${historyTarget?.lender_name ?? ""}`}
        maxWidth="max-w-2xl"
      >
        {(paymentsByLoan[historyTarget?.id ?? ""] ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            No payments recorded for this loan yet.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Principal</TableHead>
                <TableHead className="text-right">Interest</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Recorded By</TableHead>
                <TableHead className="text-right">Undo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(paymentsByLoan[historyTarget?.id ?? ""] ?? []).map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="text-xs whitespace-nowrap">
                    <div>{formatISTDateDisplay(p.payment_date)}</div>
                    {p.notes && <div className="text-muted-foreground">{p.notes}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatINR(p.principal_paid)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatINR(p.interest_paid)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">
                    {formatINR(Number(p.principal_paid) + Number(p.interest_paid))}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <div>{memberMap[p.created_by] ?? "Member"}</div>
                    <div>{formatISTDateTime(p.created_at)}</div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleUndoPayment(p.id)}
                      title="Reverse entry"
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Modal>
    </div>
  );
}
