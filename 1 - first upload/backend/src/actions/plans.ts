"use server";

import { revalidatePath } from "next/cache";
import { requireManager } from "../auth";
import { exec } from "../db";
import { toMinor } from "../money";
import { nowIso } from "../time";
import type { FormState } from "../types";
import { done, fail, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

export async function savePlan(id: number | null, fd: FormData): Promise<FormState> {
  const { club } = await requireManager("plans");
  const name = str(fd, "name");
  const price = toMinor(str(fd, "price") || "0");
  const days = Math.round(Number(str(fd, "duration_days")));
  if (name.length < 2) return fail("Give the plan a name.");
  if (!Number.isFinite(price) || price < 0) return fail("Enter a valid price.");
  if (!Number.isInteger(days) || days < 1 || days > 3650) return fail("Duration must be between 1 and 3650 days.");
  const description = orNull(str(fd, "description").slice(0, 200));

  if (id) {
    const r = await exec(
      "UPDATE plans SET name=?, description=?, price=?, duration_days=? WHERE id=? AND club_id=?",
      [name, description, price, days, id, club.id],
    );
    if (!r.changes) return fail("Plan not found.");
  } else {
    await exec(
      "INSERT INTO plans (club_id, name, description, price, duration_days, created_at) VALUES (?,?,?,?,?,?)",
      [club.id, name, description, price, days, nowIso()],
    );
  }
  refresh();
  return done("Plan saved");
}

export async function setPlanActive(id: number, active: boolean): Promise<void> {
  const { club } = await requireManager("plans");
  await exec("UPDATE plans SET active = ? WHERE id = ? AND club_id = ?", [active ? 1 : 0, id, club.id]);
  refresh();
}
