// Automatic emails: when a member joins, a plan is renewed (or started), or a plan is cancelled, the app can email the gym
// itself and/or the member. This file holds the settings, the waiting list of emails, and the sending.
//
//  - The same save that makes the change also writes the email to the waiting list (table email_log), so it is not lost
//    even if the host stops the program right after answering (Netlify does). Nothing is sent while the person waits:
//    the send starts right after the page has answered (after()), and the host's scheduler sends whatever is left over
//    (/api/cron/reminders, the built-in timer), so a mail that could not go out the first time is tried again later.
//  - Each email is claimed in the database before it is sent, so two runs at once can never send it twice.
//  - Nothing happens until a mail account is connected (mailer.ts), so an app without one costs no extra database questions.
import { after } from "next/server";
import { exec, q, q1, tx } from "./db";
import { buildEmail, toHtml, type Audience, type EmailFacts, type EmailKind } from "./email-text";
import { isEmail, mailInfo, sendMail } from "./mailer";
import { nowIso } from "./time";
import type { Club } from "./types";

export interface EmailSettings {
  /** The gym's own address, where the "tell me" emails go. Empty when not set. */
  admin_email: string;
  to_admin: boolean;
  to_member: boolean;
  on_join: boolean;
  on_renew: boolean;
  on_cancel: boolean;
}

/** What a club has before anyone has saved the Email settings: nothing is sent, and every event is ticked. */
export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  admin_email: "",
  to_admin: false,
  to_member: false,
  on_join: true,
  on_renew: true,
  on_cancel: true,
};

interface SettingsRow {
  admin_email: string | null;
  to_admin: number | null;
  to_member: number | null;
  on_join: number | null;
  on_renew: number | null;
  on_cancel: number | null;
}

const SETTINGS_COLUMNS = "s.admin_email, s.to_admin, s.to_member, s.on_join, s.on_renew, s.on_cancel";

function fromRow(r: SettingsRow | undefined): EmailSettings {
  // A club that never saved the settings has no row: every column comes back empty, and the defaults apply.
  if (!r || r.to_admin === null) return DEFAULT_EMAIL_SETTINGS;
  return {
    admin_email: r.admin_email ?? "",
    to_admin: Number(r.to_admin) === 1,
    to_member: Number(r.to_member) === 1,
    on_join: Number(r.on_join) === 1,
    on_renew: Number(r.on_renew) === 1,
    on_cancel: Number(r.on_cancel) === 1,
  };
}

export async function loadEmailSettings(clubId: number): Promise<EmailSettings> {
  return fromRow(await q1<SettingsRow>(`SELECT ${SETTINGS_COLUMNS} FROM clubs c LEFT JOIN email_settings s ON s.club_id = c.id WHERE c.id = ?`, [clubId]));
}

/* ---------- Queueing ---------- */

interface MemberFacts {
  id: number;
  name: string;
  member_no: string;
  phone: string | null;
  email: string | null;
}

/** One thing that happened, for the emails to talk about. */
export interface EmailChange {
  kind: EmailKind;
  /** Names this change, so it can only be queued once ("renewed:12"). */
  key: string;
  plan?: EmailFacts["plan"];
  payment?: EmailFacts["payment"];
  /** It is the member's first plan ever: "started" instead of "renewed". */
  first?: boolean;
  /** For a member who was only just created, who is not worth looking up again. */
  member?: MemberFacts;
}

export interface EmailDraft {
  /** Call once the change has been saved. Never throws: at worst the email is not queued, and the change itself stands. */
  queue(change: EmailChange): Promise<void>;
}

const NOTHING: EmailDraft = { queue: async () => {} };

interface Loaded {
  settings: EmailSettings;
  member: MemberFacts | null;
}

/** The settings, and the member if there is one, in a single question to the database. */
async function loadForEmail(clubId: number, memberId: number | null): Promise<Loaded> {
  const r = await q1<SettingsRow & { m_id: number | null; m_name: string | null; m_no: string | null; m_phone: string | null; m_email: string | null }>(
    `SELECT ${SETTINGS_COLUMNS}, m.id AS m_id, m.name AS m_name, m.member_no AS m_no, m.phone AS m_phone, m.email AS m_email
     FROM clubs c
     LEFT JOIN email_settings s ON s.club_id = c.id
     LEFT JOIN members m ON m.id = ? AND m.club_id = c.id
     WHERE c.id = ?`,
    [memberId, clubId],
  );
  return {
    settings: fromRow(r),
    member: r?.m_id ? { id: r.m_id, name: r.m_name ?? "", member_no: r.m_no ?? "", phone: r.m_phone, email: r.m_email } : null,
  };
}

/**
 * Starts an email about `memberId` (null for a member that doesn't exist yet). Call it at the top of the action: the
 * settings are read while the action is busy saving, so by the time queue() needs them they are usually there already.
 * When no mail account is connected this does nothing at all.
 */
export function emailAbout(club: Club, by: string, memberId: number | null): EmailDraft {
  if (!mailInfo().ready) return NOTHING;
  const loaded = loadForEmail(club.id, memberId).catch((e) => {
    console.error("[email] could not read the email settings:", e);
    return null;
  });

  return {
    async queue(change) {
      try {
        const l = await loaded;
        if (!l) return;
        const s = l.settings;
        const wanted = change.kind === "joined" ? s.on_join : change.kind === "renewed" ? s.on_renew : s.on_cancel;
        const member = change.member ?? l.member;
        if (!wanted || !member) return;

        const to: { audience: Audience; address: string }[] = [];
        if (s.to_admin && isEmail(s.admin_email)) to.push({ audience: "admin", address: s.admin_email });
        if (s.to_member && isEmail(member.email)) to.push({ audience: "member", address: member.email });
        if (!to.length) return;

        const facts: EmailFacts = {
          kind: change.kind,
          name: member.name,
          member_no: member.member_no,
          phone: member.phone,
          email: member.email,
          plan: change.plan ?? null,
          payment: change.payment ?? null,
          first: !!change.first,
          by,
        };
        const now = nowIso();
        await tx(
          to.map((t) => {
            const built = buildEmail(club, t.audience, facts);
            return {
              sql: `INSERT INTO email_log (club_id, member_id, kind, audience, to_email, subject, body, status, attempts, dedupe, created_at, updated_at)
                    VALUES (?,?,?,?,?,?,?,'queued',0,?,?,?)
                    ON CONFLICT DO NOTHING`,
              args: [club.id, member.id, change.kind, t.audience, t.address, built.subject, built.body, `${change.key}:${t.audience}`, now, now],
            };
          }),
        );
        sendSoon(club.id);
      } catch (e) {
        console.error("[email] could not queue an email:", e);
      }
    },
  };
}

/** Starts sending right after the page has answered. Where that isn't possible, the scheduler sends it a little later. */
function sendSoon(clubId: number) {
  const run = async () => {
    try {
      await flushEmails(clubId);
    } catch (e) {
      console.error("[email] sending failed:", e);
    }
  };
  try {
    after(run);
  } catch {
    // Not inside a request (so there is nothing to wait for): just go.
    void run();
  }
}

/* ---------- Sending ---------- */

const MAX_ATTEMPTS = 5;
const MAX_PER_RUN = 25;
const RETRY_AFTER_MS = 10 * 60 * 1000; // a mail that failed is tried again no sooner than this
const STALE_MS = 10 * 60 * 1000; // a mail still "sending" after this long is assumed lost and is tried again
const GIVE_UP_MS = 3 * 24 * 60 * 60 * 1000; // "Welcome!" three days late is no use: give up instead
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

export interface FlushResult {
  state: "ok" | "not_connected";
  sent: number;
  failed: number;
  retry: number;
}

interface Due {
  id: number;
  to_email: string;
  subject: string;
  body: string;
  attempts: number;
  club_name: string;
  brand_color: string;
}

/**
 * Sends the emails that are waiting (all clubs, or just one). Safe to call as often and from as many places as you like.
 * `budgetMs`: stops starting new emails after this long, so a slow mail server can't run past the host's time limit.
 */
export async function flushEmails(clubId?: number, budgetMs = 20_000): Promise<FlushResult> {
  const out: FlushResult = { state: "ok", sent: 0, failed: 0, retry: 0 };
  const info = mailInfo();
  if (!info.ready) return { ...out, state: "not_connected" };

  const startedAt = Date.now();
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const club = clubId ? " AND club_id = ?" : "";
  const clubArgs = clubId ? [clubId] : [];

  await exec(
    `UPDATE email_log SET status = 'failed', error = 'Not sent in time (it waited more than 3 days). ' || COALESCE(error, ''), updated_at = ?
     WHERE status IN ('queued','retry','sending') AND created_at < ?${club}`,
    [nowIso(), ago(GIVE_UP_MS), ...clubArgs],
  );

  const waiting = `(l.status = 'queued' OR (l.status = 'retry' AND l.updated_at < ?) OR (l.status = 'sending' AND l.updated_at < ?))`;
  const due = await q<Due>(
    `SELECT l.id, l.to_email, l.subject, l.body, l.attempts, c.name AS club_name, c.brand_color
     FROM email_log l JOIN clubs c ON c.id = l.club_id
     WHERE ${waiting}${clubId ? " AND l.club_id = ?" : ""}
     ORDER BY l.id LIMIT ?`,
    [ago(RETRY_AFTER_MS), ago(STALE_MS), ...clubArgs, MAX_PER_RUN],
  );

  for (const r of due) {
    if (Date.now() - startedAt > budgetMs) break;
    // Take the right to send it. If someone else already has (or it was sent meanwhile), this changes nothing.
    const claimed = await exec(
      `UPDATE email_log SET status = 'sending', attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND (status = 'queued' OR (status = 'retry' AND updated_at < ?) OR (status = 'sending' AND updated_at < ?))`,
      [nowIso(), r.id, ago(RETRY_AFTER_MS), ago(STALE_MS)],
    );
    if (!claimed.changes) continue;

    const res = await sendMail(info, {
      to: r.to_email,
      subject: r.subject,
      text: r.body,
      html: toHtml(r.club_name, r.brand_color, r.body),
      fromName: r.club_name,
    });
    if (res.ok) {
      await exec("UPDATE email_log SET status = 'sent', provider = ?, provider_ref = ?, error = NULL, updated_at = ? WHERE id = ?", [
        info.name,
        res.ref,
        nowIso(),
        r.id,
      ]);
      out.sent++;
      continue;
    }
    const giveUp = !res.retryable || r.attempts + 1 >= MAX_ATTEMPTS;
    await exec("UPDATE email_log SET status = ?, provider = ?, error = ?, updated_at = ? WHERE id = ?", [
      giveUp ? "failed" : "retry",
      info.name,
      res.error,
      nowIso(),
      r.id,
    ]);
    if (giveUp) out.failed++;
    else out.retry++;
    // The mail server is unreachable or refusing us: leave the others alone until the next run.
    if (res.retryable) break;
  }

  // Old history is not kept forever.
  if (!clubId) await exec("DELETE FROM email_log WHERE status IN ('sent','failed') AND created_at < ?", [ago(KEEP_MS)]);
  return out;
}

/* ---------- The test email ---------- */

/** Sends a test email to the gym's own address right now (not through the waiting list) and says what happened. */
export async function sendTestEmail(club: Club, by: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const info = mailInfo();
  if (info.name === "none") {
    return { ok: false, error: "No mail account is connected yet. Follow the steps in the box above, then try again." };
  }
  if (!info.ready) return { ok: false, error: info.problem ?? "The mail account settings are incomplete." };

  const settings = await loadEmailSettings(club.id);
  if (!isEmail(settings.admin_email)) {
    return { ok: false, error: "Type your email address in the box above and tap Save, then send the test." };
  }

  const subject = `Test email from ${club.name}`;
  const body = `Hello!\n\nThis is a test from ${club.name}. If you can read it, your automatic emails are working.\n\nSent by ${by}.`;
  const res = await sendMail(info, {
    to: settings.admin_email,
    subject,
    text: body,
    html: toHtml(club.name, club.brand_color, body),
    fromName: club.name,
  });

  const now = nowIso();
  await exec(
    `INSERT INTO email_log (club_id, member_id, kind, audience, to_email, subject, body, status, attempts, error, provider, created_at, updated_at)
     VALUES (?,NULL,'test','admin',?,?,?,?,1,?,?,?,?)`,
    [club.id, settings.admin_email, subject, body, res.ok ? "sent" : "failed", res.ok ? null : res.error, info.name, now, now],
  ).catch((e) => console.error("[email] could not record the test email:", e));

  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    message:
      info.name === "practice"
        ? "Practice mode: nothing was really sent. Connect a mail account to send real emails."
        : `Test email sent to ${settings.admin_email}. It should arrive in a minute; look in the spam folder too.`,
  };
}

/* ---------- For the Settings screen ---------- */

export interface EmailHistoryRow {
  id: number;
  kind: "joined" | "renewed" | "cancelled" | "test";
  audience: "admin" | "member";
  to_email: string;
  subject: string;
  status: "queued" | "sending" | "sent" | "retry" | "failed";
  error: string | null;
  provider: string | null;
  updated_at: string;
}

export function loadEmailHistory(clubId: number, limit = 8): Promise<EmailHistoryRow[]> {
  return q<EmailHistoryRow>(
    `SELECT id, kind, audience, to_email, subject, status, error, provider, updated_at
     FROM email_log WHERE club_id = ? ORDER BY id DESC LIMIT ?`,
    [clubId, limit],
  );
}
