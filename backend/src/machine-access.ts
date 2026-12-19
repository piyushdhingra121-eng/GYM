// Stopping members whose plan has expired at the fingerprint machine (the website's half; the other half is the machine
// program in the machine-bridge folder, lib/access.mjs).
//
// With "Stop members whose plan has expired" switched on (Settings), the machine program switches every member whose plan
// has expired OFF on the machine (the machine then does not accept their finger) and switches them ON again as soon as
// they renew. Staff can let one expired member in anyway, for a few days or until they renew ("Let in anyway" on the
// member's page). Admins and anyone else on the machine who is not a member of this gym are never touched.
//
// The website only keeps the rules and shows what is going on. The machine is changed only by the machine program:
//   machine_settings.stop_expired   the switch (written here, read by the program)
//   machine_allowed                 who staff let in anyway (written here, read by the program)
//   machine_stopped                 who the program has switched off (written by the program, shown here)
// "Expired" is exactly the website's own state "expired" (queries.ts, deriveState): the plan's last day is before today and
// the plan is not frozen. The program does the same calculation (machine-bridge/lib/access.mjs, planKind); the test
// backend/scripts/test-machine-access.mjs checks that the two always agree.
import { machineNumberOf, machineNumberSql } from "./checkins";
import { q, q1 } from "./db";
import type { MemberRow } from "./types";

/** "Until they renew": a date no plan will ever reach. The allowance also ends by itself when the member's plan changes. */
export const UNTIL_RENEW = "9999-12-31";

/** How long staff can let an expired member in: a number of days counted from today (today included), or until they renew. */
export const ALLOW_CHOICES: { value: string; label: string; days: number | null }[] = [
  { value: "1", label: "Today only", days: 1 },
  { value: "3", label: "3 days", days: 3 },
  { value: "7", label: "7 days", days: 7 },
  { value: "14", label: "14 days", days: 14 },
  { value: "30", label: "30 days", days: 30 },
  { value: "renew", label: "Until they renew", days: null },
];
export const DEFAULT_ALLOW = "3";

export interface MachineRules {
  /** The switch in Settings. */
  stopExpired: boolean;
  /** When the machine program last looked at the rules (UTC time), or null when it never has. */
  checkedAt: string | null;
  /** What went wrong the last time, in plain words (null = nothing). */
  error: string | null;
  errorAt: string | null;
  /** How many people the program has switched off on the machine right now (null = not known yet). */
  stoppedNow: number | null;
  /** When the one-person test passed on the machine (UTC time), or null when it has not been done. Nobody is switched off before that. */
  verifiedAt: string | null;
}

export const NO_RULES: MachineRules = { stopExpired: false, checkedAt: null, error: null, errorAt: null, stoppedNow: null, verifiedAt: null };

interface RulesRow {
  stop_expired: number | null;
  access_checked_at: string | null;
  access_error: string | null;
  access_error_at: string | null;
  stopped_now: number | null;
  verified_at: string | null;
}

export const rulesFromRow = (r: RulesRow | undefined): MachineRules =>
  r
    ? {
        stopExpired: Number(r.stop_expired) === 1,
        checkedAt: r.access_checked_at,
        error: r.access_error,
        errorAt: r.access_error_at,
        stoppedNow: r.stopped_now == null ? null : Number(r.stopped_now),
        verifiedAt: r.verified_at,
      }
    : NO_RULES;

export async function loadMachineRules(clubId: number): Promise<MachineRules> {
  return rulesFromRow(
    await q1<RulesRow>(
      "SELECT stop_expired, access_checked_at, access_error, access_error_at, stopped_now, verified_at FROM machine_settings WHERE club_id = ?",
      [clubId],
    ),
  );
}

export type RulesHealth = "ok" | "untested" | "never" | "silent" | "problem";

/**
 * Is the machine program applying the rules? It writes a note every couple of minutes while it runs, so a note older than
 * 10 minutes means it stopped (or the gym computer, or its internet). "never" = it has not reported about the rules yet.
 * "untested" = the one-person test has not passed on the machine yet, so nobody is switched off.
 */
export function rulesHealth(rules: MachineRules, nowMs: number = Date.now()): { state: RulesHealth; minutes: number | null } {
  const seen = rules.checkedAt ? Date.parse(rules.checkedAt) : NaN;
  const minutes = Number.isFinite(seen) ? Math.max(0, Math.round((nowMs - seen) / 60000)) : null;
  if (rules.stopExpired && !rules.verifiedAt) return { state: "untested", minutes };
  if (minutes == null) return { state: "never", minutes };
  if (rules.error && minutes <= 10) return { state: "problem", minutes };
  if (minutes > 10) return { state: "silent", minutes };
  return { state: "ok", minutes };
}

/** What to tell staff when the rules are not being applied (null = all fine). */
export function rulesNotice(rules: MachineRules, nowMs: number = Date.now()): { tone: "warning" | "danger"; text: string } | null {
  if (!rules.stopExpired) return null;
  const h = rulesHealth(rules, nowMs);
  switch (h.state) {
    case "ok":
      return null;
    case "untested":
      return {
        tone: "warning",
        text: "Not tested on your machine yet, so nobody is switched off. On the gym computer double-click 5-try-one-person.bat once: it switches one person off, asks you to try their finger, and switches them on again.",
      };
    case "problem":
      return { tone: "danger", text: `The machine program says: ${rules.error}` };
    case "never":
      return {
        tone: "warning",
        text: "The machine program on the gym computer has not reported about this yet. Copy the newest machine-bridge folder to the gym computer and start 4-run again (steps: READ-ME-FIRST.txt), or nothing changes at the machine.",
      };
    case "silent":
      return {
        tone: "warning",
        text: `The gym computer has not reported for ${h.minutes != null && h.minutes >= 90 ? `${Math.round(h.minutes / 60)} hours` : `${h.minutes} minutes`}. Is it switched on, with the machine program (4-run) running? Changes reach the machine only while it runs.`,
      };
  }
}

export interface AllowedRow {
  member_id: number;
  /** The end date of the expired plan this was given for. It counts only while that is still the member's plan end. */
  plan_end: string;
  /** The last day they may come in, 'YYYY-MM-DD' (UNTIL_RENEW = until they renew). */
  until_date: string;
  allowed_by: string | null;
  created_at: string;
}

export async function loadAllowed(clubId: number): Promise<AllowedRow[]> {
  return q<AllowedRow>("SELECT member_id, plan_end, until_date, allowed_by, created_at FROM machine_allowed WHERE club_id = ?", [clubId]);
}

/** Does this "let in anyway" count today? Only for the plan it was given for, and until its last day. */
export function allowedNow(a: Pick<AllowedRow, "plan_end" | "until_date"> | null | undefined, endDate: string | null, today: string): boolean {
  return !!a && !!endDate && a.plan_end === endDate && a.until_date >= today;
}

export interface StoppedRow {
  device_user_id: string;
  stopped_at: string;
}

/** The IDs the machine program has switched off on the machine. */
export async function loadStopped(clubId: number): Promise<StoppedRow[]> {
  return q<StoppedRow>("SELECT device_user_id, stopped_at FROM machine_stopped WHERE club_id = ? ORDER BY CAST(device_user_id AS INTEGER), device_user_id", [clubId]);
}

/** What one member's page needs to know, found in one question to the database. */
export interface MemberEntryFacts {
  rules: MachineRules;
  allow: Pick<AllowedRow, "plan_end" | "until_date" | "allowed_by" | "created_at"> | null;
  /** The program has this member's machine ID switched off right now. */
  stoppedOnMachine: boolean;
}

export async function loadMemberEntryFacts(clubId: number, memberId: number): Promise<MemberEntryFacts> {
  // The settings row is joined once (not asked for column by column); a club with no row gets NULLs, which read as "switch off".
  const r = await q1<RulesRow & { has_rules: number | null; allow_plan_end: string | null; allow_until: string | null; allow_by: string | null; allow_at: string | null; stopped: number }>(
    `SELECT s.club_id AS has_rules, s.stop_expired, s.access_checked_at, s.access_error, s.access_error_at, s.stopped_now, s.verified_at,
            a.plan_end AS allow_plan_end, a.until_date AS allow_until, a.allowed_by AS allow_by, a.created_at AS allow_at,
            (SELECT COUNT(*) FROM machine_stopped st JOIN members mm ON mm.id = ? AND mm.club_id = st.club_id
               AND st.device_user_id = ${machineNumberSql("mm.member_no")} WHERE st.club_id = ?) AS stopped
     FROM (SELECT ? AS club_id) c
     LEFT JOIN machine_settings s ON s.club_id = c.club_id
     LEFT JOIN machine_allowed a ON a.member_id = ? AND a.club_id = c.club_id`,
    [memberId, clubId, clubId, memberId],
  );
  return {
    rules: rulesFromRow(r && r.has_rules != null ? r : undefined),
    allow: r?.allow_until && r.allow_plan_end ? { plan_end: r.allow_plan_end, until_date: r.allow_until, allowed_by: r.allow_by, created_at: r.allow_at ?? "" } : null,
    stoppedOnMachine: Number(r?.stopped ?? 0) > 0,
  };
}

/** The word for a last day: "Mon, 22 Dec", or "they renew". Takes a formatter so that this file does not depend on date-fns itself. */
export const allowedUntilText = (until: string, fmt: (s: string) => string) => (until === UNTIL_RENEW ? "they renew" : fmt(until));

export type EntryKind =
  | "off" //        the switch is off: nobody is stopped
  | "unmatched" //  the member number does not end in a number, so the machine cannot be linked to them
  | "shared" //     another member has the same machine ID, so nobody with that ID is stopped
  | "running" //    plan running: the machine accepts them
  | "opening" //    plan running, but still switched off at the machine; they are switched on again within a minute
  | "left" //       frozen or no plan: the machine is left as it is
  | "stopped" //    switched off at the machine
  | "stopping" //   expired, will be switched off within a minute
  | "allowed" //    expired but let in by staff, the machine accepts them
  | "allowing"; //  expired and let in by staff, will be switched on within a minute

/** What the machine does about one member, in one word (see EntryKind). `shared` = another member has the same machine ID. */
export function entryKind(a: {
  stopExpired: boolean;
  state: MemberRow["state"];
  memberNo: string;
  shared: boolean;
  allowed: boolean;
  stoppedOnMachine: boolean;
}): EntryKind {
  // With the switch off the program lets back in everybody it had switched off, so for a moment some may still be off.
  if (!a.stopExpired) return a.stoppedOnMachine ? "opening" : "off";
  if (machineNumberOf(a.memberNo) == null) return "unmatched";
  if (a.shared) return "shared";
  if (a.state === "expired") {
    if (a.allowed) return a.stoppedOnMachine ? "allowing" : "allowed";
    return a.stoppedOnMachine ? "stopped" : "stopping";
  }
  if (a.state === "active" || a.state === "expiring") return a.stoppedOnMachine ? "opening" : "running";
  return a.stoppedOnMachine ? "stopped" : "left";
}

export interface StopPreview {
  /** Expired members who would be switched off (those who are saved on the machine; the website cannot tell which are). */
  wouldStop: number;
  /** Expired members who are let in anyway. */
  allowed: number;
  /** Expired members the machine cannot be linked to (no number at the end of their member number, or a number shared with another member). */
  unmatched: number;
}

/** Counts what switching the rule on would do right now. */
export function previewStops(members: MemberRow[], allowed: AllowedRow[], today: string): StopPreview {
  const count = new Map<string, number>();
  for (const m of members) {
    const id = machineNumberOf(m.member_no);
    if (id) count.set(id, (count.get(id) ?? 0) + 1);
  }
  const allow = new Map(allowed.map((a) => [a.member_id, a]));
  const out: StopPreview = { wouldStop: 0, allowed: 0, unmatched: 0 };
  for (const m of members) {
    if (m.state !== "expired") continue;
    const id = machineNumberOf(m.member_no);
    if (!id || (count.get(id) ?? 0) !== 1) out.unmatched++;
    else if (allowedNow(allow.get(m.id), m.end_date, today)) out.allowed++;
    else out.wouldStop++;
  }
  return out;
}
