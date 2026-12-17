import { getISTToday, shiftDateString } from "@/lib/finance/date";
import {
  calculateAccountReconciliation,
  calculateDailyProfit,
  cascadeHistoricalClosingCorrection,
  computeLoanPaymentEffect,
  computeProfitLedgerUpdate,
  resolveOpeningBalancesForDate,
} from "@/lib/finance/engine";
import { addMoney, roundMoney, sumMoney } from "@/lib/finance/money";
import type {
  AccountInitialBalance,
  AccountTransfer,
  AuditLogEntry,
  DailyClosingRecord,
  DailyReport,
  DailyServiceSummary,
  DiscrepancyType,
  ExpenseCategory,
  ExpenseRecord,
  FinancialAccount,
  LoanPaymentRecord,
  LoanRecord,
  LossCategory,
  LossRecord,
  ProfitLedgerEntry,
  UserRole,
  Workspace,
  WorkspaceMember,
} from "@/lib/finance/types";

export const LOCAL_PREVIEW_COOKIE = "fsf_local_preview";
const STORAGE_KEY = "fsf_local_preview_db_v1";

interface LocalProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
}

interface LocalInvitation {
  id: string;
  workspace_id: string;
  email: string;
  role: UserRole;
  display_label: string | null;
  status: "pending" | "accepted" | "revoked";
  invited_by: string;
  created_at: string;
}

interface DailyOpeningRow {
  id: string;
  workspace_id: string;
  business_date: string;
  account_id: string;
  opening_balance: number;
  source_type: "initial" | "carry_forward" | "recalculated";
  source_closing_date: string | null;
  created_by: string;
  created_at: string;
}

interface LocalPreviewDB {
  currentUserId: string;
  profiles: LocalProfile[];
  workspaces: Workspace[];
  workspace_members: WorkspaceMember[];
  workspace_invitations: LocalInvitation[];
  financial_accounts: FinancialAccount[];
  account_initial_balances: AccountInitialBalance[];
  daily_openings: DailyOpeningRow[];
  daily_closings: DailyClosingRecord[];
  account_transfers: AccountTransfer[];
  daily_service_summaries: DailyServiceSummary[];
  expense_categories: ExpenseCategory[];
  transactions_for_expenses: ExpenseRecord[];
  loss_categories: LossCategory[];
  loss_records: LossRecord[];
  daily_reports: DailyReport[];
  profit_ledger: ProfitLedgerEntry[];
  audit_logs: AuditLogEntry[];
  loans: LoanRecord[];
  loan_payments: LoanPaymentRecord[];
}

function uid(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isLocalPreviewEnabled(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((c) => c.trim().startsWith(`${LOCAL_PREVIEW_COOKIE}=1`));
}

export function enableLocalPreviewCookie() {
  if (typeof document !== "undefined") {
    document.cookie = `${LOCAL_PREVIEW_COOKIE}=1; path=/; max-age=86400; SameSite=Lax`;
  }
}

export function disableLocalPreviewCookie() {
  if (typeof document !== "undefined") {
    document.cookie = `${LOCAL_PREVIEW_COOKIE}=; path=/; max-age=0`;
  }
}

function createSamplePreviewDB(freshEmpty = false): LocalPreviewDB {
  const today = getISTToday();
  const dayMinus2 = shiftDateString(today, -2);
  const dayMinus1 = shiftDateString(today, -1);

  const adminId = "user-admin-demo";
  const parentId = "user-parent-demo";
  const wsId = "ws-demo-1";

  const profiles: LocalProfile[] = [
    { id: adminId, full_name: "Aarav Sharma (You)", email: "admin@familyshop.local", phone: null },
    { id: parentId, full_name: "Rajesh Sharma (Dad)", email: "dad@familyshop.local", phone: null },
  ];

  if (freshEmpty) {
    return {
      currentUserId: adminId,
      profiles,
      workspaces: [],
      workspace_members: [],
      workspace_invitations: [],
      financial_accounts: [],
      account_initial_balances: [],
      daily_openings: [],
      daily_closings: [],
      account_transfers: [],
      daily_service_summaries: [],
      expense_categories: [],
      transactions_for_expenses: [],
      loss_categories: [],
      loss_records: [],
      daily_reports: [],
      profit_ledger: [],
      audit_logs: [],
      loans: [],
      loan_payments: [],
    };
  }

  const accCash = "acc-cash";
  const accBank1 = "acc-bank1";
  const accBank2 = "acc-bank2";
  const accUpi = "acc-upi";
  const accOther = "acc-other";

  const accounts: FinancialAccount[] = [
    { id: accCash, workspace_id: wsId, name: "Cash in Hand", account_type: "cash", is_default: true, is_active: true, effective_from_date: dayMinus2, deactivated_at: null, display_order: 1, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: accBank1, workspace_id: wsId, name: "Bank Account 1", account_type: "bank", is_default: true, is_active: true, effective_from_date: dayMinus2, deactivated_at: null, display_order: 2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: accBank2, workspace_id: wsId, name: "Bank Account 2", account_type: "bank", is_default: true, is_active: true, effective_from_date: dayMinus2, deactivated_at: null, display_order: 3, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: accUpi, workspace_id: wsId, name: "UPI Account", account_type: "upi", is_default: true, is_active: true, effective_from_date: dayMinus2, deactivated_at: null, display_order: 4, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: accOther, workspace_id: wsId, name: "Other Accounts", account_type: "other", is_default: true, is_active: true, effective_from_date: dayMinus2, deactivated_at: null, display_order: 5, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
  ];

  const initials: AccountInitialBalance[] = [
    { id: "init-1", workspace_id: wsId, account_id: accCash, effective_date: dayMinus2, initial_balance: 35000, notes: "Day 1 cash", created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "init-2", workspace_id: wsId, account_id: accBank1, effective_date: dayMinus2, initial_balance: 120000, notes: "SBI settlement", created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "init-3", workspace_id: wsId, account_id: accBank2, effective_date: dayMinus2, initial_balance: 45000, notes: "HDFC backup", created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "init-4", workspace_id: wsId, account_id: accUpi, effective_date: dayMinus2, initial_balance: 18500, notes: "PhonePe/GPay", created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "init-5", workspace_id: wsId, account_id: accOther, effective_date: dayMinus2, initial_balance: 5000, notes: "Wallet float", created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
  ];

  const expenseCategories: ExpenseCategory[] = [
    "Electricity",
    "Internet / Broadband",
    "Rent",
    "Labour / Salary",
    "Transportation",
    "Maintenance",
    "Food",
    "Other Expenses",
  ].map((name, i) => ({
    id: `ecat-${i + 1}`,
    workspace_id: wsId,
    name,
    is_default: true,
    is_active: true,
  }));

  const lossCategories: LossCategory[] = [
    "Cash Shortage",
    "Operational Loss",
    "Fraud-related Business Loss",
    "Other Losses",
  ].map((name, i) => ({
    id: `lcat-${i + 1}`,
    workspace_id: wsId,
    name,
    is_default: true,
    is_active: true,
  }));

  // 2 finalized past days so charts, carry-forward, and reports look real immediately
  const daily_openings: DailyOpeningRow[] = [
    { id: "do-1", workspace_id: wsId, business_date: dayMinus2, account_id: accCash, opening_balance: 35000, source_type: "initial", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "do-2", workspace_id: wsId, business_date: dayMinus2, account_id: accBank1, opening_balance: 120000, source_type: "initial", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "do-3", workspace_id: wsId, business_date: dayMinus2, account_id: accBank2, opening_balance: 45000, source_type: "initial", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "do-4", workspace_id: wsId, business_date: dayMinus2, account_id: accUpi, opening_balance: 18500, source_type: "initial", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    { id: "do-5", workspace_id: wsId, business_date: dayMinus2, account_id: accOther, opening_balance: 5000, source_type: "initial", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus2}T09:00:00Z` },
    // dayMinus1 carried forward from dayMinus2
    { id: "do-6", workspace_id: wsId, business_date: dayMinus1, account_id: accCash, opening_balance: 38200, source_type: "carry_forward", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus1}T08:00:00Z` },
    { id: "do-7", workspace_id: wsId, business_date: dayMinus1, account_id: accBank1, opening_balance: 124500, source_type: "carry_forward", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus1}T08:00:00Z` },
    { id: "do-8", workspace_id: wsId, business_date: dayMinus1, account_id: accBank2, opening_balance: 45000, source_type: "carry_forward", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus1}T08:00:00Z` },
    { id: "do-9", workspace_id: wsId, business_date: dayMinus1, account_id: accUpi, opening_balance: 19750, source_type: "carry_forward", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus1}T08:00:00Z` },
    { id: "do-10", workspace_id: wsId, business_date: dayMinus1, account_id: accOther, opening_balance: 5300, source_type: "carry_forward", source_closing_date: dayMinus2, created_by: adminId, created_at: `${dayMinus1}T08:00:00Z` },
  ];

  const daily_closings: DailyClosingRecord[] = [
    // dayMinus2 finalized
    { id: "dc-1", workspace_id: wsId, business_date: dayMinus2, account_id: accCash, opening_balance: 35000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 38200, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus2}T21:30:00Z`, finalized_by: adminId, created_by: adminId },
    { id: "dc-2", workspace_id: wsId, business_date: dayMinus2, account_id: accBank1, opening_balance: 120000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 124500, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus2}T21:30:00Z`, finalized_by: adminId, created_by: adminId },
    { id: "dc-3", workspace_id: wsId, business_date: dayMinus2, account_id: accBank2, opening_balance: 45000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 45000, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus2}T21:30:00Z`, finalized_by: adminId, created_by: adminId },
    { id: "dc-4", workspace_id: wsId, business_date: dayMinus2, account_id: accUpi, opening_balance: 18500, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 19750, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus2}T21:30:00Z`, finalized_by: adminId, created_by: adminId },
    { id: "dc-5", workspace_id: wsId, business_date: dayMinus2, account_id: accOther, opening_balance: 5000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 5300, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus2}T21:30:00Z`, finalized_by: adminId, created_by: adminId },
    // dayMinus1 finalized
    { id: "dc-6", workspace_id: wsId, business_date: dayMinus1, account_id: accCash, opening_balance: 38200, money_received: 75000, money_paid: 72100, expected_closing_balance: 41100, actual_closing_balance: 41100, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus1}T21:40:00Z`, finalized_by: parentId, created_by: parentId },
    { id: "dc-7", workspace_id: wsId, business_date: dayMinus1, account_id: accBank1, opening_balance: 124500, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 128900, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus1}T21:40:00Z`, finalized_by: parentId, created_by: parentId },
    { id: "dc-8", workspace_id: wsId, business_date: dayMinus1, account_id: accBank2, opening_balance: 45000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 45000, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus1}T21:40:00Z`, finalized_by: parentId, created_by: parentId },
    { id: "dc-9", workspace_id: wsId, business_date: dayMinus1, account_id: accUpi, opening_balance: 19750, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 21400, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus1}T21:40:00Z`, finalized_by: parentId, created_by: parentId },
    { id: "dc-10", workspace_id: wsId, business_date: dayMinus1, account_id: accOther, opening_balance: 5300, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 5450, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "", is_finalized: true, finalized_at: `${dayMinus1}T21:40:00Z`, finalized_by: parentId, created_by: parentId },
  ];

  const daily_service_summaries: DailyServiceSummary[] = [
    {
      id: "sum-1",
      workspace_id: wsId,
      business_date: dayMinus2,
      aeps_withdrawals: 145000,
      aeps_deposits: 32000,
      aeps_commission: 1650,
      upi_payment_volume: 68000,
      upi_commission: 520,
      other_income: 280,
      other_income_description: "Electricity bill & printout charges",
      total_earnings: 2450,
      is_completed: true,
      created_by: adminId,
      updated_by: adminId,
      created_at: `${dayMinus2}T20:00:00Z`,
      updated_at: `${dayMinus2}T20:00:00Z`,
    },
    {
      id: "sum-2",
      workspace_id: wsId,
      business_date: dayMinus1,
      aeps_withdrawals: 182000,
      aeps_deposits: 41000,
      aeps_commission: 2140,
      upi_payment_volume: 94000,
      upi_commission: 710,
      other_income: 350,
      other_income_description: "PAN service & mobile recharge margin",
      total_earnings: 3200,
      is_completed: true,
      created_by: parentId,
      updated_by: parentId,
      created_at: `${dayMinus1}T20:30:00Z`,
      updated_at: `${dayMinus1}T20:30:00Z`,
    },
  ];

  const transactions_for_expenses: ExpenseRecord[] = [
    {
      id: "exp-1",
      workspace_id: wsId,
      business_date: dayMinus2,
      category_id: "ecat-2",
      category_name: "Internet / Broadband",
      amount: 699,
      description: "Fiber broadband monthly plan",
      notes: "Paid via UPI",
      paid_from_account_id: accUpi,
      created_by: adminId,
      updated_by: adminId,
      created_at: `${dayMinus2}T14:15:00Z`,
      updated_at: `${dayMinus2}T14:15:00Z`,
    },
    {
      id: "exp-2",
      workspace_id: wsId,
      business_date: dayMinus1,
      category_id: "ecat-7",
      category_name: "Food",
      amount: 240,
      description: "Evening tea & snacks for shop",
      notes: "",
      paid_from_account_id: accCash,
      created_by: parentId,
      updated_by: parentId,
      created_at: `${dayMinus1}T17:10:00Z`,
      updated_at: `${dayMinus1}T17:10:00Z`,
    },
    {
      id: "exp-3",
      workspace_id: wsId,
      business_date: today,
      category_id: "ecat-1",
      category_name: "Electricity",
      amount: 450,
      description: "Shop meter recharge",
      notes: "Morning entry",
      paid_from_account_id: accCash,
      created_by: parentId,
      updated_by: parentId,
      created_at: `${today}T10:30:00Z`,
      updated_at: `${today}T10:30:00Z`,
    },
  ];

  const loss_records: LossRecord[] = [
    {
      id: "loss-1",
      workspace_id: wsId,
      business_date: dayMinus1,
      category_id: "lcat-1",
      category_name: "Cash Shortage",
      amount: 100,
      description: "Minor cash drawer shortage",
      notes: "Verified at closing",
      affected_account_id: accCash,
      confirmed_not_duplicate_expense: true,
      created_by: parentId,
      updated_by: parentId,
      created_at: `${dayMinus1}T21:15:00Z`,
      updated_at: `${dayMinus1}T21:15:00Z`,
    },
  ];

  const daily_reports: DailyReport[] = [
    {
      id: "rpt-1",
      workspace_id: wsId,
      report_number: `RPT-${dayMinus2.replace(/-/g, "")}-A101`,
      business_date: dayMinus2,
      status: "finalized",
      aeps_withdrawals: 145000,
      aeps_deposits: 32000,
      aeps_commission: 1650,
      upi_volume: 68000,
      upi_commission: 520,
      other_income: 280,
      total_earnings: 2450,
      total_expenses: 699,
      total_losses: 0,
      net_profit: 1751,
      accumulated_profit_snapshot: 1751,
      opening_balances_json: [
        { account_id: accCash, account_name: "Cash in Hand", account_type: "cash", opening_balance: 35000 },
        { account_id: accBank1, account_name: "Bank Account 1", account_type: "bank", opening_balance: 120000 },
        { account_id: accBank2, account_name: "Bank Account 2", account_type: "bank", opening_balance: 45000 },
        { account_id: accUpi, account_name: "UPI Account", account_type: "upi", opening_balance: 18500 },
        { account_id: accOther, account_name: "Other Accounts", account_type: "other", opening_balance: 5000 },
      ],
      closing_balances_json: [
        { account_id: accCash, account_name: "Cash in Hand", account_type: "cash", actual_closing_balance: 38200 },
        { account_id: accBank1, account_name: "Bank Account 1", account_type: "bank", actual_closing_balance: 124500 },
        { account_id: accBank2, account_name: "Bank Account 2", account_type: "bank", actual_closing_balance: 45000 },
        { account_id: accUpi, account_name: "UPI Account", account_type: "upi", actual_closing_balance: 19750 },
        { account_id: accOther, account_name: "Other Accounts", account_type: "other", actual_closing_balance: 5300 },
      ],
      reconciliation_json: [
        { account_id: accCash, account_name: "Cash in Hand", opening_balance: 35000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 38200, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accBank1, account_name: "Bank Account 1", opening_balance: 120000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 124500, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accBank2, account_name: "Bank Account 2", opening_balance: 45000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 45000, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accUpi, account_name: "UPI Account", opening_balance: 18500, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 19750, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accOther, account_name: "Other Accounts", opening_balance: 5000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 5300, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
      ],
      expense_breakdown_json: [{ category: "Internet / Broadband", amount: 699 }],
      loss_breakdown_json: [],
      prepared_by: adminId,
      finalized_by: adminId,
      finalized_at: `${dayMinus2}T21:30:00Z`,
      reopened_by: null,
      reopened_at: null,
      reopen_reason: null,
      version: 1,
      created_at: `${dayMinus2}T21:30:00Z`,
      updated_at: `${dayMinus2}T21:30:00Z`,
    },
    {
      id: "rpt-2",
      workspace_id: wsId,
      report_number: `RPT-${dayMinus1.replace(/-/g, "")}-B204`,
      business_date: dayMinus1,
      status: "finalized",
      aeps_withdrawals: 182000,
      aeps_deposits: 41000,
      aeps_commission: 2140,
      upi_volume: 94000,
      upi_commission: 710,
      other_income: 350,
      total_earnings: 3200,
      total_expenses: 240,
      total_losses: 100,
      net_profit: 2860,
      accumulated_profit_snapshot: 4611,
      opening_balances_json: [
        { account_id: accCash, account_name: "Cash in Hand", account_type: "cash", opening_balance: 38200 },
        { account_id: accBank1, account_name: "Bank Account 1", account_type: "bank", opening_balance: 124500 },
        { account_id: accBank2, account_name: "Bank Account 2", account_type: "bank", opening_balance: 45000 },
        { account_id: accUpi, account_name: "UPI Account", account_type: "upi", opening_balance: 19750 },
        { account_id: accOther, account_name: "Other Accounts", account_type: "other", opening_balance: 5300 },
      ],
      closing_balances_json: [
        { account_id: accCash, account_name: "Cash in Hand", account_type: "cash", actual_closing_balance: 41100 },
        { account_id: accBank1, account_name: "Bank Account 1", account_type: "bank", actual_closing_balance: 128900 },
        { account_id: accBank2, account_name: "Bank Account 2", account_type: "bank", actual_closing_balance: 45000 },
        { account_id: accUpi, account_name: "UPI Account", account_type: "upi", actual_closing_balance: 21400 },
        { account_id: accOther, account_name: "Other Accounts", account_type: "other", actual_closing_balance: 5450 },
      ],
      reconciliation_json: [
        { account_id: accCash, account_name: "Cash in Hand", opening_balance: 38200, money_received: 75000, money_paid: 72100, expected_closing_balance: 41100, actual_closing_balance: 41100, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accBank1, account_name: "Bank Account 1", opening_balance: 124500, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 128900, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accBank2, account_name: "Bank Account 2", opening_balance: 45000, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 45000, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accUpi, account_name: "UPI Account", opening_balance: 19750, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 21400, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
        { account_id: accOther, account_name: "Other Accounts", opening_balance: 5300, money_received: null, money_paid: null, expected_closing_balance: null, actual_closing_balance: 5450, discrepancy_amount: 0, discrepancy_type: "none", discrepancy_note: "" },
      ],
      expense_breakdown_json: [{ category: "Food", amount: 240 }],
      loss_breakdown_json: [{ category: "Cash Shortage", amount: 100 }],
      prepared_by: parentId,
      finalized_by: parentId,
      finalized_at: `${dayMinus1}T21:40:00Z`,
      reopened_by: null,
      reopened_at: null,
      reopen_reason: null,
      version: 1,
      created_at: `${dayMinus1}T21:40:00Z`,
      updated_at: `${dayMinus1}T21:40:00Z`,
    },
  ];

  const profit_ledger: ProfitLedgerEntry[] = [
    {
      id: "pl-1",
      workspace_id: wsId,
      business_date: dayMinus2,
      daily_report_id: "rpt-1",
      entry_type: "daily_finalization",
      net_profit_delta: 1751,
      accumulated_profit_after: 1751,
      reason: "Daily report finalized",
      idempotency_key: `${dayMinus2}:v1`,
      created_by: adminId,
      created_at: `${dayMinus2}T21:30:00Z`,
    },
    {
      id: "pl-2",
      workspace_id: wsId,
      business_date: dayMinus1,
      daily_report_id: "rpt-2",
      entry_type: "daily_finalization",
      net_profit_delta: 2860,
      accumulated_profit_after: 4611,
      reason: "Daily report finalized",
      idempotency_key: `${dayMinus1}:v1`,
      created_by: parentId,
      created_at: `${dayMinus1}T21:40:00Z`,
    },
  ];

  const audit_logs: AuditLogEntry[] = [
    {
      id: "aud-1",
      workspace_id: wsId,
      entity_type: "workspace",
      entity_id: wsId,
      action: "workspace_initialized",
      business_date: dayMinus2,
      actor_id: adminId,
      actor_name: "Aarav Sharma (You)",
      reason: "Initial shop workspace and Day 1 opening balances",
      old_values: null,
      new_values: { workspace_name: "Sharma Digital Seva & AEPS Kendra" },
      affected_records: null,
      created_at: `${dayMinus2}T09:00:00Z`,
    },
    {
      id: "aud-2",
      workspace_id: wsId,
      entity_type: "daily_report",
      entity_id: "rpt-2",
      action: "report_finalized",
      business_date: dayMinus1,
      actor_id: parentId,
      actor_name: "Rajesh Sharma (Dad)",
      reason: "Night closing finalized",
      old_values: null,
      new_values: { net_profit: 2860, accumulated_profit: 4611 },
      affected_records: null,
      created_at: `${dayMinus1}T21:40:00Z`,
    },
  ];

  return {
    currentUserId: adminId,
    profiles,
    workspaces: [
      {
        id: wsId,
        name: "Sharma Digital Seva & AEPS Kendra",
        business_type: "AEPS & UPI Digital Services",
        currency: "INR",
        timezone: "Asia/Kolkata",
        created_by: adminId,
        created_at: `${dayMinus2}T09:00:00Z`,
      },
    ],
    workspace_members: [
      {
        id: "wm-1",
        workspace_id: wsId,
        user_id: adminId,
        role: "admin",
        display_label: "Owner / Admin",
        is_active: true,
        created_at: `${dayMinus2}T09:00:00Z`,
      },
      {
        id: "wm-2",
        workspace_id: wsId,
        user_id: parentId,
        role: "member",
        display_label: "Dad",
        is_active: true,
        created_at: `${dayMinus2}T09:05:00Z`,
      },
    ],
    workspace_invitations: [],
    financial_accounts: accounts,
    account_initial_balances: initials,
    daily_openings,
    daily_closings,
    account_transfers: [],
    daily_service_summaries,
    expense_categories: expenseCategories,
    transactions_for_expenses,
    loss_categories: lossCategories,
    loss_records,
    daily_reports,
    profit_ledger,
    audit_logs,
    loans: [
      {
        id: "loan-1",
        workspace_id: wsId,
        direction: "taken",
        lender_name: "SBI Gold Loan",
        counterparty_phone: "",
        loan_type: "gold",
        principal_amount: 100000,
        outstanding_principal: 75000,
        interest_rate: 9.25,
        interest_period: "yearly",
        emi_amount: 5500,
        start_date: shiftDateString(today, -30),
        due_date: shiftDateString(today, 30),
        collateral_notes: "22g Gold Chain",
        notes: "Working capital float for AEPS counter",
        status: "active",
        closed_at: null,
        created_by: adminId,
        updated_by: adminId,
        created_at: `${dayMinus2}T09:10:00Z`,
        updated_at: `${dayMinus1}T11:00:00Z`,
      },
      {
        id: "loan-2",
        workspace_id: wsId,
        direction: "taken",
        lender_name: "Suresh (Hand Loan)",
        counterparty_phone: "9876543210",
        loan_type: "personal",
        principal_amount: 25000,
        outstanding_principal: 25000,
        interest_rate: 2,
        interest_period: "monthly",
        emi_amount: null,
        start_date: shiftDateString(today, -15),
        due_date: shiftDateString(today, 15),
        collateral_notes: "No collateral",
        notes: "Short-term cash support",
        status: "active",
        closed_at: null,
        created_by: adminId,
        updated_by: adminId,
        created_at: `${dayMinus1}T12:00:00Z`,
        updated_at: `${dayMinus1}T12:00:00Z`,
      },
      {
        id: "loan-3",
        workspace_id: wsId,
        direction: "given",
        lender_name: "Vikram Traders",
        counterparty_phone: "9123456780",
        loan_type: "personal",
        principal_amount: 40000,
        outstanding_principal: 40000,
        interest_rate: 2,
        interest_period: "monthly",
        emi_amount: null,
        start_date: shiftDateString(today, -30),
        due_date: shiftDateString(today, 30),
        collateral_notes: "Promissory note",
        notes: "Loan given by shop owner",
        status: "active",
        closed_at: null,
        created_by: adminId,
        updated_by: adminId,
        created_at: `${dayMinus1}T14:00:00Z`,
        updated_at: `${dayMinus1}T14:00:00Z`,
      },
    ],
    loan_payments: [
      {
        id: "lpay-1",
        workspace_id: wsId,
        loan_id: "loan-1",
        payment_date: dayMinus1,
        principal_paid: 25000,
        interest_paid: 1200,
        total_paid: 26200,
        paid_from_account_id: accBank1,
        notes: "Initial part repayment",
        created_by: adminId,
        created_at: `${dayMinus1}T11:00:00Z`,
      },
    ],
  };
}

function readPreviewDB(): LocalPreviewDB {
  if (typeof window === "undefined") return createSamplePreviewDB(false);
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    const initial = createSamplePreviewDB(false);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }
  return JSON.parse(raw) as LocalPreviewDB;
}

function writePreviewDB(db: LocalPreviewDB) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  }
}

export function resetLocalPreviewDB(mode: "sample" | "fresh") {
  const db = createSamplePreviewDB(mode === "fresh");
  writePreviewDB(db);
}

export function switchLocalPreviewRole(role: UserRole) {
  const db = readPreviewDB();
  db.currentUserId = role === "admin" ? "user-admin-demo" : "user-parent-demo";
  writePreviewDB(db);
}

export function getLocalPreviewUserRole(): UserRole {
  const db = readPreviewDB();
  return db.currentUserId === "user-parent-demo" ? "member" : "admin";
}

type TableName = keyof Omit<LocalPreviewDB, "currentUserId">;

class LocalQueryBuilder {
  private table: TableName;
  private filters: Array<(row: Record<string, unknown>) => boolean> = [];
  private orders: Array<{ col: string; asc: boolean }> = [];
  private maxRows: number | null = null;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: unknown = null;
  private onConflictCols: string[] = [];
  private expectSingle: "none" | "single" | "maybeSingle" = "none";

  constructor(table: TableName) {
    this.table = table;
  }

  select(_columns?: string) {
    void _columns;
    return this;
  }

  insert(data: unknown) {
    this.op = "insert";
    this.payload = data;
    return this;
  }

  update(data: unknown) {
    this.op = "update";
    this.payload = data;
    return this;
  }

  upsert(data: unknown, opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = data;
    this.onConflictCols = (opts?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((r) => r[col] === val);
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") >= String(val ?? ""));
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push((r) => String(r[col] ?? "") <= String(val ?? ""));
    return this;
  }

  in(col: string, vals: unknown[]) {
    const set = new Set(vals);
    this.filters.push((r) => set.has(r[col]));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, asc: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  single() {
    this.expectSingle = "single";
    return this;
  }

  maybeSingle() {
    this.expectSingle = "maybeSingle";
    return this;
  }

  private execute(): { data: unknown; error: { message: string } | null } {
    const db = readPreviewDB();
    const rows = db[this.table] as unknown as Array<Record<string, unknown>>;
    const now = new Date().toISOString();

    if (this.op === "insert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const inserted = items.map((item) => ({
        id: uid(this.table.slice(0, 3)),
        created_at: now,
        updated_at: now,
        ...(item as Record<string, unknown>),
      }));
      rows.push(...inserted);
      writePreviewDB(db);
      const out = Array.isArray(this.payload) ? inserted : inserted[0];
      return { data: out, error: null };
    }

    if (this.op === "upsert") {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const results: Array<Record<string, unknown>> = [];
      for (const raw of items) {
        const rec = raw as Record<string, unknown>;
        const matchIdx =
          this.onConflictCols.length > 0
            ? rows.findIndex((existing) =>
                this.onConflictCols.every((c) => existing[c] === rec[c])
              )
            : -1;
        if (matchIdx >= 0) {
          rows[matchIdx] = { ...rows[matchIdx], ...rec, updated_at: now };
          results.push(rows[matchIdx]);
        } else {
          const created = {
            id: uid(this.table.slice(0, 3)),
            created_at: now,
            updated_at: now,
            ...rec,
          };
          rows.push(created);
          results.push(created);
        }
      }
      writePreviewDB(db);
      const out = Array.isArray(this.payload) ? results : results[0];
      return { data: out, error: null };
    }

    if (this.op === "update") {
      const patch = this.payload as Record<string, unknown>;
      const updated: Array<Record<string, unknown>> = [];
      for (let i = 0; i < rows.length; i++) {
        if (this.filters.every((fn) => fn(rows[i]))) {
          rows[i] = { ...rows[i], ...patch, updated_at: now };
          updated.push(rows[i]);
        }
      }
      writePreviewDB(db);
      return {
        data: this.expectSingle !== "none" ? (updated[0] ?? null) : updated,
        error: null,
      };
    }

    if (this.op === "delete") {
      const kept = rows.filter((r) => !this.filters.every((fn) => fn(r)));
      (db[this.table] as unknown as Array<Record<string, unknown>>) = kept;
      writePreviewDB(db);
      return { data: null, error: null };
    }

    // SELECT
    let matched = rows.filter((r) => this.filters.every((fn) => fn(r)));
    for (let i = this.orders.length - 1; i >= 0; i--) {
      const { col, asc } = this.orders[i];
      matched = [...matched].sort((a, b) => {
        const va = a[col];
        const vb = b[col];
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        return (va < vb ? -1 : 1) * (asc ? 1 : -1);
      });
    }
    if (this.maxRows !== null) {
      matched = matched.slice(0, this.maxRows);
    }

    if (this.expectSingle === "single") {
      if (matched.length === 0) {
        return { data: null, error: { message: "Row not found" } };
      }
      return { data: matched[0], error: null };
    }
    if (this.expectSingle === "maybeSingle") {
      return { data: matched[0] ?? null, error: null };
    }
    return { data: matched, error: null };
  }

  then<TResult1 = { data: unknown; error: { message: string } | null }>(
    onfulfilled?: ((value: { data: unknown; error: { message: string } | null }) => TResult1 | PromiseLike<TResult1>) | null
  ): Promise<TResult1> {
    const res = this.execute();
    return Promise.resolve(res).then(onfulfilled ?? undefined);
  }
}

function executeLocalRpc(
  fnName: string,
  args: Record<string, unknown>
): { data: unknown; error: { message: string } | null } {
  const db = readPreviewDB();
  const actor = db.profiles.find((p) => p.id === db.currentUserId) ?? db.profiles[0];
  const now = new Date().toISOString();

  try {
    if (fnName === "create_family_workspace") {
      const wsId = uid("ws");
      const name = String(args.p_workspace_name ?? "").trim();
      const firstDate = String(args.p_first_business_date ?? getISTToday());
      const balances = (args.p_initial_balances as Array<{
        name: string;
        account_type: FinancialAccount["account_type"];
        initial_balance: number;
      }>) ?? [];

      db.workspaces.push({
        id: wsId,
        name,
        business_type: "AEPS & UPI Digital Services",
        currency: "INR",
        timezone: "Asia/Kolkata",
        created_by: actor.id,
        created_at: now,
      });
      db.workspace_members.push({
        id: uid("wm"),
        workspace_id: wsId,
        user_id: actor.id,
        role: "admin",
        display_label: "Owner / Admin",
        is_active: true,
        created_at: now,
      });
      [
        "Electricity",
        "Internet / Broadband",
        "Rent",
        "Labour / Salary",
        "Transportation",
        "Maintenance",
        "Food",
        "Other Expenses",
      ].forEach((cat) =>
        db.expense_categories.push({
          id: uid("ecat"),
          workspace_id: wsId,
          name: cat,
          is_default: true,
          is_active: true,
        })
      );
      [
        "Cash Shortage",
        "Operational Loss",
        "Fraud-related Business Loss",
        "Other Losses",
      ].forEach((cat) =>
        db.loss_categories.push({
          id: uid("lcat"),
          workspace_id: wsId,
          name: cat,
          is_default: true,
          is_active: true,
        })
      );

      balances.forEach((b, idx) => {
        const accId = uid("acc");
        db.financial_accounts.push({
          id: accId,
          workspace_id: wsId,
          name: b.name,
          account_type: b.account_type,
          is_default: true,
          is_active: true,
          effective_from_date: firstDate,
          deactivated_at: null,
          display_order: idx + 1,
          created_by: actor.id,
          created_at: now,
        });
        db.account_initial_balances.push({
          id: uid("init"),
          workspace_id: wsId,
          account_id: accId,
          effective_date: firstDate,
          initial_balance: roundMoney(b.initial_balance),
          notes: "First-day starting balance",
          created_by: actor.id,
          created_at: now,
        });
        db.daily_openings.push({
          id: uid("do"),
          workspace_id: wsId,
          business_date: firstDate,
          account_id: accId,
          opening_balance: roundMoney(b.initial_balance),
          source_type: "initial",
          source_closing_date: firstDate,
          created_by: actor.id,
          created_at: now,
        });
      });

      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "workspace",
        entity_id: wsId,
        action: "workspace_initialized",
        business_date: firstDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason: "Initial workspace and Day 1 opening balances setup",
        old_values: null,
        new_values: { workspace_name: name, first_business_date: firstDate },
        affected_records: null,
        created_at: now,
      });

      writePreviewDB(db);
      return { data: wsId, error: null };
    }

    if (fnName === "get_or_materialize_opening_balances") {
      const wsId = String(args.p_workspace_id);
      const businessDate = String(args.p_business_date);
      const wsAccounts = db.financial_accounts.filter((a) => a.workspace_id === wsId);
      const wsInitials = db.account_initial_balances.filter((b) => b.workspace_id === wsId);
      const wsClosings = db.daily_closings.filter((c) => c.workspace_id === wsId);
      const finalizedDates = db.daily_reports
        .filter((r) => r.workspace_id === wsId && r.status === "finalized")
        .map((r) => r.business_date);

      const activityDates = Array.from(
        new Set([
          ...db.daily_service_summaries.filter((s) => s.workspace_id === wsId).map((s) => s.business_date),
          ...db.transactions_for_expenses.filter((e) => e.workspace_id === wsId).map((e) => e.business_date),
          ...db.loss_records.filter((l) => l.workspace_id === wsId).map((l) => l.business_date),
          ...wsClosings.filter((c) => !c.is_finalized).map((c) => c.business_date),
          ...db.daily_reports.filter((r) => r.workspace_id === wsId && r.status !== "finalized").map((r) => r.business_date),
        ])
      );

      const resolved = resolveOpeningBalancesForDate({
        businessDate,
        accounts: wsAccounts,
        initialBalances: wsInitials,
        finalizedClosings: wsClosings,
        finalizedReportDates: finalizedDates,
        activityDatesBeforeTarget: activityDates,
      });

      // Materialize missing daily_openings rows if not already stored
      for (const o of resolved.openings) {
        const exists = db.daily_openings.find(
          (row) =>
            row.workspace_id === wsId &&
            row.business_date === businessDate &&
            row.account_id === o.account_id
        );
        if (!exists) {
          db.daily_openings.push({
            id: uid("do"),
            workspace_id: wsId,
            business_date: businessDate,
            account_id: o.account_id,
            opening_balance: roundMoney(o.opening_balance),
            source_type: o.source_type,
            source_closing_date: o.source_closing_date,
            created_by: actor.id,
            created_at: now,
          });
        } else {
          o.opening_balance = exists.opening_balance;
          o.source_type = exists.source_type;
          o.source_closing_date = exists.source_closing_date;
        }
      }
      writePreviewDB(db);
      return { data: resolved, error: null };
    }

    if (fnName === "add_financial_account") {
      const wsId = String(args.p_workspace_id);
      const name = String(args.p_name ?? "").trim();
      const accType = String(args.p_account_type ?? "other") as FinancialAccount["account_type"];
      const initialBal = roundMoney(Number(args.p_initial_balance ?? 0));
      const effDate = String(args.p_effective_date);
      const notes = String(args.p_notes ?? "");

      const maxOrder = Math.max(0, ...db.financial_accounts.map((a) => a.display_order));
      const accId = uid("acc");
      db.financial_accounts.push({
        id: accId,
        workspace_id: wsId,
        name,
        account_type: accType,
        is_default: false,
        is_active: true,
        effective_from_date: effDate,
        deactivated_at: null,
        display_order: maxOrder + 1,
        created_by: actor.id,
        created_at: now,
      });
      db.account_initial_balances.push({
        id: uid("init"),
        workspace_id: wsId,
        account_id: accId,
        effective_date: effDate,
        initial_balance: initialBal,
        notes,
        created_by: actor.id,
        created_at: now,
      });
      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "financial_account",
        entity_id: accId,
        action: "account_added",
        business_date: effDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason: notes || "Added new financial account",
        old_values: null,
        new_values: { name, account_type: accType, initial_balance: initialBal, effective_date: effDate },
        affected_records: null,
        created_at: now,
      });
      writePreviewDB(db);
      return { data: accId, error: null };
    }

    if (fnName === "finalize_daily_report") {
      const wsId = String(args.p_workspace_id);
      const businessDate = String(args.p_business_date);
      const closingsInput = (args.p_closings as Array<{
        account_id: string;
        money_received?: string;
        money_paid?: string;
        actual_closing_balance: string | number;
        discrepancy_type?: DiscrepancyType;
        discrepancy_note?: string;
      }>) ?? [];

      const existingReport = db.daily_reports.find(
        (r) => r.workspace_id === wsId && r.business_date === businessDate
      );
      if (existingReport?.status === "finalized") {
        throw new Error(`Daily report for ${businessDate} is already finalized.`);
      }

      const summary = db.daily_service_summaries.find(
        (s) => s.workspace_id === wsId && s.business_date === businessDate
      );
      if (!summary) {
        throw new Error("Daily Service Summary must be saved before finalizing.");
      }

      // Ensure openings resolved
      const openRes = executeLocalRpc("get_or_materialize_opening_balances", {
        p_workspace_id: wsId,
        p_business_date: businessDate,
      }).data as { openings: Array<{ account_id: string; account_name: string; account_type: FinancialAccount["account_type"]; opening_balance: number }> };

      const openingsJson: DailyReport["opening_balances_json"] = [];
      const closingsJson: DailyReport["closing_balances_json"] = [];
      const reconJson: DailyReport["reconciliation_json"] = [];

      for (const openItem of openRes.openings) {
        const matched = closingsInput.find((c) => c.account_id === openItem.account_id);
        if (!matched || String(matched.actual_closing_balance).trim() === "") {
          throw new Error(`Actual night closing balance is required for ${openItem.account_name}`);
        }
        const recon = calculateAccountReconciliation({
          openingBalance: openItem.opening_balance,
          moneyReceived: matched.money_received,
          moneyPaid: matched.money_paid,
          actualClosingBalance: matched.actual_closing_balance,
          discrepancyType: matched.discrepancy_type,
          discrepancyNote: matched.discrepancy_note,
        });

        const existingCloseIdx = db.daily_closings.findIndex(
          (c) =>
            c.workspace_id === wsId &&
            c.business_date === businessDate &&
            c.account_id === openItem.account_id
        );

        const closingRow: DailyClosingRecord = {
          id: existingCloseIdx >= 0 ? db.daily_closings[existingCloseIdx].id : uid("dc"),
          workspace_id: wsId,
          business_date: businessDate,
          account_id: openItem.account_id,
          opening_balance: recon.openingBalance,
          money_received: recon.moneyReceived,
          money_paid: recon.moneyPaid,
          expected_closing_balance: recon.expectedClosingBalance,
          actual_closing_balance: recon.actualClosingBalance,
          discrepancy_amount: recon.difference,
          discrepancy_type: recon.discrepancyType,
          discrepancy_note: matched.discrepancy_note ?? "",
          is_finalized: true,
          finalized_at: now,
          finalized_by: actor.id,
          created_by: actor.id,
          updated_by: actor.id,
        };

        if (existingCloseIdx >= 0) {
          db.daily_closings[existingCloseIdx] = closingRow;
        } else {
          db.daily_closings.push(closingRow);
        }

        openingsJson.push({
          account_id: openItem.account_id,
          account_name: openItem.account_name,
          account_type: openItem.account_type,
          opening_balance: recon.openingBalance,
        });
        closingsJson.push({
          account_id: openItem.account_id,
          account_name: openItem.account_name,
          account_type: openItem.account_type,
          actual_closing_balance: recon.actualClosingBalance,
        });
        reconJson.push({
          account_id: openItem.account_id,
          account_name: openItem.account_name,
          opening_balance: recon.openingBalance,
          money_received: recon.moneyReceived,
          money_paid: recon.moneyPaid,
          expected_closing_balance: recon.expectedClosingBalance,
          actual_closing_balance: recon.actualClosingBalance,
          discrepancy_amount: recon.difference,
          discrepancy_type: recon.discrepancyType,
          discrepancy_note: matched.discrepancy_note ?? "",
        });
      }

      const dayExps = db.transactions_for_expenses.filter(
        (e) => e.workspace_id === wsId && e.business_date === businessDate
      );
      const dayLosses = db.loss_records.filter(
        (l) => l.workspace_id === wsId && l.business_date === businessDate
      );

      const profit = calculateDailyProfit({
        aepsCommission: summary.aeps_commission,
        upiCommission: summary.upi_commission,
        otherIncome: summary.other_income,
        expenses: dayExps.map((e) => e.amount),
        losses: dayLosses.map((l) => l.amount),
      });

      const expCatMap: Record<string, number> = {};
      for (const e of dayExps) {
        expCatMap[e.category_name] = addMoney(expCatMap[e.category_name] ?? 0, e.amount);
      }
      const lossCatMap: Record<string, number> = {};
      for (const l of dayLosses) {
        lossCatMap[l.category_name] = addMoney(lossCatMap[l.category_name] ?? 0, l.amount);
      }

      const nextVersion = existingReport ? existingReport.version + 1 : 1;
      const reportId = existingReport?.id ?? uid("rpt");
      const reportNumber =
        existingReport?.report_number ??
        `RPT-${businessDate.replace(/-/g, "")}-${uid("").slice(-4).toUpperCase()}`;

      const ledgerCalc = computeProfitLedgerUpdate({
        businessDate,
        reportId,
        reportStatus: existingReport?.status ?? "draft",
        reportVersion: nextVersion,
        newNetProfit: profit.netProfit,
        existingLedgerEntries: db.profit_ledger.filter((p) => p.workspace_id === wsId),
      });

      const finalReport: DailyReport = {
        id: reportId,
        workspace_id: wsId,
        report_number: reportNumber,
        business_date: businessDate,
        status: "finalized",
        aeps_withdrawals: summary.aeps_withdrawals,
        aeps_deposits: summary.aeps_deposits,
        aeps_commission: profit.aepsCommission,
        upi_volume: summary.upi_payment_volume,
        upi_commission: profit.upiCommission,
        other_income: profit.otherIncome,
        total_earnings: profit.totalEarnings,
        total_expenses: profit.totalExpenses,
        total_losses: profit.totalLosses,
        net_profit: profit.netProfit,
        accumulated_profit_snapshot: ledgerCalc.accumulatedProfitAfter,
        opening_balances_json: openingsJson,
        closing_balances_json: closingsJson,
        reconciliation_json: reconJson,
        expense_breakdown_json: Object.entries(expCatMap).map(([category, amount]) => ({
          category,
          amount,
        })),
        loss_breakdown_json: Object.entries(lossCatMap).map(([category, amount]) => ({
          category,
          amount,
        })),
        prepared_by: summary.created_by ?? actor.id,
        finalized_by: actor.id,
        finalized_at: now,
        reopened_by: existingReport?.reopened_by ?? null,
        reopened_at: existingReport?.reopened_at ?? null,
        reopen_reason: existingReport?.reopen_reason ?? null,
        version: nextVersion,
        created_at: existingReport?.created_at ?? now,
        updated_at: now,
      };

      if (existingReport) {
        const idx = db.daily_reports.findIndex((r) => r.id === existingReport.id);
        db.daily_reports[idx] = finalReport;
      } else {
        db.daily_reports.push(finalReport);
      }

      if (ledgerCalc.shouldInsert) {
        db.profit_ledger.push({
          id: uid("pl"),
          workspace_id: wsId,
          business_date: businessDate,
          daily_report_id: reportId,
          entry_type: ledgerCalc.entryType,
          net_profit_delta: ledgerCalc.netProfitDelta,
          accumulated_profit_after: ledgerCalc.accumulatedProfitAfter,
          reason:
            ledgerCalc.entryType === "daily_finalization"
              ? "Daily report finalized"
              : "Re-finalized after reopened report correction",
          idempotency_key: ledgerCalc.idempotencyKey,
          created_by: actor.id,
          created_at: now,
        });
      }

      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "daily_report",
        entity_id: reportId,
        action:
          ledgerCalc.entryType === "daily_finalization"
            ? "report_finalized"
            : "report_refinalized",
        business_date: businessDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason: "Night closing finalized",
        old_values: null,
        new_values: {
          report_number: reportNumber,
          net_profit: profit.netProfit,
          accumulated_profit: ledgerCalc.accumulatedProfitAfter,
        },
        affected_records: null,
        created_at: now,
      });

      writePreviewDB(db);
      return {
        data: {
          report_id: reportId,
          report_number: reportNumber,
          business_date: businessDate,
          net_profit: profit.netProfit,
          accumulated_profit: ledgerCalc.accumulatedProfitAfter,
        },
        error: null,
      };
    }

    if (fnName === "reopen_daily_report") {
      const wsId = String(args.p_workspace_id);
      const businessDate = String(args.p_business_date);
      const reason = String(args.p_reason ?? "").trim();
      if (reason.length < 5) {
        throw new Error("A detailed correction reason (min 5 chars) is required.");
      }
      const rpt = db.daily_reports.find(
        (r) => r.workspace_id === wsId && r.business_date === businessDate
      );
      if (!rpt || rpt.status !== "finalized") {
        throw new Error("Only finalized reports can be reopened.");
      }
      rpt.status = "reopened";
      rpt.reopened_by = actor.id;
      rpt.reopened_at = now;
      rpt.reopen_reason = reason;
      rpt.version += 1;
      db.daily_closings
        .filter((c) => c.workspace_id === wsId && c.business_date === businessDate)
        .forEach((c) => {
          c.is_finalized = false;
        });

      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "daily_report",
        entity_id: rpt.id,
        action: "report_reopened",
        business_date: businessDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason,
        old_values: { status: "finalized", net_profit: rpt.net_profit },
        new_values: { status: "reopened" },
        affected_records: null,
        created_at: now,
      });
      writePreviewDB(db);
      return { data: { report_id: rpt.id, status: "reopened" }, error: null };
    }

    if (
      fnName === "preview_closing_correction_impact" ||
      fnName === "correct_closing_balance_and_cascade"
    ) {
      const wsId = String(args.p_workspace_id);
      const businessDate = String(args.p_business_date);
      const accountId = String(args.p_account_id);
      const newClosing = roundMoney(Number(args.p_new_closing));
      const reason = String(args.p_reason ?? "Preview check");

      const closing = db.daily_closings.find(
        (c) =>
          c.workspace_id === wsId &&
          c.business_date === businessDate &&
          c.account_id === accountId
      );
      if (!closing) {
        throw new Error(`No closing record found for this account on ${businessDate}`);
      }

      const finalizedDates = db.daily_reports
        .filter((r) => r.workspace_id === wsId && r.status === "finalized")
        .map((r) => r.business_date);

      const cascade = cascadeHistoricalClosingCorrection({
        targetDate: businessDate,
        accountId,
        newClosingBalance: newClosing,
        reason: fnName === "preview_closing_correction_impact" ? "Preview reason" : reason,
        openings: db.daily_openings.filter((o) => o.workspace_id === wsId),
        finalizedReportDates: finalizedDates,
      });

      if (fnName === "preview_closing_correction_impact") {
        return {
          data: {
            business_date: businessDate,
            account_id: accountId,
            old_closing_balance: closing.actual_closing_balance,
            new_closing_balance: newClosing,
            affected_future_openings: cascade.affectedRecords,
          },
          error: null,
        };
      }

      const oldClosing = closing.actual_closing_balance;
      closing.actual_closing_balance = newClosing;

      for (const aff of cascade.affectedRecords) {
        const openRow = db.daily_openings.find(
          (o) =>
            o.workspace_id === wsId &&
            o.business_date === aff.business_date &&
            o.account_id === accountId
        );
        if (openRow) {
          openRow.opening_balance = aff.new_opening_balance;
          openRow.source_type = "recalculated";
          openRow.source_closing_date = businessDate;
        }
      }

      const accName = db.financial_accounts.find((a) => a.id === accountId)?.name ?? "Account";
      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "daily_closing",
        entity_id: closing.id ?? null,
        action: "closing_balance_corrected_and_cascaded",
        business_date: businessDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason,
        old_values: { account_name: accName, actual_closing_balance: oldClosing },
        new_values: { account_name: accName, actual_closing_balance: newClosing },
        affected_records: cascade.affectedRecords,
        created_at: now,
      });

      writePreviewDB(db);
      return {
        data: {
          corrected_date: businessDate,
          account_name: accName,
          old_closing_balance: oldClosing,
          new_closing_balance: newClosing,
          affected_records: cascade.affectedRecords,
        },
        error: null,
      };
    }

    if (fnName === "record_loan_payment") {
      const wsId = String(args.p_workspace_id);
      const loanId = String(args.p_loan_id);
      const paymentDate = String(args.p_payment_date ?? getISTToday());
      const paidAccountId = (args.p_paid_from_account_id as string | null) ?? null;
      const notes = String(args.p_notes ?? "");

      const loan = (db.loans ?? []).find((l) => l.id === loanId && l.workspace_id === wsId);
      if (!loan) throw new Error("Loan record not found");

      const effect = computeLoanPaymentEffect({
        outstandingPrincipal: loan.outstanding_principal,
        principalPaid: Number(args.p_principal_paid ?? 0),
        interestPaid: Number(args.p_interest_paid ?? 0),
      });

      const paymentId = uid("lpay");
      db.loan_payments = db.loan_payments ?? [];
      db.loan_payments.push({
        id: paymentId,
        workspace_id: wsId,
        loan_id: loanId,
        payment_date: paymentDate,
        principal_paid: effect.principalPaid,
        interest_paid: effect.interestPaid,
        total_paid: effect.totalPaid,
        paid_from_account_id: paidAccountId,
        notes,
        created_by: actor.id,
        created_at: now,
      });

      loan.outstanding_principal = effect.newOutstandingPrincipal;
      loan.status = effect.newStatus;
      loan.closed_at = effect.newStatus === "closed" ? now : null;
      loan.updated_by = actor.id;
      loan.updated_at = now;

      db.audit_logs.push({
        id: uid("aud"),
        workspace_id: wsId,
        entity_type: "loan",
        entity_id: loanId,
        action: "loan_payment_recorded",
        business_date: paymentDate,
        actor_id: actor.id,
        actor_name: actor.full_name,
        reason: notes || `Recorded loan repayment for ${loan.lender_name}`,
        old_values: null,
        new_values: {
          principal_paid: effect.principalPaid,
          interest_paid: effect.interestPaid,
          outstanding_principal: effect.newOutstandingPrincipal,
        },
        affected_records: null,
        created_at: now,
      });

      writePreviewDB(db);
      return {
        data: {
          payment_id: paymentId,
          outstanding_principal: effect.newOutstandingPrincipal,
          status: effect.newStatus,
        },
        error: null,
      };
    }

    if (fnName === "delete_loan_payment") {
      const wsId = String(args.p_workspace_id);
      const paymentId = String(args.p_payment_id);
      const payment = (db.loan_payments ?? []).find(
        (p) => p.id === paymentId && p.workspace_id === wsId
      );
      if (!payment) throw new Error("Loan payment not found");
      const loan = (db.loans ?? []).find(
        (l) => l.id === payment.loan_id && l.workspace_id === wsId
      );
      if (!loan) throw new Error("Loan record not found");

      const restored = Math.min(
        roundMoney(loan.principal_amount),
        addMoney(loan.outstanding_principal, payment.principal_paid)
      );
      db.loan_payments = (db.loan_payments ?? []).filter((p) => p.id !== paymentId);
      loan.outstanding_principal = restored;
      loan.status = restored > 0 ? "active" : "closed";
      loan.closed_at = restored > 0 ? null : loan.closed_at;
      loan.updated_at = now;

      writePreviewDB(db);
      return { data: { outstanding_principal: restored }, error: null };
    }

    return { data: null, error: { message: `Unsupported local RPC: ${fnName}` } };
  } catch (err) {
    return {
      data: null,
      error: { message: err instanceof Error ? err.message : "Local RPC error" },
    };
  }
}

export function createLocalPreviewClient() {
  return {
    auth: {
      async getUser() {
        const db = readPreviewDB();
        const profile = db.profiles.find((p) => p.id === db.currentUserId) ?? db.profiles[0];
        return {
          data: {
            user: {
              id: profile.id,
              email: profile.email,
              user_metadata: { full_name: profile.full_name },
            },
          },
          error: null,
        };
      },
      async signOut() {
        disableLocalPreviewCookie();
        return { error: null };
      },
    },
    from(table: TableName) {
      return new LocalQueryBuilder(table);
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      return executeLocalRpc(fnName, args);
    },
    channel() {
      const ch = {
        on() {
          return ch;
        },
        subscribe() {
          return ch;
        },
      };
      return ch;
    },
    async removeChannel() {
      return "ok";
    },
  };
}

// Keep unused sumMoney referenced cleanly or export helper if needed
export { sumMoney };

