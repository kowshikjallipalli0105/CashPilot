import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { DailyReport, ExpenseRecord } from "@/lib/finance/types";
import { formatISTDateDisplay, formatISTDateTime } from "@/lib/finance/date";
import { formatINR, roundMoney } from "@/lib/finance/money";

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportExpensesToExcel(
  shopName: string,
  expenses: ExpenseRecord[],
  memberMap: Record<string, string>
) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Expenses");

  sheet.columns = [
    { header: "Date", key: "date", width: 15 },
    { header: "Category", key: "category", width: 24 },
    { header: "Description", key: "description", width: 32 },
    { header: "Amount (INR)", key: "amount", width: 16 },
    { header: "Notes", key: "notes", width: 28 },
    { header: "Added By", key: "addedBy", width: 20 },
  ];

  sheet.getRow(1).font = { bold: true };

  for (const exp of expenses) {
    sheet.addRow({
      date: formatISTDateDisplay(exp.business_date),
      category: exp.category_name,
      description: exp.description || "—",
      amount: roundMoney(exp.amount),
      notes: exp.notes || "",
      addedBy: memberMap[exp.created_by] ?? "Family Member",
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(
    blob,
    `${shopName.replace(/\s+/g, "_")}_Expenses.xlsx`
  );
}

export async function exportDailyReportToExcel(
  shopName: string,
  report: DailyReport,
  memberMap: Record<string, string>
) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const summarySheet = workbook.addWorksheet("Daily Summary");

  summarySheet.columns = [
    { header: "Field", key: "field", width: 34 },
    { header: "Value", key: "value", width: 28 },
  ];
  summarySheet.getRow(1).font = { bold: true };

  const rows = [
    ["Business Name", shopName],
    ["Report ID", report.report_number],
    ["Business Date", formatISTDateDisplay(report.business_date)],
    ["Status", report.status.toUpperCase()],
    ["AEPS Withdrawals (Volume)", report.aeps_withdrawals ?? "N/A"],
    ["AEPS Deposits (Volume)", report.aeps_deposits ?? "N/A"],
    ["AEPS Commission (Revenue)", roundMoney(report.aeps_commission)],
    ["UPI Payment Volume", report.upi_volume ?? "N/A"],
    ["UPI Commission (Revenue)", roundMoney(report.upi_commission)],
    ["Other Income (Revenue)", roundMoney(report.other_income)],
    ["Total Business Earnings", roundMoney(report.total_earnings)],
    ["Total Expenses", roundMoney(report.total_expenses)],
    ["Total Losses", roundMoney(report.total_losses)],
    ["Net Profit", roundMoney(report.net_profit)],
    ["Accumulated Profit", roundMoney(report.accumulated_profit_snapshot)],
    ["Prepared By", memberMap[report.prepared_by] ?? "Family Member"],
    ["Finalized By", report.finalized_by ? (memberMap[report.finalized_by] ?? "Family Member") : "—"],
    ["Closing Timestamp", formatISTDateTime(report.finalized_at)],
  ];

  for (const [field, value] of rows) {
    summarySheet.addRow({ field, value });
  }

  const balancesSheet = workbook.addWorksheet("Account Balances");
  balancesSheet.columns = [
    { header: "Account", key: "account", width: 24 },
    { header: "Opening (INR)", key: "opening", width: 16 },
    { header: "Received (INR)", key: "received", width: 16 },
    { header: "Paid (INR)", key: "paid", width: 16 },
    { header: "Expected Closing", key: "expected", width: 18 },
    { header: "Actual Closing", key: "actual", width: 18 },
    { header: "Difference", key: "diff", width: 16 },
    { header: "Discrepancy Type", key: "type", width: 22 },
  ];
  balancesSheet.getRow(1).font = { bold: true };

  for (const r of report.reconciliation_json) {
    balancesSheet.addRow({
      account: r.account_name,
      opening: roundMoney(r.opening_balance),
      received: r.money_received !== null ? roundMoney(r.money_received) : "—",
      paid: r.money_paid !== null ? roundMoney(r.money_paid) : "—",
      expected: r.expected_closing_balance !== null ? roundMoney(r.expected_closing_balance) : "—",
      actual: roundMoney(r.actual_closing_balance),
      diff: roundMoney(r.discrepancy_amount),
      type: r.discrepancy_type,
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `${report.report_number}_${report.business_date}.xlsx`);
}

export function exportDailyReportToPDF(
  shopName: string,
  report: DailyReport,
  memberMap: Record<string, string>
) {
  const doc = new jsPDF();

  doc.setFontSize(16);
  doc.text(shopName, 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(80);
  doc.text(`Daily Financial Report · ${report.report_number}`, 14, 23);
  doc.text(
    `Business Date: ${formatISTDateDisplay(report.business_date)}  |  Status: ${report.status.toUpperCase()}`,
    14,
    29
  );
  doc.text(
    `Prepared By: ${memberMap[report.prepared_by] ?? "Member"}  |  Finalized By: ${
      report.finalized_by ? (memberMap[report.finalized_by] ?? "Member") : "—"
    }  |  Closed: ${formatISTDateTime(report.finalized_at)}`,
    14,
    35
  );

  // Earnings & Profit Summary
  autoTable(doc, {
    startY: 42,
    head: [["Profit & Service Summary", "Amount / Volume"]],
    body: [
      ["AEPS Withdrawals (Customer Volume)", report.aeps_withdrawals !== null ? formatINR(report.aeps_withdrawals) : "Not entered"],
      ["AEPS Deposits (Customer Volume)", report.aeps_deposits !== null ? formatINR(report.aeps_deposits) : "Not entered"],
      ["AEPS Commission (Revenue)", formatINR(report.aeps_commission)],
      ["UPI Payment Volume", report.upi_volume !== null ? formatINR(report.upi_volume) : "Not entered"],
      ["UPI Commission (Revenue)", formatINR(report.upi_commission)],
      ["Other Income (Revenue)", formatINR(report.other_income)],
      ["Total Business Earnings", formatINR(report.total_earnings)],
      ["Total Expenses", formatINR(report.total_expenses)],
      ["Total Losses", formatINR(report.total_losses)],
      ["Daily Net Profit", formatINR(report.net_profit)],
      ["Accumulated Business Profit", formatINR(report.accumulated_profit_snapshot)],
    ],
    theme: "grid",
    headStyles: { fillColor: [15, 118, 110] },
  });

  const afterSummaryY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;

  // Account-wise opening, closing & reconciliation
  autoTable(doc, {
    startY: afterSummaryY + 8,
    head: [["Account", "Opening", "Expected", "Actual Closing", "Difference", "Note"]],
    body: report.reconciliation_json.map((r) => [
      r.account_name,
      formatINR(r.opening_balance),
      r.expected_closing_balance !== null ? formatINR(r.expected_closing_balance) : "—",
      formatINR(r.actual_closing_balance),
      formatINR(r.discrepancy_amount),
      r.discrepancy_note || r.discrepancy_type,
    ]),
    theme: "grid",
    headStyles: { fillColor: [15, 118, 110] },
  });

  const afterBalancesY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;

  // Expense & Loss Breakdown
  const breakdownRows = [
    ...report.expense_breakdown_json.map((e) => ["Expense", e.category, formatINR(e.amount)]),
    ...report.loss_breakdown_json.map((l) => ["Loss", l.category, formatINR(l.amount)]),
  ];

  if (breakdownRows.length > 0) {
    autoTable(doc, {
      startY: afterBalancesY + 8,
      head: [["Type", "Category", "Amount"]],
      body: breakdownRows,
      theme: "grid",
      headStyles: { fillColor: [51, 65, 85] },
    });
  }

  doc.save(`${report.report_number}_${report.business_date}.pdf`);
}

