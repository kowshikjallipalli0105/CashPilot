-- ============================================================================
-- Migration 0005: Loans & Liabilities Tracking (Bank, Gold, In-Person Loans)
-- Tracks active/closed loans, collateral/gold details, interest rates,
-- and atomic principal + interest repayments with full audit logs.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.loans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  lender_name TEXT NOT NULL CHECK (char_length(trim(lender_name)) >= 1),
  loan_type TEXT NOT NULL CHECK (loan_type IN ('bank', 'gold', 'personal', 'business', 'other')),
  principal_amount NUMERIC(14,2) NOT NULL CHECK (principal_amount > 0),
  outstanding_principal NUMERIC(14,2) NOT NULL CHECK (outstanding_principal >= 0),
  interest_rate NUMERIC(5,2) CHECK (interest_rate IS NULL OR interest_rate >= 0),
  interest_period TEXT NOT NULL DEFAULT 'yearly' CHECK (interest_period IN ('yearly', 'monthly', 'none')),
  emi_amount NUMERIC(14,2) CHECK (emi_amount IS NULL OR emi_amount >= 0),
  start_date DATE NOT NULL DEFAULT public.ist_today(),
  due_date DATE,
  collateral_notes TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  closed_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_loans_workspace_status
  ON public.loans(workspace_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_loans_updated_at ON public.loans;
CREATE TRIGGER trg_loans_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.loan_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  payment_date DATE NOT NULL DEFAULT public.ist_today(),
  principal_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (principal_paid >= 0),
  interest_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (interest_paid >= 0),
  total_paid NUMERIC(14,2) GENERATED ALWAYS AS (principal_paid + interest_paid) STORED,
  paid_from_account_id UUID REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (principal_paid + interest_paid > 0)
);

CREATE INDEX IF NOT EXISTS idx_loan_payments_loan
  ON public.loan_payments(workspace_id, loan_id, payment_date DESC);

-- Enable RLS
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_payments ENABLE ROW LEVEL SECURITY;

-- Loans RLS Policies (workspace members can view and manage loans in their workspace)
CREATE POLICY loans_select_member ON public.loans
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY loans_insert_member ON public.loans
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY loans_update_member ON public.loans
  FOR UPDATE USING (public.is_workspace_member(workspace_id))
  WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY loans_delete_admin ON public.loans
  FOR DELETE USING (public.is_workspace_admin(workspace_id));

-- Loan Payments RLS Policies
CREATE POLICY loan_payments_select_member ON public.loan_payments
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY loan_payments_insert_member ON public.loan_payments
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY loan_payments_delete_member ON public.loan_payments
  FOR DELETE USING (public.is_workspace_member(workspace_id));

-- Atomic RPC: Record a Loan Payment (updates outstanding_principal & closes loan if 0)
CREATE OR REPLACE FUNCTION public.record_loan_payment(
  p_workspace_id UUID,
  p_loan_id UUID,
  p_payment_date DATE,
  p_principal_paid NUMERIC,
  p_interest_paid NUMERIC,
  p_paid_from_account_id UUID DEFAULT NULL,
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_loan public.loans%ROWTYPE;
  v_principal NUMERIC(14,2) := ROUND(COALESCE(p_principal_paid, 0), 2);
  v_interest NUMERIC(14,2) := ROUND(COALESCE(p_interest_paid, 0), 2);
  v_new_outstanding NUMERIC(14,2);
  v_new_status TEXT;
  v_payment_id UUID;
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Access denied to workspace';
  END IF;

  IF v_principal < 0 OR v_interest < 0 OR (v_principal + v_interest) <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than 0';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Member')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  SELECT * INTO v_loan
  FROM public.loans
  WHERE id = p_loan_id
    AND workspace_id = p_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan record not found';
  END IF;

  IF v_principal > v_loan.outstanding_principal THEN
    RAISE EXCEPTION 'Principal paid (%) exceeds remaining outstanding principal (%)', v_principal, v_loan.outstanding_principal;
  END IF;

  v_new_outstanding := ROUND(v_loan.outstanding_principal - v_principal, 2);
  v_new_status := CASE WHEN v_new_outstanding = 0.00 THEN 'closed' ELSE 'active' END;

  INSERT INTO public.loan_payments (
    workspace_id, loan_id, payment_date, principal_paid, interest_paid,
    paid_from_account_id, notes, created_by
  )
  VALUES (
    p_workspace_id, p_loan_id, p_payment_date, v_principal, v_interest,
    p_paid_from_account_id, COALESCE(trim(p_notes), ''), v_user_id
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.loans
  SET outstanding_principal = v_new_outstanding,
      status = v_new_status,
      closed_at = CASE WHEN v_new_status = 'closed' THEN NOW() ELSE NULL END,
      updated_by = v_user_id
  WHERE id = p_loan_id;

  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, old_values, new_values
  )
  VALUES (
    p_workspace_id,
    'loan',
    p_loan_id,
    'loan_payment_recorded',
    p_payment_date,
    v_user_id,
    COALESCE(v_user_name, 'Member'),
    COALESCE(NULLIF(trim(p_notes), ''), 'Recorded loan repayment for ' || v_loan.lender_name),
    jsonb_build_object('outstanding_principal', v_loan.outstanding_principal, 'status', v_loan.status),
    jsonb_build_object(
      'payment_id', v_payment_id,
      'principal_paid', v_principal,
      'interest_paid', v_interest,
      'outstanding_principal', v_new_outstanding,
      'status', v_new_status
    )
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'outstanding_principal', v_new_outstanding,
    'status', v_new_status
  );
END;
$$;

-- Atomic RPC: Delete/Undo a Loan Payment (restores outstanding_principal)
CREATE OR REPLACE FUNCTION public.delete_loan_payment(
  p_workspace_id UUID,
  p_payment_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_payment public.loan_payments%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_restored NUMERIC(14,2);
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Access denied to workspace';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Member')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  SELECT * INTO v_payment
  FROM public.loan_payments
  WHERE id = p_payment_id AND workspace_id = p_workspace_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan payment not found';
  END IF;

  SELECT * INTO v_loan
  FROM public.loans
  WHERE id = v_payment.loan_id AND workspace_id = p_workspace_id
  FOR UPDATE;

  v_restored := LEAST(v_loan.principal_amount, ROUND(v_loan.outstanding_principal + v_payment.principal_paid, 2));

  DELETE FROM public.loan_payments WHERE id = p_payment_id;

  UPDATE public.loans
  SET outstanding_principal = v_restored,
      status = CASE WHEN v_restored > 0 THEN 'active' ELSE 'closed' END,
      closed_at = CASE WHEN v_restored > 0 THEN NULL ELSE closed_at END,
      updated_by = v_user_id
  WHERE id = v_loan.id;

  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, old_values, new_values
  )
  VALUES (
    p_workspace_id,
    'loan',
    v_loan.id,
    'loan_payment_deleted',
    v_payment.payment_date,
    v_user_id,
    COALESCE(v_user_name, 'Member'),
    'Reversed loan payment entry for ' || v_loan.lender_name,
    jsonb_build_object('principal_paid', v_payment.principal_paid, 'interest_paid', v_payment.interest_paid),
    jsonb_build_object('outstanding_principal', v_restored)
  );

  RETURN jsonb_build_object('outstanding_principal', v_restored);
END;
$$;

-- Grants for authenticated users
GRANT SELECT, INSERT, UPDATE, DELETE ON public.loans, public.loan_payments TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_loan_payment(UUID, UUID, DATE, NUMERIC, NUMERIC, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_loan_payment(UUID, UUID) TO authenticated;

