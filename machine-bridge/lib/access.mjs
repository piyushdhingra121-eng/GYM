// Who the machine should let in, and what has to change on the machine to get there. Everything in this file is plain
// calculation (no network, no database), so it can be tested without a machine.
//
// The rules, while "Stop members whose plan has expired" is switched ON in the website (Settings):
//   - a member whose plan has EXPIRED is switched OFF on the machine, unless staff have let them in until a day that has not passed;
//   - a member this program switched off earlier is switched ON again when their plan is running (they renewed) or staff let them in;
//   - frozen members, members without a plan, and people on the machine who match no member are left exactly as they are;
//   - admins and enrollers on the machine are never touched;
//   - somebody who was switched off by hand at the machine is never switched on by this program (it only undoes its own work).
// While it is switched OFF in the website, everyone this program had switched off is switched on again.
//
// "Expired" is the website's own rule (backend/src/queries.ts, deriveState): the plan's end date is before today and the
// plan is not frozen. backend/scripts/test-machine-access.mjs checks that the two stay the same.
import { machineNumberOf } from "./match.mjs";
import { isCommonUser, isSwitchedOff, recordWithSwitch } from "./zk-records.mjs";

/** The most people changed in one visit to the machine. What is left over is done at the next visit (30 seconds later). */
export const MAX_WRITES_PER_VISIT = 100;

/**
 * What the website calls this member today: "expired", "running" (active, or ending within a week), or "other"
 * (frozen, or no plan at all). member = { endDate: 'YYYY-MM-DD' | null, status: 'active' | 'paused' | ... }
 */
export function planKind(member, today) {
  if (!member.endDate) return "other";
  if (member.status === "paused") return "other";
  return member.endDate < today ? "expired" : "running";
}

/** Staff have let this member in although their plan has expired, and the last day they gave has not passed (that day counts). */
export const isAllowedToday = (member, today) =>
  typeof member.allowUntil === "string" && member.allowUntil !== "" && member.allowUntil >= today;

/** "AE-0007 Aarif Khan" or, for someone who is only on the machine, "ID 7 Aarif". */
export function whoIs(job) {
  if (job.member) return `${job.member.memberNo} ${job.member.name}`.trim();
  return `ID ${job.person.userId}${job.person.name ? ` ${job.person.name}` : ""}`;
}

/** Why a change is made, in a few plain words (used in the messages). */
export const REASON_TEXT = {
  expired: "plan expired",
  allowed: "let in by staff",
  running: "plan is running",
  shared: "two members have this machine ID, so nobody can be sure who it is",
  "switch-off": "the website switch was turned off",
};

/**
 * Works out what to do.
 *   people     the people saved on the machine (zk-records.mjs parseUsers)
 *   members    [{ memberNo, name, status, endDate, allowUntil }] from the database
 *   stopExpired  the website's switch
 *   recorded   Set of machine IDs the database says this program has switched off
 *   today      'YYYY-MM-DD' in the gym's time zone
 *   limit      the most changes to return (the rest are counted in `deferred`)
 *
 * Returns:
 *   jobs         [{ person, member, off, reason, wasMine, rec }]  what to write, people to let in first; `rec` is the new record
 *   deferred     how many more changes are waiting for the next visit
 *   stopped      Set of machine IDs that will be switched off by this program once the jobs are done (what the database should hold)
 *   offByOthers  people who are switched off on the machine but not by this plan (frozen, no plan, unknown, or switched off by hand)
 */
export function planAccess({ people, members, stopExpired, recorded = new Set(), today, limit = MAX_WRITES_PER_VISIT }) {
  const byId = new Map();
  for (const m of members) {
    const id = machineNumberOf(m.memberNo);
    if (id == null) continue;
    const list = byId.get(id);
    if (list) list.push(m);
    else byId.set(id, [m]);
  }

  const wants = [];
  for (const person of people) {
    if (!isCommonUser(person)) continue; // admins and enrollers are never touched
    const found = byId.get(person.userId);
    const member = found && found.length === 1 ? found[0] : null; // two members with one ID: nobody can tell who this is
    const off = isSwitchedOff(person);
    const mine = recorded.has(person.userId);
    let want = null; // "off", "on", or null = leave as it is
    let reason = "";
    if (!stopExpired) {
      want = "on";
      reason = "switch-off";
    } else if (found && found.length > 1) {
      // Nobody can tell which of the members this person is, so nobody is stopped for it: one this program switched off
      // earlier (before the second member got the same ID) is let back in.
      want = "on";
      reason = "shared";
    } else if (member) {
      const kind = planKind(member, today);
      if (kind === "expired") {
        if (isAllowedToday(member, today)) {
          want = "on";
          reason = "allowed";
        } else {
          want = "off";
          reason = "expired";
        }
      } else if (kind === "running") {
        want = "on";
        reason = "running";
      }
    }
    // This program only ever switches ON somebody it switched off itself. A person who was switched off by hand at the
    // machine (for any reason of their own) stays as they are, and is never claimed by this program either (see `stopped`).
    if (want === "on" && !mine) want = null;
    wants.push({ person, member, off, mine, want, reason });
  }

  const needsWrite = (w) => (w.want === "off" && !w.off) || (w.want === "on" && w.off);
  // Letting people in comes before stopping people: someone who has paid must not wait behind a long list of stops.
  const ordered = [...wants.filter((w) => w.want === "on" && needsWrite(w)), ...wants.filter((w) => w.want === "off" && needsWrite(w))];
  const chosen = ordered.slice(0, limit);
  const applied = new Set(chosen);

  const jobs = chosen.map((w) => ({
    person: w.person,
    member: w.member,
    off: w.want === "off",
    reason: w.reason,
    wasMine: w.mine,
    rec: recordWithSwitch(w.person.rec, w.want === "off"),
  }));

  // Who is switched off BY THIS PROGRAM once the jobs are done: people it switches off now, and people it switched off
  // earlier that stay off (a frozen member, someone it has no reason to switch on yet). A person who is off for any other
  // reason is not claimed: they go to `offByOthers`.
  const stopped = new Set();
  const offByOthers = [];
  for (const w of wants) {
    const done = applied.has(w);
    const finalOff = done ? w.want === "off" : w.off;
    if (!finalOff) continue;
    if (w.mine || (done && w.want === "off")) stopped.add(w.person.userId);
    else offByOthers.push(w.person);
  }
  return { jobs, deferred: ordered.length - chosen.length, stopped, offByOthers };
}

const label = (p) => `ID ${p.userId}${p.name ? ` "${p.name}"` : ""}`;
const sameExceptPermission = (a, b) => a.length === b.length && a.every((byte, i) => i === 2 || byte === b[i]);

/**
 * Compares the machine's people before and after the writes. The jobs must have changed exactly what was meant (the
 * switch) and nothing else, and nobody else may have changed. Returns { ok, problems } with problems in plain words.
 */
export function verifyWrites(before, after, jobs) {
  const problems = [];
  if (after.length !== before.length) problems.push(`The machine listed ${before.length} people before and ${after.length} after.`);
  const byUid = new Map(after.map((p) => [p.uid, p]));
  const touched = new Set(jobs.map((j) => j.person.uid));
  for (const j of jobs) {
    const now = byUid.get(j.person.uid);
    if (!now) {
      problems.push(`${label(j.person)} is not on the machine any more.`);
      continue;
    }
    if (isSwitchedOff(now) !== j.off) problems.push(`${label(j.person)} was not switched ${j.off ? "off" : "on"} (the machine ignored the change).`);
    if (!sameExceptPermission(now.rec, j.rec)) problems.push(`${label(j.person)} was changed in some other way too.`);
  }
  for (const p of before) {
    if (touched.has(p.uid)) continue;
    const now = byUid.get(p.uid);
    if (!now) problems.push(`${label(p)} is not on the machine any more.`);
    else if (!now.rec.equals(p.rec)) problems.push(`${label(p)} changed although nobody touched them.`);
  }
  return { ok: problems.length === 0, problems };
}

/** The same set? */
export function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** "AE-0007 Aarif Khan, AE-0012 Sana Ali and 3 more" */
export function nameList(jobs, max = 6) {
  const names = jobs.slice(0, max).map(whoIs);
  const rest = jobs.length - names.length;
  return rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ");
}
