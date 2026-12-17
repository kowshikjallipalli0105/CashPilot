import { describe, expect, it } from "vitest";
import {
  calculateAccountReconciliation,
  calculateDailyProfit,
  calculateLoanInterestEstimate,
  calculateLoanSummary,
  calculateServiceEarnings,
  cascadeHistoricalClosingCorrection,
  computeLoanPaymentEffect,
  computeProfitLedgerUpdate,
  resolveOpeningBalancesForDate,
  summarizeAccountTransfers,
  validateNightClosingReadiness,
} from "../engine";
import { addMoney, formatINR, roundMoney } from "../money";
import { getISTToday, getPeriodBounds, shiftDateString } from "../date";
import type {
  AccountInitialBalance,
  DailyClosingRecord,
  FinancialAccount,
  ProfitLedgerEntry,
} from "../types";

const sampleAccounts: FinancialAccount[] = [
  {
    id: "acc-cash",
    workspace_id: "ws-1",
    name: "Cash in Hand",
    account_type: "cash",
    is_default: true,
    is_active: true,
    effective_from_date: "2026-12-01",
    deactivated_at: null,
    display_order: 1,
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "acc-bank1",
    workspace_id: "ws-1",
    name: "Bank Account 1",
    account_type: "bank",
    is_default: true,
    is_active: true,
    effective_from_date: "2026-12-01",
    deactivated_at: null,
    display_order: 2,
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "acc-upi",
    workspace_id: "ws-1",
    name: "UPI Account",
    account_type: "upi",
    is_default: true,
    is_active: true,
    effective_from_date: "2026-12-01",
    deactivated_at: null,
    display_order: 3,
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
];

const sampleInitials: AccountInitialBalance[] = [
  {
    id: "init-1",
    workspace_id: "ws-1",
    account_id: "acc-cash",
    effective_date: "2026-12-01",
    initial_balance: 25000.5,
    notes: "Day 1",
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "init-2",
    workspace_id: "ws-1",
    account_id: "acc-bank1",
    effective_date: "2026-12-01",
    initial_balance: 100000,
    notes: "Day 1",
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: "init-3",
    workspace_id: "ws-1",
    account_id: "acc-upi",
    effective_date: "2026-12-01",
    initial_balance: 15000,
    notes: "Day 1",
    created_by: "user-admin",
    created_at: "2026-12-01T00:00:00Z",
  },
];

describe("Money & IST Date Utilities", () => {
  it("avoids floating point drift in INR decimal arithmetic", () => {
    expect(addMoney("0.10", "0.20")).toBe(0.3);
    expect(roundMoney(1234.565)).toBe(1234.57);
    expect(formatINR(125430.5)).toContain("1,25,430.50");
    expect(formatINR(-450)).toContain("-₹450.00");
  });

  it("computes IST dates and period bounds accurately", () => {
    const today = getISTToday(new Date("2026-12-16T18:45:00Z")); // 2026-12-17 00:15 IST
    expect(today).toBe("2026-12-17");
    expect(shiftDateString("2026-12-01", -1)).toBe("2026-11-30");
    expect(getPeriodBounds("monthly", "2026-02-15")).toEqual({
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    });
  });
});

describe("Required Financial Scenarios", () => {
  it("Scenario 1: Normal daily closing and automatic next-day opening (including holiday skip)", () => {
    const day1Openings = resolveOpeningBalancesForDate({
      businessDate: "2026-12-01",
      accounts: sampleAccounts,
      initialBalances: sampleInitials,
      finalizedClosings: [],
      finalizedReportDates: [],
    });

    expect(day1Openings.openings.map((o) => o.opening_balance)).toEqual([
      25000.5, 100000, 15000,
    ]);
    expect(day1Openings.openings[0].source_type).toBe("initial");

    // Day 1 Night Closing finalized
    const day1Closings: DailyClosingRecord[] = [
      {
        business_date: "2026-12-01",
        account_id: "acc-cash",
        opening_balance: 25000.5,
        money_received: null,
        money_paid: null,
        expected_closing_balance: null,
        actual_closing_balance: 28450.75,
        discrepancy_amount: 0,
        discrepancy_type: "none",
        discrepancy_note: "",
        is_finalized: true,
      },
      {
        business_date: "2026-12-01",
        account_id: "acc-bank1",
        opening_balance: 100000,
        money_received: null,
        money_paid: null,
        expected_closing_balance: null,
        actual_closing_balance: 97000,
        discrepancy_amount: 0,
        discrepancy_type: "none",
        discrepancy_note: "",
        is_finalized: true,
      },
      {
        business_date: "2026-12-01",
        account_id: "acc-upi",
        opening_balance: 15000,
        money_received: null,
        money_paid: null,
        expected_closing_balance: null,
        actual_closing_balance: 16200,
        discrepancy_amount: 0,
        discrepancy_type: "none",
        discrepancy_note: "",
        is_finalized: true,
      },
    ];

    // Suppose 2026-12-02 was a shop holiday (no report), opening on 2026-12-03 carries forward 2026-12-01
    const day3Openings = resolveOpeningBalancesForDate({
      businessDate: "2026-12-03",
      accounts: sampleAccounts,
      initialBalances: sampleInitials,
      finalizedClosings: day1Closings,
      finalizedReportDates: ["2026-12-01"],
    });

    expect(day3Openings.openings.map((o) => o.opening_balance)).toEqual([
      28450.75, 97000, 16200,
    ]);
    expect(day3Openings.openings[0].source_type).toBe("carry_forward");
    expect(day3Openings.openings[0].source_closing_date).toBe("2026-12-01");
  });

  it("Scenario 2: Pending previous-day closing & draft closings are NEVER carried forward", () => {
    const draftClosing: DailyClosingRecord[] = [
      {
        business_date: "2026-12-02",
        account_id: "acc-cash",
        opening_balance: 25000.5,
        money_received: null,
        money_paid: null,
        expected_closing_balance: null,
        actual_closing_balance: 99999, // unconfirmed draft!
        discrepancy_amount: 0,
        discrepancy_type: "none",
        discrepancy_note: "",
        is_finalized: false,
      },
    ];

    const res = resolveOpeningBalancesForDate({
      businessDate: "2026-12-03",
      accounts: sampleAccounts,
      initialBalances: sampleInitials,
      finalizedClosings: draftClosing,
      finalizedReportDates: [], // 2026-12-02 NOT finalized
      activityDatesBeforeTarget: ["2026-12-02"],
    });

    // Must NOT carry forward 99999; falls back to initial balance
    expect(res.openings[0].opening_balance).toBe(25000.5);
    expect(res.yesterday_not_finalized).toBe(true);
    expect(res.pending_closing_dates).toEqual(["2026-12-02"]);
  });

  it("Scenario 3: Adding a new financial account later with effective date & initial balance", () => {
    const accountsWithNew: FinancialAccount[] = [
      ...sampleAccounts,
      {
        id: "acc-bank2",
        workspace_id: "ws-1",
        name: "Bank Account 2",
        account_type: "bank",
        is_default: false,
        is_active: true,
        effective_from_date: "2026-12-05",
        deactivated_at: null,
        display_order: 4,
        created_by: "user-admin",
        created_at: "2026-12-05T08:00:00Z",
      },
    ];
    const initialsWithNew: AccountInitialBalance[] = [
      ...sampleInitials,
      {
        id: "init-4",
        workspace_id: "ws-1",
        account_id: "acc-bank2",
        effective_date: "2026-12-05",
        initial_balance: 50000,
        notes: "New SBI account",
        created_by: "user-admin",
        created_at: "2026-12-05T08:00:00Z",
      },
    ];

    // Before effective date: not included
    const dec04 = resolveOpeningBalancesForDate({
      businessDate: "2026-12-04",
      accounts: accountsWithNew,
      initialBalances: initialsWithNew,
      finalizedClosings: [],
      finalizedReportDates: [],
    });
    expect(dec04.openings.find((o) => o.account_id === "acc-bank2")).toBeUndefined();

    // On effective date: starts with 50,000
    const dec05 = resolveOpeningBalancesForDate({
      businessDate: "2026-12-05",
      accounts: accountsWithNew,
      initialBalances: initialsWithNew,
      finalizedClosings: [],
      finalizedReportDates: [],
    });
    expect(dec05.openings.find((o) => o.account_id === "acc-bank2")?.opening_balance).toBe(50000);
  });

  it("Scenario 4 & 5: Correcting a previous finalized closing balance & cascading subsequent opening balances", () => {
    expect(() =>
      cascadeHistoricalClosingCorrection({
        targetDate: "2026-12-01",
        accountId: "acc-cash",
        newClosingBalance: 29000,
        reason: "ok", // too short
        openings: [],
        finalizedReportDates: ["2026-12-01"],
      })
    ).toThrow();

    const openings = [
      { business_date: "2026-12-01", account_id: "acc-cash", opening_balance: 25000 },
      { business_date: "2026-12-02", account_id: "acc-cash", opening_balance: 28000 },
      { business_date: "2026-12-03", account_id: "acc-cash", opening_balance: 28000 },
      { business_date: "2026-12-04", account_id: "acc-cash", opening_balance: 31000 }, // after finalized Dec 03
    ];

    const result = cascadeHistoricalClosingCorrection({
      targetDate: "2026-12-01",
      accountId: "acc-cash",
      newClosingBalance: 29500,
      reason: "Recounted cash register bundle from Dec 1 evening",
      openings,
      finalizedReportDates: ["2026-12-01", "2026-12-03"],
    });

    // Dec 02 & Dec 03 opening balances were fed from Dec 01 (before Dec 03's own closing took over for Dec 04)
    expect(result.affectedRecords).toEqual([
      { business_date: "2026-12-02", old_opening_balance: 28000, new_opening_balance: 29500 },
      { business_date: "2026-12-03", old_opening_balance: 28000, new_opening_balance: 29500 },
    ]);
    expect(result.updatedOpenings.find((o) => o.business_date === "2026-12-04")?.opening_balance).toBe(31000);
  });

  it("Scenario 6: Negative daily profit subtracts from accumulated profit", () => {
    const dayProfit = calculateDailyProfit({
      aepsCommission: 400,
      upiCommission: 150,
      otherIncome: 50,
      expenses: [500, 300],
      losses: [1000],
    });

    expect(dayProfit.totalEarnings).toBe(600);
    expect(dayProfit.totalExpenses).toBe(800);
    expect(dayProfit.totalLosses).toBe(1000);
    expect(dayProfit.netProfit).toBe(-1200);
    expect(dayProfit.isLossDay).toBe(true);

    const existingLedger: Pick<
      ProfitLedgerEntry,
      "business_date" | "net_profit_delta" | "idempotency_key"
    >[] = [
      { business_date: "2026-12-01", net_profit_delta: 2500, idempotency_key: "2026-12-01:v1" },
    ];

    const ledgerUpdate = computeProfitLedgerUpdate({
      businessDate: "2026-12-02",
      reportId: "rpt-2",
      reportStatus: "draft",
      reportVersion: 1,
      newNetProfit: dayProfit.netProfit,
      existingLedgerEntries: existingLedger,
    });

    expect(ledgerUpdate.netProfitDelta).toBe(-1200);
    expect(ledgerUpdate.accumulatedProfitAfter).toBe(1300);
  });

  it("Scenario 7: Positive daily profit excludes AEPS/UPI transaction volumes & account balance differences", () => {
    // Even if AEPS withdrawals are ₹5,00,000 and UPI volume is ₹3,00,000, ONLY commissions count!
    const earnings = calculateServiceEarnings({
      aeps_commission: 1850.25,
      upi_commission: 640.75,
      other_income: 200,
    });
    expect(earnings.totalBusinessEarnings).toBe(2691);

    const profit = calculateDailyProfit({
      aepsCommission: 1850.25,
      upiCommission: 640.75,
      otherIncome: 200,
      expenses: [350, 141],
      losses: [],
    });
    expect(profit.netProfit).toBe(2200);
    expect(profit.isLossDay).toBe(false);
  });

  it("Scenario 8 & 9: Concurrent/duplicate finalization prevention & readiness validation", () => {
    const readinessMissing = validateNightClosingReadiness({
      businessDate: "2026-12-05",
      activeAccounts: sampleAccounts,
      closingsByAccountId: {
        "acc-cash": { actual_closing_balance: 20000 },
      },
      serviceSummary: null,
      reportStatus: "draft",
    });
    expect(readinessMissing.isReady).toBe(false);
    expect(readinessMissing.missingItems.length).toBeGreaterThanOrEqual(3);

    expect(() =>
      computeProfitLedgerUpdate({
        businessDate: "2026-12-05",
        reportId: "rpt-5",
        reportStatus: "finalized",
        reportVersion: 1,
        newNetProfit: 1500,
        existingLedgerEntries: [],
      })
    ).toThrow(/already finalized/i);
  });

  it("Scenario 10: Account reconciliation differences flag unexplained discrepancies without altering profit", () => {
    const recon = calculateAccountReconciliation({
      openingBalance: 25000,
      moneyReceived: 80000,
      moneyPaid: 65000,
      actualClosingBalance: 39500,
    });

    expect(recon.expectedClosingBalance).toBe(40000);
    expect(recon.difference).toBe(-500);
    expect(recon.discrepancyType).toBe("unexplained");
    expect(recon.needsReview).toBe(true);
  });

  it("Scenario 11: Inter-account transfers balance out across own accounts without counting as revenue/expense", () => {
    const summary = summarizeAccountTransfers([
      { from_account_id: "acc-cash", to_account_id: "acc-bank1", amount: 15000 },
      { from_account_id: "acc-upi", to_account_id: "acc-bank1", amount: 5000 },
    ]);

    expect(summary["acc-cash"].transfersOut).toBe(15000);
    expect(summary["acc-bank1"].transfersIn).toBe(20000);
    expect(summary["acc-upi"].transfersOut).toBe(5000);
  });

  it("Scenario 12: Editing and reopening finalized reports creates a profit adjustment delta instead of duplicating", () => {
    const existingLedger: Pick<
      ProfitLedgerEntry,
      "business_date" | "net_profit_delta" | "idempotency_key"
    >[] = [
      { business_date: "2026-12-01", net_profit_delta: 1500, idempotency_key: "2026-12-01:v1" },
      { business_date: "2026-12-02", net_profit_delta: 2000, idempotency_key: "2026-12-02:v1" },
    ];

    // Admin reopened 2026-12-01 and added a forgotten ₹200 expense -> new Net Profit is ₹1300
    const adjustment = computeProfitLedgerUpdate({
      businessDate: "2026-12-01",
      reportId: "rpt-1",
      reportStatus: "reopened",
      reportVersion: 2,
      newNetProfit: 1300,
      existingLedgerEntries: existingLedger,
    });

    expect(adjustment.entryType).toBe("correction_adjustment");
    expect(adjustment.netProfitDelta).toBe(-200);
    expect(adjustment.accumulatedProfitAfter).toBe(3300);
    expect(adjustment.shouldInsert).toBe(true);
  });

  it("Scenario 13: Loans summary & repayment calculation closes loan on full payoff and blocks overpayment", () => {
    const summary = calculateLoanSummary(
      [
        { principal_amount: 100000, outstanding_principal: 65000, status: "active", loan_type: "gold" },
        { principal_amount: 50000, outstanding_principal: 20000, status: "active", loan_type: "personal" },
        { principal_amount: 30000, outstanding_principal: 0, status: "closed", loan_type: "bank" },
      ],
      [
        { principal_paid: 35000, interest_paid: 3200 },
        { principal_paid: 30000, interest_paid: 0 },
        { principal_paid: 30000, interest_paid: 1800 },
      ]
    );

    expect(summary.activeCount).toBe(2);
    expect(summary.closedCount).toBe(1);
    expect(summary.totalOriginalPrincipal).toBe(180000);
    expect(summary.totalOutstandingPrincipal).toBe(85000);
    expect(summary.totalPrincipalRepaid).toBe(95000);
    expect(summary.totalInterestPaid).toBe(5000);
    expect(summary.totalPaidOverall).toBe(100000);

    const partial = computeLoanPaymentEffect({
      outstandingPrincipal: 65000,
      principalPaid: 15000,
      interestPaid: 1200,
    });
    expect(partial.newOutstandingPrincipal).toBe(50000);
    expect(partial.newStatus).toBe("active");

    const finalPayoff = computeLoanPaymentEffect({
      outstandingPrincipal: 20000,
      principalPaid: 20000,
      interestPaid: 500,
    });
    expect(finalPayoff.newOutstandingPrincipal).toBe(0);
    expect(finalPayoff.newStatus).toBe("closed");
    expect(finalPayoff.totalPaid).toBe(20500);

    expect(() =>
      computeLoanPaymentEffect({
        outstandingPrincipal: 20000,
        principalPaid: 25000,
        interestPaid: 0,
      })
    ).toThrow(/exceeds remaining loan balance/i);
  });

  it("Scenario 14: Calculates monthly & accrued interest on total loan amount and tracks 1-click interest payments", () => {
    // ₹1,00,000 at 12% yearly => ₹1,000/month, ₹12,000/year
    const yearlyEst = calculateLoanInterestEstimate({
      totalAmount: 100000,
      interestRate: 12,
      interestPeriod: "yearly",
      startDate: "2026-11-17",
      asOfDate: "2026-12-17", // 30 days
      totalInterestPaid: 0,
    });
    expect(yearlyEst.monthlyInterest).toBe(1000);
    expect(yearlyEst.yearlyInterest).toBe(12000);
    expect(yearlyEst.daysElapsed).toBe(30);
    expect(yearlyEst.totalAccruedInterest).toBe(1000);
    expect(yearlyEst.pendingInterestDue).toBe(1000);
    expect(yearlyEst.quickPayInterestAmount).toBe(1000);

    // After marking ₹1,000 interest paid, pending drops to 0, quickPay offers next 1-month ₹1,000
    const afterPaid = calculateLoanInterestEstimate({
      totalAmount: 100000,
      interestRate: 12,
      interestPeriod: "yearly",
      startDate: "2026-11-17",
      asOfDate: "2026-12-17",
      totalInterestPaid: 1000,
    });
    expect(afterPaid.pendingInterestDue).toBe(0);
    expect(afterPaid.quickPayInterestAmount).toBe(1000);

    // ₹50,000 at 2% monthly => ₹1,000/month
    const monthlyEst = calculateLoanInterestEstimate({
      totalAmount: 50000,
      interestRate: 2,
      interestPeriod: "monthly",
      startDate: "2026-12-02",
      asOfDate: "2026-12-17", // 15 days => ₹500
      totalInterestPaid: 0,
    });
    expect(monthlyEst.monthlyInterest).toBe(1000);
    expect(monthlyEst.pendingInterestDue).toBe(500);
  });
});

