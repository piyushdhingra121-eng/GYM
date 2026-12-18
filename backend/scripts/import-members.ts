// Brings your members in from another gym app's CSV export:
//   npm run members:import
// It finds the file (or asks for it), shows what it would do, and changes nothing until you type yes. Run it twice and
// the second time it finds everyone already there and adds nobody.
//   npm run members:import -- --dry-run                          only show what it would do
//   npm run members:import -- "C:\path\members.csv"              use this file
//   npm run members:import -- "C:\path\members.csv" --club "Alpha Elite Gym"      when the database holds several gyms
// The database is the one named in .env.local (for example your Turso one), the same one your website uses, so the
// members are on the website straight away and there is nothing to upload or deploy afterwards.
// It writes straight to the database, so it sends no texts and no emails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { databaseSetupProblem } from "../src/paths";
import { describeDatabase, loadEnv } from "./load-env";
import { ask, Cancelled } from "./prompt";

loadEnv(); // so the members go into the database named in .env.local (for example your Turso one)
process.env.AUTO_SEED = "false"; // never add demo data while working with a real gym

const TRIES = 3;

/** Something to tell the person in plain words before stopping. Nothing has been changed. */
class GaveUp extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GaveUp";
  }
}

const args = process.argv.slice(2);
const flagValue = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i > -1 ? args[i + 1] : undefined;
};
const dryRun = args.includes("--dry-run");
const positional = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--club");

/** A path pasted or dragged into the window: PowerShell may wrap it in quotes, or put "& " in front. */
const cleanPath = (s: string) => s.trim().replace(/^&\s*/, "").replace(/^["']|["']$/g, "").trim();

/** The newest members*.csv in the Downloads folder, where a browser puts an export. */
function newestDownload(): string | null {
  const dir = path.join(os.homedir(), "Downloads");
  try {
    const found = fs
      .readdirSync(dir)
      .filter((n) => /^members.*\.csv$/i.test(n))
      .map((n) => path.join(dir, n))
      .map((f) => ({ f, t: fs.statSync(f).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    return found[0]?.f ?? null;
  } catch {
    return null;
  }
}

async function chooseFile(): Promise<string> {
  if (positional[0]) return cleanPath(positional[0]);
  const found = newestDownload();
  if (found) {
    console.log(`I found this file in your Downloads folder:\n  ${found}`);
    const answer = cleanPath(await ask("Use it? Press Enter for yes, or drag another CSV file into this window and press Enter: "));
    return answer || found;
  }
  const answer = cleanPath(await ask("Which CSV file? Drag it into this window (or type where it is) and press Enter: "));
  if (!answer) throw new GaveUp("No file was given, so nothing was changed.");
  return answer;
}

function decode(buf: Buffer): string {
  const utf8 = buf.toString("utf8");
  // A file saved by an older Excel is not UTF-8: read it as Windows text instead of showing broken letters.
  return utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(buf) : utf8;
}

type Club = { id: number; name: string; slug: string; country_code: string; currency: string; timezone: string };

async function chooseClub(clubs: Club[]): Promise<Club> {
  if (clubs.length === 0) {
    throw new GaveUp("There is no gym in this database yet, so there is nowhere to put the members. Create your gym first (the form on the sign-in page, or npm run club:create). Nothing was changed.");
  }
  const wanted = flagValue("club")?.trim().toLowerCase();
  if (wanted) {
    const exact = clubs.filter((c) => c.name.toLowerCase() === wanted || c.slug === wanted);
    const hits = exact.length ? exact : clubs.filter((c) => c.name.toLowerCase().includes(wanted));
    if (hits.length === 1) return hits[0]!;
    throw new GaveUp(`${hits.length ? "More than one gym matches" : "No gym matches"} "${flagValue("club")}". Nothing was changed. These gyms are in the database: ${clubs.map((c) => c.name).join(", ")}.`);
  }
  if (clubs.length === 1) return clubs[0]!;
  console.log("These gyms are in the database:");
  clubs.forEach((c, i) => console.log(`  ${i + 1}. ${c.name}`));
  for (let i = 0; i < TRIES; i++) {
    const n = Number((await ask("Which one should the members go into? Type its number: ")).trim());
    const picked = Number.isInteger(n) ? clubs[n - 1] : undefined;
    if (picked) return picked;
    console.log(`Please type a number from 1 to ${clubs.length}.`);
  }
  throw new GaveUp(`No usable answer after ${TRIES} tries, so nothing was changed. Run the command again when you are ready.`);
}

async function main() {
  // First, so nobody waits through questions only to be told the database isn't connected (e.g. a Turso address with no token yet).
  const problem = databaseSetupProblem();
  if (problem) {
    console.error(`Nothing was changed. ${problem}`);
    console.error("Tip: run npm run db:check first. It tests the address and the token without changing anything.");
    process.exit(1);
  }

  console.log(`Looking in ${describeDatabase()}.`);

  const file = await chooseFile();
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new GaveUp(`I can't find a file at ${file}. Nothing was changed. Check the spelling, or drag the file into this window.`);
  }
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 2).toString("latin1") === "PK") {
    throw new GaveUp("That is an Excel file (.xlsx), not a CSV. In Excel choose File, Save As, pick CSV, and use that file. Nothing was changed.");
  }

  // Imported only now, after loadEnv() and AUTO_SEED above, so they open the database named in .env.local.
  const { getDb } = await import("../src/db");
  const { todayStr } = await import("../src/time");
  const { ImportFileProblem, prepareImport, previewLines, readMembersCsv, writeImport } = await import("../src/members-import");

  let db;
  let clubs: Club[];
  try {
    db = await getDb();
    const res = await db.execute("SELECT id, name, slug, country_code, currency, timezone FROM clubs ORDER BY id");
    clubs = res.rows.map((r) => ({ id: Number(r[0]), name: String(r[1]), slug: String(r[2]), country_code: String(r[3]), currency: String(r[4]), timezone: String(r[5]) }));
  } catch (e) {
    throw new GaveUp(`Could not read the database: ${e instanceof Error ? e.message : e}\nTip: run npm run db:check. It tests the connection without changing anything.`);
  }
  const club = await chooseClub(clubs);
  const today = todayStr(club.timezone);

  console.log(`\nFile: ${file}`);
  let read;
  try {
    read = readMembersCsv(decode(buf), { today, country: club.country_code });
  } catch (e) {
    if (e instanceof ImportFileProblem) throw new GaveUp(`${e.message} Nothing was changed.`);
    throw e;
  }
  const prepared = await prepareImport(db, club, read, today);

  console.log("");
  previewLines(prepared).forEach((line) => console.log(line));

  if (prepared.add.length === 0) {
    console.log("\nNothing was changed.");
    return;
  }
  if (dryRun) {
    console.log("\nThat was only a preview (--dry-run). Nothing was changed.");
    return;
  }

  const n = prepared.add.length;
  const yes = (await ask(`\nAdd ${n} ${n === 1 ? "member" : "members"} to ${club.name} in ${describeDatabase()}? Type yes to continue: `)).trim().toLowerCase();
  if (yes !== "yes" && yes !== "y") {
    console.log("Nothing was changed.");
    return;
  }

  console.log("\nSaving. Either everyone is saved or nobody is, so a failure leaves the database as it was...");
  let done;
  try {
    done = await writeImport(db, prepared, today);
  } catch (e) {
    throw new GaveUp(`Nothing was saved, because of this problem: ${e instanceof Error ? e.message : e}\nThe database is exactly as it was. You can run the command again once it is fixed.`);
  }
  console.log(`\nDone. Added ${done.members} members, ${done.plans} new plans, ${done.memberships} memberships, ${done.payments} payments and ${done.followups} follow-ups.`);
  console.log("Open your website, sign in and look at Members (and Follow-ups, for the unpaid balances). Nothing was sent to anyone: no texts and no emails.");
  console.log("Running this command again with the same file adds nobody twice: it finds them already there.");
  console.log(`For the record: everything from this import carries the time stamp ${done.stamp}.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    if (e instanceof Cancelled) console.log("Cancelled. Nothing was changed.");
    else if (e instanceof GaveUp) console.error(e.message);
    else console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
