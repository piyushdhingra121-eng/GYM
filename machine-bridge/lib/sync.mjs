// The long-running job: every so often visit the machine, read its check-ins and save the new ones in the database.
// The machine keeps every check-in itself, so nothing is lost while this program, this computer or the internet is
// off: whatever was missed is picked up at the next visit. Saving the same check-in twice is harmless.
// After each visit it also looks at the website's "stop members whose plan has expired" switch (access-run.mjs): only
// when that switch is ON (or was ON and people have to be let back in) does it change anything on the machine.
import { runAccessStep } from "./access-run.mjs";
import { clockDifferenceSeconds, describeDifference, shiftStamp, stampOf, wallClockNow } from "./clock.mjs";
import { ensureTables, findClub, newestStamp, openDatabase, saveCheckins, saveMachine, saveMachineError } from "./db.mjs";
import { explainDatabaseProblem, explainMachineProblem } from "./explain.mjs";
import { log, plural, say } from "./say.mjs";
import { ZkClient } from "./zk-client.mjs";
import { LayoutError } from "./zk-records.mjs";

const MIN_STAMP = "2015-01-01 00:00:00"; // anything older is a machine whose clock lost its battery
const REFRESH_MS = 10 * 60 * 1000; // read everything again at least this often, even if the count did not change
const BEAT_MS = 2 * 60 * 1000; // "the machine is alive" is written to the database at most this often
const QUIET_REPORT_MS = 30 * 60 * 1000;
const OVERLAP_SECONDS = 2 * 86400; // check-ins this close to the newest saved one are offered again (already saved ones are skipped)

/** The problem is the database, not the machine. */
export class DatabaseFailure extends Error {
  constructor(cause) {
    super(cause && cause.message ? cause.message : String(cause));
    this.name = "DatabaseFailure";
    this.cause = cause;
  }
}

async function guarded(work) {
  try {
    return await work();
  } catch (err) {
    throw new DatabaseFailure(err);
  }
}

/** One visit to the machine. Everything is read first and the connection closed before the database is written to. */
async function visitMachine(settings, state) {
  const zk = new ZkClient({ host: settings.ip, port: settings.port, commKey: settings.commKey });
  await zk.connect();
  try {
    const sizes = await zk.sizes();
    const time = await zk.time();
    if (!state.info) state.info = await zk.info();
    const due =
      state.records === null ||
      sizes.records !== state.records ||
      sizes.users !== state.usersSeen ||
      Date.now() - state.readAt >= REFRESH_MS ||
      (sizes.recordsCap > 0 && sizes.records >= sizes.recordsCap); // a full machine overwrites its oldest: the count stops telling
    if (!due) return { sizes, time, read: null };

    let people = state.people;
    let peopleProblem = state.peopleProblem;
    if (people === null || sizes.users !== state.usersSeen || Date.now() - state.peopleAt >= REFRESH_MS) {
      try {
        people = await zk.users(sizes.users);
        peopleProblem = null;
      } catch (err) {
        if (!(err instanceof LayoutError)) throw err;
        people = [];
        peopleProblem = err.message;
      }
    }
    const { records, size } = await zk.attendance(sizes.records, people);
    return { sizes, time, read: { people, peopleProblem, records, recordSize: size } };
  } finally {
    await zk.close();
  }
}

/** Saves what a visit found. Returns { added, tooOld, tooNew }. */
async function saveVisit(ctx, state, read) {
  const { db, club } = ctx;
  const latestAllowed = shiftStamp(stampOf(wallClockNow(club.timezone)), 86400);
  const cutoff = state.newest ? shiftStamp(state.newest, -OVERLAP_SECONDS) : MIN_STAMP;
  const names = new Map(read.people.map((p) => [p.userId, p.name]));
  let tooOld = 0;
  let tooNew = 0;
  let newest = state.newest;
  const wanted = [];
  for (const r of read.records) {
    if (r.stamp < MIN_STAMP) tooOld++;
    else if (r.stamp > latestAllowed) tooNew++;
    else {
      if (!newest || r.stamp > newest) newest = r.stamp;
      if (r.stamp >= cutoff) wanted.push({ ...r, name: names.get(r.userId) });
    }
  }
  const first = state.newest === null && wanted.length > 500;
  if (first) log(`Saving the ${plural(wanted.length, "check-in")} the machine already holds (first time only, please wait)...`);
  let lastShown = 0;
  const added = await guarded(() =>
    saveCheckins(db, club.id, wanted, {
      onProgress: first
        ? (done, total) => {
            if (done - lastShown >= 2000 || done === total) {
              lastShown = done;
              log(`  saved ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`);
            }
          }
        : undefined,
    }),
  );
  state.newest = newest;
  return { added, tooOld, tooNew };
}

async function cycle(ctx, state) {
  const { settings, db, club } = ctx;
  const data = await visitMachine(settings, state);
  const serial = state.info.serial || `${settings.ip}:${settings.port}`;
  state.serial = serial;

  let outcome = { added: 0, tooOld: 0, tooNew: 0 };
  if (data.read) outcome = await saveVisit(ctx, state, data.read);

  const now = Date.now();
  if (data.read || state.beatAt === 0 || now - state.beatAt >= BEAT_MS || state.hadProblem) {
    await guarded(() =>
      saveMachine(db, club.id, {
        serial,
        name: state.info.deviceName || state.info.platform || null,
        firmware: state.info.firmware,
        synced: Boolean(data.read),
        punches: data.sizes.records,
        users: data.sizes.users,
        clockDiffSeconds: data.time ? clockDifferenceSeconds(data.time, club.timezone) : null,
      }),
    );
    state.beatAt = now;
  }
  // Only now is it certain that everything of this visit is saved.
  state.records = data.sizes.records;
  state.usersSeen = data.sizes.users;
  if (data.read) {
    state.people = data.read.people;
    state.peopleProblem = data.read.peopleProblem;
    state.peopleAt = now;
    state.readAt = now;
  }
  state.clockDiff = data.time ? clockDifferenceSeconds(data.time, club.timezone) : null;
  state.sizes = data.sizes;

  // Who the machine accepts. A problem here must never stop the copying of check-ins above, so it is caught and reported.
  let access = { switchedOff: 0, switchedOn: 0, problem: null };
  try {
    access = await runAccessStep(ctx, state);
  } catch (err) {
    access = { switchedOff: 0, switchedOn: 0, problem: explainDatabaseProblem(err)[0] };
  }
  return { ...outcome, read: Boolean(data.read), recordSize: data.read?.recordSize, access };
}

/**
 * Runs until stopped (Ctrl+C), or does a single visit with once = true.
 * Returns the exit code: 0 = fine, 1 = a problem.
 */
export async function runSync(settings, { once = false, openDb = openDatabase } = {}) {
  const db = openDb({ url: settings.databaseUrl, token: settings.databaseToken });
  let club;
  try {
    await ensureTables(db);
    club = await findClub(db, settings.clubId);
  } catch (err) {
    for (const line of explainDatabaseProblem(err)) say(line);
    return 1;
  }
  const ctx = { settings, db, club };
  const state = {
    info: null,
    serial: null,
    records: null,
    usersSeen: null,
    people: null,
    peopleProblem: null,
    peopleAt: 0,
    readAt: 0,
    beatAt: 0,
    newest: null,
    hadProblem: false,
    clockDiff: null,
    sizes: null,
    accessRules: null, // the website's switch as last read (true / false / null = not read yet)
    accessSaid: "",
    accessLogged: "",
    accessKey: "",
    accessBeatAt: 0,
    accessPausedUntil: 0,
  };
  try {
    state.newest = await guarded(() => newestStamp(db, club.id));
  } catch (err) {
    for (const line of explainDatabaseProblem(err.cause ?? err)) say(line);
    return 1;
  }

  let stop = false;
  let wake = null;
  const onStop = () => {
    if (stop) process.exit(1);
    stop = true;
    say("\nStopping...");
    if (wake) wake();
  };
  process.on("SIGINT", onStop);
  process.on("SIGTERM", onStop);
  const sleep = (ms) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  let problemKey = "";
  let problemAt = 0;
  let quietAt = Date.now();
  let clockWarnedAt = 0;
  let announced = false;
  let exitCode = 0;

  while (!stop) {
    try {
      const result = await cycle(ctx, state);
      exitCode = 0;
      if (problemKey) {
        log("Working again.");
        problemKey = "";
        state.hadProblem = false;
      }
      if (!announced) {
        announced = true;
        const i = state.info;
        say("");
        log(`Connected to the machine: ${i.deviceName || i.platform || "fingerprint machine"} (serial ${i.serial || "unknown"}), firmware ${i.firmware || "unknown"}.`);
        log(`It holds ${plural(state.sizes.users, "person", "people")} and ${plural(state.sizes.records, "check-in")}.`);
        log(`Gym: ${club.name}. Copying new check-ins every ${settings.everySeconds} seconds. Leave this window open. Press Ctrl+C to stop.`);
        say("");
      }
      if (result.added > 0) {
        log(`${plural(result.added, "new check-in")} saved.`);
        quietAt = Date.now();
      }
      // What this program is doing about expired members, said when it first becomes known and whenever it changes.
      const accessNow = settings.neverChange ? "never" : state.accessRules === true ? "on" : state.accessRules === false ? "off" : null;
      if (accessNow !== null && accessNow !== state.accessSaid) {
        state.accessSaid = accessNow;
        log(
          accessNow === "never"
            ? "This computer is set never to change who the machine lets in (MACHINE_STOP_EXPIRED=off in the .env file)."
            : accessNow === "on"
              ? "Expired members: switched OFF on the machine while their plan is expired (the switch is on in the website's Settings)."
              : "Expired members: not switched off (the switch in the website's Settings is off).",
        );
      }
      if (result.access.problem && result.access.problem !== state.accessLogged) {
        state.accessLogged = result.access.problem;
        log(`Expired members: ${result.access.problem}`);
      } else if (!result.access.problem && state.accessLogged) {
        state.accessLogged = "";
        log("Expired members: working again.");
      }
      if (result.tooNew > 0 || result.tooOld > 0) {
        log(
          `${plural(result.tooNew + result.tooOld, "check-in")} on the machine have a date that cannot be right and were left out. The machine's clock may be wrong.`,
        );
      }
      if (state.clockDiff !== null && Math.abs(state.clockDiff) > 300 && Date.now() - clockWarnedAt > QUIET_REPORT_MS) {
        clockWarnedAt = Date.now();
        log(`The machine's clock is ${describeDifference(state.clockDiff)} compared with this computer. Set it right on the machine (menu: Date/Time), or check-ins get the wrong time.`);
      }
      if (Date.now() - quietAt >= QUIET_REPORT_MS) {
        quietAt = Date.now();
        log(`Still running. The machine holds ${plural(state.sizes.records, "check-in")}.`);
      }
    } catch (err) {
      exitCode = 1;
      const lines = err instanceof DatabaseFailure ? explainDatabaseProblem(err.cause ?? err) : explainMachineProblem(err, settings);
      const key = lines[0];
      state.hadProblem = true;
      if (key !== problemKey || Date.now() - problemAt > 10 * 60 * 1000) {
        problemKey = key;
        problemAt = Date.now();
        for (const line of lines) log(line);
        if (!once) log("Trying again in a moment.");
      }
      if (state.serial && !(err instanceof DatabaseFailure)) {
        try {
          await saveMachineError(db, club.id, state.serial, lines[0]);
        } catch {
          // the database may be the very problem; nothing more to do
        }
      }
    }
    if (once) break;
    if (!stop) await sleep(settings.everySeconds * 1000);
  }
  process.off("SIGINT", onStop);
  process.off("SIGTERM", onStop);
  return exitCode;
}
