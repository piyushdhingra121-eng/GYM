// Checks "stop members whose plan has expired at the fingerprint machine" (both halves of it) WITHOUT a real machine and
// WITHOUT the real database:
//   - the pretend machine in backend/scripts/fake-zk-machine.mjs (it speaks the machine's network language and can misbehave),
//   - a throwaway database file in a temporary folder (DATABASE_URL is replaced below; the real Turso database is never touched).
// Made-up people only. Run it from the main folder:  npx tsx backend/scripts/test-machine-access.mjs
// (TEST_SCRATCH=<folder> chooses where the temporary folder is made; the default is the system's temporary folder.)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const scratch = fs.mkdtempSync(path.join(process.env.TEST_SCRATCH || os.tmpdir(), "alpha-access-"));
process.env.DATABASE_URL = `file:${path.join(scratch, "test.db").replace(/\\/g, "/")}`;
delete process.env.DATABASE_AUTH_TOKEN;
process.env.AUTO_SEED = "false";
assert.ok(process.env.DATABASE_URL.startsWith("file:"), "the tests must only ever use a throwaway database file");

const { getDb } = await import("../src/db.ts");
const { SCHEMA } = await import("../src/schema.ts");
const { deriveState, loadMembers } = await import("../src/queries.ts");
const { addDaysStr } = await import("../src/time.ts");
const site = await import("../src/machine-access.ts");
const { machineNumberOf: siteNumberOf, machineNumberSql } = await import("../src/checkins.ts");
const { deleteMember } = await import("../src/membership-ops.ts");
const access = await import("../../machine-bridge/lib/access.mjs");
const run = await import("../../machine-bridge/lib/access-run.mjs");
const bdb = await import("../../machine-bridge/lib/db.mjs");
const rec = await import("../../machine-bridge/lib/zk-records.mjs");
const { machineNumberOf: bridgeNumberOf } = await import("../../machine-bridge/lib/match.mjs");
const tools = await import("../../machine-bridge/lib/access-tools.mjs");
const { ZkClient } = await import("../../machine-bridge/lib/zk-client.mjs");
const { FakeMachine, userRecord } = await import("./fake-zk-machine.mjs");

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("PASS  " + name);
  } catch (e) {
    failures.push(name);
    console.log("FAIL  " + name + "\n      " + String(e && e.stack ? e.stack : e).split("\n").slice(0, 9).join("\n      "));
  }
}

/** Runs fn with the program's screen output captured (returns { value, lines }). */
async function captured(fn) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    return { value: await fn(), lines };
  } finally {
    console.log = original;
  }
}

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
};

// ---- Made-up people ------------------------------------------------------------------------------------------------------
const T = "2026-12-19"; // a fixed "today" for the calculation tests
const P = (id, name = `Person ${id}`, privilege = 0) => ({ uid: Number(id), userId: String(id), name, privilege, password: `pw${id}`, card: 7000 + Number(id) });
const M = (memberNo, name, status, endDate, allowUntil = null) => ({ memberNo, name, status, endDate, allowUntil });
const peopleFrom = (list, size = 72) => {
  const body = Buffer.concat(list.map((p) => userRecord(p, size)));
  return rec.parseUsers(Buffer.concat([u32(body.length), body]), list.length);
};
const plan = (o) => access.planAccess({ today: T, stopExpired: true, ...o });
const jobIds = (p) => p.jobs.map((j) => `${j.off ? "off" : "on"}:${j.person.userId}`).sort();

// ==== 1. The calculation: who must be switched off or on ==================================================================

await test("recordWithSwitch changes the switch and nothing else (both record layouts)", () => {
  for (const size of [72, 28]) {
    for (const privilege of [0, 2, 6, 14]) {
      const on = userRecord({ ...P(5, "Asha Khan", privilege), password: "4321" }, size);
      const off = rec.recordWithSwitch(on, true);
      assert.equal(off[2], privilege | 1);
      assert.ok(on.every((b, i) => i === 2 || off[i] === b), `only byte 2 may differ (size ${size}, privilege ${privilege})`);
      assert.ok(rec.recordWithSwitch(off, false).equals(on), "switching back on gives the original record");
      assert.ok(rec.recordWithSwitch(on, false).equals(on), "switching on a person who is on changes nothing");
      assert.notEqual(rec.recordWithSwitch(on, false), on, "a copy, never the original buffer");
    }
  }
});

await test("parseUsers keeps every byte of a record (rec) and reads both layouts", () => {
  for (const size of [72, 28]) {
    const list = [P(7, "Rahul", 0), P(8, "Meena", 1)];
    const people = peopleFrom(list, size);
    assert.equal(people.length, 2);
    assert.deepEqual(people.map((p) => [p.userId, p.name, p.privilege, p.card]), [["7", "Rahul", 0, 7007], ["8", "Meena", 1, 7008]]);
    assert.ok(people[0].rec.equals(userRecord(list[0], size)));
    assert.equal(people[0].rec.length, size);
  }
});

await test("who counts as a common user, and who is switched off", () => {
  const table = [
    [0, true, false],
    [1, true, true],
    [2, false, false],
    [3, false, true],
    [6, false, false],
    [7, false, true],
    [14, false, false],
    [15, false, true],
  ];
  for (const [privilege, common, off] of table) {
    const p = { privilege };
    assert.equal(rec.isCommonUser(p), common, `privilege ${privilege} common`);
    assert.equal(rec.isSwitchedOff(p), off, `privilege ${privilege} off`);
  }
});

await test("expired member is switched off; running, ending soon, frozen, no plan, unknown and admins are not", () => {
  const people = peopleFrom([P(1), P(2), P(3), P(4), P(5), P(6), P(7), P(8, "Hari", 6), P(9, "Eli", 2), P(10, "Sam", 14)]);
  const members = [
    M("AE-0001", "Asha", "active", "2026-12-10"),
    M("AE-0002", "Bala", "active", "2027-02-01"),
    M("AE-0003", "Chitra", "active", "2026-12-22"),
    M("AE-0004", "Dev", "paused", "2026-11-01"),
    M("AE-0005", "Esha", null, null),
    M("AE-0007", "Gita", "active", "2026-12-18"), // ended yesterday
    M("AE-0008", "Hari Admin", "active", "2026-01-01"),
    M("AE-0009", "Eli Enroller", "active", "2026-01-01"),
    M("AE-0010", "Super Sam", "active", "2026-01-01"),
  ];
  const p = plan({ people, members });
  assert.deepEqual(jobIds(p), ["off:1", "off:7"]);
  assert.deepEqual([...p.stopped].sort(), ["1", "7"]);
  assert.equal(p.deferred, 0);
  assert.equal(p.offByOthers.length, 0);
  for (const j of p.jobs) {
    assert.equal(j.reason, "expired");
    assert.ok(j.rec[2] & 1);
    assert.ok(j.person.rec.every((b, i) => i === 2 || j.rec[i] === b));
  }
});

await test("a plan that ends today is still running; one that ended yesterday is expired", () => {
  const people = peopleFrom([P(1), P(2)]);
  const p = plan({ people, members: [M("AE-0001", "A", "active", T), M("AE-0002", "B", "active", "2026-12-18")] });
  assert.deepEqual(jobIds(p), ["off:2"]);
});

await test("let in anyway: counts through the last day given, then the member is switched off again", () => {
  const off = (id) => ({ ...P(id), privilege: 1 });
  const people = peopleFrom([off(1), off(2), P(3), P(4)]);
  const recorded = new Set(["1", "2"]);
  const members = [
    M("AE-0001", "A", "active", "2026-12-01", T), // allowed until today
    M("AE-0002", "B", "active", "2026-12-01", "2026-12-18"), // allowance ended yesterday
    M("AE-0003", "C", "active", "2026-12-01", "9999-12-31"), // until they renew (on already)
    M("AE-0004", "D", "active", "2026-12-01", "2026-12-18"), // on, allowance over: must go off
  ];
  const p = plan({ people, members, recorded });
  assert.deepEqual(jobIds(p), ["off:4", "on:1"]);
  assert.equal(p.jobs.find((j) => j.person.userId === "1").reason, "allowed");
  assert.deepEqual([...p.stopped].sort(), ["2", "4"], "2 stays stopped, 4 is stopped now, 1 is let in, 3 was never stopped");
});

await test("a member who renewed is switched on again, but only if this program had switched them off", () => {
  const off = (id) => ({ ...P(id), privilege: 1 });
  const people = peopleFrom([off(1), off(2)]);
  const members = [M("AE-0001", "A", "active", "2027-01-30"), M("AE-0002", "B", "active", "2027-01-30")];
  const p = plan({ people, members, recorded: new Set(["1"]) });
  assert.deepEqual(jobIds(p), ["on:1"]);
  assert.equal(p.jobs[0].reason, "running");
  assert.equal(p.jobs[0].wasMine, true);
  assert.deepEqual([...p.stopped], []);
  assert.deepEqual(p.offByOthers.map((x) => x.userId), ["2"], "2 was switched off by somebody else and stays that way");
});

await test("somebody switched off by hand is never switched on and never claimed, even when expired", () => {
  const people = peopleFrom([{ ...P(1), privilege: 1 }]);
  const p = plan({ people, members: [M("AE-0001", "A", "active", "2026-01-01")] });
  assert.equal(p.jobs.length, 0);
  assert.equal(p.stopped.size, 0, "not claimed");
  assert.equal(p.offByOthers.length, 1);
});

await test("frozen, no plan and unknown people this program switched off earlier stay switched off", () => {
  const off = (id) => ({ ...P(id), privilege: 1 });
  const people = peopleFrom([off(1), off(2), off(3)]);
  const members = [M("AE-0001", "A", "paused", "2026-05-01"), M("AE-0002", "B", null, null)];
  const p = plan({ people, members, recorded: new Set(["1", "2", "3"]) });
  assert.equal(p.jobs.length, 0);
  assert.deepEqual([...p.stopped].sort(), ["1", "2", "3"]);
});

await test("two members with one machine ID: nobody is stopped for it; one stopped earlier is let back in", () => {
  const members = [M("AE-0010", "A", "active", "2026-01-01"), M("GYM-10", "B", "active", "2026-01-01")];
  const p1 = plan({ people: peopleFrom([P(10)]), members });
  assert.equal(p1.jobs.length, 0);
  const p2 = plan({ people: peopleFrom([{ ...P(10), privilege: 1 }]), members, recorded: new Set(["10"]) });
  assert.deepEqual(jobIds(p2), ["on:10"]);
  assert.equal(p2.jobs[0].reason, "shared");
});

await test("switch OFF in the website: only people this program switched off are switched on", () => {
  const off = (id) => ({ ...P(id), privilege: 1 });
  const people = peopleFrom([off(1), off(2), P(3), { ...P(4, "Admin", 7) }]);
  const members = [M("AE-0001", "A", "active", "2026-01-01"), M("AE-0002", "B", "active", "2026-01-01"), M("AE-0003", "C", "active", "2026-01-01")];
  const p = plan({ people, members, stopExpired: false, recorded: new Set(["1", "4"]) });
  assert.deepEqual(jobIds(p), ["on:1"], "an admin is never touched, even if somebody wrote them in the list");
  assert.deepEqual([...p.stopped], []);
  assert.deepEqual(p.offByOthers.map((x) => x.userId), ["2"]);
});

await test("a stopped person who is no longer on the machine drops out of the list", () => {
  const p = plan({ people: peopleFrom([P(1)]), members: [M("AE-0001", "A", "active", "2027-01-01")], recorded: new Set(["1", "55"]) });
  assert.deepEqual([...p.stopped], []);
});

await test("an unknown person this program switched off stays switched off while the rule is on, and is released when it is off", () => {
  const people = peopleFrom([{ ...P(77), privilege: 1 }]);
  const on = plan({ people, members: [], recorded: new Set(["77"]) });
  assert.equal(on.jobs.length, 0);
  assert.deepEqual([...on.stopped], ["77"]);
  const offRule = plan({ people, members: [], recorded: new Set(["77"]), stopExpired: false });
  assert.deepEqual(jobIds(offRule), ["on:77"]);
});

await test("machine IDs with leading zeros match member numbers (0007 is 7)", () => {
  const people = peopleFrom([P("0007")], 72);
  assert.equal(people[0].userId, "7");
  const p = plan({ people, members: [M("AE-0007", "A", "active", "2026-01-01")] });
  assert.deepEqual(jobIds(p), ["off:7"]);
});

await test("at most the limit is changed per visit; people to let in come first; the rest is counted", () => {
  const list = [];
  const members = [];
  for (let i = 1; i <= 150; i++) {
    list.push(P(i));
    members.push(M(`AE-${String(i).padStart(4, "0")}`, `M${i}`, "active", "2026-01-01"));
  }
  for (let i = 151; i <= 155; i++) {
    list.push({ ...P(i), privilege: 1 });
    members.push(M(`AE-${String(i).padStart(4, "0")}`, `M${i}`, "active", "2027-06-01"));
  }
  const recorded = new Set(["151", "152", "153", "154", "155"]);
  const p = plan({ people: peopleFrom(list), members, recorded });
  assert.equal(p.jobs.length, access.MAX_WRITES_PER_VISIT);
  assert.equal(p.deferred, 155 - 100);
  assert.deepEqual(p.jobs.slice(0, 5).map((j) => j.off), [false, false, false, false, false], "renewed members are let in before anyone is stopped");
  assert.equal(p.jobs.filter((j) => j.off).length, 95);
  const none = plan({ people: peopleFrom(list), members, recorded, limit: 0 });
  assert.equal(none.jobs.length, 0);
  assert.equal(none.deferred, 155);
  assert.deepEqual([...none.stopped].sort(), ["151", "152", "153", "154", "155"], "only those that are switched off now and are this program's");
});

await test("verifyWrites accepts exactly the intended change and flags everything else", () => {
  const list = [P(1), P(2), P(3)];
  const before = peopleFrom(list);
  const jobs = [{ person: before[0], off: true, rec: rec.recordWithSwitch(before[0].rec, true) }];
  const good = peopleFrom([{ ...list[0], privilege: 1 }, list[1], list[2]]);
  assert.equal(access.verifyWrites(before, good, jobs).ok, true);
  assert.match(access.verifyWrites(before, before, jobs).problems.join(" "), /ignored the change/);
  const mangled = peopleFrom([{ ...list[0], privilege: 1, name: "" }, list[1], list[2]]);
  assert.match(access.verifyWrites(before, mangled, jobs).problems.join(" "), /some other way/);
  const collateral = peopleFrom([{ ...list[0], privilege: 1 }, { ...list[1], privilege: 1 }, list[2]]);
  assert.match(access.verifyWrites(before, collateral, jobs).problems.join(" "), /although nobody touched them/);
  assert.match(access.verifyWrites(before, good.slice(0, 2), jobs).problems.join(" "), /3 people before and 2 after/);
  const renamed = peopleFrom([{ ...list[0], privilege: 1 }, { ...list[1], name: "Other" }, list[2]]);
  assert.equal(access.verifyWrites(before, renamed, jobs).ok, false);
});

// ==== 2. The two halves must agree ========================================================================================

await test("the program's idea of 'expired' is the website's (a grid of statuses, dates and days)", () => {
  const statuses = ["active", "paused", null];
  for (const today of ["2026-12-19", "2026-03-01", "2024-03-01", "2027-01-01", "2026-12-31"]) {
    const ends = [null];
    for (const n of [-400, -31, -8, -2, -1, 0, 1, 2, 7, 8, 9, 31, 400]) ends.push(addDaysStr(today, n));
    for (const status of statuses) {
      for (const end of ends) {
        const s = deriveState(status, end, today).state;
        const kind = access.planKind({ status, endDate: end }, today);
        assert.equal(kind === "expired", s === "expired", `expired? status=${status} end=${end} today=${today}: site says ${s}, program says ${kind}`);
        assert.equal(kind === "other", s === "frozen" || s === "noplan", `frozen/no plan? status=${status} end=${end} today=${today}: site says ${s}, program says ${kind}`);
        assert.equal(kind === "running", s === "active" || s === "expiring", `running? status=${status} end=${end} today=${today}: site says ${s}, program says ${kind}`);
      }
    }
  }
});

await test("the machine ID rule is the same in the website (TS), the program (JS) and the database (SQL)", async () => {
  const db = await getDb();
  const numbers = ["AE-0007", "AE-0142", "GYM/2024/0015", "AE-0", "0", "007", "", "  AE-12  ", "AE-", "12AE", "A1B2", "AE-00", "AE-1000", "x 5"];
  for (const n of numbers) {
    assert.equal(bridgeNumberOf(n), siteNumberOf(n), `TS and JS disagree for "${n}"`);
    const r = await db.execute({ sql: `SELECT ${machineNumberSql(":v")} AS id`, args: { v: n } });
    assert.equal(String(r.rows[0].id), siteNumberOf(n) ?? "", `SQL and TS disagree for "${n}"`);
  }
  assert.equal(bridgeNumberOf(null), null);
  assert.equal(bridgeNumberOf(undefined), null);
});

await test("the three tables the program makes are word for word the ones the website makes", () => {
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const schema = norm(SCHEMA);
  for (const stmt of bdb.TABLE_STATEMENTS) {
    assert.ok(schema.includes(norm(stmt) + ";"), `not found in backend/src/schema.ts:\n${stmt.slice(0, 120)}`);
  }
  assert.ok(bdb.TABLE_STATEMENTS.some((s) => s.includes("machine_settings")));
  assert.ok(bdb.TABLE_STATEMENTS.some((s) => s.includes("machine_allowed")));
  assert.ok(bdb.TABLE_STATEMENTS.some((s) => s.includes("machine_stopped")));
});

// ==== 3. The machine program against the pretend machine and a throwaway database ============================================

const ZONE = "Asia/Kolkata";
const today = run.gymToday(ZONE);
const day = (n) => addDaysStr(today, n);
const stamp = new Date().toISOString();
const db = await getDb();

let club = null;
async function freshWorld() {
  for (const t of ["machine_stopped", "machine_allowed", "machine_settings", "payments", "memberships", "members", "checkins", "machines", "clubs"]) {
    await db.execute(`DELETE FROM ${t}`);
  }
  const r = await db.execute({ sql: "INSERT INTO clubs (slug, name, timezone, created_at) VALUES ('alpha-test', 'Alpha Test Gym', ?, ?)", args: [ZONE, stamp] });
  club = { id: Number(r.lastInsertRowid), name: "Alpha Test Gym", timezone: ZONE };
  return club;
}
async function addMember(no, name, status, end) {
  const r = await db.execute({ sql: "INSERT INTO members (club_id, member_no, name, joined_on, created_at) VALUES (?, ?, ?, ?, ?)", args: [club.id, no, name, day(-400), stamp] });
  const id = Number(r.lastInsertRowid);
  if (end) await addPlan(id, status ?? "active", end);
  return id;
}
async function addPlan(memberId, status, end) {
  const r = await db.execute({
    sql: "INSERT INTO memberships (club_id, member_id, plan_name, status, start_date, end_date, created_at) VALUES (?, ?, 'Monthly', ?, ?, ?, ?)",
    args: [club.id, memberId, status, addDaysStr(end, -30), end, stamp],
  });
  return Number(r.lastInsertRowid);
}
const allow = (memberId, planEnd, until) =>
  db.execute({ sql: "INSERT OR REPLACE INTO machine_allowed (member_id, club_id, plan_end, until_date, allowed_by, created_at) VALUES (?, ?, ?, ?, 'Noor', ?)", args: [memberId, club.id, planEnd, until, stamp] });
const stoppedIds = async () =>
  (await db.execute({ sql: "SELECT device_user_id FROM machine_stopped WHERE club_id = ? ORDER BY CAST(device_user_id AS INTEGER)", args: [club.id] })).rows.map((r) => String(r.device_user_id));
const settingsRow = async () => (await db.execute({ sql: "SELECT * FROM machine_settings WHERE club_id = ?", args: [club.id] })).rows[0];

const fakes = [];
async function startMachine(list, opts = {}) {
  const fake = new FakeMachine({ users: list, ...opts });
  await fake.listen();
  fakes.push(fake);
  return fake;
}
const settingsFor = (fake, extra = {}) => ({ ip: "127.0.0.1", port: fake.port, commKey: 0, neverChange: false, databaseUrl: process.env.DATABASE_URL, databaseToken: "", clubId: null, ...extra });
async function stateOf(fake, extra = {}) {
  const zk = new ZkClient({ host: "127.0.0.1", port: fake.port });
  await zk.connect();
  try {
    const { people } = await run.readPeople(zk);
    return { serial: fake.serial, people, peopleProblem: null, peopleAt: Date.now(), readAt: Date.now(), accessPausedUntil: 0, accessKey: "", accessBeatAt: 0, ...extra };
  } finally {
    await zk.close();
  }
}
/** One visit's worth of work: the access step, as the sync loop calls it. */
async function visit(fake, state, extra = {}, now) {
  const fresh = state ?? (await stateOf(fake));
  const out = await captured(() => run.runAccessStep({ settings: settingsFor(fake, extra), db, club }, fresh, now === undefined ? undefined : { now }));
  return { ...out, state: fresh, result: out.value };
}
const initialOf = (fake) => fake.snapshot();
/** Every record is as it was, except the on/off switch of the people in `changes` ({ id: true = off, false = on }). */
function assertRecords(fake, initial, ids, changes = {}) {
  const now = fake.snapshot();
  assert.equal(now.length, initial.length, "the number of people changed");
  initial.forEach((orig, i) => {
    const id = ids[i];
    const want = id in changes ? rec.recordWithSwitch(orig, changes[id]) : orig;
    assert.ok(now[i].equals(want), `the record of ID ${id} is not as it should be`);
  });
}

const MAIN_PEOPLE = [
  P(1, "Asha Expired"),
  P(2, "Bala Running"),
  P(3, "Chitra Ending"),
  P(4, "Dev Frozen"),
  P(5, "Esha NoPlan"),
  P(6, "Farid Allowed"),
  P(7, "Gita Yesterday"),
  P(8, "Hari Today"),
  P(10, "Shared Ten"),
  P(11, "Ravi Trainer"),
  P(12, "Manu ByHand", 1),
  P(90, "Noor Admin", 6),
  P(91, "Eli Enroller", 2),
  P(92, "Super Sam", 14),
];
const MAIN_IDS = MAIN_PEOPLE.map((p) => p.userId);
async function mainWorld() {
  await freshWorld();
  const ids = {};
  ids.asha = await addMember("AE-0001", "Asha Expired", "active", day(-5));
  ids.bala = await addMember("AE-0002", "Bala Running", "active", day(20));
  ids.chitra = await addMember("AE-0003", "Chitra Ending", "active", day(3));
  ids.dev = await addMember("AE-0004", "Dev Frozen", "paused", day(-10));
  ids.esha = await addMember("AE-0005", "Esha NoPlan", null, null);
  ids.farid = await addMember("AE-0006", "Farid Allowed", "active", day(-2));
  ids.gita = await addMember("AE-0007", "Gita Yesterday", "active", day(-1));
  ids.hari = await addMember("AE-0008", "Hari Today", "active", day(0));
  ids.tenA = await addMember("AE-0010", "Shared Ten A", "active", day(-3));
  ids.tenB = await addMember("GYM-10", "Shared Ten B", "active", day(-3));
  ids.manu = await addMember("AE-0012", "Manu ByHand", "active", day(30));
  ids.sam = await addMember("AE-0092", "Super Sam", "active", day(-40));
  ids.gina = await addMember("AE-0099", "Gone Gina", "active", day(-9)); // a member who is not saved on the machine
  await allow(ids.farid, day(-2), day(1));
  return ids;
}

for (const size of [72, 28]) {
  const label = `${size}-byte records`;

  await test(`[${label}] switch off in the website: the machine is not touched at all`, async () => {
    await mainWorld();
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    const before = initialOf(fake);
    const { result } = await visit(fake);
    assert.equal(fake.writes.length, 0);
    assert.equal(fake.refreshes, 0);
    assert.equal(result.problem, null);
    assertRecords(fake, before, MAIN_IDS);
    assert.deepEqual(await stoppedIds(), []);
  });

  await test(`[${label}] switch on but the one-person test has not passed: nobody is switched off, the website is told`, async () => {
    await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    const before = initialOf(fake);
    const { result } = await visit(fake);
    assert.equal(fake.writes.length, 0);
    assert.equal(result.problem, run.NOT_TESTED_TEXT);
    assert.equal((await settingsRow()).access_error, run.NOT_TESTED_TEXT);
    assertRecords(fake, before, MAIN_IDS);
    // Passed for ANOTHER machine: still nothing.
    await bdb.setVerified(db, club.id, "SOMEONE-ELSE");
    await visit(fake);
    assert.equal(fake.writes.length, 0);
  });

  await test(`[${label}] switch on and tested: expired members are switched off, nobody else, nothing else changes`, async () => {
    await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    const before = initialOf(fake);
    const { result, lines } = await visit(fake);
    assert.equal(result.problem, null);
    assert.equal(result.switchedOff, 2);
    assert.equal(fake.writes.length, 2);
    assert.equal(fake.refreshes, 1, "one refresh per batch");
    assertRecords(fake, before, MAIN_IDS, { 1: true, 7: true });
    assert.deepEqual(await stoppedIds(), ["1", "7"]);
    assert.equal(Number((await settingsRow()).stopped_now), 2);
    assert.match(lines.join("\n"), /Switched OFF 2 people .*AE-0001 Asha Expired.*AE-0007 Gita Yesterday/);
    assert.equal(fake.fingerTry("1"), "refused");
    assert.equal(fake.fingerTry("7"), "refused");
    assert.equal(fake.fingerTry("6"), "accepted", "let in by staff");
    assert.equal(fake.fingerTry("8"), "accepted", "plan ends today");
    assert.equal(fake.fingerTry("10"), "accepted", "shared ID");
    assert.equal(fake.fingerTry("92"), "accepted", "admin");
    assert.equal(fake.fingerTry("12"), "refused", "switched off by hand: stays so");
  });

  await test(`[${label}] a second visit with nothing new writes nothing`, async () => {
    await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    await visit(fake);
    const writes = fake.writes.length;
    const { result } = await visit(fake);
    assert.equal(fake.writes.length, writes);
    assert.equal(result.switchedOff + result.switchedOn, 0);
    assert.deepEqual(await stoppedIds(), ["1", "7"]);
  });

  await test(`[${label}] a member who renews is switched on again; the list in the database follows`, async () => {
    const ids = await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    const before = initialOf(fake);
    await visit(fake);
    await addPlan(ids.asha, "active", day(30)); // renewed
    const { result, lines } = await visit(fake);
    assert.equal(result.switchedOn, 1);
    assert.equal(fake.fingerTry("1"), "accepted");
    assert.equal(fake.fingerTry("7"), "refused");
    assertRecords(fake, before, MAIN_IDS, { 7: true });
    assert.deepEqual(await stoppedIds(), ["7"]);
    assert.match(lines.join("\n"), /Switched ON 1 person .*plan is running.*AE-0001/);
  });

  await test(`[${label}] let in anyway: on for the days given, back off after, ended by a renewed plan, ignored for another plan`, async () => {
    const ids = await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "refused");
    await allow(ids.gita, day(-1), today); // today only
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "accepted", "let in for today");
    await allow(ids.gita, day(-1), addDaysStr(today, -1)); // the day given has passed
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "refused", "the day has passed");
    await allow(ids.gita, day(-99), day(5)); // given for a different plan end
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "refused", "another plan's allowance does not count");
    await allow(ids.gita, day(-1), "9999-12-31"); // until they renew
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "accepted");
    await addPlan(ids.gita, "active", day(30)); // renews: running, allowance now belongs to an old plan
    await visit(fake);
    assert.equal(fake.fingerTry("7"), "accepted");
    assert.deepEqual(await stoppedIds(), ["1"]);
  });

  await test(`[${label}] turning the website's switch off lets back in exactly the people this program switched off`, async () => {
    await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    const before = initialOf(fake);
    await visit(fake);
    await bdb.setStopExpired(db, club.id, false);
    const { lines } = await visit(fake);
    assertRecords(fake, before, MAIN_IDS); // everything as at the start (ID 12 is still off, as it was)
    assert.deepEqual(await stoppedIds(), []);
    assert.match(lines.join("\n"), /Switched ON 2 people .*switch was turned off/);
    assert.equal(fake.fingerTry("12"), "refused");
  });

  await test(`[${label}] the kill switch on the gym computer wins over the website`, async () => {
    await mainWorld();
    await bdb.setStopExpired(db, club.id, true);
    const fake = await startMachine(MAIN_PEOPLE, { recordSize: size });
    await bdb.setVerified(db, club.id, fake.serial);
    const { result } = await visit(fake, null, { neverChange: true });
    assert.equal(fake.writes.length, 0);
    assert.match(result.problem, /never to change who the machine lets in/);
  });
}

await test("after 6-let-everyone-in.bat, turning the switch on again makes the program read the machine again before it decides", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE);
  await bdb.setVerified(db, club.id, fake.serial);
  const state = await stateOf(fake);
  const t0 = Date.now();
  await visit(fake, state, {}, t0);
  assert.equal(state.accessRules, true);
  assert.equal(fake.fingerTry("1"), "refused");
  // The owner presses the panic button while the program keeps running: everybody is on again, the program's list is old.
  const io = script();
  assert.equal(await tools.runRelease(settingsFor(fake), { ...io, db, club }), 0, io.out.join("\n"));
  assert.equal(fake.fingerTry("1"), "accepted");
  await visit(fake, state, {}, t0 + 30_000); // the program sees that the switch is off
  assert.equal(state.accessRules, false);
  // The owner turns the switch on again a few minutes later. The old list says Asha and Gita are still off: it must not be trusted.
  await bdb.setStopExpired(db, club.id, true);
  const writes = fake.writes.length;
  await visit(fake, state, {}, t0 + 60_000);
  assert.equal(fake.writes.length, writes, "nothing is decided from the old list");
  assert.equal(state.peopleAt, 0, "a fresh list is asked for at the next visit");
  assert.equal(state.readAt, 0);
  state.people = (await stateOf(fake)).people; // what the next visit reads
  state.peopleAt = t0 + 60_000;
  await visit(fake, state, {}, t0 + 90_000);
  assert.equal(fake.fingerTry("1"), "refused");
  assert.equal(fake.fingerTry("7"), "refused");
  assert.equal(fake.fingerTry("6"), "accepted", "let in by staff");
  assert.deepEqual(await stoppedIds(), ["1", "7"]);
  // A list that was read a moment ago is trusted at once (the program has just started, or has just visited).
  const fresh = await stateOf(fake);
  fresh.accessRules = false;
  await bdb.setStopExpired(db, club.id, false);
  await visit(fake, fresh, {}, Date.now());
  await bdb.setStopExpired(db, club.id, true);
  await visit(fake, fresh, {}, Date.now() + 5_000);
  assert.notEqual(fresh.peopleAt, 0, "no extra visit is needed when the list is fresh");
});

await test("a machine that says no to a change: everybody is put back, the website is told, the machine is left alone for 5 minutes", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { rejectWrites: true } });
  await bdb.setVerified(db, club.id, fake.serial);
  const before = initialOf(fake);
  const state = await stateOf(fake);
  const t0 = Date.now();
  const first = await visit(fake, state, {}, t0);
  assert.ok(first.result.problem, "a problem is reported");
  assertRecords(fake, before, MAIN_IDS);
  assert.deepEqual(await stoppedIds(), [], "nobody is left on the 'switched off by us' list");
  assert.equal((await settingsRow()).access_error, first.result.problem.slice(0, 300));
  const writes = fake.writes.length;
  await visit(fake, state, {}, t0 + 60_000); // one minute later: paused
  assert.equal(fake.writes.length, writes, "no new attempt during the pause");
  fake.behave.rejectWrites = false;
  const later = await visit(fake, state, {}, Date.now() + 6 * 60_000);
  assert.equal(later.result.problem, null);
  assert.equal(fake.fingerTry("1"), "refused");
  assert.deepEqual(await stoppedIds(), ["1", "7"]);
});

await test("a machine that says OK but changes nothing is caught by the read-back", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { ignoreWrites: true } });
  await bdb.setVerified(db, club.id, fake.serial);
  const before = initialOf(fake);
  const { result } = await visit(fake);
  assert.match(result.problem, /ignored the change/);
  assertRecords(fake, before, MAIN_IDS);
  assert.deepEqual(await stoppedIds(), []);
});

await test("a machine that damages the record it was given is caught, and the original record is put back", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { mangleName: 1 } });
  await bdb.setVerified(db, club.id, fake.serial);
  const before = initialOf(fake);
  const { result } = await visit(fake);
  assert.match(result.problem, /some other way/);
  assert.match(result.problem, /put back/);
  assertRecords(fake, before, MAIN_IDS);
  assert.deepEqual(await stoppedIds(), []);
});

await test("a machine that changes somebody else as well is caught (and reported)", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { collateral: 1 } });
  await bdb.setVerified(db, club.id, fake.serial);
  const { result } = await visit(fake);
  assert.match(result.problem, /although nobody touched them/);
});

await test("a machine that refuses the refresh command: everybody is put back", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { failRefresh: true } });
  await bdb.setVerified(db, club.id, fake.serial);
  const before = initialOf(fake);
  const { result } = await visit(fake);
  assert.ok(result.problem);
  assertRecords(fake, before, MAIN_IDS);
  assert.deepEqual(await stoppedIds(), []);
});

await test("a machine that hangs up half way: nothing is forgotten; the next visit finishes the job", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE, { behave: { dropAfterWrites: 1 } });
  await bdb.setVerified(db, club.id, fake.serial);
  const state = await stateOf(fake);
  const first = await visit(fake, state);
  assert.ok(first.result.problem);
  assert.deepEqual(await stoppedIds(), ["1", "7"], "both stay written down, because it is not known which one the machine kept");
  assert.equal(state.readAt, 0, "everything is read again at the next visit");
  assert.equal(fake.isOff("1") !== fake.isOff("7"), true, "exactly one of them was changed");
  fake.behave.dropAfterWrites = 0;
  const second = await visit(fake, await stateOf(fake), {}, Date.now() + 6 * 60_000);
  assert.equal(second.result.problem, null);
  assert.equal(fake.isOff("1"), true);
  assert.equal(fake.isOff("7"), true);
  assert.deepEqual(await stoppedIds(), ["1", "7"]);
});

await test("a computer whose date is far from the database's clock changes nobody", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE);
  await bdb.setVerified(db, club.id, fake.serial);
  const { result } = await visit(fake, null, {}, Date.now() + 5 * 3600 * 1000);
  assert.match(result.problem, /date or time looks wrong/);
  assert.equal(fake.writes.length, 0);
});

await test("a machine whose list of people cannot be read changes nobody", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE);
  await bdb.setVerified(db, club.id, fake.serial);
  const state = await stateOf(fake, { people: [], peopleProblem: "The machine lists its people in records of 50 bytes, which this program does not know." });
  const { result } = await visit(fake, state);
  assert.match(result.problem, /could not be read/);
  assert.equal(fake.writes.length, 0);
});

await test("more than 100 people to switch off are done 100 at a time", async () => {
  await freshWorld();
  const list = [];
  for (let i = 1; i <= 130; i++) {
    list.push(P(i));
    await addMember(`AE-${String(i).padStart(4, "0")}`, `Member ${i}`, "active", day(-3));
  }
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(list);
  await bdb.setVerified(db, club.id, fake.serial);
  const first = await visit(fake);
  assert.equal(first.result.switchedOff, 100);
  assert.equal(fake.writes.length, 100);
  assert.equal((await stoppedIds()).length, 100);
  assert.match(first.lines.join("\n"), /30 people more will be changed at the next visit/);
  const second = await visit(fake);
  assert.equal(second.result.switchedOff, 30);
  assert.equal((await stoppedIds()).length, 130);
  assert.equal(fake.refreshes, 2);
});

await test("the website's database questions agree with the program's (current plan, cancelled plans, ties)", async () => {
  await freshWorld();
  const a = await addMember("AE-0001", "Old and new", "active", day(-60));
  await addPlan(a, "active", day(30)); // newest wins
  const b = await addMember("AE-0002", "Cancelled latest", "active", day(-20));
  await addPlan(b, "cancelled", day(60)); // a cancelled plan never counts
  const c = await addMember("AE-0003", "All cancelled", "cancelled", day(10));
  const d = await addMember("AE-0004", "Same end date", "active", day(-4));
  await addPlan(d, "paused", day(-4)); // same end date: the later row (paused) wins
  const e = await addMember("AE-0005", "Frozen future", "paused", day(40));
  const f = await addMember("AE-0006", "None", null, null);
  void [c, e, f];
  const siteRows = await loadMembers(club.id, today);
  const facts = await bdb.readAccessFacts(db, club.id, { always: true });
  assert.equal(facts.members.length, siteRows.length);
  const byNo = new Map(facts.members.map((m) => [m.memberNo, m]));
  for (const row of siteRows) {
    const m = byNo.get(row.member_no);
    assert.ok(m, `${row.member_no} missing`);
    assert.equal(m.endDate, row.end_date, `${row.member_no} plan end`);
    assert.equal(m.status, row.ms_status, `${row.member_no} plan status`);
    const kind = access.planKind(m, today);
    assert.equal(kind === "expired", row.state === "expired", `${row.member_no} expired`);
    assert.equal(kind === "other", row.state === "frozen" || row.state === "noplan", `${row.member_no} other`);
  }
  assert.equal(byNo.get("AE-0001").endDate, day(30));
  assert.equal(byNo.get("AE-0002").endDate, day(-20));
  assert.equal(byNo.get("AE-0003").endDate, null);
  assert.equal(byNo.get("AE-0004").status, "paused");
});

await test("reading the rules costs one question when the switch is off and nobody is switched off", async () => {
  await mainWorld();
  const facts = await bdb.readAccessFacts(db, club.id);
  assert.deepEqual(facts.members, [], "the members are not read when they are not needed");
  assert.equal(facts.stopExpired, false);
  const always = await bdb.readAccessFacts(db, club.id, { always: true });
  assert.ok(always.members.length > 5);
  await bdb.setStopExpired(db, club.id, true);
  assert.ok((await bdb.readAccessFacts(db, club.id)).members.length > 5);
});

await test("the program works with a database that does not have the new tables yet (3-test reads it that way)", async () => {
  const lenient = await bdb.readAccessFacts(
    { batch: async () => { throw new Error("SQLITE_ERROR: no such table: machine_settings"); }, execute: async () => ({ rows: [] }) },
    1,
    { lenient: true },
  );
  assert.equal(lenient.tablesMissing, true);
  assert.equal(lenient.stopExpired, false);
  await assert.rejects(() => bdb.readAccessFacts({ batch: async () => { throw new Error("no such table: machine_settings"); } }, 1), /no such table/);
});

// ==== 4. The two tools the owner runs by hand ==============================================================================

function script({ say: out = [], answers = [], yes = [] } = {}) {
  const asked = [];
  return {
    asked,
    out,
    say: (line = "") => out.push(line),
    ask: async (q) => {
      asked.push(q);
      const next = answers.shift();
      if (typeof next === "function") return next(q);
      if (next instanceof Error) throw next;
      return next ?? "";
    },
    askYesNo: async (q, fallback) => {
      asked.push(q);
      const next = yes.shift();
      if (typeof next === "function") return next(q);
      return next === undefined ? fallback : next;
    },
    sleep: async () => {},
  };
}

await test("one-person test: refused while off, accepted again after -> the machine counts as tested, the person is on again", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE);
  const before = initialOf(fake);
  const io = script({
    answers: ["7", () => (fake.fingerTry("7") === "refused" ? "1" : "2")],
    yes: [true, () => fake.fingerTry("7") === "accepted"],
  });
  const code = await tools.runTryOne(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 0, io.out.join("\n"));
  assert.equal((await settingsRow()).verified_serial, fake.serial);
  assert.ok((await settingsRow()).verified_at);
  assertRecords(fake, before, MAIN_IDS);
  assert.equal(fake.writes.length, 2, "off, then on again");
  assert.equal(fake.writes[0][2] & 1, 1);
  assert.equal(fake.writes[1][2] & 1, 0);
  assert.match(io.out.join("\n"), /RESULT: passed/);
});

await test("one-person test: a machine that accepts a switched-off person is NOT marked tested (and the person is on again)", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE, { behave: { ignoresFlag: true } });
  await bdb.setVerified(db, club.id, fake.serial); // a stale 'passed' from before must be cleared
  const before = initialOf(fake);
  const io = script({ answers: ["7", () => (fake.fingerTry("7") === "refused" ? "1" : "2")], yes: [true] });
  const code = await tools.runTryOne(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 1);
  assert.equal((await settingsRow()).verified_serial, null);
  assertRecords(fake, before, MAIN_IDS);
  assert.match(io.out.join("\n"), /does not obey this switch/);
});

await test("one-person test: if the questions are interrupted, the person is still switched on again", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE);
  const before = initialOf(fake);
  const io = script({ answers: ["7", new Error("Cancelled")], yes: [true] });
  await assert.rejects(() => tools.runTryOne(settingsFor(fake), { ...io, db, club }), /Cancelled/);
  assertRecords(fake, before, MAIN_IDS);
  assert.equal(fake.isOff("7"), false);
});

await test("one-person test: administrators, people already off and unknown IDs cannot be chosen; nothing is changed", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE);
  const before = initialOf(fake);
  const io = script({ answers: ["90", "12", "9999"] });
  const code = await tools.runTryOne(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 1);
  assert.equal(fake.writes.length, 0);
  assertRecords(fake, before, MAIN_IDS);
  const text = io.out.join("\n");
  assert.match(text, /administrator/);
  assert.match(text, /already switched off/);
  assert.match(text, /nobody with ID 9999/);
});

await test("one-person test: a person who is not confirmed is not touched", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE);
  const io = script({ answers: ["7"], yes: [false] });
  const code = await tools.runTryOne(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 1);
  assert.equal(fake.writes.length, 0);
});

await test("one-person test: a machine that refuses the change leaves everything as it was", async () => {
  await mainWorld();
  const fake = await startMachine(MAIN_PEOPLE, { behave: { rejectWrites: true } });
  const before = initialOf(fake);
  const io = script({ answers: ["7"], yes: [true] });
  const code = await tools.runTryOne(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 1);
  assert.equal((await settingsRow())?.verified_serial ?? null, null);
  assertRecords(fake, before, MAIN_IDS);
  assert.match(io.out.join("\n"), /could not be done/);
});

await test("let everybody in: switches on every common user, turns the website's switch off, clears the list; admins untouched", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine([...MAIN_PEOPLE, P(93, "Hidden Admin", 7)]);
  await bdb.setVerified(db, club.id, fake.serial);
  await visit(fake);
  assert.deepEqual(await stoppedIds(), ["1", "7"]);
  const ids = [...MAIN_IDS, "93"];
  const before = initialOf(fake);
  const io = script();
  const code = await tools.runRelease(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 0, io.out.join("\n"));
  assert.equal(Number((await settingsRow()).stop_expired), 0);
  assert.deepEqual(await stoppedIds(), []);
  for (const id of ["1", "7", "12"]) assert.equal(fake.isOff(id), false, `ID ${id} is on again`);
  assert.equal(fake.record("93")[2], 7, "an administrator is not touched, even if their switch is set");
  assertRecords(fake, before, ids, { 1: false, 7: false, 12: false });
  // the program does not switch anybody off again
  await visit(fake);
  assert.equal(fake.isOff("1"), false);
});

await test("let everybody in with the database out of reach: people are switched on and this computer is set to leave the machine alone", async () => {
  await mainWorld();
  const fake = await startMachine([{ ...P(1), privilege: 1 }, { ...P(2), privilege: 1 }, P(3), P(90, "Admin", 6)]);
  const saved = [];
  const io = script();
  const broken = { execute: async () => { throw new Error("fetch failed"); }, batch: async () => { throw new Error("fetch failed"); } };
  const code = await tools.runRelease(settingsFor(fake), { ...io, db: broken, club: { id: 1 }, saveSettings: (x) => saved.push(x) });
  assert.equal(code, 0, io.out.join("\n"));
  assert.deepEqual(saved, [{ MACHINE_STOP_EXPIRED: "off" }]);
  assert.equal(fake.isOff("1"), false);
  assert.equal(fake.isOff("2"), false);
  assert.match(io.out.join("\n"), /MACHINE_STOP_EXPIRED=off/);
});

await test("let everybody in with the machine out of reach changes nothing", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine(MAIN_PEOPLE);
  const port = fake.port;
  await fake.close();
  const io = script();
  const code = await tools.runRelease({ ...settingsFor(fake), port }, { ...io, db, club });
  assert.equal(code, 1);
  assert.equal(Number((await settingsRow()).stop_expired), 1, "the website's switch is left as it was");
  assert.match(io.out.join("\n"), /Nothing was changed/);
});

await test("let everybody in: answering No changes nothing", async () => {
  await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  const fake = await startMachine([{ ...P(1), privilege: 1 }, P(2)]);
  const io = script({ yes: [false] });
  const code = await tools.runRelease(settingsFor(fake), { ...io, db, club });
  assert.equal(code, 1);
  assert.equal(fake.isOff("1"), true);
  assert.equal(Number((await settingsRow()).stop_expired), 1);
});

// ==== 5. The website's half ===================================================================================================

await test("what the website says about one member (entryKind) for every situation", () => {
  const k = (o) => site.entryKind({ stopExpired: true, state: "expired", memberNo: "AE-0007", shared: false, allowed: false, stoppedOnMachine: false, ...o });
  assert.equal(k({ stopExpired: false }), "off");
  assert.equal(k({ stopExpired: false, stoppedOnMachine: true }), "opening");
  assert.equal(k({ memberNo: "Gold" }), "unmatched");
  assert.equal(k({ shared: true }), "shared");
  assert.equal(k({}), "stopping");
  assert.equal(k({ stoppedOnMachine: true }), "stopped");
  assert.equal(k({ allowed: true }), "allowed");
  assert.equal(k({ allowed: true, stoppedOnMachine: true }), "allowing");
  assert.equal(k({ state: "active" }), "running");
  assert.equal(k({ state: "expiring" }), "running");
  assert.equal(k({ state: "active", stoppedOnMachine: true }), "opening");
  assert.equal(k({ state: "frozen" }), "left");
  assert.equal(k({ state: "noplan" }), "left");
  assert.equal(k({ state: "frozen", stoppedOnMachine: true }), "stopped");
});

await test("an allowance counts only for the plan it was given for, through its last day", () => {
  const a = { plan_end: "2026-12-01", until_date: "2026-12-19" };
  assert.equal(site.allowedNow(a, "2026-12-01", "2026-12-19"), true);
  assert.equal(site.allowedNow(a, "2026-12-01", "2026-12-20"), false);
  assert.equal(site.allowedNow(a, "2027-01-01", "2026-12-19"), false, "the plan was renewed or edited");
  assert.equal(site.allowedNow(a, null, "2026-12-19"), false);
  assert.equal(site.allowedNow(null, "2026-12-01", "2026-12-19"), false);
  assert.equal(site.allowedNow({ plan_end: "2026-12-01", until_date: site.UNTIL_RENEW }, "2026-12-01", "2030-01-01"), true);
});

await test("the website decides 'let in' exactly as the program does (same database rows, same day)", async () => {
  const ids = await mainWorld();
  const members = await loadMembers(club.id, today);
  const allowed = await site.loadAllowed(club.id);
  const facts = await bdb.readAccessFacts(db, club.id, { always: true });
  const byNo = new Map(facts.members.map((m) => [m.memberNo, m]));
  for (const m of members) {
    const siteSays = site.allowedNow(allowed.find((a) => a.member_id === m.id), m.end_date, today);
    const programSays = access.isAllowedToday(byNo.get(m.member_no), today);
    assert.equal(programSays, siteSays, `${m.member_no}`);
  }
  assert.equal(access.isAllowedToday(byNo.get("AE-0006"), today), true);
  void ids;
});

await test("the preview in Settings counts who would be switched off, let in, or cannot be linked", async () => {
  await mainWorld();
  const members = await loadMembers(club.id, today);
  const allowed = await site.loadAllowed(club.id);
  const p = site.previewStops(members, allowed, today);
  // expired: Asha (1), Farid (6, allowed), Gita (7), Shared Ten A and B (same ID), Super Sam (92), Gone Gina (99)
  assert.deepEqual(p, { wouldStop: 4, allowed: 1, unmatched: 2 });
});

await test("a member page asks for what it needs in one question, and the numbers match the database", async () => {
  const ids = await mainWorld();
  await bdb.setStopExpired(db, club.id, true);
  await bdb.saveAccessStatus(db, club.id, { error: null, stoppedNow: 2 });
  await bdb.syncStoppedIds(db, club.id, new Set(), new Set(["1", "7"]));
  const asha = await site.loadMemberEntryFacts(club.id, ids.asha);
  assert.equal(asha.stoppedOnMachine, true);
  assert.equal(asha.rules.stopExpired, true);
  assert.equal(asha.allow, null);
  const farid = await site.loadMemberEntryFacts(club.id, ids.farid);
  assert.equal(farid.stoppedOnMachine, false);
  assert.equal(farid.allow.plan_end, day(-2));
  assert.equal(farid.allow.until_date, day(1));
  assert.equal(farid.allow.allowed_by, "Noor");
  const bala = await site.loadMemberEntryFacts(club.id, ids.bala);
  assert.equal(bala.stoppedOnMachine, false);
  const rules = await site.loadMachineRules(club.id);
  assert.equal(rules.stopExpired, true);
  assert.equal(rules.stoppedNow, 2);
  assert.equal((await site.loadStopped(club.id)).map((s) => s.device_user_id).join(","), "1,7");
});

await test("a gym with no settings row yet reads as 'switch off, nothing stopped'", async () => {
  const ids = await mainWorld();
  const facts = await site.loadMemberEntryFacts(club.id, ids.asha);
  assert.deepEqual(facts.rules, site.NO_RULES);
  assert.equal(facts.allow, null);
  assert.equal(facts.stoppedOnMachine, false);
  assert.deepEqual(await site.loadMachineRules(club.id), site.NO_RULES);
});

await test("the website's warning about the machine program: never reported, silent, problem, untested, all fine", () => {
  const now = Date.parse("2026-12-19T10:00:00Z");
  const base = { ...site.NO_RULES, stopExpired: true, verifiedAt: "2026-12-18T10:00:00Z" };
  assert.equal(site.rulesNotice({ ...base, stopExpired: false }, now), null);
  assert.match(site.rulesNotice({ ...base, verifiedAt: null }, now).text, /5-try-one-person\.bat/);
  assert.match(site.rulesNotice(base, now).text, /has not reported/);
  assert.equal(site.rulesNotice({ ...base, checkedAt: "2026-12-19T09:59:00Z" }, now), null);
  const silent = site.rulesNotice({ ...base, checkedAt: "2026-12-19T09:00:00Z" }, now);
  assert.equal(silent.tone, "warning");
  assert.match(silent.text, /60 minutes/);
  const problem = site.rulesNotice({ ...base, checkedAt: "2026-12-19T09:58:00Z", error: "The machine said no.", errorAt: "2026-12-19T09:58:00Z" }, now);
  assert.equal(problem.tone, "danger");
  assert.match(problem.text, /The machine said no\./);
});

await test("removing a member also removes the 'let in anyway' for them", async () => {
  const ids = await mainWorld();
  assert.equal((await site.loadAllowed(club.id)).length, 1);
  assert.equal(await deleteMember(club.id, ids.farid), true);
  assert.equal((await site.loadAllowed(club.id)).length, 0);
});

// ==== The end ===============================================================================================================

for (const f of fakes) await f.close().catch(() => {});
try {
  db.close(); // Windows will not delete a database file that is still open
} catch {
  // already closed
}
try {
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
} catch {
  // This process may still hold the database file (Windows will not delete it then). A tiny helper program removes the
  // temporary folder a moment after this one has ended. It is given only the folder this test made itself.
  const code =
    'const fs=require("node:fs");const d=process.argv[1];let n=0;const t=setInterval(()=>{try{fs.rmSync(d,{recursive:true,force:true});clearInterval(t)}catch{if(++n>20)clearInterval(t)}},500)';
  spawn(process.execPath, ["-e", code, scratch], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}
console.log("");
console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed: " + failures.join("; "));
  process.exit(1);
}
process.exit(0);
