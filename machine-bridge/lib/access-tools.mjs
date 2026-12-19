// Two tools the owner runs by hand (not part of the always-running program):
//   5-try-one-person.bat  "try-one": proves, with ONE person at the machine, that the machine really refuses a person who is
//                         switched off. Nobody is switched off by the program before this test has passed.
//   6-let-everyone-in.bat "release": the panic button. Switches everybody on again at the machine and turns the website's
//                         switch off, so nobody is switched off again.
// Both work only on common users (never an admin or an enroller), one record at a time, and read the machine again to check.
import { readPeople, writeAndVerify } from "./access-run.mjs";
import {
  ensureTables,
  findClub,
  openDatabase,
  readAccessFacts,
  setStopExpired,
  setVerified,
  syncStoppedIds,
} from "./db.mjs";
import { saveSettings as realSaveSettings } from "./env.mjs";
import { explainDatabaseProblem, explainMachineProblem } from "./explain.mjs";
import { ask as realAsk, askYesNo as realAskYesNo, plural, say as realSay } from "./say.mjs";
import { MachineError, ZkClient } from "./zk-client.mjs";
import { LayoutError, isCommonUser, isSwitchedOff, normalizeId, recordWithSwitch } from "./zk-records.mjs";

const who = (p) => `ID ${p.userId}${p.name ? ` "${p.name}"` : ""}`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What the tools talk and listen with. The tests replace these; the real program uses the screen and the keyboard. */
function io(given = {}) {
  return {
    say: given.say ?? realSay,
    ask: given.ask ?? realAsk,
    askYesNo: given.askYesNo ?? realAskYesNo,
    sleep: given.sleep ?? wait,
    saveSettings: given.saveSettings ?? realSaveSettings,
  };
}

async function connected(settings) {
  const zk = new ZkClient({ host: settings.ip, port: settings.port, commKey: settings.commKey });
  await zk.connect();
  return zk;
}

/** Switches one person on or off on a fresh connection and checks it by reading again. Returns { ok, problem }. */
async function setOne(settings, uid, off) {
  const zk = await connected(settings);
  try {
    const { people: before } = await readPeople(zk);
    const person = before.find((p) => p.uid === uid);
    if (!person) return { ok: false, problem: "The person is not on the machine any more." };
    if (!isCommonUser(person)) return { ok: false, problem: "That person is an administrator on the machine, so this program does not touch them." };
    if (isSwitchedOff(person) === off) return { ok: true, problem: null, person };
    const job = { person, member: null, off, reason: "", rec: recordWithSwitch(person.rec, off) };
    const done = await writeAndVerify(zk, settings, before, [job]);
    return { ok: done.ok, problem: done.problem, person };
  } finally {
    await zk.close();
  }
}

/** Puts one person back ON, trying a few times (the connection may be busy). */
async function switchBackOn(settings, uid, sleep) {
  let last = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await sleep(2000);
    try {
      const r = await setOne(settings, uid, false);
      if (r.ok) return { ok: true, problem: null };
      last = r.problem;
    } catch (err) {
      last = explainMachineProblem(err, settings)[0];
    }
  }
  return { ok: false, problem: last };
}

/**
 * The one-person test. Returns 0 when the machine refused the person who was switched off (and accepted them again after).
 * `given` can replace say / ask / askYesNo (the tests do), and bring an open database (db, club).
 */
export async function runTryOne(settings, given = {}) {
  const { say, ask, askYesNo, sleep } = io(given);
  say("One-person test");
  say("===============");
  say("This checks, with ONE person you choose, that your machine really refuses a person who is switched off.");
  say("  1. You pick someone who is at the machine with you (a member, not an administrator). Your own ID is fine.");
  say("  2. The program switches that person OFF on the machine. Nobody else is touched, and nothing is deleted.");
  say("  3. They put their finger on the machine. It should refuse them.");
  say("  4. The program switches them ON again, and they try once more. It should accept them.");
  say("Only if both work will the website's \"Stop members whose plan has expired\" be allowed to switch anybody off.");
  say("");

  let db = given.db;
  let club = given.club;
  try {
    if (!db) db = openDatabase({ url: settings.databaseUrl, token: settings.databaseToken });
    await ensureTables(db);
    if (!club) club = await findClub(db, settings.clubId);
  } catch (err) {
    for (const line of explainDatabaseProblem(err)) say(line);
    return 1;
  }

  // Look at the machine.
  let serial;
  let people;
  try {
    const zk = await connected(settings);
    try {
      serial = (await zk.option("~SerialNumber")) || `${settings.ip}:${settings.port}`;
      people = (await readPeople(zk)).people;
    } finally {
      await zk.close();
    }
  } catch (err) {
    for (const line of explainMachineProblem(err, settings)) say(line);
    return 1;
  }
  const usable = people.filter((p) => isCommonUser(p) && !isSwitchedOff(p));
  say(`The machine holds ${plural(people.length, "person", "people")}; ${plural(usable.length, "person", "people")} can be used for the test.`);
  if (usable.length === 0) {
    say("Nobody on the machine can be used (administrators are never touched, and people who are already switched off are skipped).");
    return 1;
  }

  // Choose the person.
  let person = null;
  for (let tries = 0; tries < 3 && !person; tries++) {
    const typed = normalizeId(await ask("Type the machine ID of the person who is with you at the machine (for example 7): "));
    if (typed === "") continue;
    const found = people.filter((p) => p.userId === typed);
    if (found.length === 0) say(`There is nobody with ID ${typed} on the machine.`);
    else if (found.length > 1) say(`${found.length} people on the machine have ID ${typed}, so it is not clear who is meant. Choose another person.`);
    else if (!isCommonUser(found[0])) say(`ID ${typed} is an administrator on the machine. This program never touches administrators: choose a normal member.`);
    else if (isSwitchedOff(found[0])) say(`${who(found[0])} is already switched off. Choose another person.`);
    else person = found[0];
  }
  if (!person) {
    say("No person was chosen, so nothing was changed.");
    return 1;
  }
  if (!(await askYesNo(`Switch ${who(person)} OFF on the machine for this test?`, false))) {
    say("Nothing was changed.");
    return 1;
  }

  // Switch them off, ask, and ALWAYS switch them on again.
  let interrupted = false;
  const onInterrupt = () => {
    interrupted = true;
    say("Please wait: putting the person back on the machine first...");
  };
  process.on("SIGINT", onInterrupt);
  let refused = null; // true = refused, false = accepted anyway, null = not sure
  let off = false;
  let failure = null;
  try {
    try {
      const r = await setOne(settings, person.uid, true);
      if (!r.ok) {
        failure = r.problem;
      } else {
        off = true;
        say("");
        say(`${who(person)} is switched OFF now.`);
        say("Ask them to put their finger on the machine now. The machine should REFUSE them.");
        say("(It usually shows a message such as \"Not registered\" or \"No permission\", or just does not open the door.)");
        const answer = (await ask("What happened?  1 = it refused them   2 = it accepted them as usual   3 = I am not sure : ")).trim();
        refused = answer === "1" ? true : answer === "2" ? false : null;
      }
    } catch (err) {
      // Only trouble with the machine is reported as "could not be done"; anything else (the owner pressing Ctrl+C at a
      // question, a mistake in the program) goes on up after the person has been switched on again (the finally below).
      if (!(err instanceof MachineError) && !(err instanceof LayoutError)) throw err;
      failure = explainMachineProblem(err, settings)[0];
    }
  } finally {
    process.off("SIGINT", onInterrupt);
    // Whatever happened above, the person is switched on again. (A switch that was never changed is "on" already.)
    const back = await switchBackOn(settings, person.uid, sleep);
    if (!back.ok) {
      say("");
      say(`WARNING: ${who(person)} could not be switched on again (${back.problem}).`);
      say("Run 6-let-everyone-in.bat now: it switches everybody on again.");
    } else if (off) {
      say(`${who(person)} is switched ON again.`);
    }
    if (interrupted) say("The test was stopped.");
  }
  if (failure) {
    say("");
    say(`The test could not be done: ${failure}`);
    say("Nothing was left changed on the machine.");
    return 1;
  }

  say("");
  if (refused === false) {
    await setVerified(db, club.id, null);
    say("RESULT: your machine accepted a person who was switched off, so it does not obey this switch.");
    say("Leave \"Stop members whose plan has expired\" OFF in the website's Settings. Nobody will be switched off.");
    say("Please tell the person who set up your website the model shown by 3-test.bat, so another way can be found.");
    return 1;
  }
  if (refused !== true) {
    say("RESULT: not sure, so nothing was decided. Run this test again when you can watch the machine.");
    return 1;
  }
  say("Now ask them to try their finger once more. The machine should accept them as it did before.");
  const again = await askYesNo("Did the machine accept them again?", true);
  if (!again) {
    say("");
    say("RESULT: the machine still refuses them. Run 6-let-everyone-in.bat now, or open the machine's menu (User Mgmt) and check the person.");
    return 1;
  }
  await setVerified(db, club.id, serial);
  say("");
  say("RESULT: passed. Your machine refuses a switched-off person and accepts them again when they are switched on.");
  say("Next: open the website, Settings, Fingerprint machine, tick \"Stop members whose plan has expired\" and Save.");
  say("Keep 4-run.bat running: it does the switching. If anything goes wrong, 6-let-everyone-in.bat lets everybody in again.");
  return 0;
}

/** The panic button. Returns 0 when everybody who was switched off is on again. */
export async function runRelease(settings, given = {}) {
  const { say, askYesNo, saveSettings } = io(given);
  say("Let everybody in");
  say("================");
  say("This switches ON everybody who is switched off on the machine (administrators are never touched),");
  say("turns off \"Stop members whose plan has expired\" in the website, and clears the program's list of stopped people.");
  say("");

  // The database (optional: when it cannot be reached, this computer is set to leave the machine alone instead).
  let db = given.db ?? null;
  let club = given.club ?? null;
  let dbProblem = null;
  if (!db && settings.databaseUrl) {
    try {
      db = openDatabase({ url: settings.databaseUrl, token: settings.databaseToken });
    } catch (err) {
      dbProblem = explainDatabaseProblem(err)[0];
    }
  }
  let recorded = new Set();
  if (db) {
    try {
      await ensureTables(db);
      if (!club) club = await findClub(db, settings.clubId);
      recorded = (await readAccessFacts(db, club.id)).recorded;
    } catch (err) {
      dbProblem = explainDatabaseProblem(err)[0];
      db = null;
    }
  } else if (!dbProblem) {
    dbProblem = "No database address is set on this computer.";
  }

  // The machine.
  let people;
  let zk;
  try {
    zk = await connected(settings);
    people = (await readPeople(zk)).people;
  } catch (err) {
    if (zk) await zk.close();
    for (const line of explainMachineProblem(err, settings)) say(line);
    say("Nothing was changed.");
    return 1;
  }
  try {
    const offPeople = people.filter((p) => isCommonUser(p) && isSwitchedOff(p));
    const ours = offPeople.filter((p) => recorded.has(p.userId)).length;
    say(`${plural(offPeople.length, "person", "people")} ${offPeople.length === 1 ? "is" : "are"} switched off on the machine${db ? ` (${ours} of them by this program)` : ""}.`);
    for (const p of offPeople.slice(0, 15)) say(`  ${who(p)}`);
    if (offPeople.length > 15) say(`  ... and ${offPeople.length - 15} more`);
    if (dbProblem) say(`Database: ${dbProblem}`);

    if (offPeople.length === 0 && recorded.size === 0 && !db) {
      say("Nobody is switched off. Nothing to do.");
      return 0;
    }
    if (!(await askYesNo(offPeople.length > 0 ? `Switch these ${plural(offPeople.length, "person", "people")} ON and turn the website's switch off?` : "Turn the website's switch off?", true))) {
      say("Nothing was changed.");
      return 1;
    }

    // First make sure nothing switches people off again, then let them in.
    if (db) {
      try {
        await setStopExpired(db, club.id, false);
        say("The website's switch \"Stop members whose plan has expired\" is OFF now.");
      } catch (err) {
        dbProblem = explainDatabaseProblem(err)[0];
        db = null;
      }
    }
    if (!db) {
      try {
        saveSettings({ MACHINE_STOP_EXPIRED: "off" });
        say("The database could not be reached, so this computer was set never to switch people off (MACHINE_STOP_EXPIRED=off in its .env file).");
        say("Close the 4-run window now: a program that is already running only notices this when it is started again.");
        say("Later, to let the website decide again, delete that line from the .env file. Also turn the switch off in the website's Settings.");
      } catch (err) {
        say(`WARNING: the program could not be told to leave the machine alone (${err && err.message ? err.message : err}). Close the 4-run window now.`);
      }
    }

    let allOk = true;
    if (offPeople.length > 0) {
      const jobs = offPeople.map((person) => ({ person, member: null, off: false, reason: "switch-off", rec: recordWithSwitch(person.rec, false) }));
      const done = await writeAndVerify(zk, settings, people, jobs);
      if (!done.ok) {
        allOk = false;
        say(`Not everybody could be switched on: ${done.problem}`);
      } else {
        say(`${plural(jobs.length, "person", "people")} switched ON.`);
      }
      if (db) {
        // Keep the ones that are still off in the list, so the program can still let them in later.
        const stillOff = new Set((done.after ?? people).filter((p) => isCommonUser(p) && isSwitchedOff(p) && recorded.has(p.userId)).map((p) => p.userId));
        try {
          await syncStoppedIds(db, club.id, recorded, done.ok ? new Set() : stillOff);
        } catch (err) {
          say(`The list of stopped people in the database could not be cleaned up: ${explainDatabaseProblem(err)[0]}`);
        }
      }
    } else if (db) {
      try {
        await syncStoppedIds(db, club.id, recorded, new Set());
      } catch (err) {
        say(`The list of stopped people in the database could not be cleaned up: ${explainDatabaseProblem(err)[0]}`);
      }
    }
    say("");
    say(allOk ? "Done. Everybody is let in." : "Some people are still switched off. Run this again, or switch them on in the machine's menu (User Mgmt).");
    return allOk ? 0 : 1;
  } finally {
    await zk.close();
  }
}
