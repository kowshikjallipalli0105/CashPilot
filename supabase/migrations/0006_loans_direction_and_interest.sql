-- ============================================================================
-- Migration 0006: Support Loans Given by Shop Owner + Counterparty Contact
-- Adds `direction` ('taken' | 'given') and optional `counterparty_phone` to `loans`.
-- Existing loans default cleanly to 'taken'.
-- ============================================================================

ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'taken'
  CHECK (direction IN ('taken', 'given'));

ALTER TABLE public.loans
  ADD COLUMN IF NOT EXISTS counterparty_phone TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_loans_workspace_direction_status
  ON public.loans(workspace_id, direction, status, created_at DESC);

-- Update record_loan_payment wording to reflect both 'taken' (repayment) and 'given' (collection)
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
  v_action_desc TEXT;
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
    RAISE EXCEPTION 'Principal amount (%) exceeds remaining balance (%)', v_principal, v_loan.outstanding_principal;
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

  v_action_desc := CASE
    WHEN v_loan.direction = 'given' THEN 'Recorded loan collection from ' || v_loan.lender_name
    ELSE 'Recorded loan repayment for ' || v_loan.lender_name
  END;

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
    COALESCE(NULLIF(trim(p_notes), ''), v_action_desc),
    jsonb_build_object('outstanding_principal', v_loan.outstanding_principal, 'status', v_loan.status, 'direction', v_loan.direction),
    jsonb_build_object(
      'payment_id', v_payment_id,
      'principal_paid', v_principal,
      'interest_paid', v_interest,
      'outstanding_principal', v_new_outstanding,
      'status', v_new_status,
      'direction', v_loan.direction
    )
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'outstanding_principal', v_new_outstanding,
    'status', v_new_status
  );
END;
$$;

