import Decimal from "decimal.js";
import {
  addMoney,
  roundMoney,
  subtractMoney,
  sumMoney,
  toDecimal,
  type MoneyInput,
} from "./money";
import { shiftDateString } from "./date";
import type {
  AccountInitialBalance,
  AccountTransfer,
  DailyClosingRecord,
  DailyOpeningItem,
  DailyServiceSummary,
  DiscrepancyType,
  FinancialAccount,
  LoanPaymentRecord,
  LoanRecord,
  LoanStatus,
  OpeningResolutionResult,
  ProfitLedgerEntry,
  ReportStatus,
} from "./types";

/**
 * BUSINESS RULE:
 * AEPS withdrawals, AEPS deposits, and UPI payment volumes are customer transaction flows,
 * NOT business income. Only earned commissions and other service income count as revenue.
 */
export function calculateServiceEarnings(summary: {
  aeps_commission: MoneyInput;
  upi_commission: MoneyInput;
  other_income: MoneyInput;
}): {
  aepsCommission: number;
  upiCommission: number;
  otherIncome: number;
  totalBusinessEarnings: number;
} {
  const aepsCommission = roundMoney(summary.aeps_commission);
  const upiCommission = roundMoney(summary.upi_commission);
  const otherIncome = roundMoney(summary.other_income);

  if (aepsCommission < 0 || upiCommission < 0 || otherIncome < 0) {
    throw new Error("Service commissions and other income cannot be negative.");
  }

  return {
    aepsCommission,
    upiCommission,
    otherIncome,
    totalBusinessEarnings: addMoney(aepsCommission, upiCommission, otherIncome),
  };
}

/**
 * PROFIT CALCULATION ENGINE:
 * Net Profit = Total Business Earnings - Total Expenses - Total Losses
 * Never derived from opening/closing account balance differences.
 */
export function calculateDailyProfit(input: {
  aepsCommission: MoneyInput;
  upiCommission: MoneyInput;
  otherIncome: MoneyInput;
  expenses: MoneyInput[];
  losses: MoneyInput[];
}): {
  aepsCommission: number;
  upiCommission: number;
  otherIncome: number;
  totalEarnings: number;
  totalExpenses: number;
  totalLosses: number;
  netProfit: number;
  isLossDay: boolean;
} {
  const {
    aepsCommission,
    upiCommission,
    otherIncome,
    totalBusinessEarnings,
  } = calculateServiceEarnings({
    aeps_commission: input.aepsCommission,
    upi_commission: input.upiCommission,
    other_income: input.otherIncome,
  });

  const totalExpenses = sumMoney(input.expenses);
  const totalLosses = sumMoney(input.losses);
  const netProfit = subtractMoney(
    totalBusinessEarnings,
    addMoney(totalExpenses, totalLosses)
  );

  return {
    aepsCommission,
    upiCommission,
    otherIncome,
    totalEarnings: totalBusinessEarnings,
    totalExpenses,
    totalLosses,
    netProfit,
    isLossDay: netProfit < 0,
  };
}

/**
 * ACCOUNT RECONCILIATION ENGINE:
 * Expected Closing = Opening Balance + Money Received - Money Paid
 * Difference = Actual Closing Balance - Expected Closing Balance
 * Inter-account transfers are surfaced transparently and NEVER counted as revenue or expenses.
 * Unexplained differences are flagged for review and NEVER automatically become profit or loss.
 */
export function calculateAccountReconciliation(input: {
  openingBalance: MoneyInput;
  moneyReceived?: MoneyInput;
  moneyPaid?: MoneyInput;
  actualClosingBalance: MoneyInput;
  discrepancyType?: DiscrepancyType;
  discrepancyNote?: string;
  transfersIn?: MoneyInput;
  transfersOut?: MoneyInput;
}): {
  openingBalance: number;
  moneyReceived: number | null;
  moneyPaid: number | null;
  expectedClosingBalance: number | null;
  actualClosingBalance: number;
  difference: number;
  transfersIn: number;
  transfersOut: number;
  discrepancyType: DiscrepancyType;
  needsReview: boolean;
} {
  const openingBalance = roundMoney(input.openingBalance);
  const actualClosingBalance = roundMoney(input.actualClosingBalance);
  const transfersIn = roundMoney(input.transfersIn);
  const transfersOut = roundMoney(input.transfersOut);

  const hasReceived =
    input.moneyReceived !== null &&
    input.moneyReceived !== undefined &&
    input.moneyReceived !== "";
  const hasPaid =
    input.moneyPaid !== null &&
    input.moneyPaid !== undefined &&
    input.moneyPaid !== "";

  if (!hasReceived && !hasPaid) {
    return {
      openingBalance,
      moneyReceived: null,
      moneyPaid: null,
      expectedClosingBalance: null,
      actualClosingBalance,
      difference: 0,
      transfersIn,
      transfersOut,
      discrepancyType: input.discrepancyType ?? "none",
      needsReview: false,
    };
  }

  const moneyReceived = roundMoney(input.moneyReceived);
  const moneyPaid = roundMoney(input.moneyPaid);
  const expectedClosingBalance = subtractMoney(
    addMoney(openingBalance, moneyReceived),
    moneyPaid
  );
  const difference = subtractMoney(actualClosingBalance, expectedClosingBalance);

  const inferredType: DiscrepancyType =
    difference === 0
      ? "none"
      : input.discrepancyType && input.discrepancyType !== "none"
        ? input.discrepancyType
        : "unexplained";

  return {
    openingBalance,
    moneyReceived,
    moneyPaid,
    expectedClosingBalance,
    actualClosingBalance,
    difference,
    transfersIn,
    transfersOut,
    discrepancyType: inferredType,
    needsReview: difference !== 0 && inferredType === "unexplained",
  };
}

/**
 * Aggregates inter-account transfers per account for a given date.
 * Account transfers between own accounts never impact business earnings or expenses.
 */
export function summarizeAccountTransfers(
  transfers: Pick<AccountTransfer, "from_account_id" | "to_account_id" | "amount">[]
): Record<string, { transfersIn: number; transfersOut: number; netTransfer: number }> {
  const map: Record<string, { transfersIn: number; transfersOut: number; netTransfer: number }> = {};

  for (const t of transfers) {
    if (!map[t.from_account_id]) {
      map[t.from_account_id] = { transfersIn: 0, transfersOut: 0, netTransfer: 0 };
    }
    if (!map[t.to_account_id]) {
      map[t.to_account_id] = { transfersIn: 0, transfersOut: 0, netTransfer: 0 };
    }
    const amt = roundMoney(t.amount);
    map[t.from_account_id].transfersOut = addMoney(map[t.from_account_id].transfersOut, amt);
    map[t.to_account_id].transfersIn = addMoney(map[t.to_account_id].transfersIn, amt);
  }

  for (const accId of Object.keys(map)) {
    map[accId].netTransfer = subtractMoney(map[accId].transfersIn, map[accId].transfersOut);
  }

  return map;
}

/**
 * PURE AUTOMATIC OPENING BALANCE CARRY-FORWARD RESOLVER
 * Mirrors the PostgreSQL `get_or_materialize_opening_balances` logic for deterministic testing & offline preview:
 * - Uses last FINALIZED closing balance prior to `businessDate` (handles weekends/holidays).
 * - NEVER carries forward unconfirmed / draft closings.
 * - Handles accounts added on a later effective date via initial balances.
 * - Flags any pending previous-day closing dates.
 */
export function resolveOpeningBalancesForDate(params: {
  businessDate: string;
  accounts: FinancialAccount[];
  initialBalances: AccountInitialBalance[];
  finalizedClosings: DailyClosingRecord[]; // Must only include finalized closings or will filter is_finalized === true
  finalizedReportDates: string[];
  activityDatesBeforeTarget?: string[];
}): OpeningResolutionResult {
  const {
    businessDate,
    accounts,
    initialBalances,
    finalizedClosings,
    finalizedReportDates,
    activityDatesBeforeTarget = [],
  } = params;

  const finalizedSet = new Set(finalizedReportDates);
  const eligibleAccounts = accounts
    .filter((acc) => {
      if (acc.effective_from_date > businessDate) return false;
      if (acc.is_active) return true;
      if (acc.deactivated_at) {
        const deactivatedDate = acc.deactivated_at.slice(0, 10);
        return deactivatedDate > businessDate;
      }
      return false;
    })
    .sort((a, b) => a.display_order - b.display_order);

  const openings: DailyOpeningItem[] = eligibleAccounts.map((acc) => {
    // Only consider finalized closings on finalized report dates strictly before businessDate
    const priorFinalized = finalizedClosings
      .filter(
        (c) =>
          c.account_id === acc.id &&
          c.business_date < businessDate &&
          c.is_finalized === true &&
          finalizedSet.has(c.business_date)
      )
      .sort((a, b) => b.business_date.localeCompare(a.business_date));

    if (priorFinalized.length > 0) {
      return {
        account_id: acc.id,
        account_name: acc.name,
        account_type: acc.account_type,
        is_active: acc.is_active,
        opening_balance: roundMoney(priorFinalized[0].actual_closing_balance),
        source_type: "carry_forward",
        source_closing_date: priorFinalized[0].business_date,
      };
    }

    const init = initialBalances.find(
      (b) => b.account_id === acc.id && b.effective_date <= businessDate
    );

    return {
      account_id: acc.id,
      account_name: acc.name,
      account_type: acc.account_type,
      is_active: acc.is_active,
      opening_balance: init ? roundMoney(init.initial_balance) : 0,
      source_type: "initial",
      source_closing_date: init ? init.effective_date : businessDate,
    };
  });

  const priorFinalizedDates = finalizedReportDates
    .filter((d) => d < businessDate)
    .sort((a, b) => b.localeCompare(a));

  const lastFinalizedDate = priorFinalizedDates[0] ?? null;

  const pendingClosingDates = Array.from(
    new Set(
      activityDatesBeforeTarget.filter((d) => d < businessDate && !finalizedSet.has(d))
    )
  ).sort((a, b) => b.localeCompare(a));

  const yesterday = shiftDateString(businessDate, -1);
  const hasInitialBeforeOrOnYesterday = initialBalances.some(
    (b) => b.effective_date <= yesterday
  );
  const yesterdayNotFinalized =
    hasInitialBeforeOrOnYesterday && !finalizedSet.has(yesterday);

  return {
    business_date: businessDate,
    openings,
    last_finalized_date: lastFinalizedDate,
    pending_closing_dates: pendingClosingDates,
    yesterday_not_finalized: yesterdayNotFinalized,
  };
}

/**
 * PURE HISTORICAL CLOSING CORRECTION & CASCADE CALCULATOR
 * Mirrors `correct_closing_balance_and_cascade`:
 * Recalculates subsequent opening balances until the next finalized closing date.
 */
export function cascadeHistoricalClosingCorrection(params: {
  targetDate: string;
  accountId: string;
  newClosingBalance: MoneyInput;
  reason: string;
  openings: Array<{ business_date: string; account_id: string; opening_balance: number }>;
  finalizedReportDates: string[];
}): {
  newClosingBalance: number;
  affectedRecords: Array<{
    business_date: string;
    old_opening_balance: number;
    new_opening_balance: number;
  }>;
  updatedOpenings: Array<{
    business_date: string;
    account_id: string;
    opening_balance: number;
  }>;
} {
  if (params.reason.trim().length < 5) {
    throw new Error("A reason of at least 5 characters is required for historical corrections.");
  }

  const newClosingBalance = roundMoney(params.newClosingBalance);
  const finalizedSet = new Set(params.finalizedReportDates);

  const nextFinalizedDate =
    params.finalizedReportDates
      .filter((d) => d > params.targetDate)
      .sort((a, b) => a.localeCompare(b))[0] ?? null;

  const affectedRecords: Array<{
    business_date: string;
    old_opening_balance: number;
    new_opening_balance: number;
  }> = [];

  const updatedOpenings = params.openings.map((row) => {
    const isTargetAccount = row.account_id === params.accountId;
    const isAfterTarget = row.business_date > params.targetDate;
    const withinCascadeWindow =
      !nextFinalizedDate || row.business_date <= nextFinalizedDate;

    if (isTargetAccount && isAfterTarget && withinCascadeWindow) {
      affectedRecords.push({
        business_date: row.business_date,
        old_opening_balance: roundMoney(row.opening_balance),
        new_opening_balance: newClosingBalance,
      });
      return {
        ...row,
        opening_balance: newClosingBalance,
      };
    }

    // Also keep finalizedSet referenced to ensure caller passes accurate finalized dates
    void finalizedSet;
    return row;
  });

  affectedRecords.sort((a, b) => a.business_date.localeCompare(b.business_date));

  return {
    newClosingBalance,
    affectedRecords,
    updatedOpenings,
  };
}

/**
 * PURE IDEMPOTENT PROFIT LEDGER POSTING CALCULATOR
 * Prevents duplicate profit additions and creates adjustment deltas when a reopened report is re-finalized.
 */
export function computeProfitLedgerUpdate(params: {
  businessDate: string;
  reportId: string;
  reportStatus: ReportStatus;
  reportVersion: number;
  newNetProfit: MoneyInput;
  existingLedgerEntries: Pick<
    ProfitLedgerEntry,
    "business_date" | "net_profit_delta" | "idempotency_key"
  >[];
}): {
  entryType: "daily_finalization" | "correction_adjustment";
  netProfitDelta: number;
  accumulatedProfitAfter: number;
  idempotencyKey: string;
  shouldInsert: boolean;
} {
  if (params.reportStatus === "finalized") {
    throw new Error(
      `Daily report for ${params.businessDate} is already finalized. Duplicate finalization prevented.`
    );
  }

  const newNetProfit = roundMoney(params.newNetProfit);
  const idempotencyKey = `${params.businessDate}:v${params.reportVersion}`;

  const alreadyIdempotent = params.existingLedgerEntries.some(
    (e) => e.idempotency_key === idempotencyKey
  );
  if (alreadyIdempotent) {
    throw new Error(`Idempotency conflict: ledger entry ${idempotencyKey} already exists.`);
  }

  const previouslyPostedForDate = sumMoney(
    params.existingLedgerEntries
      .filter((e) => e.business_date === params.businessDate)
      .map((e) => e.net_profit_delta)
  );

  const currentAccumulated = sumMoney(
    params.existingLedgerEntries.map((e) => e.net_profit_delta)
  );

  const hasPriorEntriesForDate = params.existingLedgerEntries.some(
    (e) => e.business_date === params.businessDate
  );

  const entryType = hasPriorEntriesForDate
    ? "correction_adjustment"
    : "daily_finalization";

  const netProfitDelta = subtractMoney(newNetProfit, previouslyPostedForDate);
  const accumulatedProfitAfter = addMoney(currentAccumulated, netProfitDelta);
  const shouldInsert = entryType === "daily_finalization" || netProfitDelta !== 0;

  return {
    entryType,
    netProfitDelta,
    accumulatedProfitAfter,
    idempotencyKey,
    shouldInsert,
  };
}

/**
 * Validates that Night Closing has all required inputs before finalization.
 */
export function validateNightClosingReadiness(params: {
  businessDate: string;
  activeAccounts: FinancialAccount[];
  closingsByAccountId: Record<string, { actual_closing_balance: string | number | null | undefined }>;
  serviceSummary: DailyServiceSummary | null;
  reportStatus: ReportStatus | null;
}): { isReady: boolean; missingItems: string[] } {
  const missingItems: string[] = [];

  if (params.reportStatus === "finalized") {
    missingItems.push("This business day is already finalized.");
  }

  if (!params.serviceSummary) {
    missingItems.push("Save the Daily Service Summary (AEPS & UPI earnings) first.");
  }

  const eligibleAccounts = params.activeAccounts.filter(
    (a) => a.is_active && a.effective_from_date <= params.businessDate
  );

  if (eligibleAccounts.length === 0) {
    missingItems.push("At least one active financial account is required.");
  }

  for (const acc of eligibleAccounts) {
    const entry = params.closingsByAccountId[acc.id];
    const val = entry?.actual_closing_balance;
    if (val === null || val === undefined || String(val).trim() === "" || Number.isNaN(Number(val))) {
      missingItems.push(`Enter actual night closing balance for ${acc.name}.`);
    }
  }

  return {
    isReady: missingItems.length === 0,
    missingItems,
  };
}

/**
 * LOANS & LIABILITIES ENGINE
 * Loan principal taken or repaid is financing cashflow (never business income or profit).
 */
export function calculateLoanSummary(
  loans: Pick<LoanRecord, "principal_amount" | "outstanding_principal" | "status" | "loan_type">[],
  payments: Pick<LoanPaymentRecord, "principal_paid" | "interest_paid">[]
): {
  activeCount: number;
  closedCount: number;
  totalOriginalPrincipal: number;
  totalOutstandingPrincipal: number;
  totalPrincipalRepaid: number;
  totalInterestPaid: number;
  totalPaidOverall: number;
} {
  const activeLoans = loans.filter((l) => l.status === "active");
  const closedLoans = loans.filter((l) => l.status === "closed");

  const totalOriginalPrincipal = sumMoney(loans.map((l) => l.principal_amount));
  const totalOutstandingPrincipal = sumMoney(
    activeLoans.map((l) => l.outstanding_principal)
  );
  const totalPrincipalRepaid = sumMoney(payments.map((p) => p.principal_paid));
  const totalInterestPaid = sumMoney(payments.map((p) => p.interest_paid));
  const totalPaidOverall = addMoney(totalPrincipalRepaid, totalInterestPaid);

  return {
    activeCount: activeLoans.length,
    closedCount: closedLoans.length,
    totalOriginalPrincipal,
    totalOutstandingPrincipal,
    totalPrincipalRepaid,
    totalInterestPaid,
    totalPaidOverall,
  };
}

export function computeLoanPaymentEffect(params: {
  outstandingPrincipal: MoneyInput;
  principalPaid: MoneyInput;
  interestPaid: MoneyInput;
}): {
  principalPaid: number;
  interestPaid: number;
  totalPaid: number;
  newOutstandingPrincipal: number;
  newStatus: LoanStatus;
} {
  const currentOutstanding = roundMoney(params.outstandingPrincipal);
  const principalPaid = roundMoney(params.principalPaid);
  const interestPaid = roundMoney(params.interestPaid);

  if (principalPaid < 0 || interestPaid < 0 || addMoney(principalPaid, interestPaid) <= 0) {
    throw new Error("Payment amount must be greater than 0.");
  }

  if (principalPaid > currentOutstanding) {
    throw new Error(
      `Principal paid (₹${principalPaid.toFixed(2)}) exceeds remaining loan balance (₹${currentOutstanding.toFixed(2)}).`
    );
  }

  const newOutstandingPrincipal = subtractMoney(currentOutstanding, principalPaid);
  const newStatus: LoanStatus = newOutstandingPrincipal === 0 ? "closed" : "active";

  return {
    principalPaid,
    interestPaid,
    totalPaid: addMoney(principalPaid, interestPaid),
    newOutstandingPrincipal,
    newStatus,
  };
}

/**
 * Calculates monthly and accrued interest based on the total loan amount,
 * interest rate, interest period (yearly or monthly), elapsed days, and interest already paid.
 */
export function calculateLoanInterestEstimate(params: {
  totalAmount: MoneyInput;
  interestRate: MoneyInput;
  interestPeriod: "yearly" | "monthly" | "none";
  startDate: string;
  asOfDate: string;
  totalInterestPaid: MoneyInput;
}): {
  monthlyInterest: number;
  yearlyInterest: number;
  daysElapsed: number;
  totalAccruedInterest: number;
  pendingInterestDue: number;
  quickPayInterestAmount: number;
} {
  const rate = toDecimal(params.interestRate);
  if (params.interestPeriod === "none" || rate.lte(0)) {
    return {
      monthlyInterest: 0,
      yearlyInterest: 0,
      daysElapsed: 0,
      totalAccruedInterest: 0,
      pendingInterestDue: 0,
      quickPayInterestAmount: 0,
    };
  }

  const total = toDecimal(params.totalAmount);
  const yearlyInterestDec =
    params.interestPeriod === "yearly"
      ? total.times(rate).div(100)
      : total.times(rate).div(100).times(12);

  const monthlyInterestDec =
    params.interestPeriod === "monthly"
      ? total.times(rate).div(100)
      : yearlyInterestDec.div(12);

  const monthlyInterest = Number(monthlyInterestDec.toFixed(2));
  const yearlyInterest = Number(yearlyInterestDec.toFixed(2));

  const startMs = Date.parse(`${params.startDate}T00:00:00Z`);
  const asOfMs = Date.parse(`${params.asOfDate}T00:00:00Z`);
  const daysElapsed =
    Number.isFinite(startMs) && Number.isFinite(asOfMs)
      ? Math.max(0, Math.floor((asOfMs - startMs) / 86_400_000))
      : 0;

  const totalAccruedInterest = Number(
    monthlyInterestDec.times(daysElapsed).div(30).toFixed(2)
  );
  const alreadyPaid = toDecimal(params.totalInterestPaid);
  const pendingDec = Decimal.max(
    0,
    new Decimal(totalAccruedInterest).minus(alreadyPaid)
  );
  const pendingInterestDue = Number(pendingDec.toFixed(2));
  const quickPayInterestAmount =
    pendingInterestDue > 0 ? pendingInterestDue : monthlyInterest;

  return {
    monthlyInterest,
    yearlyInterest,
    daysElapsed,
    totalAccruedInterest,
    pendingInterestDue,
    quickPayInterestAmount,
  };
}

