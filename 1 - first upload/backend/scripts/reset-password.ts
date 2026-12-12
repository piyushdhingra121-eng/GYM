// Gives a staff account a new password, for example when the owner forgot theirs:
//   npm run password:reset
// It says which database it is looking in, finds the account (it asks which one only when there are several) and asks
// for the new password twice. The password is typed hidden, so it never shows on screen or in the shell history. It can
// also change the email you sign in with (press Enter to keep it). Nothing else is touched.
// The database is the one named in .env.local (for example your Turso one), the same one your website uses, so the new
// password works on the website straight away and there is nothing to upload or deploy afterwards.
// Optional: --email you@yourgym.com picks the account without asking.
import { DEMO_PASSWORD } from "../src/demo";
import { MIN_PASSWORD, passwordProblem, validEmail } from "../src/club-rules";
import { databaseSetupProblem } from "../src/paths";
import type { StaffAccount } from "../src/staff-password";
import { describeDatabase, loadEnv } from "./load-env";
import { ask, askHidden, Cancelled } from "./prompt";

loadEnv(); // so the change is made in the database named in .env.local (for example your Turso one)
process.env.AUTO_SEED = "false"; // never add demo data while fixing a real login

const TRIES = 3;

/** Three unusable answers in a row (or a name that matches nobody): stop, with a message that is already in plain words. */
class GaveUp extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GaveUp";
  }
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const describe = (a: StaffAccount) => `${a.name} (${a.role} of ${a.club}), signs in with ${a.email}${a.active ? "" : "  [switched off]"}`;

async function chooseAccount(accounts: StaffAccount[]): Promise<StaffAccount> {
  const wanted = arg("email")?.trim().toLowerCase();
  if (wanted) {
    const found = accounts.find((a) => a.email.trim().toLowerCase() === wanted);
    if (found) return found;
    throw new GaveUp(`No account signs in with ${wanted}. Nothing was changed. These accounts are in the database:\n${accounts.map((a) => `  ${describe(a)}`).join("\n")}`);
  }
  if (accounts.length === 1) return accounts[0]!;
  console.log("These accounts are in the database:");
  accounts.forEach((a, i) => console.log(`  ${i + 1}. ${describe(a)}`));
  for (let i = 0; i < TRIES; i++) {
    const n = Number((await ask("Which one? Type its number: ")).trim());
    const picked = Number.isInteger(n) ? accounts[n - 1] : undefined;
    if (picked) return picked;
    console.log(`Please type a number from 1 to ${accounts.length}.`);
  }
  throw new GaveUp(`No usable answer after ${TRIES} tries, so nothing was changed. Run the command again when you are ready.`);
}

/** Enter (or the same email) keeps the email: the answer is then undefined. */
async function askNewEmail(current: string): Promise<string | undefined> {
  for (let i = 0; i < TRIES; i++) {
    const answer = (await ask(`Email to sign in with (press Enter to keep ${current}): `)).trim().toLowerCase();
    if (!answer || answer === current.trim().toLowerCase()) return undefined;
    if (validEmail(answer)) return answer;
    console.log("That doesn't look like an email address. Please try again, or press Enter to keep the old one.");
  }
  throw new GaveUp(`No usable email after ${TRIES} tries, so nothing was changed. Run the command again when you are ready.`);
}

async function askNewPassword(): Promise<string> {
  for (let i = 0; i < TRIES; i++) {
    const first = await askHidden(`Type the new password, at least ${MIN_PASSWORD} characters (nothing shows while you type): `);
    const problem =
      passwordProblem(first) ??
      (first === DEMO_PASSWORD ? "That is the practice password. It is written in your project's code, so anyone could guess it. Please choose another one." : null);
    if (problem) {
      console.log(problem);
      continue;
    }
    const again = await askHidden("Type the same password once more: ");
    if (again !== first) {
      console.log("The two didn't match, so let's do the password again.");
      continue;
    }
    console.log(`Password accepted (${first.length} characters).`);
    return first;
  }
  throw new GaveUp(`The password wasn't set after ${TRIES} tries, so nothing was changed. Run the command again when you are ready.`);
}

async function main() {
  // First, so nobody types a password only to be told the database isn't connected (e.g. a Turso address with no token yet).
  const problem = databaseSetupProblem();
  if (problem) {
    console.error(`Nothing was changed. ${problem}`);
    console.error("Tip: run npm run db:check first. It tests the address and the token without changing anything.");
    process.exit(1);
  }

  // Imported only now, after loadEnv() and AUTO_SEED above, so it opens the database named in .env.local.
  const { changeStaffLogin, listStaffAccounts, LoginChangeProblem } = await import("../src/staff-password");
  console.log(`Looking in ${describeDatabase()}.\n`);

  let accounts: StaffAccount[];
  try {
    accounts = await listStaffAccounts();
  } catch (e) {
    throw new GaveUp(`Could not read the accounts: ${e instanceof Error ? e.message : e}\nTip: run npm run db:check. It tests the connection without changing anything.`);
  }
  if (accounts.length === 0) {
    throw new GaveUp("There are no accounts in this database yet, so there is no password to change. Create your gym first: npm run club:create");
  }

  const account = await chooseAccount(accounts);
  console.log(`Account: ${describe(account)}`);
  if (!account.active) console.log("This account is switched off, so it can't sign in until the owner switches it back on in Settings.");
  if (account.email.toLowerCase().endsWith("@alphaelite.test")) {
    console.log("Tip: that email is the practice one, written in your project's code. If your site is public, you may prefer your own email: you can type it below.");
  }

  const yes = (await ask("\nSet a new password for this account? Type yes to continue: ")).trim().toLowerCase();
  if (yes !== "yes" && yes !== "y") {
    console.log("Nothing was changed.");
    return;
  }

  const newEmail = await askNewEmail(account.email);
  const password = await askNewPassword();

  try {
    const done = await changeStaffLogin(account.id, { password, email: newEmail });
    console.log(`\nDone. The login for ${account.name} is changed.`);
    console.log(`Sign in with the email ${done.email} and the password you just typed.`);
    console.log("Wrong tries written down for this email were cleared too, so the sign-in lock is not in the way.");
    console.log("Anyone who is already signed in as this account stays signed in until their sign-in runs out (up to 14 days).");
  } catch (e) {
    if (e instanceof LoginChangeProblem) throw new GaveUp(`${e.message} Nothing was changed. Run the command again when you are ready.`);
    throw e;
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    if (e instanceof Cancelled) console.log("Cancelled. Nothing was changed.");
    else if (e instanceof GaveUp) console.error(e.message);
    else console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
