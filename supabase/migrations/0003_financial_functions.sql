-- ============================================================================
-- Migration 0003: Atomic Financial RPC Functions
-- Handles workspace onboarding, automatic opening balance carry-forward,
-- atomic & idempotent night closing + profit ledger updates, reopening,
-- and cascading historical balance corrections with full audit logs.
-- ============================================================================

-- 1. Create a new Family Shop Workspace with default accounts, categories & Day 1 openings
CREATE OR REPLACE FUNCTION public.create_family_workspace(
  p_workspace_name TEXT,
  p_first_business_date DATE,
  p_initial_balances JSONB -- Array of { name, account_type, initial_balance }
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_workspace_id UUID;
  v_item JSONB;
  v_account_id UUID;
  v_order INTEGER := 0;
  v_cat TEXT;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF char_length(trim(COALESCE(p_workspace_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Workspace name must be at least 2 characters';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Admin')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  -- Create workspace
  INSERT INTO public.workspaces (name, created_by)
  VALUES (trim(p_workspace_name), v_user_id)
  RETURNING id INTO v_workspace_id;

  -- Add creator as admin
  INSERT INTO public.workspace_members (workspace_id, user_id, role, display_label)
  VALUES (v_workspace_id, v_user_id, 'admin', 'Owner / Admin');

  -- Seed default expense categories
  FOREACH v_cat IN ARRAY ARRAY[
    'Electricity',
    'Internet / Broadband',
    'Rent',
    'Labour / Salary',
    'Transportation',
    'Maintenance',
    'Food',
    'Other Expenses'
  ]
  LOOP
    INSERT INTO public.expense_categories (workspace_id, name, is_default, created_by)
    VALUES (v_workspace_id, v_cat, TRUE, v_user_id);
  END LOOP;

  -- Seed default loss categories
  FOREACH v_cat IN ARRAY ARRAY[
    'Cash Shortage',
    'Operational Loss',
    'Fraud-related Business Loss',
    'Other Losses'
  ]
  LOOP
    INSERT INTO public.loss_categories (workspace_id, name, is_default, created_by)
    VALUES (v_workspace_id, v_cat, TRUE, v_user_id);
  END LOOP;

  -- Create accounts and initial balances
  IF p_initial_balances IS NULL OR jsonb_array_length(p_initial_balances) = 0 THEN
    p_initial_balances := '[
      {"name":"Cash in Hand","account_type":"cash","initial_balance":0},
      {"name":"Bank Account 1","account_type":"bank","initial_balance":0},
      {"name":"Bank Account 2","account_type":"bank","initial_balance":0},
      {"name":"UPI Account","account_type":"upi","initial_balance":0},
      {"name":"Other Accounts","account_type":"other","initial_balance":0}
    ]'::JSONB;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_initial_balances)
  LOOP
    v_order := v_order + 1;
    INSERT INTO public.financial_accounts (
      workspace_id, name, account_type, is_default, is_active,
      effective_from_date, display_order, created_by
    )
    VALUES (
      v_workspace_id,
      trim(v_item ->> 'name'),
      COALESCE(v_item ->> 'account_type', 'other'),
      TRUE,
      TRUE,
      p_first_business_date,
      v_order,
      v_user_id
    )
    RETURNING id INTO v_account_id;

    INSERT INTO public.account_initial_balances (
      workspace_id, account_id, effective_date, initial_balance, notes, created_by
    )
    VALUES (
      v_workspace_id,
      v_account_id,
      p_first_business_date,
      ROUND(COALESCE((v_item ->> 'initial_balance')::NUMERIC, 0), 2),
      'First-day starting balance',
      v_user_id
    );

    INSERT INTO public.daily_openings (
      workspace_id, business_date, account_id, opening_balance,
      source_type, created_by
    )
    VALUES (
      v_workspace_id,
      p_first_business_date,
      v_account_id,
      ROUND(COALESCE((v_item ->> 'initial_balance')::NUMERIC, 0), 2),
      'initial',
      v_user_id
    );
  END LOOP;

  -- Immutable audit log
  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, new_values
  )
  VALUES (
    v_workspace_id,
    'workspace',
    v_workspace_id,
    'workspace_initialized',
    p_first_business_date,
    v_user_id,
    COALESCE(v_user_name, 'Admin'),
    'Initial workspace and Day 1 opening balances setup',
    jsonb_build_object(
      'workspace_name', trim(p_workspace_name),
      'first_business_date', p_first_business_date,
      'initial_balances', p_initial_balances
    )
  );

  RETURN v_workspace_id;
END;
$$;

-- 2. Add a new financial account later with effective date & initial balance
CREATE OR REPLACE FUNCTION public.add_financial_account(
  p_workspace_id UUID,
  p_name TEXT,
  p_account_type TEXT,
  p_initial_balance NUMERIC,
  p_effective_date DATE,
  p_notes TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_account_id UUID;
  v_max_order INTEGER;
  v_date DATE;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only workspace administrators can add financial accounts';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Admin')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  SELECT COALESCE(MAX(display_order), 0) INTO v_max_order
  FROM public.financial_accounts
  WHERE workspace_id = p_workspace_id;

  INSERT INTO public.financial_accounts (
    workspace_id, name, account_type, is_default, is_active,
    effective_from_date, display_order, created_by
  )
  VALUES (
    p_workspace_id,
    trim(p_name),
    p_account_type,
    FALSE,
    TRUE,
    p_effective_date,
    v_max_order + 1,
    v_user_id
  )
  RETURNING id INTO v_account_id;

  INSERT INTO public.account_initial_balances (
    workspace_id, account_id, effective_date, initial_balance, notes, created_by
  )
  VALUES (
    p_workspace_id,
    v_account_id,
    p_effective_date,
    ROUND(p_initial_balance, 2),
    COALESCE(p_notes, ''),
    v_user_id
  );

  -- Materialize opening balance for effective_date and any already-opened dates >= effective_date
  INSERT INTO public.daily_openings (
    workspace_id, business_date, account_id, opening_balance, source_type, created_by
  )
  VALUES (
    p_workspace_id, p_effective_date, v_account_id, ROUND(p_initial_balance, 2), 'initial', v_user_id
  )
  ON CONFLICT (workspace_id, business_date, account_id) DO NOTHING;

  FOR v_date IN
    SELECT DISTINCT business_date
    FROM public.daily_openings
    WHERE workspace_id = p_workspace_id
      AND business_date > p_effective_date
    ORDER BY business_date ASC
  LOOP
    INSERT INTO public.daily_openings (
      workspace_id, business_date, account_id, opening_balance, source_type, created_by
    )
    VALUES (
      p_workspace_id, v_date, v_account_id, ROUND(p_initial_balance, 2), 'carry_forward', v_user_id
    )
    ON CONFLICT (workspace_id, business_date, account_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, new_values
  )
  VALUES (
    p_workspace_id,
    'financial_account',
    v_account_id,
    'account_added',
    p_effective_date,
    v_user_id,
    COALESCE(v_user_name, 'Admin'),
    COALESCE(NULLIF(trim(p_notes), ''), 'Added new financial account'),
    jsonb_build_object(
      'name', trim(p_name),
      'account_type', p_account_type,
      'initial_balance', ROUND(p_initial_balance, 2),
      'effective_date', p_effective_date
    )
  );

  RETURN v_account_id;
END;
$$;

-- 3. Automatic Opening Balance Carry-Forward (Read & Materialize for a business date)
CREATE OR REPLACE FUNCTION public.get_or_materialize_opening_balances(
  p_workspace_id UUID,
  p_business_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_acc RECORD;
  v_existing RECORD;
  v_prev_closing RECORD;
  v_init RECORD;
  v_opening NUMERIC(14,2);
  v_source_type TEXT;
  v_source_date DATE;
  v_openings JSONB := '[]'::JSONB;
  v_last_finalized_date DATE;
  v_pending_dates JSONB := '[]'::JSONB;
  v_yesterday DATE := p_business_date - 1;
  v_has_yesterday_pending BOOLEAN := FALSE;
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Access denied to workspace';
  END IF;

  -- Last finalized business date before p_business_date
  SELECT MAX(business_date)
  INTO v_last_finalized_date
  FROM public.daily_reports
  WHERE workspace_id = p_workspace_id
    AND status = 'finalized'
    AND business_date < p_business_date;

  -- Materialize opening balances for every eligible account on p_business_date
  FOR v_acc IN
    SELECT fa.*
    FROM public.financial_accounts fa
    WHERE fa.workspace_id = p_workspace_id
      AND fa.effective_from_date <= p_business_date
      AND (
        fa.is_active = TRUE
        OR (fa.deactivated_at IS NOT NULL AND (fa.deactivated_at AT TIME ZONE 'Asia/Kolkata')::DATE > p_business_date)
      )
    ORDER BY fa.display_order ASC, fa.created_at ASC
  LOOP
    SELECT *
    INTO v_existing
    FROM public.daily_openings
    WHERE workspace_id = p_workspace_id
      AND business_date = p_business_date
      AND account_id = v_acc.id;

    IF FOUND THEN
      v_opening := v_existing.opening_balance;
      v_source_type := v_existing.source_type;
      v_source_date := v_existing.source_closing_date;
    ELSE
      -- Look for the most recent FINALIZED closing balance strictly prior to p_business_date
      -- Never carry forward unconfirmed / draft closings!
      SELECT dc.actual_closing_balance, dc.business_date
      INTO v_prev_closing
      FROM public.daily_closings dc
      JOIN public.daily_reports dr
        ON dr.workspace_id = dc.workspace_id
       AND dr.business_date = dc.business_date
       AND dr.status = 'finalized'
      WHERE dc.workspace_id = p_workspace_id
        AND dc.account_id = v_acc.id
        AND dc.business_date < p_business_date
        AND dc.is_finalized = TRUE
      ORDER BY dc.business_date DESC
      LIMIT 1;

      IF FOUND THEN
        v_opening := v_prev_closing.actual_closing_balance;
        v_source_type := 'carry_forward';
        v_source_date := v_prev_closing.business_date;
      ELSE
        SELECT aib.initial_balance, aib.effective_date
        INTO v_init
        FROM public.account_initial_balances aib
        WHERE aib.workspace_id = p_workspace_id
          AND aib.account_id = v_acc.id
          AND aib.effective_date <= p_business_date;

        IF FOUND THEN
          v_opening := v_init.initial_balance;
          v_source_type := 'initial';
          v_source_date := v_init.effective_date;
        ELSE
          v_opening := 0.00;
          v_source_type := 'initial';
          v_source_date := p_business_date;
        END IF;
      END IF;

      INSERT INTO public.daily_openings (
        workspace_id, business_date, account_id, opening_balance,
        source_type, source_closing_date, created_by
      )
      VALUES (
        p_workspace_id, p_business_date, v_acc.id, v_opening,
        v_source_type, v_source_date, COALESCE(v_user_id, v_acc.created_by)
      )
      ON CONFLICT (workspace_id, business_date, account_id) DO NOTHING;
    END IF;

    v_openings := v_openings || jsonb_build_object(
      'account_id', v_acc.id,
      'account_name', v_acc.name,
      'account_type', v_acc.account_type,
      'is_active', v_acc.is_active,
      'opening_balance', v_opening,
      'source_type', v_source_type,
      'source_closing_date', v_source_date
    );
  END LOOP;

  -- Detect any earlier unfinalized dates with activity (draft closings, earnings, expenses, losses, reopened reports)
  SELECT COALESCE(jsonb_agg(d ORDER BY d DESC), '[]'::JSONB)
  INTO v_pending_dates
  FROM (
    SELECT DISTINCT dt AS d
    FROM (
      SELECT business_date AS dt FROM public.daily_service_summaries
      WHERE workspace_id = p_workspace_id AND business_date < p_business_date
      UNION
      SELECT business_date AS dt FROM public.transactions_for_expenses
      WHERE workspace_id = p_workspace_id AND business_date < p_business_date
      UNION
      SELECT business_date AS dt FROM public.loss_records
      WHERE workspace_id = p_workspace_id AND business_date < p_business_date
      UNION
      SELECT business_date AS dt FROM public.daily_closings
      WHERE workspace_id = p_workspace_id AND business_date < p_business_date AND is_finalized = FALSE
      UNION
      SELECT business_date AS dt FROM public.daily_reports
      WHERE workspace_id = p_workspace_id AND business_date < p_business_date AND status <> 'finalized'
    ) candidates
    WHERE NOT EXISTS (
      SELECT 1 FROM public.daily_reports dr
      WHERE dr.workspace_id = p_workspace_id
        AND dr.business_date = candidates.dt
        AND dr.status = 'finalized'
    )
  ) pending;

  -- Also check if yesterday itself was not finalized (when prior finalized/initial data exists before yesterday)
  IF EXISTS (
    SELECT 1 FROM public.account_initial_balances
    WHERE workspace_id = p_workspace_id AND effective_date <= v_yesterday
  ) AND NOT EXISTS (
    SELECT 1 FROM public.daily_reports
    WHERE workspace_id = p_workspace_id
      AND business_date = v_yesterday
      AND status = 'finalized'
  ) THEN
    v_has_yesterday_pending := TRUE;
  END IF;

  RETURN jsonb_build_object(
    'business_date', p_business_date,
    'openings', v_openings,
    'last_finalized_date', v_last_finalized_date,
    'pending_closing_dates', v_pending_dates,
    'yesterday_not_finalized', v_has_yesterday_pending
  );
END;
$$;

-- 4. Atomic & Idempotent Night Closing + Profit Ledger Finalization
CREATE OR REPLACE FUNCTION public.finalize_daily_report(
  p_workspace_id UUID,
  p_business_date DATE,
  p_closings JSONB, -- Array of { account_id, money_received, money_paid, actual_closing_balance, discrepancy_type, discrepancy_note }
  p_expected_version INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_existing_report public.daily_reports%ROWTYPE;
  v_summary public.daily_service_summaries%ROWTYPE;
  v_total_earnings NUMERIC(14,2) := 0.00;
  v_total_expenses NUMERIC(14,2) := 0.00;
  v_total_losses NUMERIC(14,2) := 0.00;
  v_net_profit NUMERIC(14,2) := 0.00;
  v_prev_posted_profit NUMERIC(14,2) := 0.00;
  v_profit_delta NUMERIC(14,2) := 0.00;
  v_current_accumulated NUMERIC(14,2) := 0.00;
  v_new_accumulated NUMERIC(14,2) := 0.00;
  v_report_id UUID;
  v_next_version INTEGER := 1;
  v_report_number TEXT;
  v_acc RECORD;
  v_item JSONB;
  v_matched JSONB;
  v_opening NUMERIC(14,2);
  v_received NUMERIC(14,2);
  v_paid NUMERIC(14,2);
  v_expected_closing NUMERIC(14,2);
  v_actual_closing NUMERIC(14,2);
  v_discrepancy NUMERIC(14,2);
  v_disc_type TEXT;
  v_disc_note TEXT;
  v_openings_json JSONB := '[]'::JSONB;
  v_closings_json JSONB := '[]'::JSONB;
  v_recon_json JSONB := '[]'::JSONB;
  v_expense_breakdown JSONB := '[]'::JSONB;
  v_loss_breakdown JSONB := '[]'::JSONB;
  v_entry_type TEXT := 'daily_finalization';
  v_idempotency_key TEXT;
  v_next_open_date DATE;
BEGIN
  IF NOT public.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'Access denied to workspace';
  END IF;

  -- Serialize concurrent finalization attempts for the same workspace + business_date
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::TEXT || ':' || p_business_date::TEXT));

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Member')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  -- Ensure opening balances are materialized first
  PERFORM public.get_or_materialize_opening_balances(p_workspace_id, p_business_date);

  -- Check existing report status
  SELECT * INTO v_existing_report
  FROM public.daily_reports
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_report.status = 'finalized' THEN
      RAISE EXCEPTION 'Daily report for % is already finalized. An Admin must reopen it with a reason before making corrections.', p_business_date;
    END IF;
    IF p_expected_version IS NOT NULL AND v_existing_report.version <> p_expected_version THEN
      RAISE EXCEPTION 'This report was modified by another family member. Please refresh and review before finalizing.';
    END IF;
    v_next_version := v_existing_report.version + 1;
    v_report_id := v_existing_report.id;
    v_report_number := v_existing_report.report_number;
  ELSE
    v_report_number := 'RPT-' || to_char(p_business_date, 'YYYYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::TEXT, '-', ''), 1, 4));
  END IF;

  -- Daily service summary must exist
  SELECT * INTO v_summary
  FROM public.daily_service_summaries
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Daily Service Summary (AEPS & UPI earnings) must be saved before finalizing the day.';
  END IF;

  -- Validate and save closing balance for every active account effective on p_business_date
  FOR v_acc IN
    SELECT fa.*
    FROM public.financial_accounts fa
    WHERE fa.workspace_id = p_workspace_id
      AND fa.effective_from_date <= p_business_date
      AND (
        fa.is_active = TRUE
        OR (fa.deactivated_at IS NOT NULL AND (fa.deactivated_at AT TIME ZONE 'Asia/Kolkata')::DATE > p_business_date)
      )
    ORDER BY fa.display_order ASC, fa.created_at ASC
  LOOP
    SELECT elem INTO v_matched
    FROM jsonb_array_elements(p_closings) elem
    WHERE (elem ->> 'account_id')::UUID = v_acc.id
    LIMIT 1;

    IF v_matched IS NULL OR (v_matched ->> 'actual_closing_balance') IS NULL OR trim(v_matched ->> 'actual_closing_balance') = '' THEN
      RAISE EXCEPTION 'Actual night closing balance is required for account: %', v_acc.name;
    END IF;

    SELECT opening_balance INTO v_opening
    FROM public.daily_openings
    WHERE workspace_id = p_workspace_id
      AND business_date = p_business_date
      AND account_id = v_acc.id;

    v_opening := COALESCE(v_opening, 0.00);
    v_received := CASE WHEN NULLIF(trim(COALESCE(v_matched ->> 'money_received', '')), '') IS NULL THEN NULL ELSE ROUND((v_matched ->> 'money_received')::NUMERIC, 2) END;
    v_paid := CASE WHEN NULLIF(trim(COALESCE(v_matched ->> 'money_paid', '')), '') IS NULL THEN NULL ELSE ROUND((v_matched ->> 'money_paid')::NUMERIC, 2) END;
    v_actual_closing := ROUND((v_matched ->> 'actual_closing_balance')::NUMERIC, 2);

    IF v_received IS NOT NULL OR v_paid IS NOT NULL THEN
      v_expected_closing := ROUND(v_opening + COALESCE(v_received, 0.00) - COALESCE(v_paid, 0.00), 2);
      v_discrepancy := ROUND(v_actual_closing - v_expected_closing, 2);
    ELSE
      v_expected_closing := NULL;
      v_discrepancy := 0.00;
    END IF;

    v_disc_type := COALESCE(NULLIF(v_matched ->> 'discrepancy_type', ''), CASE WHEN v_discrepancy = 0 THEN 'none' ELSE 'unexplained' END);
    v_disc_note := COALESCE(v_matched ->> 'discrepancy_note', '');

    INSERT INTO public.daily_closings (
      workspace_id, business_date, account_id, opening_balance,
      money_received, money_paid, expected_closing_balance,
      actual_closing_balance, discrepancy_amount, discrepancy_type,
      discrepancy_note, is_finalized, finalized_at, finalized_by,
      created_by, updated_by
    )
    VALUES (
      p_workspace_id, p_business_date, v_acc.id, v_opening,
      v_received, v_paid, v_expected_closing,
      v_actual_closing, v_discrepancy, v_disc_type,
      v_disc_note, TRUE, NOW(), v_user_id,
      v_user_id, v_user_id
    )
    ON CONFLICT (workspace_id, business_date, account_id) DO UPDATE
      SET opening_balance = EXCLUDED.opening_balance,
          money_received = EXCLUDED.money_received,
          money_paid = EXCLUDED.money_paid,
          expected_closing_balance = EXCLUDED.expected_closing_balance,
          actual_closing_balance = EXCLUDED.actual_closing_balance,
          discrepancy_amount = EXCLUDED.discrepancy_amount,
          discrepancy_type = EXCLUDED.discrepancy_type,
          discrepancy_note = EXCLUDED.discrepancy_note,
          is_finalized = TRUE,
          finalized_at = NOW(),
          finalized_by = v_user_id,
          updated_by = v_user_id;

    v_openings_json := v_openings_json || jsonb_build_object(
      'account_id', v_acc.id,
      'account_name', v_acc.name,
      'account_type', v_acc.account_type,
      'opening_balance', v_opening
    );

    v_closings_json := v_closings_json || jsonb_build_object(
      'account_id', v_acc.id,
      'account_name', v_acc.name,
      'account_type', v_acc.account_type,
      'actual_closing_balance', v_actual_closing
    );

    v_recon_json := v_recon_json || jsonb_build_object(
      'account_id', v_acc.id,
      'account_name', v_acc.name,
      'opening_balance', v_opening,
      'money_received', v_received,
      'money_paid', v_paid,
      'expected_closing_balance', v_expected_closing,
      'actual_closing_balance', v_actual_closing,
      'discrepancy_amount', v_discrepancy,
      'discrepancy_type', v_disc_type,
      'discrepancy_note', v_disc_note
    );
  END LOOP;

  -- Accurate Profit Calculation Engine:
  -- Total Business Earnings = AEPS Commission + UPI Commission + Other Income
  v_total_earnings := ROUND(
    COALESCE(v_summary.aeps_commission, 0) +
    COALESCE(v_summary.upi_commission, 0) +
    COALESCE(v_summary.other_income, 0),
    2
  );

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_total_expenses
  FROM public.transactions_for_expenses
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_total_losses
  FROM public.loss_records
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  -- Net Profit = Total Business Earnings - Total Expenses - Total Losses
  v_net_profit := ROUND(v_total_earnings - v_total_expenses - v_total_losses, 2);

  -- Expense & Loss Category Breakdowns
  SELECT COALESCE(jsonb_agg(jsonb_build_object('category', category_name, 'amount', total_amt)), '[]'::JSONB)
  INTO v_expense_breakdown
  FROM (
    SELECT category_name, ROUND(SUM(amount), 2) AS total_amt
    FROM public.transactions_for_expenses
    WHERE workspace_id = p_workspace_id AND business_date = p_business_date
    GROUP BY category_name
    ORDER BY total_amt DESC
  ) e;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('category', category_name, 'amount', total_amt)), '[]'::JSONB)
  INTO v_loss_breakdown
  FROM (
    SELECT category_name, ROUND(SUM(amount), 2) AS total_amt
    FROM public.loss_records
    WHERE workspace_id = p_workspace_id AND business_date = p_business_date
    GROUP BY category_name
    ORDER BY total_amt DESC
  ) l;

  -- Calculate profit delta against any previously posted ledger entries for this date
  SELECT COALESCE(SUM(net_profit_delta), 0.00)
  INTO v_prev_posted_profit
  FROM public.profit_ledger
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  SELECT COALESCE(SUM(net_profit_delta), 0.00)
  INTO v_current_accumulated
  FROM public.profit_ledger
  WHERE workspace_id = p_workspace_id;

  v_profit_delta := ROUND(v_net_profit - v_prev_posted_profit, 2);
  v_new_accumulated := ROUND(v_current_accumulated + v_profit_delta, 2);

  -- Upsert daily_reports
  IF v_report_id IS NULL THEN
    INSERT INTO public.daily_reports (
      workspace_id, report_number, business_date, status,
      aeps_withdrawals, aeps_deposits, aeps_commission,
      upi_volume, upi_commission, other_income,
      total_earnings, total_expenses, total_losses,
      net_profit, accumulated_profit_snapshot,
      opening_balances_json, closing_balances_json, reconciliation_json,
      expense_breakdown_json, loss_breakdown_json,
      prepared_by, finalized_by, finalized_at, version
    )
    VALUES (
      p_workspace_id, v_report_number, p_business_date, 'finalized',
      v_summary.aeps_withdrawals, v_summary.aeps_deposits, v_summary.aeps_commission,
      v_summary.upi_payment_volume, v_summary.upi_commission, v_summary.other_income,
      v_total_earnings, v_total_expenses, v_total_losses,
      v_net_profit, v_new_accumulated,
      v_openings_json, v_closings_json, v_recon_json,
      v_expense_breakdown, v_loss_breakdown,
      COALESCE(v_summary.created_by, v_user_id), v_user_id, NOW(), 1
    )
    RETURNING id INTO v_report_id;
  ELSE
    v_entry_type := 'correction_adjustment';
    UPDATE public.daily_reports
    SET status = 'finalized',
        aeps_withdrawals = v_summary.aeps_withdrawals,
        aeps_deposits = v_summary.aeps_deposits,
        aeps_commission = v_summary.aeps_commission,
        upi_volume = v_summary.upi_payment_volume,
        upi_commission = v_summary.upi_commission,
        other_income = v_summary.other_income,
        total_earnings = v_total_earnings,
        total_expenses = v_total_expenses,
        total_losses = v_total_losses,
        net_profit = v_net_profit,
        accumulated_profit_snapshot = v_new_accumulated,
        opening_balances_json = v_openings_json,
        closing_balances_json = v_closings_json,
        reconciliation_json = v_recon_json,
        expense_breakdown_json = v_expense_breakdown,
        loss_breakdown_json = v_loss_breakdown,
        finalized_by = v_user_id,
        finalized_at = NOW(),
        version = v_next_version
    WHERE id = v_report_id;
  END IF;

  -- Post to profit_ledger idempotently (even if delta is 0 on re-finalization without profit change, only post when first time or delta <> 0)
  v_idempotency_key := p_business_date::TEXT || ':v' || v_next_version::TEXT;

  IF v_entry_type = 'daily_finalization' OR v_profit_delta <> 0.00 THEN
    INSERT INTO public.profit_ledger (
      workspace_id, business_date, daily_report_id, entry_type,
      net_profit_delta, accumulated_profit_after, reason,
      idempotency_key, created_by
    )
    VALUES (
      p_workspace_id, p_business_date, v_report_id, v_entry_type,
      v_profit_delta, v_new_accumulated,
      CASE WHEN v_entry_type = 'daily_finalization' THEN 'Daily report finalized' ELSE 'Re-finalized after reopened report correction' END,
      v_idempotency_key, v_user_id
    )
    ON CONFLICT (workspace_id, idempotency_key) DO NOTHING;
  END IF;

  -- Refresh any already-materialized future daily_openings after p_business_date (up to next finalized closing)
  FOR v_next_open_date IN
    SELECT DISTINCT business_date
    FROM public.daily_openings
    WHERE workspace_id = p_workspace_id
      AND business_date > p_business_date
    ORDER BY business_date ASC
  LOOP
    -- Stop if an intermediate date already has a finalized closing (it supersedes)
    EXIT WHEN EXISTS (
      SELECT 1 FROM public.daily_reports dr
      WHERE dr.workspace_id = p_workspace_id
        AND dr.business_date > p_business_date
        AND dr.business_date < v_next_open_date
        AND dr.status = 'finalized'
    );

    UPDATE public.daily_openings do_tbl
    SET opening_balance = dc.actual_closing_balance,
        source_type = 'carry_forward',
        source_closing_date = p_business_date
    FROM public.daily_closings dc
    WHERE dc.workspace_id = p_workspace_id
      AND dc.business_date = p_business_date
      AND dc.account_id = do_tbl.account_id
      AND do_tbl.workspace_id = p_workspace_id
      AND do_tbl.business_date = v_next_open_date;
  END LOOP;

  -- Mark service summary completed
  UPDATE public.daily_service_summaries
  SET is_completed = TRUE, updated_by = v_user_id
  WHERE workspace_id = p_workspace_id AND business_date = p_business_date;

  -- Immutable Audit Log
  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, new_values
  )
  VALUES (
    p_workspace_id,
    'daily_report',
    v_report_id,
    CASE WHEN v_entry_type = 'daily_finalization' THEN 'report_finalized' ELSE 'report_refinalized' END,
    p_business_date,
    v_user_id,
    COALESCE(v_user_name, 'Member'),
    'Night closing finalized',
    jsonb_build_object(
      'report_number', v_report_number,
      'total_earnings', v_total_earnings,
      'total_expenses', v_total_expenses,
      'total_losses', v_total_losses,
      'net_profit', v_net_profit,
      'profit_delta', v_profit_delta,
      'accumulated_profit', v_new_accumulated,
      'closing_balances', v_closings_json
    )
  );

  RETURN jsonb_build_object(
    'report_id', v_report_id,
    'report_number', v_report_number,
    'business_date', p_business_date,
    'net_profit', v_net_profit,
    'accumulated_profit', v_new_accumulated
  );
END;
$$;

-- 5. Admin Reopen Finalized Daily Report (requires reason + full audit trail)
CREATE OR REPLACE FUNCTION public.reopen_daily_report(
  p_workspace_id UUID,
  p_business_date DATE,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_report public.daily_reports%ROWTYPE;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only administrators can reopen a finalized daily report';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'A detailed correction reason (at least 5 characters) is required to reopen a finalized report';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::TEXT || ':' || p_business_date::TEXT));

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Admin')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  SELECT * INTO v_report
  FROM public.daily_reports
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No daily report found for %', p_business_date;
  END IF;

  IF v_report.status <> 'finalized' THEN
    RAISE EXCEPTION 'Report for % is not finalized', p_business_date;
  END IF;

  UPDATE public.daily_reports
  SET status = 'reopened',
      reopened_by = v_user_id,
      reopened_at = NOW(),
      reopen_reason = trim(p_reason),
      version = version + 1
  WHERE id = v_report.id;

  UPDATE public.daily_closings
  SET is_finalized = FALSE,
      updated_by = v_user_id
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, old_values, new_values
  )
  VALUES (
    p_workspace_id,
    'daily_report',
    v_report.id,
    'report_reopened',
    p_business_date,
    v_user_id,
    COALESCE(v_user_name, 'Admin'),
    trim(p_reason),
    jsonb_build_object(
      'status', v_report.status,
      'net_profit', v_report.net_profit,
      'closing_balances', v_report.closing_balances_json
    ),
    jsonb_build_object('status', 'reopened')
  );

  RETURN jsonb_build_object('report_id', v_report.id, 'status', 'reopened');
END;
$$;

-- 6. Preview Historical Closing Correction Impact (shows affected future opening records)
CREATE OR REPLACE FUNCTION public.preview_closing_correction_impact(
  p_workspace_id UUID,
  p_business_date DATE,
  p_account_id UUID,
  p_new_closing NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_closing NUMERIC(14,2);
  v_row RECORD;
  v_affected JSONB := '[]'::JSONB;
  v_next_finalized DATE;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only administrators can inspect historical balance corrections';
  END IF;

  SELECT actual_closing_balance INTO v_old_closing
  FROM public.daily_closings
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date
    AND account_id = p_account_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No closing record found for this account on %', p_business_date;
  END IF;

  -- Find the next finalized closing date after p_business_date for this account (if any),
  -- because that finalized actual closing determines openings after that later date.
  SELECT MIN(dc.business_date) INTO v_next_finalized
  FROM public.daily_closings dc
  JOIN public.daily_reports dr
    ON dr.workspace_id = dc.workspace_id AND dr.business_date = dc.business_date AND dr.status = 'finalized'
  WHERE dc.workspace_id = p_workspace_id
    AND dc.account_id = p_account_id
    AND dc.business_date > p_business_date;

  FOR v_row IN
    SELECT do_tbl.business_date, do_tbl.opening_balance
    FROM public.daily_openings do_tbl
    WHERE do_tbl.workspace_id = p_workspace_id
      AND do_tbl.account_id = p_account_id
      AND do_tbl.business_date > p_business_date
      AND (v_next_finalized IS NULL OR do_tbl.business_date <= v_next_finalized)
    ORDER BY do_tbl.business_date ASC
  LOOP
    v_affected := v_affected || jsonb_build_object(
      'business_date', v_row.business_date,
      'old_opening_balance', v_row.opening_balance,
      'new_opening_balance', ROUND(p_new_closing, 2)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'business_date', p_business_date,
    'account_id', p_account_id,
    'old_closing_balance', v_old_closing,
    'new_closing_balance', ROUND(p_new_closing, 2),
    'affected_future_openings', v_affected
  );
END;
$$;

-- 7. Execute Historical Closing Balance Correction & Cascade Subsequent Openings
CREATE OR REPLACE FUNCTION public.correct_closing_balance_and_cascade(
  p_workspace_id UUID,
  p_business_date DATE,
  p_account_id UUID,
  p_new_closing NUMERIC,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_name TEXT;
  v_closing public.daily_closings%ROWTYPE;
  v_new_closing NUMERIC(14,2) := ROUND(p_new_closing, 2);
  v_new_disc NUMERIC(14,2);
  v_next_finalized DATE;
  v_row RECORD;
  v_affected JSONB := '[]'::JSONB;
  v_account_name TEXT;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only administrators can correct finalized closing balances';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'A detailed reason (at least 5 characters) is required for historical balance corrections';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::TEXT || ':correct:' || p_account_id::TEXT));

  SELECT COALESCE(NULLIF(full_name, ''), email, 'Admin')
  INTO v_user_name
  FROM public.profiles
  WHERE id = v_user_id;

  SELECT name INTO v_account_name
  FROM public.financial_accounts
  WHERE id = p_account_id AND workspace_id = p_workspace_id;

  SELECT * INTO v_closing
  FROM public.daily_closings
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date
    AND account_id = p_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Closing record not found for account on %', p_business_date;
  END IF;

  v_new_disc := CASE
    WHEN v_closing.expected_closing_balance IS NOT NULL
      THEN ROUND(v_new_closing - v_closing.expected_closing_balance, 2)
    ELSE v_closing.discrepancy_amount
  END;

  UPDATE public.daily_closings
  SET actual_closing_balance = v_new_closing,
      discrepancy_amount = v_new_disc,
      updated_by = v_user_id
  WHERE id = v_closing.id;

  -- Update daily_reports JSON snapshot for p_business_date (closing_balances_json & reconciliation_json)
  UPDATE public.daily_reports
  SET closing_balances_json = (
        SELECT jsonb_agg(
          CASE WHEN (elem ->> 'account_id')::UUID = p_account_id
            THEN jsonb_set(elem, '{actual_closing_balance}', to_jsonb(v_new_closing))
            ELSE elem
          END
        )
        FROM jsonb_array_elements(closing_balances_json) elem
      ),
      reconciliation_json = (
        SELECT jsonb_agg(
          CASE WHEN (elem ->> 'account_id')::UUID = p_account_id
            THEN jsonb_set(
              jsonb_set(elem, '{actual_closing_balance}', to_jsonb(v_new_closing)),
              '{discrepancy_amount}', to_jsonb(v_new_disc)
            )
            ELSE elem
          END
        )
        FROM jsonb_array_elements(reconciliation_json) elem
      )
  WHERE workspace_id = p_workspace_id
    AND business_date = p_business_date;

  -- Cascade recalculated opening balances to subsequent days until next finalized closing
  SELECT MIN(dc.business_date) INTO v_next_finalized
  FROM public.daily_closings dc
  JOIN public.daily_reports dr
    ON dr.workspace_id = dc.workspace_id AND dr.business_date = dc.business_date AND dr.status = 'finalized'
  WHERE dc.workspace_id = p_workspace_id
    AND dc.account_id = p_account_id
    AND dc.business_date > p_business_date;

  FOR v_row IN
    SELECT do_tbl.id, do_tbl.business_date, do_tbl.opening_balance
    FROM public.daily_openings do_tbl
    WHERE do_tbl.workspace_id = p_workspace_id
      AND do_tbl.account_id = p_account_id
      AND do_tbl.business_date > p_business_date
      AND (v_next_finalized IS NULL OR do_tbl.business_date <= v_next_finalized)
    ORDER BY do_tbl.business_date ASC
  LOOP
    UPDATE public.daily_openings
    SET opening_balance = v_new_closing,
        source_type = 'recalculated',
        source_closing_date = p_business_date
    WHERE id = v_row.id;

    -- Also update daily_closings.opening_balance / expected_closing / discrepancy on that subsequent date
    UPDATE public.daily_closings
    SET opening_balance = v_new_closing,
        expected_closing_balance = CASE
          WHEN money_received IS NOT NULL OR money_paid IS NOT NULL
            THEN ROUND(v_new_closing + COALESCE(money_received, 0.00) - COALESCE(money_paid, 0.00), 2)
          ELSE NULL
        END,
        discrepancy_amount = CASE
          WHEN money_received IS NOT NULL OR money_paid IS NOT NULL
            THEN ROUND(actual_closing_balance - (v_new_closing + COALESCE(money_received, 0.00) - COALESCE(money_paid, 0.00)), 2)
          ELSE 0.00
        END,
        updated_by = v_user_id
    WHERE workspace_id = p_workspace_id
      AND business_date = v_row.business_date
      AND account_id = p_account_id;

    -- Update opening_balances_json snapshot in daily_reports if present
    UPDATE public.daily_reports
    SET opening_balances_json = (
      SELECT jsonb_agg(
        CASE WHEN (elem ->> 'account_id')::UUID = p_account_id
          THEN jsonb_set(elem, '{opening_balance}', to_jsonb(v_new_closing))
          ELSE elem
        END
      )
      FROM jsonb_array_elements(opening_balances_json) elem
    )
    WHERE workspace_id = p_workspace_id
      AND business_date = v_row.business_date;

    v_affected := v_affected || jsonb_build_object(
      'business_date', v_row.business_date,
      'old_opening_balance', v_row.opening_balance,
      'new_opening_balance', v_new_closing
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    workspace_id, entity_type, entity_id, action, business_date,
    actor_id, actor_name, reason, old_values, new_values, affected_records
  )
  VALUES (
    p_workspace_id,
    'daily_closing',
    v_closing.id,
    'closing_balance_corrected_and_cascaded',
    p_business_date,
    v_user_id,
    COALESCE(v_user_name, 'Admin'),
    trim(p_reason),
    jsonb_build_object(
      'account_id', p_account_id,
      'account_name', v_account_name,
      'actual_closing_balance', v_closing.actual_closing_balance
    ),
    jsonb_build_object(
      'account_id', p_account_id,
      'account_name', v_account_name,
      'actual_closing_balance', v_new_closing
    ),
    v_affected
  );

  RETURN jsonb_build_object(
    'corrected_date', p_business_date,
    'account_name', v_account_name,
    'old_closing_balance', v_closing.actual_closing_balance,
    'new_closing_balance', v_new_closing,
    'affected_records', v_affected
  );
END;
$$;

