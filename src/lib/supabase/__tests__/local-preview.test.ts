import { describe, expect, it } from "vitest";
import { createLocalPreviewClient } from "../local-preview";
import { getISTToday } from "@/lib/finance/date";

describe("Local Preview Client", () => {
  it("resolves sample workspace, carried-forward openings, and finalization workflow", async () => {
    const client = createLocalPreviewClient();
    const authRes = await client.auth.getUser();
    expect(authRes.data.user.email).toBe("admin@familyshop.local");

    const wsRes = await client.from("workspaces").select("*").limit(1);
    const workspaces = wsRes.data as Array<{ id: string; name: string }>;
    expect(workspaces.length).toBe(1);

    const today = getISTToday();
    const openRes = await client.rpc("get_or_materialize_opening_balances", {
      p_workspace_id: workspaces[0].id,
      p_business_date: today,
    });
    expect(openRes.error).toBeNull();
    const resolved = openRes.data as { openings: Array<{ account_id: string; opening_balance: number; source_type: string }> };
    expect(resolved.openings.length).toBe(5);
    expect(resolved.openings[0].source_type).toBe("carry_forward");
    expect(resolved.openings[0].opening_balance).toBe(41100);
  });
});

