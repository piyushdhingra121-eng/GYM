// The gym's online database (Turso), the same one the website uses. The program adds a few small tables of its own
// (check-ins, machines and the three "expired members" tables) and otherwise only reads. It never touches members,
// plans or payments.
import { createClient } from "@libsql/client";

// These must stay the same as the tables at the end of backend/src/schema.ts: whichever runs first creates them.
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
  `CREATE TABLE IF NOT EXISTS machine_settings (
  club_id INTEGER PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  stop_expired INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  access_checked_at TEXT,
  access_error TEXT,
  access_error_at TEXT,
  stopped_now INTEGER,
  verified_at TEXT,
  verified_serial TEXT
)`,
  `CREATE TABLE IF NOT EXISTS machine_allowed (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  plan_end TEXT NOT NULL,
  until_date TEXT NOT NULL,
  allowed_by TEXT,
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS machine_stopped (
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  device_user_id TEXT NOT NULL,
  stopped_at TEXT NOT NULL,
  PRIMARY KEY (club_id, device_user_id)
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

// ---- Expired members at the machine ------------------------------------------------------------------------------

const missingTable = (err) => /no such table/i.test(String(err && err.message ? err.message : err));

// The member's newest plan that is not cancelled: the same one the website looks at (backend/src/queries.ts, loadMembers).
// "Let in anyway" counts only for the plan it was given for (plan_end = that plan's end date): a renewed or edited plan ends it.
const MEMBERS_SQL = (withAllowed) => `SELECT m.member_no, m.name, cur.status AS ms_status, cur.end_date, ${withAllowed ? "a.until_date" : "NULL"} AS allow_until
FROM members m
LEFT JOIN memberships cur ON cur.id = (
  SELECT id FROM memberships WHERE member_id = m.id AND status != 'cancelled' ORDER BY end_date DESC, id DESC LIMIT 1)
${withAllowed ? "LEFT JOIN machine_allowed a ON a.member_id = m.id AND a.plan_end = cur.end_date" : ""}
WHERE m.club_id = ?`;

const toMember = (r) => ({
  memberNo: String(r.member_no),
  name: String(r.name),
  status: r.ms_status == null ? null : String(r.ms_status),
  endDate: r.end_date == null ? null : String(r.end_date),
  allowUntil: r.allow_until == null ? null : String(r.allow_until),
});

/**
 * What the "expired members" rules need from the database (read only): the website's switch, the machine IDs this program
 * has switched off, the database's own clock and, when they are needed (the switch is on, somebody is switched off, or
 * `always` is set), every member with the end of their newest plan and the day staff let them in until (if any).
 * With `lenient`, tables that do not exist yet read as "switch off, nobody allowed, nobody stopped".
 */
export async function readAccessFacts(db, clubId, { lenient = false, always = false } = {}) {
  let first;
  try {
    first = await db.batch(
      [
        { sql: "SELECT stop_expired, verified_serial FROM machine_settings WHERE club_id = ?", args: [clubId] },
        { sql: "SELECT device_user_id FROM machine_stopped WHERE club_id = ?", args: [clubId] },
        { sql: "SELECT strftime('%Y-%m-%d %H:%M:%S', 'now') AS now", args: [] },
      ],
      "read",
    );
  } catch (err) {
    if (!lenient || !missingTable(err)) throw err;
    const members = await db.execute({ sql: MEMBERS_SQL(false), args: [clubId] });
    return { stopExpired: false, verifiedSerial: null, members: members.rows.map(toMember), recorded: new Set(), serverNow: null, tablesMissing: true };
  }
  const [settings, stopped, clock] = first;
  const row = settings.rows[0];
  const stopExpired = row !== undefined && Number(row.stop_expired) === 1;
  const verifiedSerial = row === undefined || row.verified_serial == null ? null : String(row.verified_serial);
  const recorded = new Set(stopped.rows.map((r) => String(r.device_user_id)));
  let members = [];
  if (always || stopExpired || recorded.size > 0) {
    const result = await db.execute({ sql: MEMBERS_SQL(true), args: [clubId] });
    members = result.rows.map(toMember);
  }
  return { stopExpired, verifiedSerial, members, recorded, serverNow: String(clock.rows[0].now), tablesMissing: false };
}

/** Makes the list of "switched off by this program" in the database equal `wanted` (a Set of machine IDs), given what it holds now. */
export async function syncStoppedIds(db, clubId, current, wanted) {
  const now = new Date().toISOString();
  const statements = [];
  for (const id of wanted) {
    if (!current.has(id)) {
      statements.push({
        sql: "INSERT OR IGNORE INTO machine_stopped (club_id, device_user_id, stopped_at) VALUES (?, ?, ?)",
        args: [clubId, id, now],
      });
    }
  }
  for (const id of current) {
    if (!wanted.has(id)) statements.push({ sql: "DELETE FROM machine_stopped WHERE club_id = ? AND device_user_id = ?", args: [clubId, id] });
  }
  if (statements.length > 0) await withRetries(() => db.batch(statements, "write"));
}

/**
 * Tells the website that this program has looked at the rules just now (and how it went), so the Settings page can say
 * "checked 40 seconds ago" or show the problem. It never changes the website's own switch (stop_expired).
 */
export async function saveAccessStatus(db, clubId, { error = null, stoppedNow = null } = {}) {
  const now = new Date().toISOString();
  await withRetries(() =>
    db.execute({
      sql: `INSERT INTO machine_settings (club_id, stop_expired, updated_at, access_checked_at, access_error, access_error_at, stopped_now)
VALUES (?, 0, ?, ?, ?, ?, ?)
ON CONFLICT (club_id) DO UPDATE SET
  access_checked_at = excluded.access_checked_at,
  access_error = excluded.access_error,
  access_error_at = excluded.access_error_at,
  stopped_now = COALESCE(excluded.stopped_now, machine_settings.stopped_now)`,
      args: [clubId, now, now, error ? String(error).slice(0, 300) : null, error ? now : null, stoppedNow],
    }),
  );
}

/** Turns the website's switch on or off (the "let everyone in" tool turns it off, so the program does not switch people off again). */
export async function setStopExpired(db, clubId, on) {
  const now = new Date().toISOString();
  await withRetries(() =>
    db.execute({
      sql: `INSERT INTO machine_settings (club_id, stop_expired, updated_at) VALUES (?, ?, ?)
ON CONFLICT (club_id) DO UPDATE SET stop_expired = excluded.stop_expired, updated_at = excluded.updated_at`,
      args: [clubId, on ? 1 : 0, now],
    }),
  );
}

/**
 * Notes that the one-person test passed on the machine with this serial number (the machine really refused a person who
 * was switched off), or, with null, that it did not. The program switches nobody off on a machine that has not passed.
 */
export async function setVerified(db, clubId, serial) {
  const now = new Date().toISOString();
  await withRetries(() =>
    db.execute({
      sql: `INSERT INTO machine_settings (club_id, stop_expired, updated_at, verified_at, verified_serial) VALUES (?, 0, ?, ?, ?)
ON CONFLICT (club_id) DO UPDATE SET verified_at = excluded.verified_at, verified_serial = excluded.verified_serial`,
      args: [clubId, now, serial ? now : null, serial ?? null],
    }),
  );
}
