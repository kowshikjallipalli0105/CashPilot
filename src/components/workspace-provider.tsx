"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { getSupabaseConfig } from "@/lib/supabase/env";
import { isLocalPreviewEnabled } from "@/lib/supabase/local-preview";
import type {
  FinancialAccount,
  UserRole,
  Workspace,
  WorkspaceMember,
} from "@/lib/finance/types";

interface ProfileInfo {
  id: string;
  full_name: string;
  email: string;
}

interface WorkspaceContextValue {
  loading: boolean;
  workspaceError: string | null;
  user: ProfileInfo | null;
  workspace: Workspace | null;
  role: UserRole | null;
  isAdmin: boolean;
  accounts: FinancialAccount[];
  members: WorkspaceMember[];
  memberMap: Record<string, string>;
  refreshWorkspace: () => Promise<void>;
  signOut: () => Promise<void>;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue>({
  loading: true,
  workspaceError: null,
  user: null,
  workspace: null,
  role: null,
  isAdmin: false,
  accounts: [],
  members: [],
  memberMap: {},
  refreshWorkspace: async () => {},
  signOut: async () => {},
});

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [loading, setLoading] = React.useState(true);
  const [workspaceError, setWorkspaceError] = React.useState<string | null>(null);
  const [user, setUser] = React.useState<ProfileInfo | null>(null);
  const [workspace, setWorkspace] = React.useState<Workspace | null>(null);
  const [role, setRole] = React.useState<UserRole | null>(null);
  const [accounts, setAccounts] = React.useState<FinancialAccount[]>([]);
  const [members, setMembers] = React.useState<WorkspaceMember[]>([]);

  const fetchWorkspaceData = React.useCallback(async () => {
    try {
      if (!getSupabaseConfig().isConfigured && !isLocalPreviewEnabled()) {
        setUser(null);
        setWorkspace(null);
        setRole(null);
        setAccounts([]);
        setMembers([]);
        return;
      }
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();

      if (!authUser) {
        setUser(null);
        setWorkspace(null);
        setRole(null);
        setAccounts([]);
        setMembers([]);
        return;
      }

      const { data: profileData } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .eq("id", authUser.id)
        .maybeSingle();

      setUser(
        profileData ?? {
          id: authUser.id,
          full_name: authUser.user_metadata?.full_name ?? authUser.email ?? "Family Member",
          email: authUser.email ?? "",
        }
      );

      // Find active workspace membership
      const { data: membershipRows, error: memQueryErr } = await supabase
        .from("workspace_members")
        .select("workspace_id, role, is_active")
        .eq("user_id", authUser.id)
        .eq("is_active", true)
        .limit(1);

      if (memQueryErr) {
        setWorkspaceError(memQueryErr.message);
        setWorkspace(null);
        setRole(null);
        setAccounts([]);
        setMembers([]);
        return;
      }

      const membership = membershipRows?.[0];
      if (!membership) {
        setWorkspaceError(null);
        setWorkspace(null);
        setRole(null);
        setAccounts([]);
        setMembers([]);
        return;
      }

      const [wsRes, accRes, memRes] = await Promise.all([
        supabase
          .from("workspaces")
          .select("*")
          .eq("id", membership.workspace_id)
          .single(),
        supabase
          .from("financial_accounts")
          .select("*")
          .eq("workspace_id", membership.workspace_id)
          .order("display_order", { ascending: true }),
        supabase
          .from("workspace_members")
          .select("id, workspace_id, user_id, role, display_label, is_active, created_at")
          .eq("workspace_id", membership.workspace_id)
          .order("created_at", { ascending: true }),
      ]);

      if (wsRes.error) {
        setWorkspaceError(wsRes.error.message);
        setWorkspace(null);
        return;
      }

      setWorkspaceError(null);
      setWorkspace((wsRes.data as Workspace) ?? null);
      setRole((membership.role as UserRole) ?? null);
      setAccounts((accRes.data as FinancialAccount[]) ?? []);

      const rawMembers = (memRes.data as WorkspaceMember[]) ?? [];
      if (rawMembers.length > 0) {
        const userIds = rawMembers.map((m) => m.user_id);
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name, email, phone")
          .in("id", userIds);

        const profileById: Record<string, WorkspaceMember["profile"]> = {};
        for (const p of profiles ?? []) {
          profileById[p.id] = p;
        }
        setMembers(
          rawMembers.map((m) => ({
            ...m,
            profile: profileById[m.user_id],
          }))
        );
      } else {
        setMembers([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshWorkspace = React.useCallback(async () => {
    setLoading(true);
    await fetchWorkspaceData();
  }, [fetchWorkspaceData]);

  React.useEffect(() => {
    let active = true;
    void fetchWorkspaceData().then(() => {
      if (!active) return;
    });

    if (!getSupabaseConfig().isConfigured) {
      return () => {
        active = false;
      };
    }

    const supabase = createSupabaseBrowserClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: string) => {
      if (!active) return;
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "TOKEN_REFRESHED") {
        void fetchWorkspaceData();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [fetchWorkspaceData]);

  const signOut = React.useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.push(getSupabaseConfig().isConfigured ? "/login" : "/setup");
    router.refresh();
  }, [router]);

  const memberMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) {
      map[m.user_id] =
        m.profile?.full_name || m.display_label || m.profile?.email || "Family Member";
    }
    return map;
  }, [members]);

  return (
    <WorkspaceContext.Provider
      value={{
        loading,
        workspaceError,
        user,
        workspace,
        role,
        isAdmin: role === "admin",
        accounts,
        members,
        memberMap,
        refreshWorkspace,
        signOut,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  return React.useContext(WorkspaceContext);
}

