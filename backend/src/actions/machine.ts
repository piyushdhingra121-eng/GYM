"use server";

import { revalidatePath } from "next/cache";
import { getContext, requireManager } from "../auth";
import { exec, q1 } from "../db";
import { ALLOW_CHOICES, UNTIL_RENEW } from "../machine-access";
import { deriveState } from "../queries";
import { addDaysStr, fmtDay, nowIso, todayStr } from "../time";
import type { FormState } from "../types";
import { done, fail, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

/**
 * The switch "Stop members whose plan has expired" (Settings, "Fingerprint machine"). Owners and managers only; checked here,
 * not just on the page. The website only saves the switch. The machine program on the gym computer reads it within a minute
 * and then switches people off (or on again) on the machine.
 */
export async function saveMachineRules(fd: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  const on = fd.get("stop_expired") === "on" ? 1 : 0;
  await exec(
    `INSERT INTO machine_settings (club_id, stop_expired, updated_at) VALUES (?,?,?)
     ON CONFLICT(club_id) DO UPDATE SET stop_expired = excluded.stop_expired, updated_at = excluded.updated_at`,
    [club.id, on, nowIso()],
  );
  refresh();
  return done(
    on
      ? "Switched on. Within a minute the machine program on the gym computer starts stopping expired members at the machine."
      : "Switched off. Within a minute the machine program lets everybody it had stopped back in.",
  );
}

/**
 * Lets one member whose plan has expired in anyway, for a few days or until they renew. Any signed-in staff can do it (the
 * front desk is the one standing at the door). It counts only for the plan that has expired now: when the plan is renewed
 * or changed, it ends by itself.
 */
export async function allowMemberEntry(memberId: number, fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const today = todayStr(club.timezone);
  const member = await q1<{ id: number; name: string; ms_status: string | null; end_date: string | null }>(
    `SELECT m.id, m.name, cur.status AS ms_status, cur.end_date
     FROM members m
     LEFT JOIN memberships cur ON cur.id = (
       SELECT id FROM memberships WHERE member_id = m.id AND status != 'cancelled' ORDER BY end_date DESC, id DESC LIMIT 1)
     WHERE m.id = ? AND m.club_id = ?`,
    [memberId, club.id],
  );
  if (!member) return fail("That member was not found.");
  if (!member.end_date || deriveState(member.ms_status, member.end_date, today).state !== "expired") {
    return fail("Only a member whose plan has expired needs this. This member's plan is running, frozen or not started.");
  }
  const choice = ALLOW_CHOICES.find((c) => c.value === str(fd, "for"));
  if (!choice) return fail("Choose for how long they may come in.");
  const until = choice.days == null ? UNTIL_RENEW : addDaysStr(today, choice.days - 1);
  await exec(
    `INSERT INTO machine_allowed (member_id, club_id, plan_end, until_date, allowed_by, created_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(member_id) DO UPDATE SET plan_end = excluded.plan_end, until_date = excluded.until_date,
       allowed_by = excluded.allowed_by, created_at = excluded.created_at`,
    [member.id, club.id, member.end_date, until, user.name, nowIso()],
  );
  refresh();
  return done(`${member.name} may come in ${until === UNTIL_RENEW ? "until they renew" : `until ${fmtDay(until)}`}.`);
}

/** Takes back "let in anyway": the machine stops accepting this member again (within a minute) while their plan is expired. */
export async function stopMemberEntry(memberId: number): Promise<void> {
  const { club } = await getContext();
  await exec("DELETE FROM machine_allowed WHERE member_id = ? AND club_id = ?", [memberId, club.id]);
  refresh();
}
