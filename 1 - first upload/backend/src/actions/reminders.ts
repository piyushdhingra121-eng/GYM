"use server";

import { revalidatePath } from "next/cache";
import { getContext, requireManager } from "../auth";
import { exec } from "../db";
import { runClub } from "../reminders";
import { nowIso } from "../time";
import type { FormState } from "../types";
import { done, fail, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

export async function saveReminderSettings(fd: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  const enabled = str(fd, "enabled") === "on";
  const days = Number(str(fd, "days_before"));
  const body = str(fd, "body");
  if (!Number.isInteger(days) || days < 1 || days > 30) return fail("Days before should be a whole number from 1 to 30.");
  if (!body) return fail("The message can't be empty.");
  if (body.length > 480) return fail("Keep the message under 480 characters (about 3 texts).");
  await exec(
    `INSERT INTO reminder_settings (club_id, enabled, days_before, body, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(club_id) DO UPDATE SET enabled = excluded.enabled, days_before = excluded.days_before,
       body = excluded.body, updated_at = excluded.updated_at`,
    [club.id, enabled ? 1 : 0, days, body, nowIso()],
  );
  refresh();
  return done(enabled ? "Saved. Automatic reminders are on." : "Saved. Automatic reminders are off.");
}

/** The "Send now" button: texts everyone who is due right now. */
export async function sendRemindersNow(): Promise<FormState> {
  const { club } = await requireManager("settings");
  const r = await runClub(club, true);
  refresh();
  if (r.state === "not_connected") return fail("Connect a messaging account first (see the box above).");
  const parts = [r.sent && `${r.sent} sent`, r.retry && `${r.retry} will be tried again`, r.failed && `${r.failed} failed`].filter(Boolean);
  if (r.error) return fail(`${parts.length ? parts.join(", ") + ". " : ""}Stopped: ${r.error}`);
  return done(parts.length ? `${parts.join(", ")}.` : "Nobody needed a text right now.");
}

/** Turns automatic reminders on or off for one member (e.g. someone who asked not to be messaged). */
export async function setMemberReminders(memberId: number, on: boolean): Promise<void> {
  const { club } = await getContext();
  await exec("UPDATE members SET reminders_off = ? WHERE id = ? AND club_id = ?", [on ? 0 : 1, memberId, club.id]);
  refresh();
}
