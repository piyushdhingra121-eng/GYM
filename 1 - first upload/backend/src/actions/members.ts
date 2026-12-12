"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getContext, requireManager } from "../auth";
import { exec, q1 } from "../db";
import { emailAbout } from "../emails";
import { nowIso, todayStr } from "../time";
import { applyPhoto, createMembership, deleteMember, nextMemberNo, photoProblem, readMembershipForm } from "../membership-ops";
import type { FormState } from "../types";
import { done, fail, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");

type MemberData = {
  name: string;
  phone: string;
  whatsapp: string | null;
  email: string | null;
  gender: string | null;
  address: string | null;
  notes: string | null;
};
type ParsedMember = { error: string; data?: undefined } | { error?: undefined; data: MemberData };

function parseMember(fd: FormData): ParsedMember {
  const name = str(fd, "name");
  const phone = str(fd, "phone");
  if (name.length < 2) return { error: "Enter the member's name." };
  if (phone.replace(/\D/g, "").length < 6) return { error: "Enter a valid phone number." };
  const email = str(fd, "email");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return { error: "That email address doesn't look right." };
  return {
    data: {
      name,
      phone,
      whatsapp: orNull(str(fd, "whatsapp")),
      email: orNull(email),
      gender: orNull(str(fd, "gender")),
      address: orNull(str(fd, "address")),
      notes: orNull(str(fd, "notes")),
    },
  };
}

export async function createMember(fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const parsed = parseMember(fd);
  if (parsed.error !== undefined) return fail(parsed.error);
  const d = parsed.data;
  const today = todayStr(club.timezone);
  // Refuse a photo that can't be saved before anything is saved, instead of adding the member and quietly dropping the picture.
  const badPhoto = photoProblem(fd);
  if (badPhoto) return fail(badPhoto);

  // Optional: start a plan right away.
  let membership;
  if (str(fd, "plan_id")) {
    const m = await readMembershipForm(fd, club.id, today);
    if ("error" in m) return fail(m.error);
    membership = m.value;
  }

  // The automatic emails ("a new member joined"): their settings are read while the member is being saved.
  const mail = emailAbout(club, user.name, null);

  const memberNo = await nextMemberNo(club.id, club.name);
  const r = await exec(
    `INSERT INTO members (club_id, member_no, name, phone, whatsapp, email, gender, address, notes, joined_on, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [club.id, memberNo, d.name, d.phone, d.whatsapp, d.email, d.gender, d.address, d.notes, today, nowIso()],
  );
  await applyPhoto(r.id, fd);
  if (membership) await createMembership(club.id, r.id, membership);
  await mail.queue({
    kind: "joined",
    key: `joined:${r.id}`,
    first: true,
    member: { id: r.id, name: d.name, member_no: memberNo, phone: d.phone, email: d.email },
    plan: membership ? { name: membership.planName, start: membership.start, end: membership.end, price: membership.price } : null,
    payment: membership?.payment ? { amount: membership.payment.amount, method: membership.payment.method } : null,
  });

  refresh();
  redirect(`/staff/members/${r.id}`);
}

export async function updateMember(id: number, fd: FormData): Promise<FormState> {
  const { club } = await getContext();
  if (!(await q1("SELECT 1 AS x FROM members WHERE id = ? AND club_id = ?", [id, club.id]))) return fail("Member not found.");
  const parsed = parseMember(fd);
  if (parsed.error !== undefined) return fail(parsed.error);
  const d = parsed.data;
  await exec(
    `UPDATE members SET name=?, phone=?, whatsapp=?, email=?, gender=?, address=?, notes=?
     WHERE id = ? AND club_id = ?`,
    [d.name, d.phone, d.whatsapp, d.email, d.gender, d.address, d.notes, id, club.id],
  );
  const photoErr = await applyPhoto(id, fd);
  if (photoErr) return fail(photoErr);
  refresh();
  redirect(`/staff/members/${id}`);
}

/**
 * Removes a member for good, with their plans, payments, notes and photo. Owners and managers only. The check runs here,
 * not just in the page: an action can be called without the page, so a hidden button is not protection.
 */
export async function removeMember(memberId: number, _fd?: FormData): Promise<FormState> {
  const { club } = await requireManager("settings");
  if (!Number.isSafeInteger(memberId) || memberId <= 0) return fail("Member not found.");
  if (!(await deleteMember(club.id, memberId))) return fail("That member has already been removed.");
  refresh();
  redirect("/staff/members?removed=1");
}

/** Adds a free-text note to a member's activity timeline. */
export async function addNote(memberId: number, fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const note = str(fd, "note");
  if (!note) return fail("Write a note first.");
  if (!(await q1("SELECT 1 AS x FROM members WHERE id = ? AND club_id = ?", [memberId, club.id]))) return fail("Member not found.");
  await exec(
    "INSERT INTO contact_log (club_id, member_id, channel, note, staff_id, created_at) VALUES (?,?,'note',?,?,?)",
    [club.id, memberId, note.slice(0, 1000), user.staffId, nowIso()],
  );
  refresh();
  return done("Note added");
}
