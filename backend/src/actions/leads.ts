"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getContext } from "../auth";
import { exec, q1 } from "../db";
import { emailAbout } from "../emails";
import { nextMemberNo } from "../membership-ops";
import { nowIso, todayStr } from "../time";
import type { FormState } from "../types";
import { done, fail, isDate, orNull, str } from "./helpers";

const refresh = () => revalidatePath("/staff", "layout");
const STATUSES = ["new", "contacted", "trial", "joined", "lost"];

/** Create (no id) or update (id) an enquiry. A follow-up date creates a follow-up task. */
export async function saveLead(id: number | null, fd: FormData): Promise<FormState> {
  const { club } = await getContext();
  const name = str(fd, "name");
  const phone = str(fd, "phone");
  if (name.length < 2) return fail("Enter the person's name.");
  if (phone.replace(/\D/g, "").length < 6) return fail("Enter a valid phone number.");
  const follow = str(fd, "follow_on");
  if (follow && !isDate(follow)) return fail("Enter a valid follow-up date.");

  const fields = [name, phone, orNull(str(fd, "email")), str(fd, "source") || "walk-in", orNull(str(fd, "interest")), orNull(str(fd, "notes"))];
  let leadId = id;
  if (id) {
    const r = await exec(
      "UPDATE leads SET name=?, phone=?, email=?, source=?, interest=?, notes=?, updated_at=? WHERE id=? AND club_id=?",
      [...fields, nowIso(), id, club.id],
    );
    if (!r.changes) return fail("Enquiry not found.");
  } else {
    const r = await exec(
      "INSERT INTO leads (name, phone, email, source, interest, notes, club_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      [...fields, club.id, nowIso(), nowIso()],
    );
    leadId = r.id;
  }
  if (follow && leadId) {
    await exec(
      "INSERT INTO followups (club_id, lead_id, reason, note, due_on, created_at) VALUES (?,?,'enquiry',?,?,?)",
      [club.id, leadId, orNull(str(fd, "interest")) ? `Interested in ${str(fd, "interest")}` : null, follow, nowIso()],
    );
  }
  refresh();
  return done(id ? "Enquiry updated" : "Enquiry added");
}

export async function setLeadStatus(id: number, status: string): Promise<void> {
  const { club } = await getContext();
  if (!STATUSES.includes(status)) return;
  await exec("UPDATE leads SET status = ?, updated_at = ? WHERE id = ? AND club_id = ?", [status, nowIso(), id, club.id]);
  refresh();
}

/** Turns an enquiry into a member (no plan yet) and closes its open follow-ups. */
export async function convertLead(id: number, fd: FormData): Promise<FormState> {
  const { club, user } = await getContext();
  const lead = await q1<{ name: string; phone: string | null; email: string | null; member_id: number | null }>(
    "SELECT name, phone, email, member_id FROM leads WHERE id = ? AND club_id = ?",
    [id, club.id],
  );
  if (!lead) return fail("Enquiry not found.");
  if (lead.member_id) redirect(`/staff/members/${lead.member_id}`);

  const name = str(fd, "name") || lead.name;
  const phone = str(fd, "phone") || lead.phone || "";
  if (phone.replace(/\D/g, "").length < 6) return fail("Enter a valid phone number.");

  const mail = emailAbout(club, user.name, null); // "a new member joined", the same as adding one by hand
  const memberNo = await nextMemberNo(club.id, club.name);
  const r = await exec(
    "INSERT INTO members (club_id, member_no, name, phone, email, joined_on, created_at) VALUES (?,?,?,?,?,?,?)",
    [club.id, memberNo, name, phone, lead.email, todayStr(club.timezone), nowIso()],
  );
  await exec("UPDATE leads SET status = 'joined', member_id = ?, updated_at = ? WHERE id = ?", [r.id, nowIso(), id]);
  await exec("UPDATE followups SET status = 'done', outcome = 'Joined', done_at = ? WHERE lead_id = ? AND status = 'open'", [nowIso(), id]);
  await mail.queue({
    kind: "joined",
    key: `joined:${r.id}`,
    first: true,
    member: { id: r.id, name, member_no: memberNo, phone, email: lead.email },
  });
  refresh();
  redirect(`/staff/members/${r.id}`);
}
