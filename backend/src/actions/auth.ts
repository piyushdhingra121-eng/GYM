"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { q1 } from "../db";
import { createSession, destroySession } from "../auth";
import { DEMO_CLUB_SLUG, DEMO_OWNER_EMAIL } from "../demo";
import { checkLock, clearFailures, lockMessage, loginKey, recordFailure } from "../login-limit";
import type { FormState, Role } from "../types";

const loginSchema = z.object({
  club: z.coerce.number().int().positive(),
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1),
});

type StaffRow = { id: number; name: string; role: Role; password_hash: string; active: number };

// Checking a password takes a moment. When the email isn't known we still check against this made-up hash, so the
// answer comes back just as slowly and nobody can find out which emails exist by timing it.
const NO_SUCH_USER_HASH = "$2b$10$T8QT0oMMqczFvz.6xzUrOuQGreFy/g.lv2/x4EylEyHf1ZpewzHna";

export async function login(fd: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    club: fd.get("club"),
    email: fd.get("email"),
    password: fd.get("password"),
  });
  if (!parsed.success) return { error: "Choose your club, then enter your email and password." };
  const { club, email, password } = parsed.data;

  // Too many wrong passwords lately for this email or this device? Then say wait, without looking at the password.
  const key = loginKey(email, await headers());
  let sameDeviceFailures = 0;
  try {
    const lock = await checkLock(key);
    if (lock.waitMinutes > 0) return { error: lockMessage(lock.waitMinutes) };
    sameDeviceFailures = lock.sameDeviceFailures;
  } catch (e) {
    // The lock is an extra safeguard: if it can't be checked, don't stop everybody from signing in.
    console.error("[sign-in lock] could not check:", e);
  }

  const s = await q1<StaffRow>(
    "SELECT id, name, role, password_hash, active FROM staff WHERE club_id = ? AND lower(email) = ?",
    [club, email.toLowerCase()],
  );
  const passwordMatches = await bcrypt.compare(password, s?.password_hash ?? NO_SUCH_USER_HASH);
  if (!s || !s.active || !passwordMatches) {
    try {
      await recordFailure(key);
    } catch (e) {
      console.error("[sign-in lock] could not write down the wrong password:", e);
    }
    return { error: "Wrong email or password for that club." };
  }

  if (sameDeviceFailures > 0) {
    await clearFailures(key).catch((e) => console.error("[sign-in lock] could not clear:", e));
  }
  await createSession({ staffId: s.id, clubId: club, role: s.role, name: s.name });
  redirect("/staff");
}

/** One-click sign-in to the demo club. Disabled with DEMO_LOGIN=false. */
export async function demoLogin(): Promise<void> {
  if (process.env.DEMO_LOGIN === "false") redirect("/login");
  const s = await q1<StaffRow & { club_id: number }>(
    `SELECT s.id, s.name, s.role, s.password_hash, s.active, s.club_id
     FROM staff s JOIN clubs c ON c.id = s.club_id WHERE c.slug = ? AND lower(s.email) = ?`,
    [DEMO_CLUB_SLUG, DEMO_OWNER_EMAIL],
  );
  if (!s) redirect("/login");
  await createSession({ staffId: s.id, clubId: s.club_id, role: s.role, name: s.name });
  redirect("/staff");
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}
