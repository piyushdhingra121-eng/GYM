// Shared database operations for members and memberships (plain module, used by server actions).
import { exec, q1, tx } from "./db";
import { machineNumberSql } from "./checkins";
import { nowIso } from "./time";
import { toMinor } from "./money";
import { isDate, orNull, str } from "./actions/helpers";

/** Next member number, continuing the club's existing prefix (e.g. IH-0151). */
export async function nextMemberNo(clubId: number, clubName: string): Promise<string> {
  const last = await q1<{ member_no: string }>(
    "SELECT member_no FROM members WHERE club_id = ? ORDER BY id DESC LIMIT 1",
    [clubId],
  );
  const m = last ? /^(.*?)-(\d+)$/.exec(last.member_no) : null;
  const prefix = m
    ? m[1]
    : clubName
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "M";
  let n = m ? Number(m[2]) + 1 : 1;
  for (;;) {
    const no = `${prefix}-${String(n).padStart(4, "0")}`;
    if (!(await q1("SELECT 1 AS x FROM members WHERE club_id = ? AND member_no = ?", [clubId, no]))) return no;
    n++;
  }
}

const PHOTO_FORMAT = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
const PHOTO_PROBLEM = "That photo is too large or not a supported image.";

/** The form's `photo` field: nothing sent, a good picture, or one that can't be saved. */
function readPhoto(fd: FormData): { mime: string; base64: string } | "none" | "bad" {
  const data = str(fd, "photo");
  if (!data) return "none";
  const m = PHOTO_FORMAT.exec(data);
  return m && m[2].length <= 600_000 ? { mime: m[1], base64: m[2] } : "bad";
}

/** Why the form's photo can't be saved, or null when it is fine (or there is none). Lets "add member" refuse before saving anything. */
export function photoProblem(fd: FormData): string | null {
  return readPhoto(fd) === "bad" ? PHOTO_PROBLEM : null;
}

/** Saves or removes a member photo from the form's `photo` (data URL) / `photo_remove` fields. Returns an error message or null. */
export async function applyPhoto(memberId: number, fd: FormData): Promise<string | null> {
  const photo = readPhoto(fd);
  if (photo === "bad") return PHOTO_PROBLEM;
  if (photo !== "none") {
    await exec(
      `INSERT INTO member_photos (member_id, mime, data, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(member_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at`,
      [memberId, photo.mime, photo.base64, nowIso()],
    );
    await exec("UPDATE members SET photo_v = ? WHERE id = ?", [Math.floor(Date.now() / 1000), memberId]);
  } else if (str(fd, "photo_remove") === "1") {
    await exec("DELETE FROM member_photos WHERE member_id = ?", [memberId]);
    await exec("UPDATE members SET photo_v = 0 WHERE id = ?", [memberId]);
  }
  return null;
}

/** What is saved about one member, counted so the "Remove member" screen can say exactly what would go. */
export interface MemberFootprint {
  plans: number;
  payments: number;
  /** Money paid in (refunded payments left out), in minor units. */
  paid: number;
  followups: number;
  /** Calls, WhatsApp taps and notes. */
  notes: number;
  texts: number;
  /** Automatic emails (to the member, and the gym's own copies about them). */
  emails: number;
  groups: number;
  /** Check-ins from the fingerprint machine that belong to them alone (see ownCheckinIds). */
  visits: number;
  photo: boolean;
}

/**
 * A SELECT (placeholders in order: member id, club id) that gives the member's machine ID, the number at the end of their
 * member number, when no other member of the club has the same one. Check-ins under that ID are theirs and only then:
 * with two members on one ID nobody can say whose they are. Gives no row when the member has no usable number.
 * Used to count a member's check-ins and to delete them together with the member.
 */
const ownCheckinIds = `SELECT ${machineNumberSql("m.member_no")} FROM members m
     WHERE m.id = ? AND m.club_id = ? AND ${machineNumberSql("m.member_no")} <> ''
       AND NOT EXISTS (SELECT 1 FROM members o WHERE o.club_id = m.club_id AND o.id <> m.id
                       AND ${machineNumberSql("o.member_no")} = ${machineNumberSql("m.member_no")})`;

export async function memberFootprint(memberId: number, clubId: number): Promise<MemberFootprint> {
  const r = await q1<Record<string, number>>(
    `SELECT
       (SELECT COUNT(*) FROM memberships WHERE member_id = ?) AS plans,
       (SELECT COUNT(*) FROM payments WHERE member_id = ?) AS payments,
       (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE member_id = ? AND status = 'paid') AS paid,
       (SELECT COUNT(*) FROM followups WHERE member_id = ?) AS followups,
       (SELECT COUNT(*) FROM contact_log WHERE member_id = ?) AS notes,
       (SELECT COUNT(*) FROM reminder_log WHERE member_id = ?) AS texts,
       (SELECT COUNT(*) FROM email_log WHERE member_id = ?) AS emails,
       (SELECT COUNT(*) FROM member_group_members WHERE member_id = ?) AS groups,
       (SELECT COUNT(*) FROM checkins WHERE club_id = ? AND device_user_id IN (${ownCheckinIds})) AS visits,
       (SELECT COUNT(*) FROM member_photos WHERE member_id = ?) AS photos`,
    [...Array(8).fill(memberId), clubId, memberId, clubId, memberId],
  );
  const n = (k: string) => Number(r?.[k] ?? 0);
  return {
    plans: n("plans"),
    payments: n("payments"),
    paid: n("paid"),
    followups: n("followups"),
    notes: n("notes"),
    texts: n("texts"),
    emails: n("emails"),
    groups: n("groups"),
    visits: n("visits"),
    photo: n("photos") > 0,
  };
}

/**
 * Removes a member for good, together with everything that belongs to them (plans, payments, follow-ups, notes,
 * texts and emails sent, photo, group places, fingerprint check-ins), all in one step: either all of it goes or none of it.
 * An enquiry that became this member stays, no longer linked. The deletes are spelled out instead of leaning on the
 * database's cascade rules, so the result doesn't depend on a setting that some connections don't have. The check-ins go
 * only when the member is the only one with their machine ID (otherwise whose they are is unknown), and this is done
 * before the member's own row is deleted, because it reads their number from it. The fingerprint machine itself is not
 * touched. Returns false when the club has no such member.
 */
export async function deleteMember(clubId: number, memberId: number): Promise<boolean> {
  if (!(await q1("SELECT 1 AS x FROM members WHERE id = ? AND club_id = ?", [memberId, clubId]))) return false;
  await tx([
    { sql: `DELETE FROM checkins WHERE club_id = ? AND device_user_id IN (${ownCheckinIds})`, args: [clubId, memberId, clubId] },
    { sql: "DELETE FROM reminder_log WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM email_log WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM payments WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM memberships WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM followups WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM contact_log WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM member_group_members WHERE member_id = ?", args: [memberId] },
    { sql: "DELETE FROM member_photos WHERE member_id = ?", args: [memberId] },
    { sql: "DELETE FROM machine_allowed WHERE member_id = ?", args: [memberId] },
    { sql: "UPDATE leads SET member_id = NULL WHERE member_id = ? AND club_id = ?", args: [memberId, clubId] },
    { sql: "DELETE FROM members WHERE id = ? AND club_id = ?", args: [memberId, clubId] },
  ]);
  return true;
}

export interface MembershipValue {
  planId: number | null;
  planName: string;
  start: string;
  end: string;
  price: number;
  note: string | null;
  payment?: { amount: number; method: string; paidOn: string };
}

/** Reads and validates the membership fields shared by the "new member", "assign", "renew" and "edit" forms. */
export async function readMembershipForm(
  fd: FormData,
  clubId: number,
  today: string,
): Promise<{ error: string } | { value: MembershipValue }> {
  const planId = Number(str(fd, "plan_id")) || null;
  let planName = "Custom plan";
  if (planId) {
    const p = await q1<{ name: string }>("SELECT name FROM plans WHERE id = ? AND club_id = ?", [planId, clubId]);
    if (!p) return { error: "Choose a valid plan." };
    planName = p.name;
  }
  const start = str(fd, "start_date");
  const end = str(fd, "end_date");
  if (!isDate(start) || !isDate(end)) return { error: "Enter valid start and end dates." };
  if (end < start) return { error: "The end date can't be before the start date." };
  const price = toMinor(str(fd, "price") || "0");
  if (!Number.isFinite(price) || price < 0 || price > 1e11) return { error: "Enter a valid price." };

  let payment: MembershipValue["payment"];
  if (str(fd, "record_payment") === "on") {
    const amount = toMinor(str(fd, "pay_amount") || "0");
    const method = str(fd, "pay_method") || "cash";
    const paidOn = str(fd, "paid_on") || today;
    if (!["cash", "upi", "card", "bank"].includes(method)) return { error: "Choose how it was paid." };
    if (!isDate(paidOn)) return { error: "Enter a valid payment date." };
    if (!Number.isFinite(amount) || amount < 0 || amount > 1e11) return { error: "Enter a valid payment amount." };
    if (amount > 0) payment = { amount, method, paidOn };
  }
  return { value: { planId, planName, start, end, price, note: orNull(str(fd, "note")), payment } };
}

/**
 * Inserts a membership (and the payment, if given). Payments after the first membership are tagged as renewals.
 * `first` says it is the member's first plan ever (the emails say "started" instead of "renewed").
 */
export async function createMembership(clubId: number, memberId: number, v: MembershipValue): Promise<{ id: number; first: boolean }> {
  const prev = await q1<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE member_id = ?", [memberId]);
  const r = await exec(
    `INSERT INTO memberships (club_id, member_id, plan_id, plan_name, status, start_date, end_date, price, note, created_at)
     VALUES (?,?,?,?,'active',?,?,?,?,?)`,
    [clubId, memberId, v.planId, v.planName, v.start, v.end, v.price, v.note, nowIso()],
  );
  if (v.payment) {
    await exec(
      `INSERT INTO payments (club_id, member_id, membership_id, amount, kind, method, status, paid_on, created_at)
       VALUES (?,?,?,?,?,?,'paid',?,?)`,
      [clubId, memberId, r.id, v.payment.amount, Number(prev?.n) > 0 ? "renewal" : "new", v.payment.method, v.payment.paidOn, nowIso()],
    );
  }
  return { id: r.id, first: !Number(prev?.n) };
}
