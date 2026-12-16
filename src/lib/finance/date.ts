export const IST_TIMEZONE = "Asia/Kolkata";

/**
 * Returns today's business date in Asia/Kolkata as YYYY-MM-DD.
 */
export function getISTToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Shifts a YYYY-MM-DD date string by deltaDays without timezone drift.
 */
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utcDate.toISOString().slice(0, 10);
}

/**
 * Formats YYYY-MM-DD for friendly display (e.g., "16 Dec 2026").
 */
export function formatISTDateDisplay(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(utcDate);
}

/**
 * Formats an ISO timestamp in Asia/Kolkata (e.g., "16 Dec 2026, 09:45 PM IST").
 */
export function formatISTDateTime(isoString: string | null | undefined): string {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

export type ReportPeriod = "daily" | "weekly" | "monthly" | "yearly";

export function getPeriodBounds(
  period: ReportPeriod,
  referenceDate: string = getISTToday()
): { startDate: string; endDate: string } {
  const [y, m] = referenceDate.split("-").map(Number);

  if (period === "daily") {
    return { startDate: referenceDate, endDate: referenceDate };
  }

  if (period === "weekly") {
    // 7-day rolling window ending on referenceDate
    return {
      startDate: shiftDateString(referenceDate, -6),
      endDate: referenceDate,
    };
  }

  if (period === "monthly") {
    const start = `${y}-${String(m).padStart(2, "0")}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return { startDate: start, endDate: end };
  }

  // yearly
  return {
    startDate: `${y}-01-01`,
    endDate: `${y}-12-31`,
  };
}

