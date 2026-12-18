// Moving members in from another gym app: reads the CSV file that app exported and works out what to save
// (npm run members:import). Nothing from the website framework in here, so a command can import it.
//
// Three steps, so the preview shows exactly what the import will do:
//   readMembersCsv()  the file -> members in this app's own words (tidy names, ISO dates, money in minor units)
//   prepareImport()   those members + what the database already holds -> everything that would be saved (writes nothing)
//   writeImport()     saves it, all in ONE transaction: either every member goes in or none does
//
// What is kept: name, phone, email, gender, address (with the city), remarks (as the member's note), the plan with its
// dates and price, what was paid (as a payment) and what is still owed (as a "Payment" follow-up). The old app's
// member code becomes the member number. What is left out, on purpose: date of birth and the other things this app
// doesn't keep (it asks for none of them any more).
import type { Client, InValue } from "@libsql/client";
import { fmtMoney } from "./money";
import { addDaysStr, diffDays } from "./time";

/** Something wrong with the file as a whole (no name column, an Excel file, ...), said in plain words. */
export class ImportFileProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFileProblem";
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Reading the file

/** Reads CSV text: commas (or semicolons, or tabs), "quoted, fields", "" for a quote inside quotes, any line ending. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const firstLine = t.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delimiter = count(",") >= count(";") && count(",") >= count("\t") ? "," : count(";") >= count("\t") ? ";" : "\t";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.some((x) => x.trim() !== "")) rows.push(row); // blank lines are not rows
    row = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") {
      quoted = true;
    } else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      endRow();
    } else field += c;
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

const ALIASES = {
  code: ["code", "member no", "member no.", "member number", "member code", "member id"],
  name: ["name", "member name", "full name", "member"],
  phone: ["mobile", "mobile no", "mobile no.", "mobile number", "phone", "phone no", "phone number", "contact", "contact no", "contact number"],
  whatsapp: ["whatsapp", "whatsapp no", "whatsapp number"],
  email: ["email", "e-mail", "email id", "email address"],
  gender: ["gender", "sex"],
  address: ["address"],
  city: ["city", "town"],
  plan: ["package", "plan", "plan name", "membership", "membership plan"],
  start: ["start date", "start", "plan start", "membership start"],
  end: ["end date", "end", "plan end", "expiry date", "expiry", "expires on", "valid till", "valid until"],
  joined: ["joined on", "join date", "joining date", "date of joining", "joined"],
  paid: ["amount", "amount paid", "paid", "paid amount"],
  balance: ["balance", "balance due", "due", "due amount", "pending amount"],
  notes: ["remarks", "remark", "notes", "note", "comments"],
} satisfies Record<string, string[]>;
type Field = keyof typeof ALIASES;

const norm = (s: string) => s.replace(/^﻿/, "").trim().toLowerCase().replace(/[\s_]+/g, " ");

export type PlanPart = {
  /** The plan as the old app called it ("M3", "Male 1 year"), spaces tidied. */
  name: string;
  start: string;
  end: string;
  /** Minor units: the whole price (paid + balance). */
  price: number;
  /** Minor units. */
  paid: number;
  /** Minor units still to be paid. */
  balance: number;
};

export type SourceMember = {
  /** The row number in the file as a spreadsheet shows it (the header is row 1). */
  line: number;
  /** The old app's member code, digits only, or "". */
  code: string;
  name: string;
  phone: string;
  whatsapp: string | null;
  email: string | null;
  gender: string | null;
  address: string | null;
  notes: string | null;
  joinedOn: string;
  plan: PlanPart | null;
  /** Why the plan part of the row was left out (the member is still added). */
  planProblem: string | null;
  /** Small things worth a look: an amount that could not be read, an email that doesn't look right. */
  warnings: string[];
};

export type ReadResult = {
  rows: number;
  members: SourceMember[];
  /** Rows that cannot be added at all. */
  skipped: { line: number; name: string; why: string }[];
  /** Columns of the file that this import does not use but that hold something. */
  unusedColumns: string[];
  /** Names that were changed: [before, after]. */
  tidied: [string, string][];
};

const EDGE = /^[\s.,;:_\-–—'"`]+|[\s.,;:_\-–—]+$/g;

function titleCase(s: string): string {
  return s.replace(/\p{L}[\p{L}\p{M}'’]*/gu, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase());
}

/** A text typed all in small letters or all in capitals gets proper capitals; anything mixed is left as it is. */
function fixCase(s: string): string {
  return /\p{L}/u.test(s) && (s === s.toLowerCase() || s === s.toUpperCase()) ? titleCase(s) : s;
}

/**
 * "Rajdeep ..", "Kartik -", "PRIYA .", "shubha, s", "Prachi  S": the old app wanted a surname, so people typed dots.
 * Words that are only punctuation go, so do stray commas and dashes on the others, and a full stop at the very end;
 * the full stop of an abbreviation in the middle ("Dr. Sharma", "A. K. Singh") stays.
 */
export function tidyName(raw: string): string {
  const words = raw
    .replace(/[ ​]/g, " ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  const cleaned = words
    .map((w, i) => {
      const x = w.replace(/^[^\p{L}\p{N}]+/u, "").replace(/[,;:_\-–—]+$/u, "");
      return i === words.length - 1 ? x.replace(/\.+$/, "") : x;
    })
    .filter(Boolean);
  return fixCase(cleaned.join(" "));
}

const tidyText = (raw: string) => raw.replace(/[ ​]/g, " ").replace(/\s+/g, " ").replace(EDGE, "");

/** The plan as the old app called it, with spaces tidied and a capital first letter ("male 1 year" -> "Male 1 year"). */
export function tidyPlanName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** Digits only, without the country code or a leading 0 (the app adds the country code itself for the call/WhatsApp buttons). */
export function tidyPhone(raw: string, country: string): string {
  if (/\d[eE][+-]?\d/.test(raw)) return ""; // a number a spreadsheet turned into 9.19E+11 has lost its digits
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (country && d.length === 10 + country.length && d.startsWith(country)) d = d.slice(country.length);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}

/** The last 10 digits: two ways of typing the same number compare equal. */
const phoneKey = (p: string) => (p.length > 10 ? p.slice(-10) : p);
const nameKey = (n: string) => tidyName(n).toLowerCase();

/** Two neighbouring letters swapped ("pargat" / "pragat") or one letter more or less ("rahull" / "rahul"); not one letter replaced by another. */
function slip(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length === b.length) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  if (Math.abs(a.length - b.length) !== 1) return false;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.slice(i) === l.slice(i + 1);
}

/**
 * The same phone number and nearly the same name is most likely one person typed twice ("Saif" and "Saif K", "Pragat" and
 * "Pargat"): the first words are the same (or differ by a slip of the fingers, in a name of 5 letters or more) and a surname
 * is missing on one side or is the start of the other. Two people on one phone with clearly different names ("Rahul Sharma"
 * and "Rahul Verma", a family) are not taken for one person.
 */
export function looksLikeSamePerson(a: string, b: string): boolean {
  const [fa = "", ...ra] = nameKey(a).split(" ");
  const [fb = "", ...rb] = nameKey(b).split(" ");
  if (!fa || !fb) return false;
  if (fa !== fb && !(Math.min(fa.length, fb.length) >= 5 && slip(fa, fb))) return false;
  const x = ra.join("");
  const y = rb.join("");
  return !x || !y || x.startsWith(y) || y.startsWith(x) || (Math.min(x.length, y.length) >= 5 && slip(x, y));
}

function tidyGender(raw: string): string | null {
  const g = raw.trim().toLowerCase();
  if (g === "male" || g === "m") return "male";
  if (g === "female" || g === "f") return "female";
  if (g === "other" || g === "others" || g === "o") return "other";
  return null;
}

function tidyAddress(address: string, city: string): string | null {
  const a = fixCase(tidyText(address));
  const c = fixCase(tidyText(city));
  const parts = a && c && !a.toLowerCase().includes(c.toLowerCase()) ? [a, c] : [a || c];
  const out = parts.join(", ").trim();
  return out ? out.slice(0, 300) : null;
}

/** 13-12-2026, 13/12/2026, 13.12.2026 (day first, as in India) or 2026-12-13 -> "2026-12-13". Null when it is not a real date. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: number;
  let m: number;
  let d: number;
  let mt = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (mt) {
    d = Number(mt[1]);
    m = Number(mt[2]);
    y = Number(mt[3]);
  } else if ((mt = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(s))) {
    y = Number(mt[1]);
    m = Number(mt[2]);
    d = Number(mt[3]);
  } else return null;
  if (y < 1990 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "2000.00", "1,500", "Rs. 1500", "1500/-" -> minor units (paise). Blank = 0. Null when it cannot be read. */
export function parseMoney(raw: string): number | null {
  const s = raw.replace(/\s+/g, "");
  if (!s) return 0;
  const m = /^(?:rs\.?|inr|₹)?(\d[\d,]*(?:\.\d+)?|\.\d+)(?:\/-)?$/i.exec(s);
  if (!m) return null;
  const n = Math.round(Number(m[1]!.replace(/,/g, "")) * 100);
  return Number.isFinite(n) && n <= 1e11 ? n : null;
}

/** The plan part of one row: dates, price, what was paid. Returns the reason in words when it can't be used. */
function readPlan(
  r: { plan: string; start: string; end: string; paid: string; balance: string },
  today: string,
  warnings: string[],
): { plan: PlanPart | null; problem: string | null } {
  if (!r.start && !r.end) return { plan: null, problem: null }; // the row says nothing about a plan
  const start = parseDate(r.start);
  const end = parseDate(r.end);
  const no = (problem: string) => ({ plan: null, problem });
  if (!start) return no(r.start ? `the start date "${r.start}" can't be read` : "there is no start date");
  if (!end) return no(r.end ? `the end date "${r.end}" can't be read` : "there is no end date");
  if (end < start) return no(`the end date (${r.end}) is before the start date (${r.start})`);
  if (end > addDaysStr(today, 5 * 366)) return no(`the end date (${r.end}) is more than 5 years away, which looks like a typing mistake`);
  if (start > addDaysStr(today, 366)) return no(`the start date (${r.start}) is more than a year ahead`);

  let paid = parseMoney(r.paid);
  let balance = parseMoney(r.balance);
  if (paid === null) {
    warnings.push(`the amount "${r.paid}" can't be read, so no payment was saved`);
    paid = 0;
  }
  if (balance === null) {
    warnings.push(`the balance "${r.balance}" can't be read, so it was left out`);
    balance = 0;
  }
  return { plan: { name: tidyPlanName(r.plan) || "Custom plan", start, end, price: paid + balance, paid, balance }, problem: null };
}

export type ReadOptions = {
  /** Today in the club's timezone (YYYY-MM-DD). */
  today: string;
  /** The club's phone country code, digits only (91). */
  country: string;
};

/** Reads the file into members. Throws ImportFileProblem when the file as a whole can't be used. */
export function readMembersCsv(text: string, opts: ReadOptions): ReadResult {
  const table = parseCsv(text);
  if (table.length === 0) throw new ImportFileProblem("The file is empty.");
  if (table[0]![0]?.startsWith("PK")) {
    throw new ImportFileProblem("This looks like an Excel file (.xlsx), not a CSV. In Excel choose File, Save As, and pick CSV, then try again.");
  }
  const header = table[0]!.map(norm);
  const idx = Object.fromEntries(
    (Object.keys(ALIASES) as Field[]).map((k) => [k, header.findIndex((h) => (ALIASES[k] as readonly string[]).includes(h))]),
  ) as Record<Field, number>;
  if (idx.name < 0 || idx.phone < 0) {
    throw new ImportFileProblem(
      `The first line of the file should name its columns, including a "Name" and a "Mobile" (or "Phone") column. These are the columns I found: ${table[0]!.map((h) => h.trim()).join(", ")}.`,
    );
  }
  if (table.length < 2) throw new ImportFileProblem("The file has a header line but no members under it.");

  const data = table.slice(1);
  const usedColumns = new Set(Object.values(idx).filter((i) => i >= 0));
  const unusedColumns = table[0]!
    .map((h, i) => ({ h: h.trim(), i }))
    .filter(({ h, i }) => h && !usedColumns.has(i) && data.some((r) => (r[i] ?? "").trim() !== ""))
    .map(({ h }) => h);

  const cell = (r: string[], k: Field) => {
    const v = idx[k] >= 0 ? (r[idx[k]] ?? "").trim() : "";
    return /^'[=+\-@]/.test(v) ? v.slice(1) : v; // the app's own export marks cells that start like a formula with a '
  };

  const members: SourceMember[] = [];
  const skipped: ReadResult["skipped"] = [];
  const tidied: [string, string][] = [];
  const seen = new Map<string, number>();

  data.forEach((r, i) => {
    const line = i + 2;
    const rawName = cell(r, "name");
    const name = tidyName(rawName);
    if (name.length < 2) {
      skipped.push({ line, name: rawName || "(no name)", why: "it has no usable name" });
      return;
    }
    const phone = tidyPhone(cell(r, "phone"), opts.country);
    if (phone.length < 6 || phone.length > 15) {
      skipped.push({ line, name, why: phone ? `the phone number "${cell(r, "phone")}" doesn't look right` : "it has no phone number" });
      return;
    }
    const key = `${phoneKey(phone)}|${name.toLowerCase()}`;
    const first = seen.get(key);
    if (first !== undefined) {
      skipped.push({ line, name, why: `the same name and phone number already appear in row ${first}` });
      return;
    }
    seen.set(key, line);
    if (name !== rawName.replace(/\s+/g, " ").trim()) tidied.push([rawName.replace(/\s+/g, " ").trim(), name]);

    const warnings: string[] = [];
    const emailRaw = cell(r, "email").toLowerCase();
    const email = /^\S+@\S+\.\S+$/.test(emailRaw) ? emailRaw : null;
    if (emailRaw && !email) warnings.push(`the email "${emailRaw}" doesn't look right, so it was left out`);
    const whatsappRaw = tidyPhone(cell(r, "whatsapp"), opts.country);
    const whatsapp = whatsappRaw.length >= 6 && whatsappRaw.length <= 15 && phoneKey(whatsappRaw) !== phoneKey(phone) ? whatsappRaw : null;
    const noteRaw = cell(r, "notes").replace(/\s+/g, " ");

    const planCells = { plan: cell(r, "plan"), start: cell(r, "start"), end: cell(r, "end"), paid: cell(r, "paid"), balance: cell(r, "balance") };
    const { plan, problem } = readPlan(planCells, opts.today, warnings);
    // A plan that can't be used is not lost without a trace: what the old file said goes into the member's note.
    const lostPlan = problem
      ? `Plan from the old app, not imported (${problem}): ${[
          planCells.plan && `"${planCells.plan}"`,
          `${planCells.start || "?"} to ${planCells.end || "?"}`,
          Number(planCells.paid) > 0 && `paid ${planCells.paid}`,
          Number(planCells.balance) > 0 && `balance ${planCells.balance}`,
        ]
          .filter(Boolean)
          .join(", ")}.`
      : "";
    const noteText = [/[\p{L}\p{N}]/u.test(noteRaw) ? noteRaw : "", lostPlan].filter(Boolean).join("\n").slice(0, 1000);
    const code = cell(r, "code").replace(/\D/g, "").replace(/^0+(?=\d)/, "");

    members.push({
      line,
      code: code.length > 0 && code.length <= 9 ? code : "",
      name,
      phone,
      whatsapp,
      email,
      gender: tidyGender(cell(r, "gender")),
      address: tidyAddress(cell(r, "address"), cell(r, "city")),
      notes: noteText || null,
      joinedOn: parseDate(cell(r, "joined")) ?? plan?.start ?? opts.today,
      plan,
      planProblem: problem,
      warnings,
    });
  });

  return { rows: data.length, members, skipped, unusedColumns, tidied };
}

// ---------------------------------------------------------------------------------------------------------------
// Working out what to save

export type ClubInfo = { id: number; name: string; country_code: string; currency: string; timezone: string };

export type NewPlan = { key: string; name: string; price: number; days: number; members: number };

export type AddMember = SourceMember & { memberNo: string };

export type Prepared = {
  club: ClubInfo;
  /** Rows in the file. */
  rows: number;
  /** In the order they will be saved: the last one saved has the highest number, so the app carries on counting after it. */
  add: AddMember[];
  /** Left alone because the same person is already in the app: the same phone and the same name, or nearly the same name (`as` is how the app spells it). */
  alreadyThere: { line: number; name: string; as?: string }[];
  /** Added anyway, but the phone number belongs to someone else in the app too. */
  samePhone: { line: number; name: string; other: string }[];
  skipped: ReadResult["skipped"];
  /** Members whose old code was taken, so they got a new number. */
  renumbered: { line: number; name: string; code: string; memberNo: string }[];
  newPlans: NewPlan[];
  /** Plans that are already in the app under the same name: they are used as they are. */
  reusedPlans: string[];
  /** Plan ids of the plans above (key = plan name in lower case). */
  existingPlanIds: Map<string, number>;
  withoutPlan: { line: number; name: string; why: string | null }[];
  states: { running: number; endingSoon: number; ended: number };
  payments: { count: number; total: number };
  dues: { count: number; total: number };
  tidied: [string, string][];
  unusedColumns: string[];
  warnings: { line: number; name: string; text: string }[];
  firstNo: string;
  lastNo: string;
};

/** "Alpha Elite Gym" -> AE, or the prefix the club's numbers already have (same rule as nextMemberNo in membership-ops.ts). */
export function memberNoPrefix(clubName: string, lastNo: string | null): string {
  const m = lastNo ? /^(.*?)-(\d+)$/.exec(lastNo) : null;
  return m
    ? m[1]!
    : clubName
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "M";
}

/** How many days a plan lasts, when its name says so ("M3", "F6", "13month", "male 1 year", "Male 3 add10", "CP 3"). */
export function daysFromName(name: string): number | null {
  const n = name.trim().toLowerCase();
  const months = (mo: number) => Math.round((mo * 365) / 12);
  let m: RegExpExecArray | null;
  if ((m = /(\d{1,2})\s*(?:years?|yrs?)\b/.exec(n))) return Number(m[1]) * 365;
  if ((m = /^(?:male|female|[mf])?\s*(\d{1,2})\s*(?:months?)?\s*add\s*(\d{1,3})$/.exec(n))) return months(Number(m[1])) + Number(m[2]);
  if ((m = /(\d{1,2})\s*(?:months?|mos?|m)\b/.exec(n))) return months(Number(m[1]));
  if ((m = /^(?:[mf]|cp)\s*(\d{1,2})$/.exec(n))) return months(Number(m[1]));
  return null;
}

function mostCommon(nums: number[]): number {
  const count = new Map<number, number>();
  nums.forEach((x) => count.set(x, (count.get(x) ?? 0) + 1));
  return [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0;
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

/** Price: what most people paid in full. Length: from the plan's name when it says, else from the dates. */
function planDefaults(name: string, parts: PlanPart[]): { price: number; days: number } {
  const prices = parts.map((p) => p.price).filter((x) => x > 0);
  const lengths = parts.map((p) => diffDays(p.end, p.start) + 1).filter((d) => d <= 430);
  const days = daysFromName(name) ?? median(lengths) ?? 30;
  return { price: mostCommon(prices), days: Math.min(3650, Math.max(1, days)) };
}

const pad = (n: number) => String(n).padStart(4, "0");

/** Reads what the database already holds and works out everything the import would save. Writes nothing. */
export async function prepareImport(db: Client, club: ClubInfo, read: ReadResult, today: string): Promise<Prepared> {
  const [plansRes, membersRes] = await Promise.all([
    db.execute({ sql: "SELECT id, name FROM plans WHERE club_id = ?", args: [club.id] }),
    db.execute({ sql: "SELECT member_no, name, phone FROM members WHERE club_id = ? ORDER BY id", args: [club.id] }),
  ]);

  const have = new Set<string>();
  const byPhone = new Map<string, string[]>();
  for (const r of membersRes.rows) {
    const p = phoneKey(String(r[2] ?? "").replace(/\D/g, ""));
    have.add(`${p}|${nameKey(String(r[1]))}`);
    if (p) byPhone.set(p, [...(byPhone.get(p) ?? []), String(r[1])]);
  }

  const alreadyThere: Prepared["alreadyThere"] = [];
  const samePhone: Prepared["samePhone"] = [];
  const fresh: SourceMember[] = [];
  for (const m of read.members) {
    if (have.has(`${phoneKey(m.phone)}|${nameKey(m.name)}`)) {
      alreadyThere.push({ line: m.line, name: m.name });
      continue;
    }
    const sharing = byPhone.get(phoneKey(m.phone)) ?? [];
    // The same phone and nearly the same name ("Saif" in the app, "Saif K" in the file): the same person typed twice.
    const twin = sharing.find((other) => looksLikeSamePerson(other, m.name));
    if (twin) {
      alreadyThere.push({ line: m.line, name: m.name, as: twin });
      continue;
    }
    if (sharing[0]) samePhone.push({ line: m.line, name: m.name, other: sharing[0] });
    fresh.push(m);
  }

  // Member numbers: the old code, in this club's own style (AE-1674), unless that number is taken.
  const used = new Set(membersRes.rows.map((r) => String(r[0])));
  const lastNo = membersRes.rows.length ? String(membersRes.rows[membersRes.rows.length - 1]![0]) : null;
  const prefix = memberNoPrefix(club.name, lastNo);
  const byCode = [...fresh].sort((a, b) => (a.code ? Number(a.code) : Infinity) - (b.code ? Number(b.code) : Infinity) || a.line - b.line);
  const kept: AddMember[] = [];
  const later: SourceMember[] = [];
  for (const m of byCode) {
    const no = m.code ? `${prefix}-${pad(Number(m.code))}` : null;
    if (no && !used.has(no)) {
      used.add(no);
      kept.push({ ...m, memberNo: no });
    } else later.push(m);
  }
  const prefixed = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`);
  let next = 1 + Math.max(0, ...[...used].map((u) => Number(prefixed.exec(u)?.[1] ?? 0)));
  const renumbered: Prepared["renumbered"] = [];
  const add: AddMember[] = [...kept];
  for (const m of later) {
    while (used.has(`${prefix}-${pad(next)}`)) next++;
    const memberNo = `${prefix}-${pad(next)}`;
    used.add(memberNo);
    add.push({ ...m, memberNo });
    if (m.code) renumbered.push({ line: m.line, name: m.name, code: m.code, memberNo });
  }

  // Plans: one per distinct plan name. A plan the app already has under that name is used as it is.
  const existingPlanIds = new Map(plansRes.rows.map((r) => [String(r[1]).trim().toLowerCase(), Number(r[0])] as const));
  const groups = new Map<string, { name: string; parts: PlanPart[] }>();
  for (const m of add) {
    if (!m.plan) continue;
    const key = m.plan.name.toLowerCase();
    const g = groups.get(key) ?? { name: m.plan.name, parts: [] };
    g.parts.push(m.plan);
    groups.set(key, g);
  }
  const newPlans: NewPlan[] = [];
  const reusedPlans: string[] = [];
  for (const [key, g] of groups) {
    if (existingPlanIds.has(key)) reusedPlans.push(g.name);
    else newPlans.push({ key, name: g.name, members: g.parts.length, ...planDefaults(g.name, g.parts) });
  }
  newPlans.sort((a, b) => b.members - a.members || a.name.localeCompare(b.name));

  const states = { running: 0, endingSoon: 0, ended: 0 };
  const payments = { count: 0, total: 0 };
  const dues = { count: 0, total: 0 };
  const withoutPlan: Prepared["withoutPlan"] = [];
  const warnings: Prepared["warnings"] = [];
  for (const m of add) {
    m.warnings.forEach((text) => warnings.push({ line: m.line, name: m.name, text }));
    if (!m.plan) {
      withoutPlan.push({ line: m.line, name: m.name, why: m.planProblem });
      continue;
    }
    const left = diffDays(m.plan.end, today);
    if (left < 0) states.ended++;
    else if (left <= 7) states.endingSoon++;
    else states.running++;
    if (m.plan.paid > 0) {
      payments.count++;
      payments.total += m.plan.paid;
    }
    if (m.plan.balance > 0) {
      dues.count++;
      dues.total += m.plan.balance;
    }
  }

  return {
    club,
    rows: read.rows,
    add,
    alreadyThere,
    samePhone,
    skipped: read.skipped,
    renumbered,
    newPlans,
    reusedPlans,
    existingPlanIds,
    withoutPlan,
    states,
    payments,
    dues,
    tidied: read.tidied,
    unusedColumns: read.unusedColumns,
    warnings,
    firstNo: add[0]?.memberNo ?? "",
    lastNo: add[add.length - 1]?.memberNo ?? "",
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The preview, in plain words (plain ASCII, so an old Windows console shows it right)

const rupees = (minor: number, currency: string) =>
  `${currency === "INR" ? "Rs" : currency} ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(minor / 100)}`;

const people = (n: number) => `${n} ${n === 1 ? "member" : "members"}`;

function list<T>(items: T[], show: (x: T) => string, max = 12): string[] {
  const out = items.slice(0, max).map((x) => `    ${show(x)}`);
  if (items.length > max) out.push(`    ...and ${items.length - max} more`);
  return out;
}

export function previewLines(p: Prepared): string[] {
  const money = (m: number) => rupees(m, p.club.currency);
  const L: string[] = [];
  L.push(`Gym: ${p.club.name}`, `Rows in the file: ${p.rows}`, "");

  if (p.add.length === 0) {
    L.push("There is nothing new to add.");
  } else {
    L.push(`Will be added: ${people(p.add.length)}, numbered ${p.firstNo} to ${p.lastNo}. The old codes are kept as the member numbers.`);
    const withPlan = p.add.length - p.withoutPlan.length;
    L.push(
      `  ${withPlan} with a plan (${p.states.running} running, ${p.states.endingSoon} ending within a week, ${p.states.ended} already ended), ${p.withoutPlan.length} without one.`,
    );
    L.push(`  ${p.payments.count} payments, together ${money(p.payments.total)}. They are dated by each plan's start date and saved as cash, because the file doesn't say how they were paid.`);
    if (p.dues.count > 0) {
      L.push(`  ${p.dues.count} members still owe money, together ${money(p.dues.total)}. Each gets an open follow-up called "Payment", due today.`);
    }
    if (p.newPlans.length > 0) {
      L.push("", `${p.newPlans.length} new plans will be created, so these people can be renewed on them (change the price or length any time on the Plans page):`);
      L.push(...list(p.newPlans, (x) => `${x.name}: ${money(x.price)}, ${x.days} days (${people(x.members)})`, 20));
    }
    if (p.reusedPlans.length > 0) L.push("", `Plans the app already has, used as they are: ${p.reusedPlans.join(", ")}.`);
  }
  const exact = p.alreadyThere.filter((x) => !x.as);
  if (exact.length > 0) L.push("", `Already in the app (same name and phone), so left alone: ${exact.length}`);

  const look: string[] = [];
  if (p.skipped.length > 0) {
    look.push(`  Not added at all (${p.skipped.length}):`, ...list(p.skipped, (x) => `row ${x.line}, ${x.name}: ${x.why}`));
  }
  if (p.renumbered.length > 0) {
    look.push(`  Their old code was already taken, so they got a new number (${p.renumbered.length}):`, ...list(p.renumbered, (x) => `row ${x.line}, ${x.name}: code ${x.code} -> ${x.memberNo}`));
  }
  const noPlan = p.withoutPlan.filter((x) => x.why);
  if (noPlan.length > 0) {
    look.push(`  Added without a plan, because something about it looked wrong (add the plan by hand on the member's page) (${noPlan.length}):`, ...list(noPlan, (x) => `row ${x.line}, ${x.name}: ${x.why}`));
  }
  const spelledOtherwise = p.alreadyThere.filter((x) => x.as);
  if (spelledOtherwise.length > 0) {
    look.push(
      `  Left alone, because the same phone number is already in the app under a nearly identical name, most likely the same person spelled differently. If they are different people, add them by hand (${spelledOtherwise.length}):`,
      ...list(spelledOtherwise, (x) => `row ${x.line}, ${x.name} (in the app as ${x.as})`),
    );
  }
  if (p.samePhone.length > 0) {
    look.push(`  Added, but the phone number is also used by someone else in the app (${p.samePhone.length}):`, ...list(p.samePhone, (x) => `row ${x.line}, ${x.name} (shares with ${x.other})`));
  }
  if (p.warnings.length > 0) {
    look.push(`  Small things (${p.warnings.length}):`, ...list(p.warnings, (x) => `row ${x.line}, ${x.name}: ${x.text}`));
  }
  if (look.length > 0) L.push("", "Worth a look:", ...look);

  if (p.tidied.length > 0) {
    const [a, b] = p.tidied[0]!;
    L.push("", `Names tidied: ${p.tidied.length} (stray dots and dashes taken out, capital letters fixed). For example "${a}" becomes "${b}".`);
  }
  if (p.unusedColumns.length > 0) {
    L.push("", `Columns in the file that are not used (this app doesn't keep them): ${p.unusedColumns.join(", ")}.`);
  }
  return L;
}

// ---------------------------------------------------------------------------------------------------------------
// Saving

export type Written = { members: number; plans: number; memberships: number; payments: number; followups: number; stamp: string };

type Stmt = { sql: string; args: InValue[] };

/**
 * Saves what prepareImport() worked out, in ONE write transaction: if anything fails, nothing is saved. Everything in one
 * import carries the same created_at stamp, which is how it could be found again.
 * Sends no texts and no emails: it writes straight to the tables, not through the "add member" screen.
 */
export async function writeImport(db: Client, p: Prepared, today: string): Promise<Written> {
  const stamp = new Date().toISOString();
  const { club } = p;
  const money = (m: number) => fmtMoney(m, club.currency);
  const tx = await db.transaction("write");
  try {
    const top = (await tx.execute("SELECT (SELECT COALESCE(MAX(id), 0) FROM plans), (SELECT COALESCE(MAX(id), 0) FROM members), (SELECT COALESCE(MAX(id), 0) FROM memberships)")).rows[0]!;
    let planId = Number(top[0]);
    let memberId = Number(top[1]);
    let membershipId = Number(top[2]);

    const stmts: Stmt[] = [];
    const planIds = new Map(p.existingPlanIds);
    for (const np of p.newPlans) {
      planId++;
      planIds.set(np.key, planId);
      stmts.push({
        sql: "INSERT INTO plans (id, club_id, name, description, price, duration_days, active, created_at) VALUES (?,?,?,NULL,?,?,1,?)",
        args: [planId, club.id, np.name, np.price, np.days, stamp],
      });
    }

    let memberships = 0;
    let payments = 0;
    let followups = 0;
    for (const m of p.add) {
      memberId++;
      stmts.push({
        sql: `INSERT INTO members (id, club_id, member_no, name, phone, whatsapp, email, gender, address, notes, joined_on, created_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [memberId, club.id, m.memberNo, m.name, m.phone, m.whatsapp, m.email, m.gender, m.address, m.notes, m.joinedOn, stamp],
      });
      if (!m.plan) continue;
      membershipId++;
      memberships++;
      const note =
        `Added from the old gym app${m.code ? ` (code ${m.code})` : ""}.` + (m.plan.balance > 0 ? ` Balance still to pay: ${money(m.plan.balance)}.` : "");
      stmts.push({
        sql: `INSERT INTO memberships (id, club_id, member_id, plan_id, plan_name, status, start_date, end_date, price, note, created_at)
              VALUES (?,?,?,?,?,'active',?,?,?,?,?)`,
        args: [membershipId, club.id, memberId, planIds.get(m.plan.name.toLowerCase()) ?? null, m.plan.name, m.plan.start, m.plan.end, m.plan.price, note, stamp],
      });
      if (m.plan.paid > 0) {
        payments++;
        stmts.push({
          sql: `INSERT INTO payments (club_id, member_id, membership_id, amount, kind, method, status, paid_on, note, created_at)
                VALUES (?,?,?,?,'new','cash','paid',?,?,?)`,
          args: [club.id, memberId, membershipId, m.plan.paid, m.plan.start, "Added from the old gym app", stamp],
        });
      }
      if (m.plan.balance > 0) {
        followups++;
        stmts.push({
          sql: "INSERT INTO followups (club_id, member_id, reason, note, due_on, created_at) VALUES (?,?,'payment',?,?,?)",
          args: [
            club.id,
            memberId,
            `Balance still to pay: ${money(m.plan.balance)} (plan price ${money(m.plan.price)}, paid ${money(m.plan.paid)}). From the old gym app.`,
            today,
            stamp,
          ],
        });
      }
    }

    for (let i = 0; i < stmts.length; i += 150) await tx.batch(stmts.slice(i, i + 150));
    await tx.commit();
    return { members: p.add.length, plans: p.newPlans.length, memberships, payments, followups, stamp };
  } catch (e) {
    await tx.rollback().catch(() => {});
    throw e;
  } finally {
    tx.close();
  }
}
