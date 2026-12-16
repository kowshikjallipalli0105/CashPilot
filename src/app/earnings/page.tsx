"use client";

import * as React from "react";
import { Calendar, CheckCircle2, Coins, Info, Loader2, Lock } from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import { formatISTDateDisplay, formatISTDateTime, getISTToday } from "@/lib/finance/date";
import { calculateServiceEarnings } from "@/lib/finance/engine";
import { formatINR } from "@/lib/finance/money";
import type { DailyReport, DailyServiceSummary } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/data-display";

export default function DailyEarningsPage() {
  return (
    <WorkspaceGate>
      <DailyEarningsContent />
    </WorkspaceGate>
  );
}

function DailyEarningsContent() {
  const { workspace, user, memberMap } = useWorkspace();
  const [businessDate, setBusinessDate] = React.useState(getISTToday());
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [existing, setExisting] = React.useState<DailyServiceSummary | null>(null);
  const [report, setReport] = React.useState<DailyReport | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const [aepsWithdrawals, setAepsWithdrawals] = React.useState("");
  const [aepsDeposits, setAepsDeposits] = React.useState("");
  const [aepsCommission, setAepsCommission] = React.useState("0");
  const [upiVolume, setUpiVolume] = React.useState("");
  const [upiCommission, setUpiCommission] = React.useState("0");
  const [otherIncome, setOtherIncome] = React.useState("0");
  const [otherDesc, setOtherDesc] = React.useState("");

  const loadSummary = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [sumRes, rptRes] = await Promise.all([
        supabase
          .from("daily_service_summaries")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", businessDate)
          .maybeSingle(),
        supabase
          .from("daily_reports")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("business_date", businessDate)
          .maybeSingle(),
      ]);

      setError(null);
      setSuccess(null);

      const data = (sumRes.data as DailyServiceSummary) ?? null;
      setExisting(data);
      setReport((rptRes.data as DailyReport) ?? null);

      if (data) {
        setAepsWithdrawals(data.aeps_withdrawals !== null ? String(data.aeps_withdrawals) : "");
        setAepsDeposits(data.aeps_deposits !== null ? String(data.aeps_deposits) : "");
        setAepsCommission(String(data.aeps_commission ?? 0));
        setUpiVolume(data.upi_payment_volume !== null ? String(data.upi_payment_volume) : "");
        setUpiCommission(String(data.upi_commission ?? 0));
        setOtherIncome(String(data.other_income ?? 0));
        setOtherDesc(data.other_income_description ?? "");
      } else {
        setAepsWithdrawals("");
        setAepsDeposits("");
        setAepsCommission("0");
        setUpiVolume("");
        setUpiCommission("0");
        setOtherIncome("0");
        setOtherDesc("");
      }
    } finally {
      setLoading(false);
    }
  }, [workspace, businessDate]);

  React.useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const isLocked = report?.status === "finalized";

  const preview = React.useMemo(() => {
    try {
      return calculateServiceEarnings({
        aeps_commission: aepsCommission,
        upi_commission: upiCommission,
        other_income: otherIncome,
      });
    } catch {
      return {
        aepsCommission: 0,
        upiCommission: 0,
        otherIncome: 0,
        totalBusinessEarnings: 0,
      };
    }
  }, [aepsCommission, upiCommission, otherIncome]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || isLocked) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const calc = calculateServiceEarnings({
        aeps_commission: aepsCommission,
        upi_commission: upiCommission,
        other_income: otherIncome,
      });

      const payload = {
        workspace_id: workspace.id,
        business_date: businessDate,
        aeps_withdrawals: aepsWithdrawals.trim() === "" ? null : Number(aepsWithdrawals),
        aeps_deposits: aepsDeposits.trim() === "" ? null : Number(aepsDeposits),
        aeps_commission: calc.aepsCommission,
        upi_payment_volume: upiVolume.trim() === "" ? null : Number(upiVolume),
        upi_commission: calc.upiCommission,
        other_income: calc.otherIncome,
        other_income_description: otherDesc.trim(),
        created_by: existing?.created_by ?? user.id,
        updated_by: user.id,
      };

      const supabase = createSupabaseBrowserClient();
      const { data: savedRow, error: saveErr } = await supabase
        .from("daily_service_summaries")
        .upsert(payload, { onConflict: "workspace_id,business_date" })
        .select("*")
        .single();

      if (saveErr) throw saveErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "daily_service_summary",
        entityId: savedRow.id,
        action: existing ? "service_summary_updated" : "service_summary_created",
        businessDate,
        actorId: user.id,
        actorName: user.full_name,
        oldValues: existing ? { ...existing } : null,
        newValues: payload,
      });

      setExisting(savedRow as DailyServiceSummary);
      setSuccess("Daily service earnings saved! You can update them anytime before Night Closing.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save daily earnings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Coins className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Daily Service Summary</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Enter only daily totals — no need to enter individual customer AEPS or UPI transactions.
          </p>
        </div>

        <div className="w-full sm:w-52 space-y-1">
          <Label htmlFor="earnDate" className="text-xs flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            Business Date (IST)
          </Label>
          <Input
            id="earnDate"
            type="date"
            value={businessDate}
            onChange={(e) => setBusinessDate(e.target.value)}
          />
        </div>
      </div>

      <Alert className="flex items-start gap-2.5">
        <Info className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm">
          <strong>Important Accounting Rule:</strong> AEPS withdrawal amounts, AEPS deposit amounts,
          and UPI payment volumes are <strong>customer money</strong>, not shop income. Only your
          actual earned commissions and service charges count toward Business Earnings &amp; Profit.
        </div>
      </Alert>

      {isLocked && (
        <Alert variant="warning" className="flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            The daily report for {formatISTDateDisplay(businessDate)} is finalized and locked. An Admin
            must reopen the report from Reports to make edits.
          </span>
        </Alert>
      )}

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* AEPS Section */}
            <Card>
              <CardHeader>
                <CardTitle>AEPS Services</CardTitle>
                <CardDescription>Aadhaar Enabled Payment System daily totals</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="aepsWith">Total AEPS Withdrawals (optional volume)</Label>
                  <Input
                    id="aepsWith"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Optional reference total"
                    value={aepsWithdrawals}
                    onChange={(e) => setAepsWithdrawals(e.target.value)}
                    disabled={isLocked}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="aepsDep">Total AEPS Deposits (optional volume)</Label>
                  <Input
                    id="aepsDep"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Optional reference total"
                    value={aepsDeposits}
                    onChange={(e) => setAepsDeposits(e.target.value)}
                    disabled={isLocked}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="aepsComm" className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Total AEPS Commission Earned (INR) *
                  </Label>
                  <Input
                    id="aepsComm"
                    type="number"
                    step="0.01"
                    min="0"
                    value={aepsCommission}
                    onChange={(e) => setAepsCommission(e.target.value)}
                    disabled={isLocked}
                    required
                  />
                </div>
              </CardContent>
            </Card>

            {/* UPI Section */}
            <Card>
              <CardHeader>
                <CardTitle>UPI Payment Services</CardTitle>
                <CardDescription>Daily UPI transaction totals &amp; charges earned</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="upiVol">Total UPI Payment Volume (optional)</Label>
                  <Input
                    id="upiVol"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Optional reference total"
                    value={upiVolume}
                    onChange={(e) => setUpiVolume(e.target.value)}
                    disabled={isLocked}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="upiComm" className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Total UPI Commission Earned (INR) *
                  </Label>
                  <Input
                    id="upiComm"
                    type="number"
                    step="0.01"
                    min="0"
                    value={upiCommission}
                    onChange={(e) => setUpiCommission(e.target.value)}
                    disabled={isLocked}
                    required
                  />
                </div>
              </CardContent>
            </Card>

            {/* Other Income Section */}
            <Card>
              <CardHeader>
                <CardTitle>Other Service Income</CardTitle>
                <CardDescription>Bill payments, recharge, printing, additional commissions</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="otherInc" className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Other Service Income &amp; Commissions (INR)
                  </Label>
                  <Input
                    id="otherInc"
                    type="number"
                    step="0.01"
                    min="0"
                    value={otherIncome}
                    onChange={(e) => setOtherIncome(e.target.value)}
                    disabled={isLocked}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="otherDesc">Description (optional)</Label>
                  <Textarea
                    id="otherDesc"
                    placeholder="e.g., Electricity bill charges, PAN card service, photocopy"
                    value={otherDesc}
                    onChange={(e) => setOtherDesc(e.target.value)}
                    disabled={isLocked}
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Calculated Summary Banner */}
          <Card className="border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20">
            <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  Total Business Earnings (AEPS Commission + UPI Commission + Other Income)
                </p>
                <p className="text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatINR(preview.totalBusinessEarnings)}
                </p>
                {existing && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Last saved by{" "}
                    <span className="font-medium text-foreground">
                      {memberMap[existing.updated_by || existing.created_by || ""] ?? "Family Member"}
                    </span>{" "}
                    · {formatISTDateTime(existing.updated_at)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3">
                {existing && <Badge variant="success">Saved</Badge>}
                <Button type="submit" size="lg" disabled={saving || isLocked}>
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      {existing ? "Update Daily Earnings" : "Save Daily Earnings"}
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}

