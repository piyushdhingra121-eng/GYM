// Groups of members (a morning batch, a challenge) with an optional WhatsApp group invite link.
//
// WhatsApp does not let an app add people to a group. The official Groups API is invite-only as well, so people always
// join with the group's invite link. "Adding people to the WhatsApp group" therefore means sending each person that
// link. This file keeps the lists and who has been sent the link: either the staff press Send in WhatsApp themselves
// (setInvited notes it), or the website sends it through the messaging account (group-invites.ts).
// No Next.js code in here, so it can be tested on its own (see actions/groups.ts for the part that checks who is signed in).
// Text handling that the browser also needs (invite link, invite message) lives in group-text.ts.
import { getDb, q, q1 } from "./db";
import { nowIso } from "./time";

export interface GroupRow {
  id: number;
  name: string;
  description: string | null;
  wa_link: string | null;
  invite_message: string | null;
  members: number;
  invited: number;
  joined: number;
}

export interface GroupLink {
  member_id: number;
  added_at: string;
  /** When the link counts as sent (by the website or by the staff in WhatsApp); null = not sent. */
  invited_at: string | null;
  joined_at: string | null;
  /** "auto" = the website sent it, "manual" = the staff did (or the row is older than this column). */
  invite_via: string | null;
  /** "sending" while the website is on it, "failed" after a try that didn't go through. */
  invite_state: string | null;
  invite_error: string | null;
  /** When the website started its last try. */
  invite_try_at: string | null;
}

export interface GroupInput {
  name: string;
  description: string | null;
  wa_link: string | null;
  invite_message: string | null;
}

type Failure = { error: string };

const CHUNK = 400; // ids per query, well under SQLite's limit on "?" placeholders

const NAME_TAKEN = "You already have a group with that name. Pick another name, or choose that group from the list.";

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

function chunk<T>(list: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/* ---------- reading ---------- */

const SELECT_GROUPS = `
  SELECT g.id, g.name, g.description, g.wa_link, g.invite_message,
         COUNT(gm.member_id) AS members,
         COALESCE(SUM(CASE WHEN gm.invited_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS invited,
         COALESCE(SUM(CASE WHEN gm.joined_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS joined
  FROM member_groups g LEFT JOIN member_group_members gm ON gm.group_id = g.id`;

function counted(r: GroupRow): GroupRow {
  return { ...r, members: Number(r.members), invited: Number(r.invited), joined: Number(r.joined) };
}

export async function loadGroups(clubId: number): Promise<GroupRow[]> {
  const rows = await q<GroupRow>(`${SELECT_GROUPS} WHERE g.club_id = ? GROUP BY g.id ORDER BY g.name`, [clubId]);
  return rows.map(counted);
}

export async function loadGroup(clubId: number, id: number): Promise<GroupRow | undefined> {
  const row = await q1<GroupRow>(`${SELECT_GROUPS} WHERE g.club_id = ? AND g.id = ? GROUP BY g.id`, [clubId, id]);
  return row && counted(row);
}

/** Who is in a group. Only call this for a group you have already checked belongs to the signed-in club. */
export async function loadGroupLinks(groupId: number): Promise<GroupLink[]> {
  return q<GroupLink>(
    `SELECT member_id, added_at, invited_at, joined_at, invite_via, invite_state, invite_error, invite_try_at
     FROM member_group_members WHERE group_id = ?`,
    [groupId],
  );
}

export async function groupsOfMember(clubId: number, memberId: number): Promise<{ id: number; name: string }[]> {
  return q<{ id: number; name: string }>(
    `SELECT g.id, g.name FROM member_group_members gm JOIN member_groups g ON g.id = gm.group_id
     WHERE gm.member_id = ? AND g.club_id = ? ORDER BY g.name`,
    [memberId, clubId],
  );
}

/* ---------- changing (every one of these checks that the group belongs to the club) ---------- */

async function ownsGroup(clubId: number, groupId: number): Promise<boolean> {
  return !!(await q1("SELECT 1 AS x FROM member_groups WHERE id = ? AND club_id = ?", [groupId, clubId]));
}

async function nameTaken(clubId: number, name: string, exceptId = 0): Promise<boolean> {
  return !!(await q1(
    "SELECT 1 AS x FROM member_groups WHERE club_id = ? AND name = ? COLLATE NOCASE AND id != ?",
    [clubId, name, exceptId],
  ));
}

export async function createGroup(clubId: number, input: GroupInput): Promise<{ id: number } | Failure> {
  if (await nameTaken(clubId, input.name)) return { error: NAME_TAKEN };
  try {
    const db = await getDb();
    const r = await db.execute({
      sql: "INSERT INTO member_groups (club_id, name, description, wa_link, invite_message, created_at) VALUES (?,?,?,?,?,?)",
      args: [clubId, input.name, input.description, input.wa_link, input.invite_message, nowIso()],
    });
    return { id: Number(r.lastInsertRowid) };
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) return { error: NAME_TAKEN }; // two people saving the same name at once
    throw e;
  }
}

export async function updateGroup(clubId: number, id: number, input: GroupInput): Promise<{ ok: true } | Failure> {
  if (!(await ownsGroup(clubId, id))) return { error: "Group not found." };
  if (await nameTaken(clubId, input.name, id)) return { error: NAME_TAKEN };
  try {
    const db = await getDb();
    await db.execute({
      sql: "UPDATE member_groups SET name = ?, description = ?, wa_link = ?, invite_message = ? WHERE id = ? AND club_id = ?",
      args: [input.name, input.description, input.wa_link, input.invite_message, id, clubId],
    });
    return { ok: true };
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) return { error: NAME_TAKEN };
    throw e;
  }
}

/** Deletes the group and its list. The members themselves are not touched. */
export async function deleteGroup(clubId: number, id: number): Promise<boolean> {
  if (!(await ownsGroup(clubId, id))) return false;
  const db = await getDb();
  await db.batch(
    [
      { sql: "DELETE FROM member_group_members WHERE group_id = ?", args: [id] },
      { sql: "DELETE FROM member_groups WHERE id = ? AND club_id = ?", args: [id, clubId] },
    ],
    "write",
  );
  return true;
}

/** Puts members into a group. Ids that are not members of this club are skipped, and so are repeats. */
export async function addMembers(
  clubId: number,
  groupId: number,
  ids: number[],
): Promise<{ added: number; already: number; skipped: number } | Failure> {
  if (!(await ownsGroup(clubId, groupId))) return { error: "Group not found." };
  const db = await getDb();
  const now = nowIso();
  let added = 0;
  let found = 0;
  for (const part of chunk(ids)) {
    const m = marks(part.length);
    const rs = await db.batch(
      [
        {
          sql: `INSERT OR IGNORE INTO member_group_members (group_id, member_id, added_at)
                SELECT ?, id, ? FROM members WHERE club_id = ? AND id IN (${m})`,
          args: [groupId, now, clubId, ...part],
        },
        { sql: `SELECT COUNT(*) FROM members WHERE club_id = ? AND id IN (${m})`, args: [clubId, ...part] },
      ],
      "write",
    );
    added += rs[0].rowsAffected;
    found += Number(rs[1].rows[0][0]);
  }
  return { added, already: found - added, skipped: ids.length - found };
}

export async function removeMembers(clubId: number, groupId: number, ids: number[]): Promise<number> {
  if (!(await ownsGroup(clubId, groupId))) return 0;
  const db = await getDb();
  let removed = 0;
  for (const part of chunk(ids)) {
    const r = await db.execute({
      sql: `DELETE FROM member_group_members WHERE group_id = ? AND member_id IN (${marks(part.length)})`,
      args: [groupId, ...part],
    });
    removed += r.rowsAffected;
  }
  return removed;
}

/**
 * Notes that the link was sent by hand: the invite was opened in WhatsApp for these members (the staff still press Send
 * there). Or takes that note back when the staff decided not to send it after all, which also clears any failed
 * try of the website, so the person counts as "not sent" again.
 */
export async function setInvited(clubId: number, groupId: number, ids: number[], invited = true): Promise<number> {
  if (!(await ownsGroup(clubId, groupId))) return 0;
  const db = await getDb();
  const stamp = invited ? nowIso() : null;
  const via = invited ? "manual" : null;
  let n = 0;
  for (const part of chunk(ids)) {
    const r = await db.execute({
      sql: `UPDATE member_group_members
            SET invited_at = ?, invite_via = ?, invite_state = NULL, invite_error = NULL, invite_try_at = NULL
            WHERE group_id = ? AND member_id IN (${marks(part.length)})`,
      args: [stamp, via, groupId, ...part],
    });
    n += r.rowsAffected;
  }
  return n;
}

export async function setJoined(clubId: number, groupId: number, memberId: number, joined: boolean): Promise<boolean> {
  if (!(await ownsGroup(clubId, groupId))) return false;
  const db = await getDb();
  const r = await db.execute({
    sql: "UPDATE member_group_members SET joined_at = ? WHERE group_id = ? AND member_id = ?",
    args: [joined ? nowIso() : null, groupId, memberId],
  });
  return r.rowsAffected > 0;
}
