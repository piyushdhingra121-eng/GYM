// Sends a WhatsApp group's invite link to members from the website itself, through the messaging account (messaging.ts).
//  - Only a real account can do it (see groupSending). Practice mode only pretends, so it never marks anyone as sent.
//  - Each person is claimed in the database *before* the message goes out, so a double tap, a second staff member or a
//    repeat can never send the same person the link twice at the same moment.
//  - "Sent" is recorded when the messaging service accepted the message. What the carrier or WhatsApp does after that
//    isn't visible here (the README says so too).
//  - A number the service rejects is marked failed (with the reason) and the rest carry on. A service that is down or
//    refuses us (wrong account details, too many requests) is not one person's fault: that person goes back to "not
//    sent", the run stops, and the people after them are left untouched.
//  - A round stops starting new messages after a few seconds, because hosts like Netlify cut a request off at about
//    10 seconds. The people not reached are handed back (`untried`) for the page to ask again.
// No Next.js code in here (see actions/groups.ts for the part that checks who is signed in).
import { exec, q } from "./db";
import { inviteText, isInviteLink } from "./group-text";
import { loadGroup } from "./groups";
import { whatsappGroupValues } from "./message-vars";
import { groupSending, sendText } from "./messaging";
import { normalizePhone } from "./phone";
import { nowIso } from "./time";
import type { Club, LinkSendResult } from "./types";

/** A try that has been "sending" for longer than this is assumed lost (the server stopped) and may be made again. */
export const STALE_MS = 15 * 60 * 1000;

/** Messages in flight at the same moment: quick, but gentle on the messaging service. */
const AT_ONCE = 4;

/** No new message is started after this long in one round (the host may cut the request off at 10 s). */
const BUDGET_MS = 6_000;

interface Row {
  id: number;
  invited_at: string | null;
  joined_at: string | null;
  invite_state: string | null;
  invite_try_at: string | null;
  name: string;
  phone: string | null;
  whatsapp: string | null;
}

/** The service's own words ("Authenticate (code 20003)") don't tell a gym owner much, so say what it usually means. */
function explain(error: string, status?: number): string {
  if (status === 401 || status === 403) {
    return `Twilio did not accept the account details in your settings (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN). Twilio said: ${error}`;
  }
  if (status === 429) return `Twilio says you are sending too fast, or have reached a limit. Wait a minute and try again. Twilio said: ${error}`;
  if (status && status >= 500) return `Twilio is having trouble right now. Try again in a few minutes. Twilio said: ${error}`;
  return error;
}

/** Saves what happened to one person. The message is already out by now, so one more try is made before giving up. */
async function record(sql: string, args: (string | number)[]) {
  try {
    await exec(sql, args);
  } catch {
    try {
      await exec(sql, args);
    } catch (e) {
      console.error("[group links] could not save the result for a member", e);
    }
  }
}

/**
 * Sends the group's invite link to these members (a few at a time: the page asks again for the next ones).
 * `again` also sends it to someone who already has it. The caller has checked who is signed in, that this staff member
 * may do it and how many ids it is allowed to pass.
 */
export async function sendGroupLinks(club: Club, groupId: number, memberIds: number[], again = false): Promise<LinkSendResult> {
  const out: LinkSendResult = { state: "ok", sent: 0, failed: 0, skipped: 0, untried: [] };
  const started = Date.now();

  const group = await loadGroup(club.id, groupId);
  if (!group) return { ...out, state: "no_group" };
  const link = group.wa_link && isInviteLink(group.wa_link) ? group.wa_link : null;
  if (!link) return { ...out, state: "no_link" };
  const setup = groupSending();
  if (!setup.ok) return { ...out, state: "not_ready", problem: setup.problem };
  const info = setup.info;
  const forInvite = { name: group.name, wa_link: link, invite_message: group.invite_message };

  const ids = [...new Set(memberIds)];
  const marks = ids.map(() => "?").join(",");
  const rows = ids.length
    ? await q<Row>(
        `SELECT gm.member_id AS id, gm.invited_at, gm.joined_at, gm.invite_state, gm.invite_try_at, m.name, m.phone, m.whatsapp
         FROM member_group_members gm JOIN members m ON m.id = gm.member_id
         WHERE gm.group_id = ? AND m.club_id = ? AND gm.member_id IN (${marks})`,
        [groupId, club.id, ...ids],
      )
    : [];
  out.skipped += ids.length - rows.length; // ids that aren't in this group

  const staleBefore = new Date(Date.now() - STALE_MS).toISOString();
  const todo: { id: number; name: string; to: string }[] = [];
  for (const r of rows) {
    // Same choice as the automatic reminders: a WhatsApp sender prefers the WhatsApp number, an SMS sender the phone.
    const number = info.channel === "whatsapp" ? r.whatsapp || r.phone : r.phone || r.whatsapp;
    const to = normalizePhone(number, club.country_code);
    const busy = r.invite_state === "sending" && (r.invite_try_at ?? "") >= staleBefore;
    if (!to || r.joined_at || busy || (r.invited_at && !again)) out.skipped++;
    else todo.push({ id: r.id, name: r.name, to });
  }

  async function sendOne(p: { id: number; name: string; to: string }) {
    const claimed = await exec(
      `UPDATE member_group_members SET invite_state = 'sending', invite_try_at = ?, invite_error = NULL
       WHERE group_id = ? AND member_id = ? AND joined_at IS NULL AND (? = 1 OR invited_at IS NULL)
         AND (invite_state IS NULL OR invite_state = 'failed' OR (invite_state = 'sending' AND invite_try_at < ?))`,
      [nowIso(), groupId, p.id, again ? 1 : 0, staleBefore],
    );
    if (!claimed.changes) {
      out.skipped++; // someone else got there first
      return;
    }
    const first = p.name.trim().split(/\s+/)[0] || p.name;
    const body = inviteText(forInvite, p.name, club.name);
    const res = await sendText(info, p.to, body, whatsappGroupValues(first, forInvite.name, club.name, link!));
    if (res.ok) {
      await record(
        `UPDATE member_group_members SET invited_at = ?, invite_via = 'auto', invite_state = NULL, invite_error = NULL, invite_try_at = NULL
         WHERE group_id = ? AND member_id = ?`,
        [nowIso(), groupId, p.id],
      );
      out.sent++;
      return;
    }
    if (res.retryable) {
      // The service is down or refusing us: not this person's fault. They go back to "not sent" and the run stops.
      await record(
        "UPDATE member_group_members SET invite_state = NULL, invite_try_at = NULL WHERE group_id = ? AND member_id = ?",
        [groupId, p.id],
      );
      out.untried.push(p.id);
      out.error ??= explain(res.error, res.status);
      return;
    }
    await record(
      "UPDATE member_group_members SET invite_state = 'failed', invite_error = ?, invite_try_at = NULL WHERE group_id = ? AND member_id = ?",
      [res.error, groupId, p.id],
    );
    out.failed++;
  }

  let next = 0;
  async function worker() {
    while (!out.error && Date.now() - started < BUDGET_MS) {
      const p = todo[next];
      if (!p) return;
      next++;
      try {
        await sendOne(p);
      } catch (e) {
        // The database or the network failed between claiming and saving. Say so rather than guessing who got the link.
        console.error("[group links] unexpected problem", e);
        out.untried.push(p.id);
        out.error ??= "Something went wrong while sending. Check the list, then try again.";
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, worker));
  out.untried.push(...todo.slice(next).map((p) => p.id));
  return out;
}
