import { cache } from "react";
import { format, parseISO, startOfMonth, subMonths } from "date-fns";
import { q, q1 } from "./db";
import { addDaysStr, diffDays, lastMonths } from "./time";
import type { MemberRow, MemberState, Plan, Template } from "./types";

export { templateVars } from "./message-vars";

export function deriveState(
  msStatus: string | null,
  endDate: string | null,
  today: string,
): { state: MemberState; days_left: number | null } {
  if (!endDate) return { state: "noplan", days_left: null };
  const days_left = diffDays(endDate, today);
  if (msStatus === "paused") return { state: "frozen", days_left };
  if (days_left < 0) return { state: "expired", days_left };
  if (days_left <= 7) return { state: "expiring", days_left };
  return { state: "active", days_left };
}

/** Every member of the club with their latest (non-cancelled) membership and derived state. */
export const loadMembers = cache(async (clubId: number, today: string): Promise<MemberRow[]> => {
  const rows = await q<Omit<MemberRow, "state" | "days_left">>(
    `SELECT m.id, m.member_no, m.name, m.phone, m.whatsapp, m.email, m.joined_on, m.photo_v,
            cur.id AS ms_id, cur.plan_name, cur.status AS ms_status, cur.start_date, cur.end_date, cur.price AS ms_price,
            (SELECT created_at FROM contact_log c WHERE c.member_id = m.id ORDER BY created_at DESC, id DESC LIMIT 1) AS last_contact_at,
            (SELECT channel FROM contact_log c WHERE c.member_id = m.id ORDER BY created_at DESC, id DESC LIMIT 1) AS last_contact_channel
     FROM members m
     LEFT JOIN memberships cur ON cur.id = (
       SELECT id FROM memberships WHERE member_id = m.id AND status != 'cancelled'
       ORDER BY end_date DESC, id DESC LIMIT 1)
     WHERE m.club_id = ?
     ORDER BY m.name COLLATE NOCASE`,
    [clubId],
  );
  return rows.map((r) => ({ ...r, ...deriveState(r.ms_status, r.end_date, today) }));
});

export async function loadPlans(clubId: number, activeOnly = false): Promise<Plan[]> {
  return q<Plan>(
    `SELECT id, name, description, price, duration_days, active FROM plans
     WHERE club_id = ? ${activeOnly ? "AND active = 1" : ""} ORDER BY duration_days, price`,
    [clubId],
  );
}

export async function loadTemplates(clubId: number): Promise<Template[]> {
  return q<Template>("SELECT key, label, body FROM templates WHERE club_id = ? ORDER BY id", [clubId]);
}

export interface MonthRevenue {
  ym: string;
  new: number;
  renewal: number;
  other: number;
  total: number;
  count: number;
}

/** Collected revenue per month (net of refunds), split by new vs renewal, for the last `months` months. */
export async function revenueByMonth(clubId: number, today: string, months = 12): Promise<MonthRevenue[]> {
  const keys = lastMonths(today, months);
  const rows = await q<{ ym: string; kind: string; total: number; n: number }>(
    `SELECT substr(paid_on, 1, 7) AS ym, kind,
            SUM(CASE WHEN status = 'paid' THEN amount ELSE -amount END) AS total,
            SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS n
     FROM payments WHERE club_id = ? AND paid_on >= ? GROUP BY ym, kind`,
    [clubId, `${keys[0]}-01`],
  );
  return keys.map((ym) => {
    const mine = rows.filter((r) => r.ym === ym);
    const sum = (k: string) => mine.filter((r) => r.kind === k).reduce((a, r) => a + Number(r.total), 0);
    const nw = sum("new");
    const renewal = sum("renewal");
    const other = sum("other");
    return { ym, new: nw, renewal, other, total: nw + renewal + other, count: mine.reduce((a, r) => a + Number(r.n), 0) };
  });
}

/** Revenue from the 1st of last month up to the same day-of-month as today (fair comparison for a partial month). */
export async function revenueLastMonthToDate(clubId: number, today: string): Promise<number> {
  const t = subMonths(parseISO(today), 1);
  const r = await q1<{ t: number }>(
    `SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE -amount END), 0) AS t
     FROM payments WHERE club_id = ? AND paid_on BETWEEN ? AND ?`,
    [clubId, format(startOfMonth(t), "yyyy-MM-dd"), format(t, "yyyy-MM-dd")],
  );
  return Number(r?.t ?? 0);
}

export async function followupCounts(clubId: number, today: string) {
  const r = await q1<{ due: number; open: number }>(
    `SELECT SUM(CASE WHEN due_on <= ? THEN 1 ELSE 0 END) AS due, COUNT(*) AS open
     FROM followups WHERE club_id = ? AND status = 'open'`,
    [today, clubId],
  );
  return { due: Number(r?.due ?? 0), open: Number(r?.open ?? 0) };
}

export function countStates(members: MemberRow[]) {
  const c: Record<MemberState, number> = { active: 0, expiring: 0, expired: 0, frozen: 0, noplan: 0 };
  for (const m of members) c[m.state]++;
  return c;
}

export const weekAhead = (today: string) => addDaysStr(today, 7);

export function firstParam(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}
