-- ============================================================================
-- Migration 0002: Row Level Security (RLS) Policies
-- Ensures strict workspace isolation, role-based access (admin vs member),
-- finalized-day lock enforcement at the database level, and immutable audit/profit ledgers.
-- ============================================================================

-- Helper: check if current auth user is an active member of workspace
CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = auth.uid()
      AND wm.is_active = TRUE
  );
$$;

-- Helper: check if current auth user is an active admin of workspace
CREATE OR REPLACE FUNCTION public.is_workspace_admin(p_workspace_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = auth.uid()
      AND wm.role = 'admin'
      AND wm.is_active = TRUE
  );
$$;

-- Helper: check if a business date is currently finalized (locked)
CREATE OR REPLACE FUNCTION public.is_business_date_finalized(p_workspace_id UUID, p_business_date DATE)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.daily_reports dr
    WHERE dr.workspace_id = p_workspace_id
      AND dr.business_date = p_business_date
      AND dr.status = 'finalized'
  );
$$;

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_initial_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_service_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions_for_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loss_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loss_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: users can view profiles of fellow workspace members and edit their own
CREATE POLICY profiles_select_workspace ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.workspace_members me
      JOIN public.workspace_members them ON them.workspace_id = me.workspace_id
      WHERE me.user_id = auth.uid()
        AND me.is_active = TRUE
        AND them.user_id = public.profiles.id
    )
  );

CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- Workspaces
CREATE POLICY workspaces_select_member ON public.workspaces
  FOR SELECT USING (public.is_workspace_member(id));

CREATE POLICY workspaces_update_admin ON public.workspaces
  FOR UPDATE USING (public.is_workspace_admin(id))
  WITH CHECK (public.is_workspace_admin(id));

-- Workspace Members
CREATE POLICY workspace_members_select_member ON public.workspace_members
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_members_insert_admin ON public.workspace_members
  FOR INSERT WITH CHECK (public.is_workspace_admin(workspace_id));

CREATE POLICY workspace_members_update_admin ON public.workspace_members
  FOR UPDATE USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Workspace Invitations
CREATE POLICY workspace_invitations_select_member ON public.workspace_invitations
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY workspace_invitations_insert_admin ON public.workspace_invitations
  FOR INSERT WITH CHECK (public.is_workspace_admin(workspace_id));

CREATE POLICY workspace_invitations_update_admin ON public.workspace_invitations
  FOR UPDATE USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Financial Accounts
CREATE POLICY financial_accounts_select_member ON public.financial_accounts
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY financial_accounts_insert_admin ON public.financial_accounts
  FOR INSERT WITH CHECK (public.is_workspace_admin(workspace_id));

CREATE POLICY financial_accounts_update_admin ON public.financial_accounts
  FOR UPDATE USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Account Initial Balances
CREATE POLICY account_initial_balances_select_member ON public.account_initial_balances
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY account_initial_balances_admin_write ON public.account_initial_balances
  FOR INSERT WITH CHECK (public.is_workspace_admin(workspace_id));

-- Daily Openings (read-only to clients; mutated via atomic RPC functions)
CREATE POLICY daily_openings_select_member ON public.daily_openings
  FOR SELECT USING (public.is_workspace_member(workspace_id));

-- Daily Closings (editable by members ONLY when the business date is not finalized)
CREATE POLICY daily_closings_select_member ON public.daily_closings
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY daily_closings_insert_member ON public.daily_closings
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
    AND is_finalized = FALSE
  );

CREATE POLICY daily_closings_update_member ON public.daily_closings
  FOR UPDATE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
    AND is_finalized = FALSE
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
    AND is_finalized = FALSE
  );

-- Account Transfers (editable only when day is not finalized)
CREATE POLICY account_transfers_select_member ON public.account_transfers
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY account_transfers_insert_member ON public.account_transfers
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY account_transfers_delete_member ON public.account_transfers
  FOR DELETE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

-- Daily Service Summaries (editable only when day is not finalized)
CREATE POLICY daily_service_summaries_select_member ON public.daily_service_summaries
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY daily_service_summaries_insert_member ON public.daily_service_summaries
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY daily_service_summaries_update_member ON public.daily_service_summaries
  FOR UPDATE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

-- Expense Categories
CREATE POLICY expense_categories_select_member ON public.expense_categories
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY expense_categories_insert_member ON public.expense_categories
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY expense_categories_update_admin ON public.expense_categories
  FOR UPDATE USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Expenses (transactions_for_expenses)
CREATE POLICY expenses_select_member ON public.transactions_for_expenses
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY expenses_insert_member ON public.transactions_for_expenses
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY expenses_update_member ON public.transactions_for_expenses
  FOR UPDATE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY expenses_delete_member ON public.transactions_for_expenses
  FOR DELETE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

-- Loss Categories
CREATE POLICY loss_categories_select_member ON public.loss_categories
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY loss_categories_insert_member ON public.loss_categories
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY loss_categories_update_admin ON public.loss_categories
  FOR UPDATE USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Loss Records
CREATE POLICY loss_records_select_member ON public.loss_records
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY loss_records_insert_member ON public.loss_records
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY loss_records_update_member ON public.loss_records
  FOR UPDATE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  )
  WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

CREATE POLICY loss_records_delete_member ON public.loss_records
  FOR DELETE USING (
    public.is_workspace_member(workspace_id)
    AND NOT public.is_business_date_finalized(workspace_id, business_date)
  );

-- Daily Reports (read by members; mutations via atomic RPCs)
CREATE POLICY daily_reports_select_member ON public.daily_reports
  FOR SELECT USING (public.is_workspace_member(workspace_id));

-- Profit Ledger (read-only for members; strictly mutated by finalize_daily_report RPC)
CREATE POLICY profit_ledger_select_member ON public.profit_ledger
  FOR SELECT USING (public.is_workspace_member(workspace_id));

-- Audit Logs (append-only: select & insert for workspace members, NEVER update or delete)
CREATE POLICY audit_logs_select_member ON public.audit_logs
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY audit_logs_insert_member ON public.audit_logs
  FOR INSERT WITH CHECK (
    public.is_workspace_member(workspace_id)
    AND actor_id = auth.uid()
  );

-- Explicit privileges for authenticated role (RLS enforces row-level access)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

