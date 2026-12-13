"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { getContext, requireManager } from "../auth";
import { exec, q1 } from "../db";
import { nowIso } from "../time";
import type { FormState } from "../types";
import { done, fail, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

export async function saveClub(fd: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  const name = str(fd, "name");
  const brand = str(fd, "brand_color");
  const cc = str(fd, "country_code").replace(/\D/g, "");
  const currency = str(fd, "currency").toUpperCase();
  const tz = str(fd, "timezone");
  if (name.length < 2) return fail("Enter the club name.");
  if (!/^#[0-9a-fA-F]{6}$/.test(brand)) return fail("Pick a valid brand colour.");
  if (cc.length < 1 || cc.length > 4) return fail("Country code should be 1–4 digits, e.g. 91.");
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency should be a 3-letter code, e.g. INR.");
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
  } catch {
    return fail("That timezone isn't recognised (try Asia/Kolkata).");
  }
  await exec(
    "UPDATE clubs SET name=?, phone=?, address=?, brand_color=?, country_code=?, currency=?, timezone=? WHERE id=?",
    [name, orNull(str(fd, "phone")), orNull(str(fd, "address")), brand, cc, currency, tz, club.id],
  );
  refresh();
  return done("Settings saved");
}

export async function saveTemplate(fd: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  const key = str(fd, "key");
  const body = str(fd, "body");
  if (!body) return fail("The message can't be empty.");
  if (body.length > 800) return fail("Keep the message under 800 characters.");
  const r = await exec("UPDATE templates SET body = ? WHERE club_id = ? AND key = ?", [body, club.id, key]);
  if (!r.changes) return fail("Template not found.");
  refresh();
  return done("Message saved");
}

export async function addStaff(fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  if (user.role !== "owner") return fail("Only the owner can add staff.");
  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  const password = String(fd.get("password") ?? "");
  const role = str(fd, "role") === "manager" ? "manager" : "staff";
  if (name.length < 2) return fail("Enter the staff member's name.");
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail("Enter a valid email address.");
  if (password.length < 8) return fail("Use a password with at least 8 characters.");
  if (await q1("SELECT 1 AS x FROM staff WHERE club_id = ? AND lower(email) = ?", [club.id, email])) {
    return fail("Someone with that email already has an account.");
  }
  await exec(
    "INSERT INTO staff (club_id, name, email, password_hash, role, created_at) VALUES (?,?,?,?,?,?)",
    [club.id, name, email, await bcrypt.hash(password, 10), role, nowIso()],
  );
  refresh();
  return done("Staff member added");
}

export async function setStaffActive(id: number, active: boolean): Promise<void> {
  const { club, user } = await getContext();
  if (user.role !== "owner" || id === user.staffId) return;
  await exec("UPDATE staff SET active = ? WHERE id = ? AND club_id = ? AND role != 'owner'", [active ? 1 : 0, id, club.id]);
  refresh();
}

export async function changePassword(fd: FormData): Promise<FormState> {
  const { user } = await getContext();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  if (next.length < 8) return fail("Use a new password with at least 8 characters.");
  const row = await q1<{ password_hash: string }>("SELECT password_hash FROM staff WHERE id = ?", [user.staffId]);
  if (!row || !(await bcrypt.compare(current, row.password_hash))) return fail("Your current password is wrong.");
  await exec("UPDATE staff SET password_hash = ? WHERE id = ?", [await bcrypt.hash(next, 10), user.staffId]);
  return done("Password changed");
}
