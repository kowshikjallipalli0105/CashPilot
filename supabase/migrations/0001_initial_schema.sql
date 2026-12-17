-- ============================================================================
-- Family Shop Financial Management System (AEPS & UPI Services)
-- Migration 0001: Core Normalized PostgreSQL Schema
-- Currency: INR (NUMERIC(14,2) — never floating point)
-- Timezone: Asia/Kolkata (IST)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper function: current business date in Asia/Kolkata
CREATE OR REPLACE FUNCTION public.ist_today()
RETURNS DATE
LANGUAGE SQL
STABLE
AS $$
  SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
$$;

-- Helper trigger function: auto-update updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. Profiles (mirrors auth.users)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. Workspaces (one shared business workspace per family shop)
CREATE TABLE public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  business_type TEXT NOT NULL DEFAULT 'AEPS & UPI Digital Services',
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (timezone = 'Asia/Kolkata'),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_workspaces_updated_at
  BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Workspace Members (Admin & Member roles)
CREATE TABLE public.workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  display_label TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  invited_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, user_id)
);

CREATE INDEX idx_workspace_members_user ON public.workspace_members(user_id) WHERE is_active = TRUE;

CREATE TRIGGER trg_workspace_members_updated_at
  BEFORE UPDATE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Workspace Invitations (for inviting parents / family members by email)
CREATE TABLE public.workspace_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  display_label TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  invited_by UUID NOT NULL REFERENCES auth.users(id),
  accepted_by UUID REFERENCES auth.users(id),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, email)
);

-- 5. Financial Accounts (Cash in Hand, Bank Accounts, UPI Account, Custom)
CREATE TABLE public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1),
  account_type TEXT NOT NULL CHECK (account_type IN ('bank', 'aeps', 'cash', 'other')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from_date DATE NOT NULL DEFAULT public.ist_today(),
  deactivated_at TIMESTAMPTZ,
  deactivated_by UUID REFERENCES auth.users(id),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, name)
);

CREATE INDEX idx_financial_accounts_workspace ON public.financial_accounts(workspace_id, is_active, display_order);

CREATE TRIGGER trg_financial_accounts_updated_at
  BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Account Initial Balances (First-day starting balance or newly added account initial balance)
CREATE TABLE public.account_initial_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE CASCADE,
  effective_date DATE NOT NULL,
  initial_balance NUMERIC(14,2) NOT NULL,
  notes TEXT DEFAULT '',
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, account_id)
);

-- 7. Daily Opening Balances (auto-populated from previous finalized closing or initial balance)
CREATE TABLE public.daily_openings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  opening_balance NUMERIC(14,2) NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('initial', 'carry_forward', 'recalculated')),
  source_closing_date DATE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, business_date, account_id)
);

CREATE INDEX idx_daily_openings_lookup ON public.daily_openings(workspace_id, business_date);

CREATE TRIGGER trg_daily_openings_updated_at
  BEFORE UPDATE ON public.daily_openings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. Daily Closing Balances & Per-Account Reconciliation
CREATE TABLE public.daily_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  opening_balance NUMERIC(14,2) NOT NULL,
  money_received NUMERIC(14,2),
  money_paid NUMERIC(14,2),
  expected_closing_balance NUMERIC(14,2),
  actual_closing_balance NUMERIC(14,2) NOT NULL,
  discrepancy_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discrepancy_type TEXT NOT NULL DEFAULT 'none'
    CHECK (discrepancy_type IN ('none', 'customer_funds', 'other_deposit_withdrawal', 'account_transfer', 'unexplained')),
  discrepancy_note TEXT DEFAULT '',
  is_finalized BOOLEAN NOT NULL DEFAULT FALSE,
  finalized_at TIMESTAMPTZ,
  finalized_by UUID REFERENCES auth.users(id),
  created_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, business_date, account_id)
);

CREATE INDEX idx_daily_closings_lookup ON public.daily_closings(workspace_id, business_date, is_finalized);
CREATE INDEX idx_daily_closings_account_date ON public.daily_closings(workspace_id, account_id, business_date DESC) WHERE is_finalized = TRUE;

CREATE TRIGGER trg_daily_closings_updated_at
  BEFORE UPDATE ON public.daily_closings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 9. Account Transfers (inter-account movements; NOT income or expense)
CREATE TABLE public.account_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  from_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  to_account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  notes TEXT DEFAULT '',
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_account_id <> to_account_id)
);

CREATE INDEX idx_account_transfers_date ON public.account_transfers(workspace_id, business_date);

-- 10. Daily Service Summaries (Aggregate AEPS, UPI, Other Income)
CREATE TABLE public.daily_service_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  aeps_withdrawals NUMERIC(14,2) CHECK (aeps_withdrawals IS NULL OR aeps_withdrawals >= 0),
  aeps_deposits NUMERIC(14,2) CHECK (aeps_deposits IS NULL OR aeps_deposits >= 0),
  aeps_commission NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (aeps_commission >= 0),
  upi_payment_volume NUMERIC(14,2) CHECK (upi_payment_volume IS NULL OR upi_payment_volume >= 0),
  upi_commission NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (upi_commission >= 0),
  other_income NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (other_income >= 0),
  other_income_description TEXT DEFAULT '',
  total_earnings NUMERIC(14,2) GENERATED ALWAYS AS (aeps_commission + upi_commission + other_income) STORED,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, business_date)
);

CREATE INDEX idx_daily_service_summaries_date ON public.daily_service_summaries(workspace_id, business_date DESC);

CREATE TRIGGER trg_daily_service_summaries_updated_at
  BEFORE UPDATE ON public.daily_service_summaries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 11. Expense Categories
CREATE TABLE public.expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, name)
);

-- 12. Expenses (transactions_for_expenses)
CREATE TABLE public.transactions_for_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  category_id UUID REFERENCES public.expense_categories(id) ON DELETE SET NULL,
  category_name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  paid_from_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_expenses_workspace_date ON public.transactions_for_expenses(workspace_id, business_date DESC);

CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.transactions_for_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 13. Loss Categories
CREATE TABLE public.loss_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 1),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, name)
);

-- 14. Loss Records
CREATE TABLE public.loss_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  category_id UUID REFERENCES public.loss_categories(id) ON DELETE SET NULL,
  category_name TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL DEFAULT '',
  notes TEXT DEFAULT '',
  affected_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  confirmed_not_duplicate_expense BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_loss_records_workspace_date ON public.loss_records(workspace_id, business_date DESC);

CREATE TRIGGER trg_loss_records_updated_at
  BEFORE UPDATE ON public.loss_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 15. Daily Reports (official finalized daily financial report & lock state)
CREATE TABLE public.daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  report_number TEXT NOT NULL,
  business_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized', 'reopened')),
  aeps_withdrawals NUMERIC(14,2),
  aeps_deposits NUMERIC(14,2),
  aeps_commission NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  upi_volume NUMERIC(14,2),
  upi_commission NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  other_income NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_earnings NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_expenses NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  total_losses NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  net_profit NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  accumulated_profit_snapshot NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  opening_balances_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  closing_balances_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  reconciliation_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  expense_breakdown_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  loss_breakdown_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  prepared_by UUID NOT NULL REFERENCES auth.users(id),
  finalized_by UUID REFERENCES auth.users(id),
  finalized_at TIMESTAMPTZ,
  reopened_by UUID REFERENCES auth.users(id),
  reopened_at TIMESTAMPTZ,
  reopen_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, business_date),
  UNIQUE (workspace_id, report_number)
);

CREATE INDEX idx_daily_reports_date ON public.daily_reports(workspace_id, business_date DESC);

CREATE TRIGGER trg_daily_reports_updated_at
  BEFORE UPDATE ON public.daily_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 16. Profit Ledger (separate immutable profit ledger with idempotency)
CREATE TABLE public.profit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  daily_report_id UUID NOT NULL REFERENCES public.daily_reports(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('daily_finalization', 'correction_adjustment')),
  net_profit_delta NUMERIC(14,2) NOT NULL,
  accumulated_profit_after NUMERIC(14,2) NOT NULL,
  reason TEXT DEFAULT '',
  idempotency_key TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX idx_profit_ledger_workspace ON public.profit_ledger(workspace_id, created_at DESC);

-- 17. Audit Logs (immutable append-only audit history)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  business_date DATE,
  actor_id UUID NOT NULL REFERENCES auth.users(id),
  actor_name TEXT NOT NULL DEFAULT '',
  reason TEXT DEFAULT '',
  old_values JSONB,
  new_values JSONB,
  affected_records JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_workspace_time ON public.audit_logs(workspace_id, created_at DESC);
CREATE INDEX idx_audit_logs_business_date ON public.audit_logs(workspace_id, business_date DESC);

-- Auto-create profile & auto-accept workspace invitations on auth.users signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, ''), '@', 1),
    'Family Member'
  );

  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (NEW.id, v_name, COALESCE(NEW.email, ''), NEW.phone)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = CASE WHEN public.profiles.full_name = '' THEN EXCLUDED.full_name ELSE public.profiles.full_name END;

  -- Claim any pending workspace invitations matching this email
  IF NEW.email IS NOT NULL THEN
    INSERT INTO public.workspace_members (workspace_id, user_id, role, display_label, invited_by)
    SELECT wi.workspace_id, NEW.id, wi.role, wi.display_label, wi.invited_by
    FROM public.workspace_invitations wi
    WHERE lower(wi.email) = lower(NEW.email)
      AND wi.status = 'pending'
    ON CONFLICT (workspace_id, user_id) DO NOTHING;

    UPDATE public.workspace_invitations
    SET status = 'accepted',
        accepted_by = NEW.id,
        accepted_at = NOW()
    WHERE lower(email) = lower(NEW.email)
      AND status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

