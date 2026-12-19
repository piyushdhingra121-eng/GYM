// The part of every visit that decides who the machine should accept and, when the website says so, changes the machine to
// match. The calculation itself is in access.mjs; this file does the talking (database, machine) and the safety checks:
//   - nobody is switched OFF until the one-person test (5-try-one-person.bat) has shown that this machine really refuses
//     a switched-off person; switching people ON again is always allowed;
//   - it only ever flips the on/off switch of common users, one record at a time, keeping every other byte;
//   - after writing, it asks the machine for its list of people again and compares every record; if anything is not as
//     meant, it puts the original records back, says so in the website, and leaves the machine alone for 5 minutes;
//   - it works from the database's date as well as this computer's: a computer with a wrong date would otherwise think
//     everybody has expired;
//   - at most 100 people are changed per visit, the rest follow 30 seconds later.
import { MAX_WRITES_PER_VISIT, REASON_TEXT, nameList, planAccess, sameSet, verifyWrites } from "./access.mjs";
import { stampOf, wallClockNow } from "./clock.mjs";
import { readAccessFacts, saveAccessStatus, syncStoppedIds } from "./db.mjs";
import { explainMachineProblem } from "./explain.mjs";
import { log, plural } from "./say.mjs";
import { MachineError, ZkClient } from "./zk-client.mjs";
import { LayoutError } from "./zk-records.mjs";

const BEAT_MS = 2 * 60 * 1000; // "I looked at the rules" is written to the database at most this often (unless something changed)
const PAUSE_MS = 5 * 60 * 1000; // after a change that did not go as meant, the machine is left alone this long
const DATE_LIMIT_MS = 3 * 3600 * 1000; // this computer's clock may differ from the database's by this much, no more
const FRESH_MS = 20 * 1000; // a list of people read this recently is trusted when the website's switch has just been turned on

export const NOT_TESTED_TEXT =
  "Nobody is switched off yet: this machine has not passed the one-person test. On this computer double-click 5-try-one-person.bat once (it takes two minutes), then it starts by itself.";

const people = (n) => plural(n, "person", "people");

/** The gym's date (YYYY-MM-DD) according to this computer. */
export const gymToday = (timeZone, at = new Date()) => stampOf(wallClockNow(timeZone, at)).slice(0, 10);

/** One plain sentence about what went wrong with the machine. */
const sentence = (err, settings) => explainMachineProblem(err, settings)[0];

/** Everyone saved on the machine, read now. */
export async function readPeople(zk) {
  const sizes = await zk.sizes();
  return { sizes, people: sizes.users === 0 ? [] : await zk.users(sizes.users) };
}

/** Reads everyone again, or null when that does not work (the state of the machine is then not known). */
async function tryReadPeople(zk) {
  try {
    return (await readPeople(zk)).people;
  } catch {
    return null;
  }
}

/** Puts the original records back, as far as that is possible. Never throws. */
export async function putBack(zk, jobs) {
  for (const job of jobs) {
    try {
      await zk.writeUser(job.person.rec);
    } catch {
      // the machine is the problem; nothing more can be done from here
    }
  }
  try {
    await zk.refresh();
  } catch {
    // same
  }
}

/**
 * Writes the jobs to an open machine connection, asks the machine for its people again and checks every record. If
 * anything is not as meant, the original records are put back.
 * `before` = the people as read just before. Returns { ok, after, problem, pause }: `after` = the machine's people as they
 * are now, or null when that could not be found out; `pause` = leave the machine alone for a while.
 */
export async function writeAndVerify(zk, settings, before, jobs) {
  const tried = [];
  let failure = null;
  try {
    for (const job of jobs) {
      tried.push(job);
      await zk.writeUser(job.rec);
    }
    await zk.refresh();
  } catch (err) {
    failure = err;
  }
  if (failure) {
    await putBack(zk, tried);
    const restored = await tryReadPeople(zk);
    return {
      ok: false,
      after: restored,
      problem: `${sentence(failure, settings)} ${restored ? "Everyone was put back as they were." : "It is not known which changes the machine kept; this program looks again soon."}`,
      pause: !(failure instanceof MachineError) || failure.kind === "no",
    };
  }

  const after = await tryReadPeople(zk);
  if (after === null) {
    return { ok: false, after: null, problem: "The changes could not be checked afterwards, so it is not known what the machine kept; this program looks again soon.", pause: false };
  }
  const check = verifyWrites(before, after, jobs);
  if (!check.ok) {
    await putBack(zk, jobs);
    const restored = await tryReadPeople(zk);
    return {
      ok: false,
      after: restored,
      problem: `The machine did not take the change the way it should (${check.problems.slice(0, 2).join(" ")}) ${
        restored ? "Everyone was put back as they were." : "It is not known which changes the machine kept."
      }`,
      pause: true,
    };
  }
  return { ok: true, after, problem: null, pause: false };
}

/**
 * Connects, looks at the machine's people again, decides again (the list from half a minute ago may be out of date),
 * writes and checks. Returns { plan, jobs, after, problem, pause }: `jobs` are the changes that were made and checked.
 */
async function changeMachine(settings, plannerInput) {
  const zk = new ZkClient({ host: settings.ip, port: settings.port, commKey: settings.commKey });
  await zk.connect();
  try {
    const { people: before } = await readPeople(zk);
    const plan = planAccess({ ...plannerInput, people: before });
    if (plan.jobs.length === 0) return { plan, jobs: [], after: before, problem: null, pause: false };
    const done = await writeAndVerify(zk, settings, before, plan.jobs);
    return { plan, jobs: done.ok ? plan.jobs : [], after: done.after, problem: done.problem, pause: done.pause };
  } finally {
    await zk.close();
  }
}

/**
 * Called after every visit of the sync loop. Does nothing to the machine unless the website's switch is ON (and the machine
 * has passed the one-person test), or people this program switched off earlier have to be switched on again. Never throws
 * for a machine problem (it is reported to the website instead); a database problem is thrown to the caller.
 * ctx = { settings, db, club }; state = the sync loop's memory (the people read at the last visit, and this step's own fields).
 */
export async function runAccessStep(ctx, state, { now = Date.now() } = {}) {
  const { settings, db, club } = ctx;
  const result = { switchedOff: 0, switchedOn: 0, problem: null };

  const report = async (problem, stoppedNow) => {
    result.problem = problem;
    const key = `${problem ?? ""}|${stoppedNow ?? ""}`;
    if (state.accessKey === key && now - (state.accessBeatAt ?? 0) < BEAT_MS) return result;
    await saveAccessStatus(db, club.id, { error: problem, stoppedNow });
    state.accessKey = key;
    state.accessBeatAt = now;
    return result;
  };
  const fail = async (problem, stoppedNow = null, { pause = false } = {}) => {
    if (pause) state.accessPausedUntil = now + PAUSE_MS;
    return report(problem, stoppedNow);
  };

  if (settings.neverChange) {
    return report("This computer is set never to change who the machine lets in (MACHINE_STOP_EXPIRED=off in its .env file).", null);
  }
  if (state.accessPausedUntil && now < state.accessPausedUntil) return result;

  const facts = await readAccessFacts(db, club.id);
  const wasOn = state.accessRules; // true / false / null (not read yet)
  state.accessRules = facts.stopExpired;
  const recordedNow = facts.recorded.size;

  const skew = Math.abs(Date.parse(`${facts.serverNow.replace(" ", "T")}Z`) - now);
  if (!(skew <= DATE_LIMIT_MS)) {
    return fail("This computer's date or time looks wrong (it is far from the database's clock), so nobody was switched on or off. Set the date, time and time zone of this computer right.", recordedNow);
  }
  const today = gymToday(club.timezone, new Date(now));

  if (state.people === null || state.people === undefined) return result; // the machine's people have not been read yet
  if (state.peopleProblem) return fail(`The machine's list of people could not be read, so nobody was switched on or off. ${state.peopleProblem}`, recordedNow);

  // The switch has just been turned ON. The list of people kept from an earlier visit can be ten minutes old (somebody may have
  // been changed at the machine's own menu, or switched on by 6-let-everyone-in.bat), so it is read again first and nothing is
  // decided from the old one. This costs one visit (half a minute), and "within a minute" stays true.
  if (facts.stopExpired && wasOn === false && now - (state.peopleAt ?? 0) > FRESH_MS) {
    state.readAt = 0;
    state.peopleAt = 0;
    return result;
  }

  // Without the one-person test nobody is switched OFF; people this program switched off earlier are still let back in.
  const tested = facts.verifiedSerial !== null && facts.verifiedSerial === state.serial;
  const enforce = facts.stopExpired && tested;
  const notice = facts.stopExpired && !tested ? NOT_TESTED_TEXT : null;
  const input = { members: facts.members, stopExpired: enforce, recorded: facts.recorded, today };

  const plan = planAccess({ ...input, people: state.people });
  if (plan.jobs.length === 0) {
    if (!sameSet(plan.stopped, facts.recorded)) await syncStoppedIds(db, club.id, facts.recorded, plan.stopped);
    return report(notice, plan.stopped.size);
  }

  // Something has to change on the machine. People about to be switched off are written down first: if this program
  // stopped half way, they would not be forgotten when the switch is turned off.
  const noted = new Set([...facts.recorded, ...plan.stopped]);
  if (noted.size !== facts.recorded.size) await syncStoppedIds(db, club.id, facts.recorded, noted);

  let change;
  try {
    change = await changeMachine(settings, input);
  } catch (err) {
    const pause = !(err instanceof MachineError) || err.kind === "no" || err.kind === "layout" || err instanceof LayoutError;
    return fail(`${sentence(err, settings)} Nobody was switched on or off this time.`, noted.size, { pause });
  }

  if (change.after === null) {
    // What the machine holds is not known now. Keep every ID noted (the list only shrinks when the machine was seen), and
    // read everything again at the next visit.
    state.readAt = 0;
    state.peopleAt = 0;
    return fail(change.problem, noted.size, { pause: change.pause });
  }

  // The machine now holds `change.after`. Whatever it shows is what the database must say.
  const actual = planAccess({ ...input, recorded: noted, people: change.after, limit: 0 }).stopped;
  await syncStoppedIds(db, club.id, noted, actual);
  state.people = change.after;
  state.peopleAt = now;
  if (change.problem) return fail(change.problem, actual.size, { pause: change.pause });

  const off = change.jobs.filter((j) => j.off);
  const on = change.jobs.filter((j) => !j.off);
  result.switchedOff = off.length;
  result.switchedOn = on.length;
  if (off.length > 0) log(`Switched OFF ${people(off.length)} on the machine (${REASON_TEXT.expired}): ${nameList(off)}.`);
  for (const reason of ["running", "allowed", "shared", "switch-off"]) {
    const group = on.filter((j) => j.reason === reason);
    if (group.length > 0) log(`Switched ON ${people(group.length)} on the machine (${REASON_TEXT[reason]}): ${nameList(group)}.`);
  }
  if (change.plan.deferred > 0) log(`${people(change.plan.deferred)} more will be changed at the next visit (at most ${MAX_WRITES_PER_VISIT} at a time).`);
  return report(notice, actual.size);
}
