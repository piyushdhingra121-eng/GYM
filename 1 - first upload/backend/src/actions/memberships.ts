"use server";

import { revalidatePath } from "next/cache";
import { getContext } from "../auth";
import { exec, q1 } from "../db";
import { emailAbout } from "../emails";
import { mailInfo } from "../mailer";
import { addDaysStr, diffDays, todayStr } from "../time";
import { createMembership, readMembershipForm } from "../membership-ops";
import type { FormState } from "../types";
import { done, fail, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

type MsRow = { status: string; end_date: string; paused_on: string | null };

/** Assign a first plan, renew, or edit an existing membership (mode = assign | renew | edit). */
export async function saveMembership(fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const today = todayStr(club.timezone);
  const mode = str(fd, "mode");
  const memberId = Number(str(fd, "member_id"));
  if (!(await q1("SELECT 1 AS x FROM members WHERE id = ? AND club_id = ?", [memberId, club.id]))) {
    return fail("Member not found.");
  }
  const parsed = await readMembershipForm(fd, club.id, today);
  if ("error" in parsed) return fail(parsed.error);
  const v = parsed.value;
  // The automatic emails (renewed, cancelled): their settings are read while the plan is being saved.
  const mail = emailAbout(club, user.name, memberId);

  if (mode === "edit") {
    const msId = Number(str(fd, "membership_id"));
    const cur = await q1<MsRow>(
      "SELECT status, end_date, paused_on FROM memberships WHERE id = ? AND club_id = ? AND member_id = ?",
      [msId, club.id, memberId],
    );
    if (!cur) return fail("Membership not found.");
    const status = str(fd, "status");
    if (!["active", "paused", "cancelled"].includes(status)) return fail("Pick a valid status.");

    let end = v.end;
    let pausedOn = cur.paused_on;
    if (status === "paused" && cur.status !== "paused") pausedOn = today;
    if (status !== "paused" && cur.status === "paused") {
      // Resuming: push the end date out by the days spent frozen (unless the end date was edited by hand).
      if (end === cur.end_date && cur.paused_on) end = addDaysStr(cur.end_date, Math.max(0, diffDays(today, cur.paused_on)));
      pausedOn = null;
    }
    await exec(
      `UPDATE memberships SET plan_id=?, plan_name=?, status=?, start_date=?, end_date=?, price=?, paused_on=?, note=?
       WHERE id = ? AND club_id = ?`,
      [v.planId, v.planName, status, v.start, end, v.price, pausedOn, v.note, msId, club.id],
    );
    // Only the change itself is worth an email, not saving a cancelled plan again.
    if (status === "cancelled" && cur.status !== "cancelled") {
      await mail.queue({
        kind: "cancelled",
        key: `cancelled:${msId}:${Date.now()}`,
        plan: { name: v.planName, start: v.start, end, price: v.price },
      });
    }
  } else if (mode === "assign" || mode === "renew") {
    const made = await createMembership(club.id, memberId, v);
    await mail.queue({
      kind: "renewed",
      key: `renewed:${made.id}`,
      first: made.first,
      plan: { name: v.planName, start: v.start, end: v.end, price: v.price },
      payment: v.payment ? { amount: v.payment.amount, method: v.payment.method } : null,
    });
  } else {
    return fail("Unknown action.");
  }
  refresh();
  return done("Saved");
}

export async function freezeMembership(msId: number): Promise<void> {
  const { club } = await getContext();
  await exec("UPDATE memberships SET status = 'paused', paused_on = ? WHERE id = ? AND club_id = ? AND status = 'active'", [
    todayStr(club.timezone),
    msId,
    club.id,
  ]);
  refresh();
}

/** Resumes a frozen membership and adds the frozen days back to the end date. */
export async function unfreezeMembership(msId: number): Promise<void> {
  const { club } = await getContext();
  const cur = await q1<MsRow>("SELECT status, end_date, paused_on FROM memberships WHERE id = ? AND club_id = ?", [msId, club.id]);
  if (!cur || cur.status !== "paused") return;
  const days = cur.paused_on ? Math.max(0, diffDays(todayStr(club.timezone), cur.paused_on)) : 0;
  await exec("UPDATE memberships SET status = 'active', paused_on = NULL, end_date = ? WHERE id = ? AND club_id = ?", [
    addDaysStr(cur.end_date, days),
    msId,
    club.id,
  ]);
  refresh();
}

export async function cancelMembership(msId: number): Promise<void> {
  const { club, user } = await getContext();
  // The email needs to say what was cancelled, so it is read first. With no mail account connected nothing is read
  // and nothing is added: the cancel costs exactly what it always did.
  const before = mailInfo().ready
    ? await q1<{ member_id: number; plan_name: string; start_date: string; end_date: string; price: number }>(
        "SELECT member_id, plan_name, start_date, end_date, price FROM memberships WHERE id = ? AND club_id = ?",
        [msId, club.id],
      )
    : null;
  // "AND status != 'cancelled'" and the count of changed rows decide it: tapping twice, or two people tapping at the
  // same moment, cancels once and sends one email.
  const r = await exec("UPDATE memberships SET status = 'cancelled', paused_on = NULL WHERE id = ? AND club_id = ? AND status != 'cancelled'", [
    msId,
    club.id,
  ]);
  if (before && r.changes > 0) {
    await emailAbout(club, user.name, before.member_id).queue({
      kind: "cancelled",
      key: `cancelled:${msId}:${Date.now()}`,
      plan: { name: before.plan_name, start: before.start_date, end: before.end_date, price: Number(before.price) },
    });
  }
  refresh();
}
