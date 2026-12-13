// Money is stored as integer minor units (paise / cents) and formatted here.
const locale = (currency: string) => (currency === "INR" ? "en-IN" : "en-US");

/** Whole amounts show without decimals (₹1,500); amounts with paise/cents keep them (₹999.50). */
export function fmtMoney(minor: number, currency = "INR") {
  const digits = Math.round(minor) % 100 !== 0 ? 2 : 0;
  return new Intl.NumberFormat(locale(currency), {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 100);
}

export function fmtCompactMoney(minor: number, currency = "INR") {
  return new Intl.NumberFormat(locale(currency), {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(minor / 100);
}

export const toMinor = (v: string | number) => Math.round(Number(v) * 100);
export const toMajor = (minor: number) => Math.round(minor) / 100;
