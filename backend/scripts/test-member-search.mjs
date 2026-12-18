// Checks the member search in backend/src/member-search.ts. Made-up members only: no real names or numbers.
// Run it from the main folder:  npx tsx backend/scripts/test-member-search.mjs
import assert from "node:assert/strict";

const { searchMembers, fold } = await import("../src/member-search.ts");

let n = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    n++;
    console.log("PASS  " + name);
  } catch (e) {
    failures.push(name);
    console.log("FAIL  " + name + "\n      " + String(e.message).split("\n").slice(0, 6).join("\n      "));
  }
}

let id = 0;
const person = (name, member_no, phone = null, extra = {}) => ({ id: ++id, name, member_no, phone, whatsapp: null, email: null, ...extra });
const members = [
  person("Rahul Sharma", "AE-0007", "9876543210", { email: "rahul.sharma@gmail.com" }),
  person("Rahul Verma", "AE-0107", "9811122233"),
  person("Priya", "AE-0008", "9822233344"),
  person("Prachi S", "AE-0009", "9833344455"),
  person("Mohammad Aarif Khan", "AE-0010", "9844455566"),
  person("José Álvarez", "AE-0011", "9855566677"),
  person("Dhruv Patel", "AE-0012", "9866677788"),
  person("D'Souza Anna", "AE-0013", "9877788899"),
  person("Sunita Rao", "AE-1674", "9888899900", { whatsapp: "9000011122" }),
  person("Shweta Singh", "AE-0200", "9899900011"),
  person("A K Singh", "AE-0201", "9800011122"),
  person("Rahul", "AE-0300", "9812345678"),
  person("Pooja Gupta", "AE-0070", "9323232323"),
  person("Priyanka Sharma", "AE-0071", "9345678901"),
  person("Sharma Rahul Kumar", "AE-0072", "9456789012"),
  person("Anita Desai", "GYM/2024/0015", "9567890123"),
];
const read = (m) => ({ name: m.name, member_no: m.member_no, phone: m.phone, whatsapp: m.whatsapp, email: m.email });
const find = (text, opts) => searchMembers(members, text, read, opts);
const names = (text, opts) => find(text, opts).items.map((m) => m.name);
const first = (text, opts) => find(text, opts).items[0]?.name;
const numbers = (text, opts) => find(text, opts).items.map((m) => m.member_no);

test("fold: capitals, accents, dots, apostrophes and spaces", () => {
  assert.equal(fold("  D'Souza,  José "), "dsouza jose");
  assert.equal(fold("A.K. Singh"), "a k singh");
  assert.equal(fold("Ünïcode—Name"), "unicode name");
  assert.equal(fold("---"), "");
});

test("an empty search gives everyone, in the order given", () => {
  const r = find("   ");
  assert.equal(r.items.length, members.length);
  assert.equal(r.items[0], members[0]);
  assert.equal(r.similar, false);
});

test("the whole name finds the person, who comes first", () => {
  assert.equal(first("Rahul Sharma"), "Rahul Sharma");
  assert.equal(first("rahul sharma"), "Rahul Sharma");
  assert.equal(first("  RAHUL    sharma  "), "Rahul Sharma");
  assert.ok(names("Rahul Sharma").includes("Sharma Rahul Kumar"), "the same words in another order are found too");
});

test("words in another order, and only the start of each word", () => {
  assert.ok(names("sharma rahul").includes("Rahul Sharma"));
  assert.ok(names("rah sha").includes("Rahul Sharma"));
  assert.ok(names("Sharma, Rahul").includes("Rahul Sharma"));
  assert.ok(names("rahulsharma").includes("Rahul Sharma"), "typed without the space");
  assert.ok(names("hulsha").includes("Rahul Sharma"), "a piece that runs over two words");
});

test("a middle name that is not typed", () => {
  assert.ok(names("Mohammad Khan").includes("Mohammad Aarif Khan"));
  assert.ok(names("Khan Mohammad").includes("Mohammad Aarif Khan"));
});

test("a surname saved as one letter is found by the full surname", () => {
  const r = names("Prachi Sharma");
  assert.ok(r.includes("Prachi S"), r.join(", "));
  assert.equal(find("Prachi Sharma").similar, false);
});

test("a name saved without a surname is found by the full name, below the others", () => {
  const r = names("Priya Sharma");
  assert.ok(r.includes("Priya"), r.join(", "));
  const r2 = names("Rahul Sharma");
  assert.ok(r2.indexOf("Rahul") > r2.indexOf("Rahul Sharma"), "the exact one is first: " + r2.join(", "));
  assert.ok(r2.includes("Rahul"));
  assert.ok(!r2.includes("Rahul Verma"));
});

test("initials in the name and in the search", () => {
  assert.ok(names("A K Singh").includes("A K Singh"));
  assert.ok(names("singh ak").includes("A K Singh"), "initials typed together");
  assert.ok(names("a.k. singh").includes("A K Singh"));
});

test("accents and apostrophes", () => {
  assert.ok(names("jose alvarez").includes("José Álvarez"));
  assert.ok(names("José").includes("José Álvarez"));
  assert.ok(names("dsouza").includes("D'Souza Anna"));
  assert.ok(names("d'souza anna").includes("D'Souza Anna"));
  assert.ok(names("d souza").includes("D'Souza Anna"));
});

test("a member ID in every way it can be typed", () => {
  for (const text of ["AE-0007", "ae-0007", "AE0007", "ae0007", "AE 0007", "ae 7", "AE-7", "ae7", "0007", "007", "7", "07"]) {
    assert.equal(numbers(text)[0], "AE-0007", `${text} -> ${numbers(text).join(", ")}`);
  }
  assert.equal(numbers("1674")[0], "AE-1674");
  assert.equal(numbers("674")[0], "AE-1674", "the last digits of the ID");
  assert.equal(numbers("GYM/2024/0015")[0], "GYM/2024/0015");
  assert.equal(numbers("15")[0], "GYM/2024/0015");
});

test("one digit means that exact ID, not everything that contains the digit", () => {
  assert.deepEqual(numbers("7"), ["AE-0007"]);
  assert.deepEqual(numbers("8"), ["AE-0008"]);
});

test("an exact ID comes before IDs that only contain the digits", () => {
  const r = numbers("07");
  assert.equal(r[0], "AE-0007");
  assert.ok(r.includes("AE-0107"));
  assert.ok(r.indexOf("AE-0107") > 0);
});

test("the letters of the ID alone find the whole club", () => {
  assert.equal(numbers("AE").length, members.filter((m) => m.member_no.startsWith("AE")).length);
});

test("a phone number in every way it can be typed", () => {
  for (const text of ["9876543210", "98765 43210", "98765-43210", "+91 98765 43210", "+919876543210", "919876543210", "0 98765 43210", "09876543210", "0091 98765 43210", "(98765) 43210"]) {
    assert.equal(first(text), "Rahul Sharma", `${text} -> ${names(text).join(", ")}`);
  }
});

test("part of a phone number", () => {
  assert.equal(first("3210"), "Rahul Sharma", "the last digits");
  assert.equal(first("987654"), "Rahul Sharma", "the first digits");
  assert.ok(names("76543").includes("Rahul Sharma"), "from the middle");
  assert.equal(first("+91 98765"), "Rahul Sharma", "a country code typed in front of the first digits");
});

test("the WhatsApp number is searched too", () => {
  assert.equal(first("9000011122"), "Sunita Rao");
  assert.equal(first("011122")[0], "S", "the last digits of the WhatsApp number");
});

test("a name and a few digits together", () => {
  assert.equal(first("rahul 3210"), "Rahul Sharma");
  assert.deepEqual(names("rahul 7"), ["Rahul Sharma"]);
  assert.deepEqual(names("rahul 107"), ["Rahul Verma"]);
});

test("email addresses", () => {
  assert.equal(first("rahul.sharma@gmail.com"), "Rahul Sharma");
  assert.ok(names("gmail").includes("Rahul Sharma"));
  assert.ok(names("sharma@gmail").includes("Rahul Sharma"));
});

test("things that cannot be members find nothing", () => {
  assert.deepEqual(names("zzzzqq"), []);
  assert.deepEqual(names("5555555"), []);
  assert.deepEqual(names("---"), []);
  assert.equal(find("zzzzqq").similar, false);
});

test("a slip of the fingers finds names that look alike, and says so", () => {
  for (const [typed, wanted] of [
    ["Rahull Sharma", "Rahul Sharma"],
    ["Rahul Shrma", "Rahul Sharma"],
    ["Rahul Sharam", "Rahul Sharma"],
    ["Raul Sharma", "Rahul Sharma"],
    ["Prachii", "Prachi S"],
    ["Priyanka Shrma", "Priyanka Sharma"],
  ]) {
    const r = find(typed);
    assert.ok(r.items.some((m) => m.name === wanted), `${typed} -> ${r.items.map((m) => m.name).join(", ")}`);
    assert.equal(r.similar, true, typed);
  }
});

test("other ways to spell a name", () => {
  assert.ok(names("Sarma").includes("Rahul Sharma"), "Sarma");
  assert.ok(names("Sweta").includes("Shweta Singh"), "Sweta");
  assert.ok(names("Druv").includes("Dhruv Patel"), "Druv");
  assert.ok(names("Puja").includes("Pooja Gupta"), "Puja");
  assert.ok(names("Mohamad Khan").includes("Mohammad Aarif Khan"), "Mohamad");
});

test("more ways to spell a name", () => {
  const list = [person("Deepak Rao", "A-1"), person("Sheetal Jain", "A-2"), person("Kareem Ali", "A-3"), person("Naveen Joshi", "A-4"), person("Aarav Mehta", "A-5"), person("Vineet Das", "A-6")];
  for (const [typed, wanted] of [["Dipak", "Deepak Rao"], ["Shital", "Sheetal Jain"], ["Karim", "Kareem Ali"], ["Navin", "Naveen Joshi"], ["Arav", "Aarav Mehta"], ["Vinit Das", "Vineet Das"]]) {
    const r = searchMembers(list, typed, read);
    assert.ok(r.items.some((m) => m.name === wanted), `${typed} -> ${r.items.map((m) => m.name).join(", ")}`);
  }
});

test("short forms of a name: Mohd, Md, Kr", () => {
  const list = [person("Mohammad Aarif", "A-1"), person("Ravi Kumar Singh", "A-2"), person("Ravi Singh", "A-3")];
  assert.equal(searchMembers(list, "Mohd Aarif", read).items[0]?.name, "Mohammad Aarif");
  assert.equal(searchMembers(list, "Md Aarif", read).items[0]?.name, "Mohammad Aarif");
  assert.equal(searchMembers(list, "Mohammed Aarif", read).items[0]?.name, "Mohammad Aarif");
  assert.equal(searchMembers(list, "Ravi Kr Singh", read).items[0]?.name, "Ravi Kumar Singh");
});

test("with the same score the shorter name comes first", () => {
  const list = [person("Rahul Kumar Sharma", "A-1"), person("Rahul Sharma", "A-2")];
  assert.deepEqual(searchMembers(list, "sharma rahul", read).items.map((m) => m.name), ["Rahul Sharma", "Rahul Kumar Sharma"]);
  assert.deepEqual(searchMembers(list, "rah sha", read).items.map((m) => m.name), ["Rahul Sharma", "Rahul Kumar Sharma"]);
  assert.deepEqual(searchMembers(list, "Rahull Sharma", read).items.map((m) => m.name), ["Rahul Sharma", "Rahul Kumar Sharma"]);
});

test("one word typed: the list's own order is kept, long names are not pushed back", () => {
  const list = [person("Priya Nair", "AE-0001"), person("Zoya", "AE-0002"), person("Rahul Kumar Sharma", "AE-0003")];
  assert.deepEqual(searchMembers(list, "ae", read).items.map((m) => m.name), ["Priya Nair", "Zoya", "Rahul Kumar Sharma"]);
  assert.deepEqual(searchMembers(list, "ae-000", read).items.map((m) => m.name), ["Priya Nair", "Zoya", "Rahul Kumar Sharma"]);
});

test("a lone surname does not find everyone whose name has a one-letter word", () => {
  const r = names("sharma");
  assert.ok(r.includes("Rahul Sharma") && r.includes("Priyanka Sharma"));
  assert.ok(!r.includes("Prachi S"), r.join(", "));
  assert.ok(!names("Singh").includes("Prachi S"));
});

test("a one-letter word is only used next to a word that matched", () => {
  assert.ok(names("prachi sharma").includes("Prachi S"));
  assert.ok(!names("rahul sharma").includes("Prachi S"));
});

test("slips are not looked for when something matched normally", () => {
  const r = find("Rahul");
  assert.equal(r.similar, false);
  assert.ok(r.items.every((m) => /rahul/i.test(m.name)), r.items.map((m) => m.name).join(", "));
});

test("very short words are never guessed at", () => {
  assert.deepEqual(names("zq"), []);
  assert.deepEqual(names("xyz"), []);
});

test("order: the exact name first, then names that start with it, then the rest", () => {
  const r = names("rahul");
  assert.equal(r[0], "Rahul");
  assert.ok(r.indexOf("Rahul Sharma") < r.indexOf("Sharma Rahul Kumar"), r.join(", "));
});

test("a prefix of the name beats a piece in the middle", () => {
  const list = [person("Karan Ahuja", "AE-1"), person("Sahul Kumar", "AE-2"), person("Rahul Kumar", "AE-3")];
  const r = searchMembers(list, "ahu", read).items.map((m) => m.name);
  assert.deepEqual(r, ["Karan Ahuja", "Sahul Kumar", "Rahul Kumar"], "the word that starts with it first, then the ones that only contain it");
  const s = searchMembers(list, "rah", read).items.map((m) => m.name);
  assert.deepEqual(s, ["Rahul Kumar"]);
});

test("members with the same name keep the order they came in", () => {
  const list = [person("Sam Roy", "AE-10"), person("Sam Roy", "AE-11"), person("Sam Roy", "AE-12")];
  assert.deepEqual(searchMembers(list, "sam roy", read).items.map((m) => m.member_no), ["AE-10", "AE-11", "AE-12"]);
});

test("another country code", () => {
  const list = [person("Tom Ray", "TR-1", "7911123456")];
  assert.equal(searchMembers(list, "+44 7911 123456", read, { cc: "44" }).items.length, 1);
  assert.equal(searchMembers(list, "07911 123456", read, { cc: "44" }).items.length, 1);
  assert.equal(searchMembers(list, "+44 7911", read, { cc: "44" }).items.length, 1);
});

test("members whose fields are missing or odd do not break the search", () => {
  const odd = [
    { name: "", member_no: "", phone: null },
    { name: "No Number", member_no: "NONE", phone: undefined },
    { name: "Digits Only", member_no: "12345", phone: "" },
    { name: "Strange \u0000 chars \u2028", member_no: "X-1", phone: "abc" },
  ];
  assert.doesNotThrow(() => searchMembers(odd, "no", (x) => x));
  assert.doesNotThrow(() => searchMembers(odd, "12345", (x) => x));
  assert.equal(searchMembers(odd, "12345", (x) => x).items[0].name, "Digits Only");
  assert.doesNotThrow(() => searchMembers(odd, "((((", (x) => x));
  assert.doesNotThrow(() => searchMembers(odd, "\\", (x) => x));
  assert.doesNotThrow(() => searchMembers(odd, ".*", (x) => x));
  assert.doesNotThrow(() => searchMembers(odd, "a".repeat(500), (x) => x));
});

test("a changed member is searched with the new details", () => {
  const m = person("Old Name", "AE-500", "9000000001");
  const list = [m];
  assert.equal(searchMembers(list, "old", read).items.length, 1);
  m.name = "Fresh Person";
  assert.equal(searchMembers(list, "old", read).items.length, 0);
  assert.equal(searchMembers(list, "fresh", read).items.length, 1);
});

// ---- nothing that the older search found may go missing ----
function oldSearch(list, q) {
  q = q.trim();
  const t = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  return list.filter(
    (m) =>
      m.name.toLowerCase().includes(t) ||
      m.member_no.toLowerCase().includes(t) ||
      (m.email ?? "").toLowerCase().includes(t) ||
      (digits.length >= 3 && (m.phone ?? "").replace(/\D/g, "").includes(digits)),
  );
}

test("everything the old search found is still found (random members, random searches)", () => {
  let seed = 12345;
  const rnd = (k) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k);
  const first = ["Rahul", "Priya", "Aman", "Sunita", "Mohd", "Ravi", "Kiran", "Neha", "Sam", "Zoya", "A", "K", "Dev", "O'Neil", "Anil.", "Jo-Ann"];
  const last = ["Sharma", "Verma", "Singh", "Rao", "S", "Khan", "Patel", "Gupta", "D'Souza", "", "Kumar", "B."];
  const pool = [];
  for (let i = 0; i < 400; i++) {
    const phone = rnd(5) === 0 ? "" : String(6000000000 + rnd(3999999999));
    pool.push({
      name: `${first[rnd(first.length)]} ${last[rnd(last.length)]}`.trim() + (rnd(8) === 0 ? ` ${first[rnd(first.length)]}` : ""),
      member_no: `${["AE", "GYM", "X"][rnd(3)]}-${String(rnd(5000)).padStart(4, "0")}`,
      phone: phone || null,
      whatsapp: null,
      email: rnd(3) === 0 ? `${first[rnd(first.length)].toLowerCase().replace(/\W/g, "")}${rnd(99)}@mail.example` : null,
    });
  }
  const queries = [];
  for (const m of pool) {
    const fields = [m.name, m.member_no, m.email ?? "", m.phone ?? ""];
    for (const f of fields) {
      if (f.length < 2) continue;
      const a = rnd(f.length - 1);
      const b = a + 1 + rnd(Math.min(8, f.length - a));
      queries.push(f.slice(a, b));
    }
  }
  queries.push("e-00", "ae-", "-0", ".", "o'", "a.", "k s", "(", "+91", "00", "0", "5");
  let checked = 0;
  let missing = 0;
  const examples = [];
  for (const q of queries) {
    const old = oldSearch(pool, q);
    if (old.length === 0 || q.trim() === "") continue;
    // The one deliberate difference: a single digit now means "the member with that ID", not "everyone with it somewhere".
    if (/^[\d\s+().-]+$/.test(q.trim()) && q.replace(/\D/g, "").length < 2) continue;
    const now = new Set(searchMembers(pool, q, (m) => m).items);
    checked++;
    for (const m of old) {
      if (!now.has(m)) {
        missing++;
        if (examples.length < 5) examples.push(`${JSON.stringify(q)} lost ${m.name} / ${m.member_no}`);
      }
    }
  }
  assert.equal(missing, 0, examples.join("\n"));
  console.log(`      (${checked} searches compared, ${pool.length} members)`);
});

test("speed: 5,000 members, 12 searches", () => {
  const big = [];
  for (let i = 0; i < 5000; i++) big.push(person(`Name${i} Surname${i % 97}`, `AE-${String(i).padStart(4, "0")}`, String(9000000000 + i * 7919), { email: `m${i}@x.example` }));
  const t0 = performance.now();
  for (const q of ["name12", "surname5 name7", "AE-1234", "1234", "9000", "9000007919", "+91 90000 07919", "nme12", "zzzz", "7", "surname", "a"]) searchMembers(big, q, read);
  const first = performance.now() - t0;
  const t1 = performance.now();
  for (const q of ["name12", "surname5 name7", "AE-1234", "1234", "9000", "9000007919", "+91 90000 07919", "nme12", "zzzz", "7", "surname", "a"]) searchMembers(big, q, read);
  const again = performance.now() - t1;
  console.log(`      first round ${first.toFixed(0)} ms, second round ${again.toFixed(0)} ms`);
  assert.ok(first < 2500 && again < 1500, `too slow: ${first} / ${again}`);
});

console.log(`\n${n} passed, ${failures.length} failed${failures.length ? ": " + failures.join("; ") : ""}`);
process.exit(failures.length ? 1 : 0);
