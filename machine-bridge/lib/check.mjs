// "3-test": a read-only look at the machine and (if the database is set up) at how its people match your members.
// Nothing is changed on the machine, and nothing is written to the database (no tables are created either).
import { nameList, planAccess } from "./access.mjs";
import { gymToday } from "./access-run.mjs";
import { clockDifferenceSeconds, describeDifference } from "./clock.mjs";
import { countCheckins, findClub, openDatabase, readAccessFacts, readMembers } from "./db.mjs";
import { describeDatabase } from "./env.mjs";
import { explainDatabaseProblem, explainMachineProblem } from "./explain.mjs";
import { matchPeople } from "./match.mjs";
import { plural, say } from "./say.mjs";
import { ZkClient } from "./zk-client.mjs";
import { LayoutError, isCommonUser, isSwitchedOff } from "./zk-records.mjs";

const METHOD = { 0: "password", 1: "fingerprint", 2: "card", 3: "card", 15: "face" };

/** What "Stop members whose plan has expired" would do right now. Reads only. */
async function previewExpired(db, gym, people, info, settings) {
  say("");
  say("Expired members (the switch \"Stop members whose plan has expired\" in the website's Settings):");
  const facts = await readAccessFacts(db, gym.id, { lenient: true, always: true });
  if (facts.tablesMissing) {
    say("  Not set up yet: its tables are made the first time you run 4-run.bat. Nobody is switched off.");
    return;
  }
  const serial = info.serial || `${settings.ip}:${settings.port}`; // the same name 4-run.bat and the one-person test use
  const tested = facts.verifiedSerial !== null && facts.verifiedSerial === serial;
  say(`  The switch in the website is ${facts.stopExpired ? "ON" : "OFF"}.`);
  say(`  One-person test on this machine: ${tested ? "passed" : "not done yet (double-click 5-try-one-person.bat once; nobody is switched off before it has passed)"}.`);
  if (people.length === 0) return;
  const plan = planAccess({ people, members: facts.members, stopExpired: true, recorded: facts.recorded, today: gymToday(gym.timezone), limit: 1e9 });
  const off = plan.jobs.filter((j) => j.off);
  say(`  If it were switched on right now, ${plural(off.length, "person", "people")} would be switched off${off.length > 0 ? `: ${nameList(off, 5)}` : ""}.`);
  const nowOff = people.filter((p) => isCommonUser(p) && isSwitchedOff(p)).length;
  say(`  Switched off on the machine at this moment: ${nowOff.toLocaleString("en-US")} (${facts.recorded.size.toLocaleString("en-US")} of them by this program).`);
  const admins = people.filter((p) => !isCommonUser(p)).length;
  if (admins > 0) say(`  ${plural(admins, "administrator")} on the machine ${admins === 1 ? "is" : "are"} never touched.`);
}

export async function runCheck(settings) {
  say("Machine test (read only: nothing is changed on the machine or in the database)");
  say("");
  say(`Machine address: ${settings.ip}  port ${settings.port}${settings.commKey ? "  (Comm Key is set)" : ""}`);

  const zk = new ZkClient({ host: settings.ip, port: settings.port, commKey: settings.commKey });
  let info;
  let sizes;
  let people = [];
  let peopleProblem = null;
  let log = { size: 0, records: [] };
  let connected = false;
  try {
    await zk.connect();
    connected = true;
    say("  Connected: yes");
    info = await zk.info();
    sizes = await zk.sizes();
    try {
      people = await zk.users(sizes.users);
    } catch (err) {
      if (!(err instanceof LayoutError)) throw err;
      peopleProblem = err.message;
    }
    log = await zk.attendance(sizes.records, people);
  } catch (err) {
    say(connected ? "  The machine was reached, but reading from it failed." : "  Connected: no");
    say("");
    for (const line of explainMachineProblem(err, settings)) say(line);
    return 1;
  } finally {
    await zk.close();
  }

  say(`  Model: ${info.deviceName || "unknown"}${info.platform ? ` (platform ${info.platform})` : ""}`);
  say(`  Serial number: ${info.serial || "unknown"}`);
  say(`  Firmware: ${info.firmware || "unknown"}`);
  say(`  Network (MAC) address: ${info.mac || "unknown"}`);
  if (info.time) say(`  Machine clock: ${info.time.text}`);
  say(`  People saved on the machine: ${sizes.users.toLocaleString("en-US")} (room for ${sizes.usersCap.toLocaleString("en-US")})`);
  say(`  Fingerprints saved: ${sizes.fingers.toLocaleString("en-US")}   Cards: ${sizes.cards.toLocaleString("en-US")}${sizes.faces ? `   Faces: ${sizes.faces.toLocaleString("en-US")}` : ""}`);
  say(`  Check-ins kept on the machine: ${sizes.records.toLocaleString("en-US")} (room for ${sizes.recordsCap.toLocaleString("en-US")})`);
  if (peopleProblem) say(`  Note: ${peopleProblem}`);

  if (log.records.length > 0) {
    const sorted = [...log.records].sort((a, b) => (a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : 0));
    say(`  Check-ins read OK: ${log.records.length.toLocaleString("en-US")} (the machine stores each in ${log.size} bytes)`);
    say(`  Oldest: ${sorted[0].stamp}   Newest: ${sorted.at(-1).stamp}`);
    say("  The last 3 check-ins:");
    for (const r of sorted.slice(-3)) {
      say(`    ${r.stamp}   ID ${r.userId}   ${METHOD[r.verify] ?? `method ${r.verify}`}   ${r.state === 1 ? "check-out" : "check-in"}`);
    }
  } else if (sizes.records > 0) {
    say("  The machine says it holds check-ins, but none could be read. Please tell me this.");
  } else {
    say("  There are no check-ins on the machine yet. Ask someone to place a finger on it, then run this test again.");
  }

  // The database part.
  say("");
  if (!settings.databaseUrl) {
    say("Database: not set up yet (run 2-setup.bat). The part about members was skipped.");
    return 0;
  }
  say(`Database: ${describeDatabase(settings.databaseUrl)}${settings.from.DATABASE_URL ? `  (settings from ${settings.from.DATABASE_URL})` : ""}`);
  const db = openDatabase({ url: settings.databaseUrl, token: settings.databaseToken });
  try {
    const gym = await findClub(db, settings.clubId);
    const members = await readMembers(db, gym.id);
    const saved = await countCheckins(db, gym.id);
    say(`  Gym: ${gym.name}   Members in the app: ${members.length.toLocaleString("en-US")}`);
    say(`  Check-ins already saved in the app: ${saved === null ? "none yet (the table is made the first time you run 4-run.bat)" : saved.toLocaleString("en-US")}`);
    if (info.time) {
      const diff = clockDifferenceSeconds(info.time, gym.timezone);
      say(`  The machine's clock is ${describeDifference(diff)} compared with this computer (gym time zone ${gym.timezone}).`);
      if (Math.abs(diff) > 300) say("  Please set the machine's date and time right (menu: Date/Time), or check-ins will get the wrong time.");
    }
    if (people.length > 0 && members.length > 0) {
      const m = matchPeople(people, members);
      say("");
      say("Who is who (the machine's ID is compared with the number at the end of the member number, so AE-0007 is ID 7):");
      say(`  ${plural(m.sameId.length, "person", "people")} on the machine ${m.sameId.length === 1 ? "has" : "have"} an ID that matches a member number.`);
      if (m.sharedId.length) say(`  ${plural(m.sharedId.length, "ID")} on the machine fit more than one member (two members share the same number).`);
      if (m.nameOnly.length) {
        say(`  ${plural(m.nameOnly.length, "person", "people")} ${m.nameOnly.length === 1 ? "has" : "have"} no matching ID but the same name as a member. Examples:`);
        for (const x of m.nameOnly.slice(0, 5)) say(`    machine ID ${x.person.userId} "${x.person.name}"  looks like  ${x.member.memberNo} ${x.member.name}`);
      }
      if (m.none.length) {
        say(`  ${plural(m.none.length, "person", "people")} on the machine ${m.none.length === 1 ? "matches" : "match"} no member. Examples:`);
        for (const x of m.none.slice(0, 5)) say(`    machine ID ${x.person.userId} "${x.person.name}"`);
      }
      const total = people.length;
      say("");
      if (m.sameId.length >= total * 0.8) say("Good: nearly everyone matches, so the Check-ins page will show names.");
      else say("Many people on the machine do not match a member number yet. Check-ins will still be saved, and the Check-ins page lists them as \"not on your member list\".");
    }
    await previewExpired(db, gym, people, info, settings);
  } catch (err) {
    for (const line of explainDatabaseProblem(err)) say(line);
    return 1;
  }
  say("");
  say("Everything above is read only. Next: run 4-run.bat to start copying check-ins into the app.");
  return 0;
}
