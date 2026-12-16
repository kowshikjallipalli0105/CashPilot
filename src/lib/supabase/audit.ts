import { createSupabaseBrowserClient } from "./client";

export async function recordAuditLog(params: {
  workspaceId: string;
  entityType: string;
  entityId?: string | null;
  action: string;
  businessDate?: string | null;
  actorId: string;
  actorName: string;
  reason?: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  affectedRecords?: Array<Record<string, unknown>> | null;
}) {
  const supabase = createSupabaseBrowserClient();
  const { error } = await supabase.from("audit_logs").insert({
    workspace_id: params.workspaceId,
    entity_type: params.entityType,
    entity_id: params.entityId ?? null,
    action: params.action,
    business_date: params.businessDate ?? null,
    actor_id: params.actorId,
    actor_name: params.actorName,
    reason: params.reason ?? "",
    old_values: params.oldValues ?? null,
    new_values: params.newValues ?? null,
    affected_records: params.affectedRecords ?? null,
  });
  if (error) {
    console.error("Failed to record audit log:", error.message);
  }
}

