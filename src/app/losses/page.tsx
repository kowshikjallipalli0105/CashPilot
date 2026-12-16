"use client";

import * as React from "react";
import { Loader2, Lock, Plus, ShieldAlert, Trash2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import {
  formatISTDateDisplay,
  formatISTDateTime,
  getISTToday,
  getPeriodBounds,
} from "@/lib/finance/date";
import { addMoney, formatINR, sumMoney } from "@/lib/finance/money";
import type { DailyReport, LossCategory, LossRecord } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

export default function LossesPage() {
  return (
    <WorkspaceGate>
      <LossesContent />
    </WorkspaceGate>
  );
}

function LossesContent() {
  const { workspace, user, accounts, memberMap } = useWorkspace();
  const today = getISTToday();

  const [loading, setLoading] = React.useState(true);
  const [categories, setCategories] = React.useState<LossCategory[]>([]);
  const [losses, setLosses] = React.useState<LossRecord[]>([]);
  const [finalizedDates, setFinalizedDates] = React.useState<Set<string>>(new Set());

  const [date, setDate] = React.useState(today);
  const [categoryId, setCategoryId] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [affectedAccountId, setAffectedAccountId] = React.useState("");
  const [confirmedUnique, setConfirmedUnique] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const yearStart = getPeriodBounds("yearly", today).startDate;

      const [catRes, lossRes, rptRes] = await Promise.all([
        supabase
          .from("loss_categories")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("is_active", true)
          .order("is_default", { ascending: false })
          .order("name", { ascending: true }),
        supabase
          .from("loss_records")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", yearStart)
          .order("business_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("daily_reports")
          .select("business_date")
          .eq("workspace_id", workspace.id)
          .eq("status", "finalized"),
      ]);

      const cats = (catRes.data as LossCategory[]) ?? [];
      setCategories(cats);
      if (cats.length > 0 && !categoryId) {
        setCategoryId(cats[0].id);
      }
      setLosses((lossRes.data as LossRecord[]) ?? []);
      setFinalizedDates(
        new Set(((rptRes.data as Pick<DailyReport, "business_date">[]) ?? []).map((r) => r.business_date))
      );
    } finally {
      setLoading(false);
    }
  }, [workspace, today, categoryId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const isLocked = finalizedDates.has(date);

  const handleAddLoss = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || isLocked) return;
    setError(null);
    setSuccess(null);

    if (!confirmedUnique) {
      setError(
        "Please confirm this loss has not already been entered as an Expense or another adjustment."
      );
      return;
    }

    const amt = Number(amount);
    if (!amt || amt <= 0) {
      setError("Please enter a valid loss amount greater than 0.");
      return;
    }

    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      setError("Please select a loss category.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const payload = {
        workspace_id: workspace.id,
        business_date: date,
        category_id: cat.id,
        category_name: cat.name,
        amount: amt,
        description: description.trim() || cat.name,
        notes: notes.trim(),
        affected_account_id: affectedAccountId || null,
        confirmed_not_duplicate_expense: confirmedUnique,
        created_by: user.id,
        updated_by: user.id,
      };

      const { data: inserted, error: insErr } = await supabase
        .from("loss_records")
        .insert(payload)
        .select("*")
        .single();

      if (insErr) throw insErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "loss_record",
        entityId: inserted.id,
        action: "loss_recorded",
        businessDate: date,
        actorId: user.id,
        actorName: user.full_name,
        newValues: payload,
      });

      setAmount("");
      setDescription("");
      setNotes("");
      setSuccess(`Loss of ${formatINR(amt)} recorded under ${cat.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record loss.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLoss = async (loss: LossRecord) => {
    if (!workspace || !user || finalizedDates.has(loss.business_date)) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delErr } = await supabase.from("loss_records").delete().eq("id", loss.id);
    if (delErr) {
      setError(delErr.message);
      return;
    }

    await recordAuditLog({
      workspaceId: workspace.id,
      entityType: "loss_record",
      entityId: loss.id,
      action: "loss_deleted",
      businessDate: loss.business_date,
      actorId: user.id,
      actorName: user.full_name,
      oldValues: { ...loss },
    });

    await loadData();
  };

  const monthBounds = getPeriodBounds("monthly", today);
  const yearBounds = getPeriodBounds("yearly", today);

  const todayLosses = sumMoney(losses.filter((l) => l.business_date === today).map((l) => l.amount));
  const monthlyLosses = sumMoney(
    losses
      .filter((l) => l.business_date >= monthBounds.startDate && l.business_date <= monthBounds.endDate)
      .map((l) => l.amount)
  );
  const yearlyLosses = sumMoney(
    losses
      .filter((l) => l.business_date >= yearBounds.startDate && l.business_date <= yearBounds.endDate)
      .map((l) => l.amount)
  );

  // Category analysis
  const byCategory: Record<string, number> = {};
  const byMonth: Record<string, number> = {};
  for (const l of losses) {
    byCategory[l.category_name] = addMoney(byCategory[l.category_name] ?? 0, l.amount);
    const ym = l.business_date.slice(0, 7);
    byMonth[ym] = addMoney(byMonth[ym] ?? 0, l.amount);
  }
  const categoryList = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  const trendData = Object.entries(byMonth)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, total]) => ({ month, total }));

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-6 w-6 text-red-600" />
          <h1 className="text-2xl font-bold">Loss Management</h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Record cash shortages, operational losses, or fraud losses separately from regular expenses.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Today&apos;s Total Losses</p>
            <p className="text-xl font-bold tabular-nums text-red-600 mt-1">
              {formatINR(todayLosses)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Monthly Losses</p>
            <p className="text-xl font-bold tabular-nums text-red-600 mt-1">
              {formatINR(monthlyLosses)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Yearly Losses</p>
            <p className="text-xl font-bold tabular-nums text-red-600 mt-1">
              {formatINR(yearlyLosses)}
            </p>
          </CardContent>
        </Card>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Record Business Loss</CardTitle>
            <CardDescription>Do not record the same loss twice if already entered as an expense.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddLoss} className="space-y-4">
              {isLocked && (
                <Alert variant="warning" className="text-xs flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>{formatISTDateDisplay(date)} is finalized &amp; locked.</span>
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="lossDate">Date</Label>
                  <Input
                    id="lossDate"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lossAmt">Amount (INR) *</Label>
                  <Input
                    id="lossAmt"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={isLocked}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lossCat">Loss Category *</Label>
                <Select
                  id="lossCat"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  disabled={isLocked}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lossDesc">Description *</Label>
                <Input
                  id="lossDesc"
                  placeholder="e.g., Cash drawer short by ₹500"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isLocked}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lossAcc">Affected Account (optional)</Label>
                <Select
                  id="lossAcc"
                  value={affectedAccountId}
                  onChange={(e) => setAffectedAccountId(e.target.value)}
                  disabled={isLocked}
                >
                  <option value="">Not specified</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="lossNotes">Notes (optional)</Label>
                <Textarea
                  id="lossNotes"
                  placeholder="Details of what happened"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={isLocked}
                />
              </div>

              <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedUnique}
                  onChange={(e) => setConfirmedUnique(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  I confirm this loss has <strong>not</strong> already been recorded as an expense or duplicate adjustment.
                </span>
              </label>

              <Button
                type="submit"
                variant="destructive"
                size="lg"
                className="w-full"
                disabled={saving || isLocked}
              >
                <Plus className="h-4 w-4" />
                {saving ? "Recording..." : "Record Loss"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Category-wise Losses</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {categoryList.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No losses recorded this year.</p>
                ) : (
                  categoryList.map(([name, val]) => (
                    <div key={name} className="flex justify-between text-sm py-1.5 border-b border-border last:border-0">
                      <span>{name}</span>
                      <span className="font-semibold tabular-nums text-red-600">{formatINR(val)}</span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Monthly Loss Trend</CardTitle>
              </CardHeader>
              <CardContent>
                {trendData.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-8 text-center">No loss trend data yet.</p>
                ) : (
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={trendData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.4} />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v: unknown) => formatINR(Number(v))} />
                        <Bar dataKey="total" fill="#dc2626" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Loss Records ({yearBounds.startDate.slice(0, 4)})</CardTitle>
              <Badge variant="secondary">{losses.length} entries</Badge>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
                </div>
              ) : losses.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">Zero losses recorded this year.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Category &amp; Description</TableHead>
                      <TableHead>Added By</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {losses.map((loss) => {
                      const locked = finalizedDates.has(loss.business_date);
                      return (
                        <TableRow key={loss.id}>
                          <TableCell className="whitespace-nowrap text-xs">
                            {formatISTDateDisplay(loss.business_date)}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{loss.description}</div>
                            <div className="text-xs text-muted-foreground">
                              {loss.category_name}
                              {loss.notes ? ` · ${loss.notes}` : ""}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <div>{memberMap[loss.created_by] ?? "Member"}</div>
                            <div>{formatISTDateTime(loss.created_at)}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold text-red-600">
                            {formatINR(loss.amount)}
                          </TableCell>
                          <TableCell className="text-right">
                            {locked ? (
                              <Lock className="h-4 w-4 text-muted-foreground inline" />
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDeleteLoss(loss)}
                              >
                                <Trash2 className="h-4 w-4 text-red-600" />
                              </Button>
                            )}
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
      </div>
    </div>
  );
}

