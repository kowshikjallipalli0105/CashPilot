"use client";

import * as React from "react";
import { History, Loader2, Settings, UserPlus, Users } from "lucide-react";
import { WorkspaceGate } from "@/components/workspace-gate";
import { useWorkspace } from "@/components/workspace-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { recordAuditLog } from "@/lib/supabase/audit";
import { formatISTDateDisplay, formatISTDateTime } from "@/lib/finance/date";
import type { AuditLogEntry, UserRole } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/data-display";

interface Invitation {
  id: string;
  email: string;
  role: UserRole;
  display_label: string | null;
  status: "pending" | "accepted" | "revoked";
  created_at: string;
}

export default function SettingsAndAuditPage() {
  return (
    <WorkspaceGate>
      <SettingsContent />
    </WorkspaceGate>
  );
}

function SettingsContent() {
  const { workspace, user, isAdmin, members, refreshWorkspace } = useWorkspace();
  const [shopName, setShopName] = React.useState(workspace?.name ?? "");
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<UserRole>("member");
  const [inviteLabel, setInviteLabel] = React.useState("");
  const [invitations, setInvitations] = React.useState<Invitation[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const loadSettingsData = React.useCallback(async () => {
    if (!workspace) return;
    try {
      const supabase = createSupabaseBrowserClient();
      const [invRes, logRes] = await Promise.all([
        supabase
          .from("workspace_invitations")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("audit_logs")
          .select("*")
          .eq("workspace_id", workspace.id)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      setShopName(workspace.name);
      setInvitations((invRes.data as Invitation[]) ?? []);
      setAuditLogs((logRes.data as AuditLogEntry[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  React.useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  const handleRenameShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || !isAdmin) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updErr } = await supabase
        .from("workspaces")
        .update({ name: shopName.trim() })
        .eq("id", workspace.id);
      if (updErr) throw updErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "workspace",
        entityId: workspace.id,
        action: "workspace_renamed",
        actorId: user.id,
        actorName: user.full_name,
        oldValues: { name: workspace.name },
        newValues: { name: shopName.trim() },
      });

      await refreshWorkspace();
      setSuccess("Shop name updated.");
      await loadSettingsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update shop settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !user || !isAdmin) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const cleanEmail = inviteEmail.trim().toLowerCase();
      const { error: insErr } = await supabase
        .from("workspace_invitations")
        .upsert(
          {
            workspace_id: workspace.id,
            email: cleanEmail,
            role: inviteRole,
            display_label: inviteLabel.trim() || null,
            status: "pending",
            invited_by: user.id,
          },
          { onConflict: "workspace_id,email" }
        );
      if (insErr) throw insErr;

      await recordAuditLog({
        workspaceId: workspace.id,
        entityType: "workspace_invitation",
        action: "family_member_invited",
        actorId: user.id,
        actorName: user.full_name,
        newValues: { email: cleanEmail, role: inviteRole },
      });

      setInviteEmail("");
      setInviteLabel("");
      setSuccess(
        `Invitation saved for ${cleanEmail}. When they sign up with this email, they will automatically join this shop workspace!`
      );
      await loadSettingsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to invite family member.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMemberRole = async (memberId: string, nextRole: UserRole) => {
    if (!workspace || !user || !isAdmin) return;
    const supabase = createSupabaseBrowserClient();
    const { error: updErr } = await supabase
      .from("workspace_members")
      .update({ role: nextRole })
      .eq("id", memberId);
    if (updErr) {
      setError(updErr.message);
      return;
    }
    await recordAuditLog({
      workspaceId: workspace.id,
      entityType: "workspace_member",
      entityId: memberId,
      action: "member_role_changed",
      actorId: user.id,
      actorName: user.full_name,
      newValues: { role: nextRole },
    });
    await refreshWorkspace();
    await loadSettingsData();
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Settings className="h-6 w-6 text-teal-700" />
          <h1 className="text-2xl font-bold">Family Team, Settings &amp; Audit History</h1>
        </div>
        <p className="text-sm text-muted-foreground mt-1">
          Manage family access roles and inspect the complete immutable audit trail.
        </p>
      </div>

      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Family Members */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-teal-700" />
              <CardTitle>Family Workspace Members</CardTitle>
            </div>
            <CardDescription>
              All active members access the same shop data in real time across devices
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">
                      {m.profile?.full_name || m.profile?.email || "Family Member"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.profile?.email}
                      {m.display_label ? ` · ${m.display_label}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {isAdmin && m.user_id !== user?.id ? (
                      <Select
                        value={m.role}
                        onChange={(e) =>
                          void handleToggleMemberRole(m.id, e.target.value as UserRole)
                        }
                        className="h-8 w-28 text-xs"
                      >
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </Select>
                    ) : (
                      <Badge variant={m.role === "admin" ? "default" : "secondary"}>
                        {m.role}
                      </Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {isAdmin && (
              <form onSubmit={handleInviteMember} className="pt-3 border-t border-border space-y-3">
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  <UserPlus className="h-4 w-4 text-teal-700" />
                  Invite Parent or Family Member
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    type="email"
                    placeholder="parent@example.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                  <Input
                    placeholder="Label (e.g., Dad / Mom)"
                    value={inviteLabel}
                    onChange={(e) => setInviteLabel(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  >
                    <option value="member">Member (Daily entry &amp; closing)</option>
                    <option value="admin">Admin (Full access &amp; corrections)</option>
                  </Select>
                  <Button type="submit" disabled={saving}>
                    Invite
                  </Button>
                </div>
              </form>
            )}

            {invitations.length > 0 && (
              <div className="pt-2 space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Invitations</p>
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between text-xs rounded-lg bg-muted/40 px-3 py-2"
                  >
                    <span>
                      {inv.email} ({inv.role})
                    </span>
                    <Badge variant={inv.status === "accepted" ? "success" : "secondary"}>
                      {inv.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Shop Settings */}
        <Card>
          <CardHeader>
            <CardTitle>Shop Settings</CardTitle>
            <CardDescription>
              Currency: INR (₹) · Timezone: Asia/Kolkata (IST)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleRenameShop} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="wsName">Business / Shop Name</Label>
                <Input
                  id="wsName"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  disabled={!isAdmin}
                  required
                />
              </div>
              {isAdmin && (
                <Button type="submit" disabled={saving}>
                  Save Shop Name
                </Button>
              )}
            </form>

            <div className="rounded-xl bg-muted/40 p-4 text-xs space-y-1.5 text-muted-foreground">
              <p className="font-semibold text-foreground">Security &amp; Audit Guarantees</p>
              <p>• Row Level Security isolates your shop data strictly to invited family members.</p>
              <p>• Monetary values are stored using PostgreSQL NUMERIC(14,2) — never floating point.</p>
              <p>• Finalized days are locked at the database level against accidental edits.</p>
              <p>• Every opening, closing, correction, and reopening is recorded permanently below.</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Immutable Audit History */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-teal-700" />
            <CardTitle>Immutable Audit History</CardTitle>
          </div>
          <CardDescription>
            Append-only log of opening balance changes, closing balance changes, account additions,
            corrections, report reopening, and finalizations
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
            </div>
          ) : auditLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit events recorded yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp (IST)</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Business Date</TableHead>
                  <TableHead>Reason / Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs whitespace-nowrap">
                      {formatISTDateTime(log.created_at)}
                    </TableCell>
                    <TableCell className="text-xs font-medium">{log.actor_name}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {formatISTDateDisplay(log.business_date)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-md">
                      <div>{log.reason || "—"}</div>
                      {log.affected_records && log.affected_records.length > 0 && (
                        <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                          Recalculated {log.affected_records.length} subsequent opening record(s).
                        </div>
                      )}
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

