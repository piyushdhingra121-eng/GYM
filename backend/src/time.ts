import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";

export const DATE_FMT = "yyyy-MM-dd";

/** Today's date (YYYY-MM-DD) in the given IANA timezone. */
export function todayStr(tz = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Hour of the day (0–23) in the given IANA timezone. */
export function localHour(tz = "Asia/Kolkata", at = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(at));
}

export const addDaysStr = (s: string, n: number) => format(addDays(parseISO(s), n), DATE_FMT);

/** a - b in whole calendar days (both YYYY-MM-DD). */
export const diffDays = (a: string, b: string) => differenceInCalendarDays(parseISO(a), parseISO(b));

export const fmtDate = (s?: string | null) => (s ? format(parseISO(s), "d MMM yyyy") : "—");
export const fmtDay = (s?: string | null) => (s ? format(parseISO(s), "EEE, d MMM") : "—");
export const fmtShort = (s?: string | null) => (s ? format(parseISO(s), "d MMM") : "—");
export const fmtMonth = (ym: string) => format(parseISO(`${ym}-01`), "MMM");
export const fmtMonthLong = (ym: string) => format(parseISO(`${ym}-01`), "MMMM yyyy");

/** ['2026-01', ..., '2026-12'] ending with the month of `today`. */
export function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export function relDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** UTC ISO timestamp -> "8 Dec, 6:30 pm" in the club timezone. */
export function fmtStamp(iso: string, tz = "Asia/Kolkata") {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** UTC ISO timestamp -> "8 Dec" in the club timezone. */
export function fmtStampDay(iso: string, tz = "Asia/Kolkata") {
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(iso));
}

export const nowIso = () => new Date().toISOString();
