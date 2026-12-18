// The gym's online database (Turso), the same one the website uses. The program adds two small tables of its own
// (check-ins and machines) and otherwise only reads. It never touches members, plans or payments.
import { createClient } from "@libsql/client";

// These must stay the same as the two tables at the end of backend/src/schema.ts: whichever runs first creates them.
export const TABLE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  device_user_id TEXT NOT NULL,
  machine_name TEXT,
  checked_at TEXT NOT NULL,
  checked_on TEXT NOT NULL,
  direction INTEGER,
  method INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (club_id, device_user_id, checked_at)
)`,
  `CREATE INDEX IF NOT EXISTS idx_checkins_day ON checkins(club_id, checked_on)`,
  `CREATE TABLE IF NOT EXISTS machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  serial TEXT NOT NULL,
  name TEXT,
  firmware TEXT,
  last_seen_at TEXT,
  last_synced_at TEXT,
  last_error TEXT,
  last_error_at TEXT,
  punches_on_machine INTEGER,
  users_on_machine INTEGER,
  clock_diff_seconds INTEGER,
  UNIQUE (club_id, serial)
)`,
];

export function openDatabase({ url, token }) {
  // A live connection (libsql://) can go stale over days of running; plain https requests do not.
  const clientUrl = url.replace(/^libsql:/i, "https:");
  return createClient({ url: clientUrl, authToken: token || undefined });
}

export async function ensureTables(db) {
  for (const sql of TABLE_STATEMENTS) await db.execute(sql);
}

/** The gym this machine belongs to. `wanted` is the club number from the settings, or null to pick the only one. */
export async function findClub(db, wanted) {
  const result = await db.execute("SELECT id, name, timezone FROM clubs ORDER BY id");
  const clubs = result.rows.map((r) => ({ id: Number(r.id), name: String(r.name), timezone: String(r.timezone || "Asia/Kolkata") }));
  if (clubs.length === 0) {
    throw new Error("The database has no gym in it yet. Open the website and set up your gym first (the \"Set up your gym\" form on the sign-in page).");
  }
  if (wanted != null) {
    const club = clubs.find((c) => c.id === wanted);
    if (!club) throw new Error(`There is no gym number ${wanted} in the database (found: ${clubs.map((c) => `${c.id} = ${c.name}`).join(", ")}).`);
    return club;
  }
  if (clubs.length > 1) {
    throw new Error(`The database holds ${clubs.length} gyms (${clubs.map((c) => `${c.id} = ${c.name}`).join(", ")}). Add MACHINE_CLUB=<number> to the .env file to say which one this machine belongs to.`);
  }
  return clubs[0];
}

/** Member numbers and names of one gym (read only). */
export async function readMembers(db, clubId) {
  const result = await db.execute({ sql: "SELECT member_no, name FROM members WHERE club_id = ?", args: [clubId] });
  return result.rows.map((r) => ({ memberNo: String(r.member_no), name: String(r.name) }));
}

/** How many check-ins are saved (null when the table is not there yet). Read only. */
export async function countCheckins(db, clubId) {
  try {
    const result = await db.execute({ sql: "SELECT COUNT(*) AS n FROM checkins WHERE club_id = ?", args: [clubId] });
    return Number(result.rows[0].n);
  } catch {
    return null;
  }
}

/** The time of the newest saved check-in ("2026-12-18 17:55:03"), or null. */
export async function newestStamp(db, clubId) {
  const result = await db.execute({ sql: "SELECT MAX(checked_at) AS m FROM checkins WHERE club_id = ?", args: [clubId] });
  const m = result.rows[0]?.m;
  return m == null ? null : String(m);
}

const SAVE_CHECKIN =
  "INSERT OR IGNORE INTO checkins (club_id, device_user_id, machine_name, checked_at, checked_on, direction, method, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";

async function withRetries(work) {
  let lastError;
  for (const wait of [0, 2000, 6000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      return await work();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/**
 * Saves check-ins. One that is already saved (same person, same second) is skipped, so the same list can be sent
 * again and again. Returns how many were new.
 * `rows`: [{ userId, name, stamp, verify, state }]
 */
export async function saveCheckins(db, clubId, rows, { onProgress } = {}) {
  const now = new Date().toISOString();
  let added = 0;
  for (let at = 0; at < rows.length; at += 200) {
    const part = rows.slice(at, at + 200);
    const statements = part.map((r) => ({
      sql: SAVE_CHECKIN,
      args: [clubId, r.userId, r.name || null, r.stamp, r.stamp.slice(0, 10), r.state ?? null, r.verify ?? null, now],
    }));
    const results = await withRetries(() => db.batch(statements, "write"));
    for (const res of results) added += res.rowsAffected;
    if (onProgress) onProgress(Math.min(at + 200, rows.length), rows.length);
  }
  return added;
}

/** Records that the machine was reached (and what it holds). */
export async function saveMachine(db, clubId, m) {
  const now = new Date().toISOString();
  await withRetries(() =>
    db.execute({
      sql: `INSERT INTO machines (club_id, serial, name, firmware, last_seen_at, last_synced_at, punches_on_machine, users_on_machine, clock_diff_seconds, last_error, last_error_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
ON CONFLICT (club_id, serial) DO UPDATE SET
  name = COALESCE(excluded.name, machines.name),
  firmware = COALESCE(excluded.firmware, machines.firmware),
  last_seen_at = excluded.last_seen_at,
  last_synced_at = COALESCE(excluded.last_synced_at, machines.last_synced_at),
  punches_on_machine = excluded.punches_on_machine,
  users_on_machine = excluded.users_on_machine,
  clock_diff_seconds = COALESCE(excluded.clock_diff_seconds, machines.clock_diff_seconds),
  last_error = NULL,
  last_error_at = NULL`,
      args: [clubId, m.serial, m.name ?? null, m.firmware ?? null, now, m.synced ? now : null, m.punches ?? null, m.users ?? null, m.clockDiffSeconds ?? null],
    }),
  );
}

/** Remembers why the machine could not be reached, so the website can say so. Does nothing for a machine never seen. */
export async function saveMachineError(db, clubId, serial, message) {
  await db.execute({
    sql: "UPDATE machines SET last_error = ?, last_error_at = ? WHERE club_id = ? AND serial = ?",
    args: [String(message).slice(0, 300), new Date().toISOString(), clubId, serial],
  });
}
