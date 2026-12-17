-- ============================================================================
-- Migration 0007: Update Financial Account Types to bank, aeps, cash, other
-- Replaces 'upi' account_type with 'aeps' and migrates any existing rows.
-- ============================================================================

ALTER TABLE public.financial_accounts
  DROP CONSTRAINT IF EXISTS financial_accounts_account_type_check;

UPDATE public.financial_accounts
SET account_type = 'aeps'
WHERE account_type = 'upi';

ALTER TABLE public.financial_accounts
  ADD CONSTRAINT financial_accounts_account_type_check
  CHECK (account_type IN ('bank', 'aeps', 'cash', 'other'));
