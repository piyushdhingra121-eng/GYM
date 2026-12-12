"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "../auth";
import { exec } from "../db";
import { sendTestEmail as sendTest } from "../emails";
import { isEmail } from "../mailer";
import { nowIso } from "../time";
import type { FormState } from "../types";
import { done, fail, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

/** Who gets an email, and for which events (Settings, "Automatic emails"). Owners and managers only; checked here, not just on the page. */
export async function saveEmailSettings(fd: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  const address = str(fd, "admin_email");
  const tick = (name: string) => (fd.get(name) === "on" ? 1 : 0);
  const toAdmin = tick("to_admin");

  if (address && !isEmail(address)) return fail("That email address doesn't look right.");
  if (toAdmin && !address) return fail("Type the email address where you want to receive these emails.");

  await exec(
    `INSERT INTO email_settings (club_id, admin_email, to_admin, to_member, on_join, on_renew, on_cancel, updated_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(club_id) DO UPDATE SET admin_email = excluded.admin_email, to_admin = excluded.to_admin, to_member = excluded.to_member,
       on_join = excluded.on_join, on_renew = excluded.on_renew, on_cancel = excluded.on_cancel, updated_at = excluded.updated_at`,
    [club.id, orNull(address), toAdmin, tick("to_member"), tick("on_join"), tick("on_renew"), tick("on_cancel"), nowIso()],
  );
  refresh();
  return done("Email settings saved");
}

/** Sends one test email to the saved address and says what the mail server answered. Owners and managers only. */
export async function sendTestEmail(): Promise<FormState> {
  const { club, user } = await requireManager("settings");
  const r = await sendTest(club, user.name);
  refresh(); // the "Recent emails" list shows the test
  return r.ok ? done(r.message) : fail(r.error);
}
