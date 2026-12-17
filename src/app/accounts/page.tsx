"use client";

import * as React from "react";
import {
  AlertCircle,
  Edit3,
  History,
  Landmark,
  Loader2,
  Plus,
  Power,
  Wrench,
} from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import { formatISTDateDisplay, getISTToday } from "@/lib/finance/date";
import { formatINR, sumMoney } from "@/lib/finance/money";
import type {
  AccountInitialBalance,
  AccountType,
  DailyClosingRecord,
  FinancialAccount,
} from "@/lib/finance/types";
import { formatAccountType } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

interface ImpactPreview {
  business_date: string;
  account_id: string;
  old_closing_balance: number;
  new_closing_balance: number;
  affected_future_openings: Array<{
    business_date: string;
    old_opening_balance: number;
    new_opening_balance: number;
  }>;
}

export default function AccountsPage() {
  return (
    <WorkspaceGate>
      <AccountsContent />
    </WorkspaceGate>
  );
}

function AccountsContent() {
  const { workspace, isAdmin, user, accounts, refreshWorkspace } = useWorkspace();
  const [loading, setLoading] = React.useState(true);
  const [initialsByAccount, setInitialsByAccount] = React.useState<Record<string, AccountInitialBalance>>({});
  const [latestBalances, setLatestBalances] = React.useState<Record<string, number>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  // Add account modal
  const [addOpen, setAddOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newType, setNewType] = React.useState<AccountType>("bank");
  const [newInitial, setNewInitial] = React.useState("0");
  const [newEffectiveDate, setNewEffectiveDate] = React.useState(getISTToday());
  const [newNotes, setNewNotes] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  // Edit account modal
  const [editTarget, setEditTarget] = React.useState<FinancialAccount | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editType, setEditType] = React.useState<AccountType>("bank");

  // History modal
  const [historyTarget, setHistoryTarget] = React.useState<FinancialAccount | null>(null);
  const [historyRows, setHistoryRows] = React.useState<DailyClosingRecord[]>([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);

  // Historical closing correction modal (Admin)
  const [correctModalOpen, setCorrectModalOpen] = React.useState(false);
  const [correctAccountId, setCorrectAccountId] = React.useState("");
  const [correctDate, setCorrectDate] = React.useState("");
  const [correctAmount, setCorrectAmount] = React.useState("");
  const [correctReason, setCorrectReason] = React.useState("");
  const [impactPreview, setImpactPreview] = React.useState<ImpactPreview | null>(null);

  const loadAccountBalances = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [initRes, openRes, closeRes] = await Promise.all([
        supabase
          .from("account_initial_balances")
          .select("*")
          .eq("workspace_id", workspace.id),
        supabase.rpc("get_or_materialize_opening_balances", {
          p_workspace_id: workspace.id,
          p_business_date: getISTToday(),
        }),
        supabase
          .from("daily_closings")
          .select("account_id, actual_closing_balance, business_date")
          .eq("workspace_id", workspace.id)
          .eq("business_date", getISTToday()),
      ]);

      const initMap: Record<string, AccountInitialBalance> = {};
      for (const row of (initRes.data as AccountInitialBalance[]) ?? []) {
        initMap[row.account_id] = row;
      }
      setInitialsByAccount(initMap);

      const balMap: Record<string, number> = {};
      const openings = (openRes.data?.openings ?? []) as Array<{
        account_id: string;
        opening_balance: number;
      }>;
      for (const o of openings) {
        balMap[o.account_id] = Number(o.opening_balance);
      }
      for (const c of closeRes.data ?? []) {
        balMap[c.account_id] = Number(c.actual_closing_balance);
      }
      setLatestBalances(balMap);
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  React.useEffect(() => {
    void loadAccountBalances();
  }, [loadAccountBalances]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("add_financial_account", {
        p_workspace_id: workspace.id,
        p_name: newName.trim(),
        p_account_type: newType,
        p_initial_balance: Number(newInitial || 0),
        p_effective_date: newEffectiveDate,
        p_notes: newNotes.trim(),
      });
      if (rpcErr) throw rpcErr;

      setAddOpen(false);
      setNewName("");
      setNewInitial("0");
      setNewNotes("");
      setSuccess("New financial account added with its initial balance.");
      await refreshWorkspace();
      await loadAccountBalances();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add account.");
    } finally {
      setSaving(false);
    }
  };

  const handleEditAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !editTarget || !user) return;
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("financial_accounts")
        .update({ name: editName.trim(), account_type: editType })
        .eq("id", editTarget.id);
      if (updErr) throw updErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "financial_account",
        entityId: editTarget.id,
        action: "account_updated",
        actorId: user.id,
        actorName: user.full_name,
        oldValues: { name: editTarget.name, account_type: editTarget.account_type },
        newValues: { name: editName.trim(), account_type: editType },
      });

      setEditTarget(null);
      setSuccess("Account updated.");
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update account.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (acc: FinancialAccount) => {
    if (!workspace || !user || !isAdmin) return;
    setError(null);
    const nextActive = !acc.is_active;
    const supabase = createSupabaseBrowserClient();
    const { error: updErr } = await supabase
      .from("financial_accounts")
      .update({
        is_active: nextActive,
        deactivated_at: nextActive ? null : new Date().toISOString(),
        deactivated_by: nextActive ? null : user.id,
      })
      .eq("id", acc.id);

    if (updErr) {
      setError(updErr.message);
      return;
    }

    await recordAuditLog({
      workspaceId: workspace.id,
      entityType: "financial_account",
      entityId: acc.id,
      action: nextActive ? "account_reactivated" : "account_deactivated",
      actorId: user.id,
      actorName: user.full_name,
      reason: nextActive ? "Account reactivated" : "Account deactivated (historical records preserved)",
    });

    setSuccess(`${acc.name} ${nextActive ? "reactivated" : "deactivated"}. Historical records remain intact.`);
    await refreshWorkspace();
    await loadAccountBalances();
  };

  const openHistory = async (acc: FinancialAccount) => {
    if (!workspace) return;
    setHistoryTarget(acc);
    setHistoryLoading(true);
    const supabase = createSupabaseBrowserClient();
    const { data } = await supabase
      .from("daily_closings")
      .select("*")
      .eq("workspace_id", workspace.id)
      .eq("account_id", acc.id)
      .order("business_date", { ascending: false })
      .limit(30);
    setHistoryRows((data as DailyClosingRecord[]) ?? []);
    setHistoryLoading(false);
  };

  const handlePreviewCorrection = async () => {
    if (!workspace || !correctAccountId || !correctDate || correctAmount === "") return;
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { data, error: rpcErr } = await supabase.rpc(
      "preview_closing_correction_impact",
      {
        p_workspace_id: workspace.id,
        p_business_date: correctDate,
        p_account_id: correctAccountId,
        p_new_closing: Number(correctAmount),
      }
    );
    if (rpcErr) {
      setError(rpcErr.message);
      setImpactPreview(null);
      return;
    }
    setImpactPreview(data as ImpactPreview);
  };

  const handleApplyCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "correct_closing_balance_and_cascade",
        {
          p_workspace_id: workspace.id,
          p_business_date: correctDate,
          p_account_id: correctAccountId,
          p_new_closing: Number(correctAmount),
          p_reason: correctReason.trim(),
        }
      );
      if (rpcErr) throw rpcErr;
      setCorrectModalOpen(false);
      setImpactPreview(null);
      setCorrectReason("");
      setSuccess(
        `Historical closing balance corrected and ${(data?.affected_records?.length ?? 0)} subsequent opening balance(s) recalculated.`
      );
      await loadAccountBalances();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply correction.");
    } finally {
      setSaving(false);
    }
  };

  const totalActiveBalance = sumMoney(
    accounts
      .filter((a) => a.is_active)
      .map((a) => latestBalances[a.id] ?? initialsByAccount[a.id]?.initial_balance ?? 0)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="h-6 w-6 text-teal-700" />
            <h1 className="text-2xl font-bold">Financial Accounts</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Each account maintains its own independent balance. Never merged into a single balance.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setCorrectAccountId(accounts[0]?.id ?? "");
                setCorrectDate(getISTToday());
                setCorrectAmount("");
                setImpactPreview(null);
                setCorrectModalOpen(true);
              }}
            >
              <Wrench className="h-4 w-4" />
              Correct Historical Balance
            </Button>
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Account
            </Button>
          </div>
        )}
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>All Business Accounts</CardTitle>
            <CardDescription>
              Active total balance: <strong className="text-foreground tabular-nums">{formatINR(totalActiveBalance)}</strong>
            </CardDescription>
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
                  <TableHead>Effective / Created</TableHead>
                  <TableHead className="text-right">Initial Balance</TableHead>
                  <TableHead className="text-right">Current Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((acc) => {
                  const init = initialsByAccount[acc.id];
                  const currBal = latestBalances[acc.id] ?? init?.initial_balance ?? 0;
                  return (
                    <TableRow key={acc.id}>
                      <TableCell className="font-semibold">{acc.name}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatAccountType(acc.account_type)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatISTDateDisplay(acc.effective_from_date)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(init?.initial_balance ?? 0)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-bold">
                        {formatINR(currBal)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={acc.is_active ? "success" : "secondary"}>
                          {acc.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void openHistory(acc)}
                            title="View account balance history"
                          >
                            <History className="h-4 w-4" />
                            History
                          </Button>
                          {isAdmin && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setEditTarget(acc);
                                  setEditName(acc.name);
                                  setEditType(
                                    (acc.account_type as string) === "upi"
                                      ? "aeps"
                                      : acc.account_type
                                  );
                                }}
                              >
                                <Edit3 className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleToggleActive(acc)}
                                title={acc.is_active ? "Deactivate account" : "Reactivate account"}
                              >
                                <Power className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add Account Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add New Financial Account"
        description="Enter its starting balance and effective date. Balances carry forward automatically from that date."
      >
        <form onSubmit={handleAddAccount} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="newAccName">Account Name</Label>
            <Input
              id="newAccName"
              placeholder="e.g., SBI Current Account / Spice Money AEPS"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="newAccType">Account Type</Label>
              <Select
                id="newAccType"
                value={newType}
                onChange={(e) => setNewType(e.target.value as AccountType)}
              >
                <option value="bank">Bank</option>
                <option value="aeps">AEPS</option>
                <option value="cash">Cash</option>
                <option value="other">Other</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="newAccInit">Initial Balance (INR)</Label>
              <Input
                id="newAccInit"
                type="number"
                step="0.01"
                value={newInitial}
                onChange={(e) => setNewInitial(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="newAccDate">Effective From Date</Label>
            <Input
              id="newAccDate"
              type="date"
              value={newEffectiveDate}
              onChange={(e) => setNewEffectiveDate(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="newAccNotes">Notes (optional)</Label>
            <Input
              id="newAccNotes"
              placeholder="Reason or account reference"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Create Account"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Account Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Account Details"
      >
        <form onSubmit={handleEditAccount} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="editAccName">Account Name</Label>
            <Input
              id="editAccName"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="editAccType">Account Type</Label>
            <Select
              id="editAccType"
              value={editType}
              onChange={(e) => setEditType(e.target.value as AccountType)}
            >
              <option value="bank">Bank</option>
              <option value="aeps">AEPS</option>
              <option value="cash">Cash</option>
              <option value="other">Other</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Account History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`${historyTarget?.name ?? ""} — Balance History`}
        maxWidth="max-w-2xl"
      >
        {historyLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
          </div>
        ) : historyRows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            No daily closing entries recorded for this account yet.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Opening</TableHead>
                <TableHead className="text-right">Closing</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {historyRows.map((row) => (
                <TableRow key={row.id ?? row.business_date}>
                  <TableCell>{formatISTDateDisplay(row.business_date)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatINR(row.opening_balance)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">
                    {formatINR(row.actual_closing_balance)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={row.is_finalized ? "success" : "secondary"}>
                      {row.is_finalized ? "Finalized" : "Draft"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Modal>

      {/* Historical Closing Balance Correction Modal (Admin) */}
      <Modal
        open={correctModalOpen}
        onClose={() => setCorrectModalOpen(false)}
        title="Correct Historical Closing Balance"
        description="Recalculates all subsequent opening balances consistently and preserves every original value in the Audit Log."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleApplyCorrection} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Account</Label>
              <Select
                value={correctAccountId}
                onChange={(e) => {
                  setCorrectAccountId(e.target.value);
                  setImpactPreview(null);
                }}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Business Date to Correct</Label>
              <Input
                type="date"
                value={correctDate}
                onChange={(e) => {
                  setCorrectDate(e.target.value);
                  setImpactPreview(null);
                }}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Corrected Closing Balance (INR)</Label>
            <div className="flex gap-2">
              <Input
                type="number"
                step="0.01"
                value={correctAmount}
                onChange={(e) => {
                  setCorrectAmount(e.target.value);
                  setImpactPreview(null);
                }}
                required
              />
              <Button type="button" variant="outline" onClick={() => void handlePreviewCorrection()}>
                Preview Impact
              </Button>
            </div>
          </div>

          {impactPreview && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                <AlertCircle className="h-4 w-4" />
                Impact Preview ({formatINR(impactPreview.old_closing_balance)} →{" "}
                {formatINR(impactPreview.new_closing_balance)})
              </div>
              {impactPreview.affected_future_openings.length === 0 ? (
                <p>No subsequent daily opening records are affected yet.</p>
              ) : (
                <div className="space-y-1">
                  <p className="font-medium">
                    Future opening balance records that will be recalculated:
                  </p>
                  {impactPreview.affected_future_openings.map((item) => (
                    <div key={item.business_date} className="flex justify-between">
                      <span>{formatISTDateDisplay(item.business_date)}</span>
                      <span className="tabular-nums">
                        {formatINR(item.old_opening_balance)} →{" "}
                        <strong>{formatINR(item.new_opening_balance)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Mandatory Reason for Correction</Label>
            <Textarea
              placeholder="Explain why this finalized closing balance is being corrected (min 5 characters)..."
              value={correctReason}
              onChange={(e) => setCorrectReason(e.target.value)}
              minLength={5}
              required
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCorrectModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || correctReason.trim().length < 5}>
              {saving ? "Applying..." : "Apply Correction & Cascade"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

