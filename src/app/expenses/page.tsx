"use client";

import * as React from "react";
import { Download, Loader2, Lock, Plus, Receipt, Trash2 } from "lucide-react";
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
import { exportExpensesToExcel } from "@/lib/export/reports";
import type {
  DailyReport,
  ExpenseCategory,
  ExpenseRecord,
} from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

export default function ExpensesPage() {
  return (
    <WorkspaceGate>
      <ExpensesContent />
    </WorkspaceGate>
  );
}

function ExpensesContent() {
  const { workspace, user, accounts, memberMap } = useWorkspace();
  const today = getISTToday();

  const [loading, setLoading] = React.useState(true);
  const [categories, setCategories] = React.useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = React.useState<ExpenseRecord[]>([]);
  const [finalizedDates, setFinalizedDates] = React.useState<Set<string>>(new Set());

  // Entry form
  const [date, setDate] = React.useState(today);
  const [categoryId, setCategoryId] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [paidAccountId, setPaidAccountId] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  // Filters
  const [filterCategory, setFilterCategory] = React.useState("all");
  const [filterStart, setFilterStart] = React.useState(getPeriodBounds("monthly", today).startDate);
  const [filterEnd, setFilterEnd] = React.useState(getPeriodBounds("monthly", today).endDate);

  // Custom category modal
  const [catModalOpen, setCatModalOpen] = React.useState(false);
  const [newCatName, setNewCatName] = React.useState("");

  const loadData = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const yearStart = getPeriodBounds("yearly", today).startDate;

      const [catRes, expRes, rptRes] = await Promise.all([
        supabase
          .from("expense_categories")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("is_active", true)
          .order("is_default", { ascending: false })
          .order("name", { ascending: true }),
        supabase
          .from("transactions_for_expenses")
          .select("*")
          .eq("workspace_id", workspace.id)
          .gte("business_date", yearStart)
          .order("business_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("daily_reports")
          .select("business_date, status")
          .eq("workspace_id", workspace.id)
          .eq("status", "finalized"),
      ]);

      const cats = (catRes.data as ExpenseCategory[]) ?? [];
      setCategories(cats);
      if (cats.length > 0 && !categoryId) {
        setCategoryId(cats[0].id);
      }
      setExpenses((expRes.data as ExpenseRecord[]) ?? []);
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

  const isSelectedDateLocked = finalizedDates.has(date);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || isSelectedDateLocked) return;
    setError(null);
    setSuccess(null);

    const amt = Number(amount);
    if (!amt || amt <= 0) {
      setError("Please enter a valid expense amount greater than 0.");
      return;
    }

    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      setError("Please select an expense category.");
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
        paid_from_account_id: paidAccountId || null,
        created_by: user.id,
        updated_by: user.id,
      };

      const { data: inserted, error: insErr } = await supabase
        .from("transactions_for_expenses")
        .insert(payload)
        .select("*")
        .single();

      if (insErr) throw insErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "expense",
        entityId: inserted.id,
        action: "expense_added",
        businessDate: date,
        actorId: user.id,
        actorName: user.full_name,
        newValues: payload,
      });

      setAmount("");
      setDescription("");
      setNotes("");
      setSuccess(`Expense of ${formatINR(amt)} added under ${cat.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add expense.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (exp: ExpenseRecord) => {
    if (!workspace || !user || finalizedDates.has(exp.business_date)) return;
    const supabase = createSupabaseBrowserClient();
    const { error: delErr } = await supabase
      .from("transactions_for_expenses")
      .delete()
      .eq("id", exp.id);
    if (delErr) {
      setError(delErr.message);
      return;
    }

    await recordAuditLog({
      workspaceId: workspace.id,
      entityType: "expense",
      entityId: exp.id,
      action: "expense_deleted",
      businessDate: exp.business_date,
      actorId: user.id,
      actorName: user.full_name,
      oldValues: { ...exp },
    });

    await loadData();
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || !newCatName.trim()) return;
    const supabase = createSupabaseBrowserClient();
    const { data, error: catErr } = await supabase
      .from("expense_categories")
      .insert({
        workspace_id: workspace.id,
        name: newCatName.trim(),
        is_default: false,
        created_by: user.id,
      })
      .select("*")
      .single();
    if (catErr) {
      setError(catErr.message);
      return;
    }
    setNewCatName("");
    setCatModalOpen(false);
    if (data) setCategoryId(data.id);
    await loadData();
  };

  // Period Totals
  const weekBounds = getPeriodBounds("weekly", today);
  const monthBounds = getPeriodBounds("monthly", today);
  const yearBounds = getPeriodBounds("yearly", today);

  const todayTotal = sumMoney(
    expenses.filter((e) => e.business_date === today).map((e) => e.amount)
  );
  const weeklyTotal = sumMoney(
    expenses
      .filter((e) => e.business_date >= weekBounds.startDate && e.business_date <= weekBounds.endDate)
      .map((e) => e.amount)
  );
  const monthlyTotal = sumMoney(
    expenses
      .filter((e) => e.business_date >= monthBounds.startDate && e.business_date <= monthBounds.endDate)
      .map((e) => e.amount)
  );
  const yearlyTotal = sumMoney(
    expenses
      .filter((e) => e.business_date >= yearBounds.startDate && e.business_date <= yearBounds.endDate)
      .map((e) => e.amount)
  );

  // Filtered list
  const filteredExpenses = expenses.filter((e) => {
    if (filterStart && e.business_date < filterStart) return false;
    if (filterEnd && e.business_date > filterEnd) return false;
    if (filterCategory !== "all" && e.category_name !== filterCategory) return false;
    return true;
  });

  // Category breakdown for filtered range
  const categoryBreakdown: Record<string, number> = {};
  for (const exp of filteredExpenses) {
    categoryBreakdown[exp.category_name] = addMoney(
      categoryBreakdown[exp.category_name] ?? 0,
      exp.amount
    );
  }
  const breakdownList = Object.entries(categoryBreakdown).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Expense Management</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Add shop expenses anytime during the day or together at night.
          </p>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setCatModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Custom Category
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              void exportExpensesToExcel(
                workspace?.name ?? "Shop",
                filteredExpenses,
                memberMap
              )
            }
          >
            <Download className="h-4 w-4" />
            Export Excel
          </Button>
        </div>
      </div>

      {/* Period Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard label="Today's Expenses" value={formatINR(todayTotal)} />
        <SummaryCard label="Last 7 Days (Weekly)" value={formatINR(weeklyTotal)} />
        <SummaryCard label="This Month" value={formatINR(monthlyTotal)} />
        <SummaryCard label="This Year" value={formatINR(yearlyTotal)} />
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Add Expense Form */}
        <Card>
          <CardHeader>
            <CardTitle>Add New Expense</CardTitle>
            <CardDescription>Recorded with your name and timestamp</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAddExpense} className="space-y-4">
              {isSelectedDateLocked && (
                <Alert variant="warning" className="text-xs flex items-center gap-2">
                  <Lock className="h-4 w-4 shrink-0" />
                  <span>{formatISTDateDisplay(date)} is finalized &amp; locked.</span>
                </Alert>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="expDate">Date</Label>
                  <Input
                    id="expDate"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="expAmt">Amount (INR) *</Label>
                  <Input
                    id="expAmt"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    disabled={isSelectedDateLocked}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="expCat">Expense Category *</Label>
                <Select
                  id="expCat"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  disabled={isSelectedDateLocked}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="expDesc">Description *</Label>
                <Input
                  id="expDesc"
                  placeholder="e.g., Shop electricity bill, broadband recharge"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isSelectedDateLocked}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="expAcc">Paid From Account (optional)</Label>
                <Select
                  id="expAcc"
                  value={paidAccountId}
                  onChange={(e) => setPaidAccountId(e.target.value)}
                  disabled={isSelectedDateLocked}
                >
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

              <div className="space-y-1.5">
                <Label htmlFor="expNotes">Notes (optional)</Label>
                <Input
                  id="expNotes"
                  placeholder="Any extra remark"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={isSelectedDateLocked}
                />
              </div>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={saving || isSelectedDateLocked}
              >
                <Plus className="h-4 w-4" />
                {saving ? "Adding Expense..." : "Add Expense"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Category Breakdown & Expense Table */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Category-wise Breakdown (Filtered)</CardTitle>
              <CardDescription>
                Total in selected range:{" "}
                <strong className="text-red-600 dark:text-red-400 tabular-nums">
                  {formatINR(sumMoney(filteredExpenses.map((e) => e.amount)))}
                </strong>
              </CardDescription>
            </CardHeader>
            <CardContent>
              {breakdownList.length === 0 ? (
                <p className="text-sm text-muted-foreground">No expenses match the selected filters.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {breakdownList.map(([catName, total]) => (
                    <div
                      key={catName}
                      className="rounded-xl border border-border bg-muted/30 p-3"
                    >
                      <p className="text-xs text-muted-foreground truncate">{catName}</p>
                      <p className="text-base font-bold tabular-nums mt-1">{formatINR(total)}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <CardTitle>Expense History</CardTitle>
                <Badge variant="secondary">{filteredExpenses.length} entries</Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  type="date"
                  value={filterStart}
                  onChange={(e) => setFilterStart(e.target.value)}
                  aria-label="From date"
                />
                <Input
                  type="date"
                  value={filterEnd}
                  onChange={(e) => setFilterEnd(e.target.value)}
                  aria-label="To date"
                />
                <Select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  aria-label="Filter category"
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
                </div>
              ) : filteredExpenses.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">No expenses recorded in this range.</p>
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
                    {filteredExpenses.map((exp) => {
                      const locked = finalizedDates.has(exp.business_date);
                      return (
                        <TableRow key={exp.id}>
                          <TableCell className="whitespace-nowrap text-xs">
                            {formatISTDateDisplay(exp.business_date)}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{exp.description}</div>
                            <div className="text-xs text-muted-foreground">
                              {exp.category_name}
                              {exp.notes ? ` · ${exp.notes}` : ""}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            <div>{memberMap[exp.created_by] ?? "Member"}</div>
                            <div>{formatISTDateTime(exp.created_at)}</div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums font-semibold text-red-600 dark:text-red-400">
                            {formatINR(exp.amount)}
                          </TableCell>
                          <TableCell className="text-right">
                            {locked ? (
                              <Lock className="h-4 w-4 text-muted-foreground inline" />
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDeleteExpense(exp)}
                                title="Delete expense"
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

      {/* Add Custom Category Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Add Custom Expense Category"
      >
        <form onSubmit={handleAddCategory} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="customExpCat">Category Name</Label>
            <Input
              id="customExpCat"
              placeholder="e.g., Stationery, Printer Ink, Shop Repairs"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCatModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Category</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-xl font-bold tabular-nums text-red-600 dark:text-red-400 mt-1">
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

