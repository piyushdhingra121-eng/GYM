// Check-ins from the fingerprint machine.
//
// A small program on a computer in the gym (the machine-bridge folder) copies every check-in from the machine into the
// checkins table and notes in the machines table that the machine was reached. The website only READS them (this file).
// The machine knows people by a "User ID", not by member number. The rule that ties them together, the same one the machine
// program uses (machine-bridge/lib/match.mjs): a member's machine ID is the number at the end of their member number
// without leading zeros. AE-0007 is ID 7, AE-0142 is ID 142. Nothing is stored to link them, so changing a member's
// number changes who their check-ins belong to.
import { format, isValid, parseISO } from "date-fns";
import { q } from "./db";
import { DATE_FMT, addDaysStr, diffDays } from "./time";
import type { MemberRow } from "./types";

/** The machine ID a member number stands for ("AE-0007" is "7"), or null when it ends in no number or only zeros. */
export function machineNumberOf(memberNo: string | null | undefined): string | null {
  const m = /(\d+)\s*$/.exec(String(memberNo ?? ""));
  if (!m) return null;
  const id = m[1].replace(/^0+(?=\d)/, "");
  return id === "0" ? null : id;
}

/**
 * The same rule as machineNumberOf, written for the database, so that a question about one member's check-ins can be
 * asked in one go without loading every member first. It gives '' where machineNumberOf gives null. (Checked against
 * machineNumberOf for a list of awkward member numbers when this was written.)
 */
export const machineNumberSql = (column: string) =>
  `ltrim(substr(trim(${column}), length(rtrim(trim(${column}), '0123456789')) + 1), '0')`;

/** Is this a real calendar date written YYYY-MM-DD? (2026-02-31 is not.) */
export function validDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseISO(s);
  return isValid(d) && format(d, DATE_FMT) === s;
}

/** "2026-12-18 06:05:12" -> "6:05 am". (The machine's stamps are plain wall-clock text, so there is no time zone to apply.) */
export function fmtClock(stamp: string | null | undefined): string {
  const m = /(\d{2}):(\d{2})/.exec(String(stamp ?? "").slice(11));
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "am" : "pm"}`;
}

export interface PunchRow {
  device_user_id: string;
  /** The person's name as it is saved on the machine. */
  machine_name: string | null;
  checked_at: string;
}

/** Every check-in of one day (YYYY-MM-DD, club time), earliest first. */
export async function loadPunches(clubId: number, day: string): Promise<PunchRow[]> {
  return q<PunchRow>(
    "SELECT device_user_id, machine_name, checked_at FROM checkins WHERE club_id = ? AND checked_on = ? ORDER BY checked_at, id",
    [clubId, day],
  );
}

export interface MachineRow {
  id: number;
  serial: string;
  name: string | null;
  firmware: string | null;
  /** UTC time the machine was last reached. */
  last_seen_at: string | null;
  last_synced_at: string | null;
  /** Why the machine could not be reached the last time, in plain words (null = it was fine). */
  last_error: string | null;
  last_error_at: string | null;
  punches_on_machine: number | null;
  users_on_machine: number | null;
  /** How far the machine's clock is ahead (+) or behind (-) the gym's time, in seconds. */
  clock_diff_seconds: number | null;
}

/** The machines that have ever reported (none until the machine program has run once). */
export async function loadMachines(clubId: number): Promise<MachineRow[]> {
  return q<MachineRow>(
    `SELECT id, serial, name, firmware, last_seen_at, last_synced_at, last_error, last_error_at,
            punches_on_machine, users_on_machine, clock_diff_seconds
     FROM machines WHERE club_id = ? ORDER BY id`,
    [clubId],
  );
}

export type MachineHealth = "ok" | "silent" | "problem";

/**
 * Is the machine program doing its job? It writes a note every couple of minutes while it can reach the machine, so a
 * note older than 10 minutes means the program (or the gym computer, or the internet there) stopped.
 */
export function machineHealth(m: MachineRow, nowMs: number = Date.now()): { state: MachineHealth; minutesSinceSeen: number | null } {
  const seen = m.last_seen_at ? Date.parse(m.last_seen_at) : NaN;
  const minutesSinceSeen = Number.isFinite(seen) ? Math.max(0, Math.round((nowMs - seen) / 60000)) : null;
  // A good visit clears the saved problem, so a problem that is still saved is newer than the last good visit.
  if (m.last_error) return { state: "problem", minutesSinceSeen };
  if (minutesSinceSeen == null || minutesSinceSeen > 10) return { state: "silent", minutesSinceSeen };
  return { state: "ok", minutesSinceSeen };
}

/** "5 minutes ahead", "2 hours behind" or "right" (within a minute and a half). */
export function describeClockDifference(seconds: number): string {
  const abs = Math.abs(seconds);
  if (abs < 90) return "right";
  const unit = abs >= 3600 ? `${Number((abs / 3600).toFixed(1))} hours` : `${Math.round(abs / 60)} minutes`;
  return `${unit} ${seconds > 0 ? "ahead" : "behind"}`;
}

/** "3 minutes", "2 hours", "5 days": how long ago, for a count of minutes. */
export function fmtAgo(minutes: number): string {
  if (minutes < 1) return "a moment";
  if (minutes < 90) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours`;
  const days = Math.round(hours / 24);
  return `${days} days`;
}

export interface VisitRow {
  member: MemberRow;
  /** Time of the first and the last check-in of the day, 'YYYY-MM-DD HH:MM:SS'. */
  first: string;
  last: string;
  count: number;
}

export interface UnknownRow {
  /** The ID on the machine. */
  id: string;
  name: string | null;
  first: string;
  count: number;
  /** Member numbers that all claim this ID (two or more); empty when no member's number ends in it. */
  sharedBy: string[];
}

export interface DaySummary {
  /** Members who came, the latest arrival first. */
  visits: VisitRow[];
  /** IDs that belong to no member (or to several), the latest arrival first. */
  unknown: UnknownRow[];
  /** Check-ins in all, counting a person tapping twice as two. */
  punches: number;
}

/** Ties one day's check-ins to the club's members. `punches` must be in time order (loadPunches does that). */
export function matchDay(punches: PunchRow[], members: MemberRow[]): DaySummary {
  const byNumber = new Map<string, MemberRow[]>();
  for (const m of members) {
    const id = machineNumberOf(m.member_no);
    if (!id) continue;
    const list = byNumber.get(id);
    if (list) list.push(m);
    else byNumber.set(id, [m]);
  }
  const people = new Map<string, { name: string | null; first: string; last: string; count: number }>();
  for (const p of punches) {
    const seen = people.get(p.device_user_id);
    if (!seen) {
      people.set(p.device_user_id, { name: p.machine_name, first: p.checked_at, last: p.checked_at, count: 1 });
    } else {
      seen.last = p.checked_at;
      seen.count++;
      if (p.machine_name) seen.name = p.machine_name;
    }
  }
  const visits: VisitRow[] = [];
  const unknown: UnknownRow[] = [];
  for (const [id, p] of people) {
    const found = byNumber.get(id) ?? [];
    if (found.length === 1) visits.push({ member: found[0], first: p.first, last: p.last, count: p.count });
    else unknown.push({ id, name: p.name, first: p.first, count: p.count, sharedBy: found.length > 1 ? found.map((m) => m.member_no) : [] });
  }
  const newestFirst = (a: { first: string }, b: { first: string }) => (a.first < b.first ? 1 : a.first > b.first ? -1 : 0);
  visits.sort(newestFirst);
  unknown.sort(newestFirst);
  return { visits, unknown, punches: punches.length };
}

export interface MemberVisits {
  /** The time of the last check-in, 'YYYY-MM-DD HH:MM:SS' (null = none yet). */
  lastAt: string | null;
  /** On how many of the last 30 days (today included) they checked in. */
  days30: number;
  /** The most recent days they came, newest first. */
  recent: { day: string; first: string; count: number }[];
}

/**
 * One member's check-ins, found in a single question to the database (the member page asks it together with its other
 * questions). When another member has the same machine ID the answer would mix two people, so callers should not show it then.
 * (The "+" in front of checked_on changes nothing in the answer. It only stops the database from choosing the by-day index
 * for the sorting, which would make it read every check-in of the gym instead of just this person's.)
 */
export async function memberVisits(clubId: number, memberId: number, today: string): Promise<MemberVisits> {
  const rows = await q<{ day: string; first_at: string; last_at: string; n: number }>(
    `SELECT c.checked_on AS day, MIN(c.checked_at) AS first_at, MAX(c.checked_at) AS last_at, COUNT(*) AS n
     FROM members m
     JOIN checkins c ON c.club_id = m.club_id AND c.device_user_id = ${machineNumberSql("m.member_no")}
     WHERE m.id = ? AND m.club_id = ?
     GROUP BY +c.checked_on ORDER BY +c.checked_on DESC LIMIT 400`,
    [memberId, clubId],
  );
  const since = addDaysStr(today, -29);
  return {
    lastAt: rows[0]?.last_at ?? null,
    days30: rows.filter((r) => r.day >= since && r.day <= today).length,
    recent: rows.slice(0, 6).map((r) => ({ day: r.day, first: r.first_at, count: Number(r.n) })),
  };
}

/** "today", "yesterday", "3 days ago" for a check-in day, seen from today. */
export function dayWord(day: string, today: string): string {
  const n = diffDays(day, today);
  if (n === 0) return "today";
  if (n === -1) return "yesterday";
  return n < 0 ? `${-n} days ago` : day;
}
