// Automatic "your plan ends soon" texts.
//  - A member is due when their current plan (the one that ends last) is running and ends within the next
//    `days_before` days, they have a usable phone number, and reminders aren't switched off for them.
//  - Each plan end date is texted once. The log row is claimed *before* sending, so a second server, a second
//    timer tick or a double click can never send the same text twice.
//  - Automatic runs only send from SEND_FROM_HOUR to SEND_UNTIL_HOUR, club time. "Send now" ignores that.
import { exec, q, q1 } from "./db";
import { loggedBody, providerInfo, sendText, type ProviderInfo } from "./messaging";
import { templateVars, whatsappValues } from "./message-vars";
import { normalizePhone, renderTemplate } from "./phone";
import { addDaysStr, diffDays, localHour, nowIso, todayStr } from "./time";
import type { Club } from "./types";

// Plain letters only: texts with emoji or accents are split into shorter, costlier messages.
export const DEFAULT_REMINDER_BODY =
  "Hi {first_name}, your {plan} membership at {club} ends on {end_date} ({days_left}). Please renew to keep your access. Thank you!";
export const DEFAULT_DAYS_BEFORE = 7;
export const SEND_FROM_HOUR = 9;
export const SEND_UNTIL_HOUR = 20;

const MAX_ATTEMPTS = 3;
const MAX_PER_RUN = 200;
const STALE_MS = 15 * 60 * 1000; // a text still "sending" after this long is assumed lost and is tried again

export interface ReminderSettings {
  enabled: boolean;
  days_before: number;
  body: string;
}

export async function loadReminderSettings(clubId: number): Promise<ReminderSettings> {
  const r = await q1<{ enabled: number; days_before: number; body: string | null }>(
    "SELECT enabled, days_before, body FROM reminder_settings WHERE club_id = ?",
    [clubId],
  );
  return {
    enabled: Number(r?.enabled ?? 0) === 1,
    days_before: Number(r?.days_before ?? DEFAULT_DAYS_BEFORE),
    body: r?.body || DEFAULT_REMINDER_BODY,
  };
}

export type ReminderStatus = "due" | "pending" | "sent" | "retry" | "failed" | "opted_out" | "no_phone";

export interface ReminderRow {
  member_id: number;
  member_no: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  photo_v: number;
  membership_id: number;
  plan_name: string;
  end_date: string;
  days_left: number;
  /** The number we would text (digits with country code), or null when there isn't a usable one. */
  to: string | null;
  /** The message, with this member's details filled in. */
  text: string;
  /** The blanks of a WhatsApp template for this member, in order ({{1}}, {{2}}, …). */
  values: string[];
  status: ReminderStatus;
  error: string | null;
  /** Provider used for the earlier attempt, if there was one. */
  provider: string | null;
}

interface Raw {
  member_id: number;
  member_no: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  photo_v: number;
  reminders_off: number;
  membership_id: number;
  plan_name: string;
  end_date: string;
  log_status: "pending" | "sent" | "retry" | "failed" | null;
  log_error: string | null;
  log_provider: string | null;
  log_updated_at: string | null;
}

/** Everyone whose current plan ends within the window, with what would happen (or already happened) to each. */
export async function loadReminderRows(
  club: Club,
  settings: ReminderSettings,
  provider: ProviderInfo,
  today = todayStr(club.timezone),
): Promise<ReminderRow[]> {
  const raw = await q<Raw>(
    `SELECT m.id AS member_id, m.member_no, m.name, m.phone, m.whatsapp, m.photo_v, m.reminders_off,
            cur.id AS membership_id, cur.plan_name, cur.end_date,
            l.status AS log_status, l.error AS log_error, l.provider AS log_provider, l.updated_at AS log_updated_at
     FROM members m
     JOIN memberships cur ON cur.id = (
       SELECT id FROM memberships WHERE member_id = m.id AND status != 'cancelled'
       ORDER BY end_date DESC, id DESC LIMIT 1)
     LEFT JOIN reminder_log l ON l.membership_id = cur.id AND l.end_date = cur.end_date
     WHERE m.club_id = ? AND cur.status = 'active' AND cur.end_date BETWEEN ? AND ?
     ORDER BY cur.end_date, m.name COLLATE NOCASE`,
    [club.id, today, addDaysStr(today, settings.days_before)],
  );
  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();

  return raw.map((r) => {
    const days_left = diffDays(r.end_date, today);
    const number = provider.channel === "whatsapp" ? r.whatsapp || r.phone : r.phone || r.whatsapp;
    const to = normalizePhone(number, club.country_code);
    const vars = templateVars({ name: r.name, plan_name: r.plan_name, end_date: r.end_date, days_left, ms_price: null }, club);
    const text = renderTemplate(settings.body, vars);

    let status: ReminderStatus;
    if (r.log_status === "sent") status = "sent";
    else if (r.reminders_off) status = "opted_out";
    else if (r.log_status === "failed") status = "failed";
    else if (r.log_status === "pending" && (r.log_updated_at ?? "") >= staleBefore) status = "pending";
    else if (!to) status = "no_phone";
    else status = r.log_status ? "retry" : "due"; // a 'pending' that went stale counts as a retry

    return {
      member_id: r.member_id,
      member_no: r.member_no,
      name: r.name,
      phone: r.phone,
      whatsapp: r.whatsapp,
      photo_v: r.photo_v,
      membership_id: r.membership_id,
      plan_name: r.plan_name,
      end_date: r.end_date,
      days_left,
      to,
      text,
      values: whatsappValues(vars),
      status,
      error: r.log_error,
      provider: r.log_provider,
    };
  });
}

export interface ReminderHistoryRow {
  id: number;
  member_id: number;
  name: string;
  member_no: string;
  status: "pending" | "sent" | "retry" | "failed";
  provider: string;
  to_phone: string;
  error: string | null;
  end_date: string;
  updated_at: string;
}

export function loadReminderHistory(clubId: number, limit = 30): Promise<ReminderHistoryRow[]> {
  return q<ReminderHistoryRow>(
    `SELECT l.id, l.member_id, m.name, m.member_no, l.status, l.provider, l.to_phone, l.error, l.end_date, l.updated_at
     FROM reminder_log l JOIN members m ON m.id = l.member_id
     WHERE l.club_id = ? ORDER BY l.updated_at DESC, l.id DESC LIMIT ?`,
    [clubId, limit],
  );
}

export interface RunResult {
  state: "ok" | "not_connected" | "off" | "outside_hours";
  sent: number;
  failed: number;
  retry: number;
  /** Set when the run stopped early because the messaging service refused or couldn't be reached. */
  error?: string;
}

export function inSendWindow(tz: string, at = new Date()): boolean {
  const h = localHour(tz, at);
  return h >= SEND_FROM_HOUR && h < SEND_UNTIL_HOUR;
}

/** Takes the right to send this text, or returns null if someone else already has it (or it was already sent). */
async function claim(club: Club, r: ReminderRow, provider: ProviderInfo, retryFailed: boolean) {
  const now = nowIso();
  const body = loggedBody(provider, r.text, r.values);
  const fresh = await exec(
    `INSERT INTO reminder_log (club_id, member_id, membership_id, end_date, to_phone, body, provider, status, attempts, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,'pending',1,?,?)
     ON CONFLICT (membership_id, end_date) DO NOTHING`,
    [club.id, r.member_id, r.membership_id, r.end_date, r.to!, body, provider.name, now, now],
  );
  if (fresh.changes) return { id: fresh.id, attempts: 1 };

  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const again = await exec(
    `UPDATE reminder_log SET status = 'pending', attempts = attempts + 1, to_phone = ?, body = ?, provider = ?, error = NULL, updated_at = ?
     WHERE membership_id = ? AND end_date = ?
       AND (status = 'retry' OR (status = 'pending' AND updated_at < ?) OR (status = 'failed' AND ?))`,
    [r.to!, body, provider.name, now, r.membership_id, r.end_date, staleBefore, retryFailed ? 1 : 0],
  );
  if (!again.changes) return null;
  return (await q1<{ id: number; attempts: number }>(
    "SELECT id, attempts FROM reminder_log WHERE membership_id = ? AND end_date = ?",
    [r.membership_id, r.end_date],
  )) ?? null;
}

/**
 * Texts everyone in the club who is due. `manual` is the "Send now" button: it works even when automatic
 * reminders are switched off or it's outside sending hours, and it also tries earlier failures again.
 */
export async function runClub(club: Club, manual = false): Promise<RunResult> {
  const out: RunResult = { state: "ok", sent: 0, failed: 0, retry: 0 };
  const provider = providerInfo();
  if (!provider.ready) return { ...out, state: "not_connected" };

  const settings = await loadReminderSettings(club.id);
  if (!manual) {
    if (!settings.enabled) return { ...out, state: "off" };
    if (!inSendWindow(club.timezone)) return { ...out, state: "outside_hours" };
  }

  const rows = (await loadReminderRows(club, settings, provider))
    .filter((r) => r.to && (r.status === "due" || r.status === "retry" || (manual && r.status === "failed")))
    .slice(0, MAX_PER_RUN);

  for (const r of rows) {
    const c = await claim(club, r, provider, manual);
    if (!c) continue;
    const res = await sendText(provider, r.to!, r.text, r.values);
    const at = nowIso();
    if (res.ok) {
      await exec("UPDATE reminder_log SET status = 'sent', provider_ref = ?, error = NULL, updated_at = ? WHERE id = ?", [res.ref, at, c.id]);
      out.sent++;
      continue;
    }
    const giveUp = !res.retryable || c.attempts >= MAX_ATTEMPTS;
    await exec("UPDATE reminder_log SET status = ?, error = ?, updated_at = ? WHERE id = ?", [giveUp ? "failed" : "retry", res.error, at, c.id]);
    if (giveUp) out.failed++;
    else out.retry++;
    if (res.retryable) {
      // The messaging service is down or refusing us: don't hammer it with the rest, try again at the next run.
      out.error = res.error;
      break;
    }
  }
  return out;
}

/** What the built-in timer and the cron URL call: every club that has automatic reminders switched on. */
export async function runAllClubs(): Promise<{ club: string; result: RunResult }[]> {
  if (!providerInfo().ready) return [];
  const clubs = await q<Club>(
    `SELECT c.id, c.slug, c.name, c.phone, c.address, c.brand_color, c.country_code, c.currency, c.timezone
     FROM clubs c JOIN reminder_settings s ON s.club_id = c.id WHERE s.enabled = 1`,
  );
  const out: { club: string; result: RunResult }[] = [];
  for (const club of clubs) {
    try {
      out.push({ club: club.slug, result: await runClub(club) });
    } catch (e) {
      console.error(`[reminders] ${club.slug} failed:`, e);
    }
  }
  return out;
}
