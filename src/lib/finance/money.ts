import Decimal from "decimal.js";

Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = string | number | Decimal | null | undefined;

export function toDecimal(value: MoneyInput): Decimal {
  if (value === null || value === undefined || value === "") {
    return new Decimal(0);
  }
  if (value instanceof Decimal) {
    return value;
  }
  const str = String(value).trim();
  if (!str || Number.isNaN(Number(str))) {
    return new Decimal(0);
  }
  return new Decimal(str);
}

export function roundMoney(value: MoneyInput): number {
  return Number(toDecimal(value).toFixed(2));
}

export function toFixedMoneyString(value: MoneyInput): string {
  return toDecimal(value).toFixed(2);
}

export function addMoney(...values: MoneyInput[]): number {
  const total = values.reduce<Decimal>((acc, val) => acc.plus(toDecimal(val)), new Decimal(0));
  return Number(total.toFixed(2));
}

export function subtractMoney(a: MoneyInput, b: MoneyInput): number {
  return Number(toDecimal(a).minus(toDecimal(b)).toFixed(2));
}

export function sumMoney(values: MoneyInput[]): number {
  return addMoney(...values);
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const inrCompactFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatINR(
  value: MoneyInput,
  options?: { showSign?: boolean; compact?: boolean }
): string {
  const num = roundMoney(value);
  const absFormatted = options?.compact
    ? inrCompactFormatter.format(Math.abs(num))
    : inrFormatter.format(Math.abs(num));

  if (num < 0) {
    return `-${absFormatted}`;
  }
  if (num > 0 && options?.showSign) {
    return `+${absFormatted}`;
  }
  return absFormatted;
}

export function formatINRPlain(value: MoneyInput): string {
  const num = roundMoney(value);
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

