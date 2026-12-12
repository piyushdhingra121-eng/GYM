"use server";

import { revalidatePath } from "next/cache";
import { getContext } from "../auth";
import { exec, q, q1 } from "../db";
import { addDaysStr, nowIso, todayStr } from "../time";
import type { FormState } from "../types";
import { done, fail, isDate, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");
const REASONS = ["renewal", "expired", "enquiry", "payment", "other"];

export async function addFollowup(fd: FormData): Promise<FormState> {
  const { club } = await getContext();
  const memberId = Number(str(fd, "member_id")) || null;
  const leadId = Number(str(fd, "lead_id")) || null;
  if (!memberId && !leadId) return fail("Pick who to follow up with.");
  if (memberId && !(await q1("SELECT 1 AS x FROM members WHERE id = ? AND club_id = ?", [memberId, club.id]))) return fail("Member not found.");
  if (leadId && !(await q1("SELECT 1 AS x FROM leads WHERE id = ? AND club_id = ?", [leadId, club.id]))) return fail("Enquiry not found.");
  const due = str(fd, "due_on") || todayStr(club.timezone);
  if (!isDate(due)) return fail("Enter a valid due date.");
  const reason = REASONS.includes(str(fd, "reason")) ? str(fd, "reason") : "other";
  await exec(
    "INSERT INTO followups (club_id, member_id, lead_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?,?)",
    [club.id, memberId, leadId, reason, orNull(str(fd, "note").slice(0, 300)), due, nowIso()],
  );
  refresh();
  return done("Follow-up added");
}

/** Marks a follow-up done, logs the outcome, and optionally schedules the next one. */
export async function completeFollowup(id: number, fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const f = await q1<{ member_id: number | null; lead_id: number | null; reason: string; status: string }>(
    "SELECT member_id, lead_id, reason, status FROM followups WHERE id = ? AND club_id = ?",
    [id, club.id],
  );
  if (!f) return fail("Follow-up not found.");
  const outcome = str(fd, "outcome").slice(0, 500);
  const next = str(fd, "next_due");
  if (next && !isDate(next)) return fail("Enter a valid date for the next follow-up.");

  await exec("UPDATE followups SET status = 'done', outcome = ?, done_at = ? WHERE id = ? AND club_id = ?", [orNull(outcome), nowIso(), id, club.id]);
  if (outcome) {
    await exec(
      "INSERT INTO contact_log (club_id, member_id, lead_id, channel, note, staff_id, created_at) VALUES (?,?,?,'note',?,?,?)",
      [club.id, f.member_id, f.lead_id, outcome, user.staffId, nowIso()],
    );
  }
  if (next) {
    await exec(
      "INSERT INTO followups (club_id, member_id, lead_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?,?)",
      [club.id, f.member_id, f.lead_id, f.reason, outcome ? `After: ${outcome.slice(0, 80)}` : null, next, nowIso()],
    );
  }
  refresh();
  return done("Marked done");
}

export async function snoozeFollowup(id: number, days: number | string): Promise<void> {
  const { club } = await getContext();
  const n = Math.round(Number(days));
  if (!Number.isFinite(n) || n < 1) return;
  await exec("UPDATE followups SET due_on = ? WHERE id = ? AND club_id = ? AND status = 'open'", [
    addDaysStr(todayStr(club.timezone), Math.min(n, 30)),
    id,
    club.id,
  ]);
  refresh();
}

export async function removeFollowup(id: number): Promise<void> {
  const { club } = await getContext();
  await exec("DELETE FROM followups WHERE id = ? AND club_id = ?", [id, club.id]);
  refresh();
}

/** Bulk-add follow-ups (due today) for suggested members. Skips anyone who already has an open one. */
export async function addSuggested(fd: FormData): Promise<void> {
  const { club } = await getContext();
  const reason = REASONS.includes(str(fd, "reason")) ? str(fd, "reason") : "other";
  const ids = str(fd, "ids")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 200);
  if (!ids.length) return;
  const marks = ids.map(() => "?").join(",");
  const valid = await q<{ id: number }>(
    `SELECT m.id FROM members m WHERE m.club_id = ? AND m.id IN (${marks})
       AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.member_id = m.id AND f.status = 'open')`,
    [club.id, ...ids],
  );
  const today = todayStr(club.timezone);
  for (const m of valid) {
    await exec(
      "INSERT INTO followups (club_id, member_id, reason, note, due_on, created_at) VALUES (?,?,?,?,?,?)",
      [club.id, m.id, reason, null, today, nowIso()],
    );
  }
  refresh();
}
