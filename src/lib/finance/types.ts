export type UserRole = "admin" | "member";

export type AccountType = "bank" | "aeps" | "cash" | "other";

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: "Bank",
  aeps: "AEPS",
  cash: "Cash",
  other: "Other",
};

export function formatAccountType(type: string | null | undefined): string {
  if (!type) return "Other";
  if (type === "aeps" || type === "upi") return "AEPS";
  if (type in ACCOUNT_TYPE_LABELS) {
    return ACCOUNT_TYPE_LABELS[type as AccountType];
  }
  return type;
}

export type DiscrepancyType =
  | "none"
  | "customer_funds"
  | "other_deposit_withdrawal"
  | "account_transfer"
  | "unexplained";

export type ReportStatus = "draft" | "finalized" | "reopened";

export type OpeningSourceType = "initial" | "carry_forward" | "recalculated";

export interface Workspace {
  id: string;
  name: string;
  business_type: string;
  currency: "INR";
  timezone: "Asia/Kolkata";
  created_by: string;
  created_at: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  user_id: string;
  role: UserRole;
  display_label: string | null;
  is_active: boolean;
  created_at: string;
  profile?: {
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
  };
}

export interface FinancialAccount {
  id: string;
  workspace_id: string;
  name: string;
  account_type: AccountType;
  is_default: boolean;
  is_active: boolean;
  effective_from_date: string;
  deactivated_at: string | null;
  display_order: number;
  created_by: string;
  created_at: string;
}

export interface AccountInitialBalance {
  id: string;
  workspace_id: string;
  account_id: string;
  effective_date: string;
  initial_balance: string | number;
  notes: string;
  created_by: string;
  created_at: string;
}

export interface DailyOpeningItem {
  account_id: string;
  account_name: string;
  account_type: AccountType;
  is_active: boolean;
  opening_balance: string | number;
  source_type: OpeningSourceType;
  source_closing_date: string | null;
}

export interface OpeningResolutionResult {
  business_date: string;
  openings: DailyOpeningItem[];
  last_finalized_date: string | null;
  pending_closing_dates: string[];
  yesterday_not_finalized: boolean;
}

export interface DailyClosingRecord {
  id?: string;
  workspace_id?: string;
  business_date: string;
  account_id: string;
  opening_balance: string | number;
  money_received: string | number | null;
  money_paid: string | number | null;
  expected_closing_balance: string | number | null;
  actual_closing_balance: string | number;
  discrepancy_amount: string | number;
  discrepancy_type: DiscrepancyType;
  discrepancy_note: string;
  is_finalized?: boolean;
  finalized_at?: string | null;
  finalized_by?: string | null;
  created_by?: string;
  updated_by?: string | null;
}

export interface AccountTransfer {
  id: string;
  workspace_id: string;
  business_date: string;
  from_account_id: string;
  to_account_id: string;
  amount: string | number;
  notes: string;
  created_by: string;
  created_at: string;
}

export interface DailyServiceSummary {
  id?: string;
  workspace_id?: string;
  business_date: string;
  aeps_withdrawals: string | number | null;
  aeps_deposits: string | number | null;
  aeps_commission: string | number;
  upi_payment_volume: string | number | null;
  upi_commission: string | number;
  other_income: string | number;
  other_income_description: string;
  total_earnings?: string | number;
  is_completed?: boolean;
  created_by?: string;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ExpenseCategory {
  id: string;
  workspace_id: string;
  name: string;
  is_default: boolean;
  is_active: boolean;
}

export interface ExpenseRecord {
  id: string;
  workspace_id: string;
  business_date: string;
  category_id: string | null;
  category_name: string;
  amount: string | number;
  description: string;
  notes: string;
  paid_from_account_id: string | null;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LossCategory {
  id: string;
  workspace_id: string;
  name: string;
  is_default: boolean;
  is_active: boolean;
}

export interface LossRecord {
  id: string;
  workspace_id: string;
  business_date: string;
  category_id: string | null;
  category_name: string;
  amount: string | number;
  description: string;
  notes: string;
  affected_account_id: string | null;
  confirmed_not_duplicate_expense: boolean;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CategoryAmount {
  category: string;
  amount: number;
}

export interface DailyReport {
  id: string;
  workspace_id: string;
  report_number: string;
  business_date: string;
  status: ReportStatus;
  aeps_withdrawals: string | number | null;
  aeps_deposits: string | number | null;
  aeps_commission: string | number;
  upi_volume: string | number | null;
  upi_commission: string | number;
  other_income: string | number;
  total_earnings: string | number;
  total_expenses: string | number;
  total_losses: string | number;
  net_profit: string | number;
  accumulated_profit_snapshot: string | number;
  opening_balances_json: Array<{
    account_id: string;
    account_name: string;
    account_type: AccountType;
    opening_balance: number;
  }>;
  closing_balances_json: Array<{
    account_id: string;
    account_name: string;
    account_type: AccountType;
    actual_closing_balance: number;
  }>;
  reconciliation_json: Array<{
    account_id: string;
    account_name: string;
    opening_balance: number;
    money_received: number | null;
    money_paid: number | null;
    expected_closing_balance: number | null;
    actual_closing_balance: number;
    discrepancy_amount: number;
    discrepancy_type: DiscrepancyType;
    discrepancy_note: string;
  }>;
  expense_breakdown_json: CategoryAmount[];
  loss_breakdown_json: CategoryAmount[];
  prepared_by: string;
  finalized_by: string | null;
  finalized_at: string | null;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ProfitLedgerEntry {
  id: string;
  workspace_id: string;
  business_date: string;
  daily_report_id: string;
  entry_type: "daily_finalization" | "correction_adjustment";
  net_profit_delta: string | number;
  accumulated_profit_after: string | number;
  reason: string;
  idempotency_key: string;
  created_by: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  workspace_id: string;
  entity_type: string;
  entity_id: string | null;
  action: string;
  business_date: string | null;
  actor_id: string;
  actor_name: string;
  reason: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  affected_records: Array<Record<string, unknown>> | null;
  created_at: string;
}

export type LoanType = "bank" | "gold" | "personal" | "business" | "other";

export type LoanDirection = "taken" | "given";

export type LoanInterestPeriod = "yearly" | "monthly" | "none";

export type LoanStatus = "active" | "closed";

export interface LoanRecord {
  id: string;
  workspace_id: string;
  direction: LoanDirection;
  lender_name: string;
  counterparty_phone: string;
  loan_type: LoanType;
  principal_amount: string | number;
  outstanding_principal: string | number;
  interest_rate: string | number | null;
  interest_period: LoanInterestPeriod;
  emi_amount: string | number | null;
  start_date: string;
  due_date: string | null;
  collateral_notes: string;
  notes: string;
  status: LoanStatus;
  closed_at: string | null;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoanPaymentRecord {
  id: string;
  workspace_id: string;
  loan_id: string;
  payment_date: string;
  principal_paid: string | number;
  interest_paid: string | number;
  total_paid?: string | number;
  paid_from_account_id: string | null;
  notes: string;
  created_by: string;
  created_at: string;
}

