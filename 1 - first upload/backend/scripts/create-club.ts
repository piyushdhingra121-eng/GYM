// Creates a real club with an owner account (no demo data):
//   npm run club:create
// With no details it asks for them one at a time (the password is typed hidden, so it never shows on screen or in the
// shell history). The details can also be given up front:
//   npm run club:create -- --name "My Gym" --email owner@mygym.com --password "8+ characters"
// Optional: --owner "Your Name" --country 91 --currency INR --timezone Asia/Kolkata
import { passwordProblem, validEmail } from "../src/club-rules";
import { databaseSetupProblem } from "../src/paths";
import { askClubDetails, GaveUp } from "./club-questions";
import { describeDatabase, loadEnv } from "./load-env";
import { Cancelled } from "./prompt";

loadEnv(); // so the club is created in the database named in .env.local (for example your Turso one)
process.env.AUTO_SEED = "false"; // never add demo data while setting up a real club

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  // First, so nobody types a password only to be told the database isn't connected (e.g. a Turso address with no token yet).
  const problem = databaseSetupProblem();
  if (problem) {
    console.error(`Nothing was created. ${problem}`);
    console.error("Tip: run npm run db:check first. It tests the address and the token without changing anything.");
    process.exit(1);
  }

  const country = (arg("country") ?? "91").replace(/\D/g, "");
  const currency = (arg("currency") ?? "INR").toUpperCase();
  const timezone = arg("timezone") ?? "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    console.error(`Unknown timezone "${timezone}". Try something like Asia/Kolkata.`);
    process.exit(1);
  }

  let name = arg("name")?.trim();
  let email = arg("email")?.trim().toLowerCase();
  let password = arg("password");
  let owner = arg("owner")?.trim();
  const passwordFromCommandLine = password !== undefined && passwordProblem(password) === null;

  // Something is missing and a person is at the keyboard: ask for it, one question at a time.
  if ((!name || !email || !validEmail(email) || !passwordFromCommandLine) && process.stdin.isTTY) {
    console.log("Let's create your club. Nothing is saved until you have answered everything.\n");
    ({ name, owner, email, password } = await askClubDetails({ name, owner, email, password }));
    console.log("");
  }

  if (!name || !email || !password || passwordProblem(password) || !validEmail(email)) {
    console.error(
      "Usage: npm run club:create   (it asks for the details one at a time)\n" +
        '   or: npm run club:create -- --name "My Gym" --email owner@mygym.com --password "8+ characters" ' +
        '[--owner "Your Name"] [--country 91] [--currency INR] [--timezone Asia/Kolkata]',
    );
    process.exit(1);
  }
  owner = owner || "Owner";

  console.log(`Creating the club in ${describeDatabase()}.`);
  // Imported only now, after loadEnv() and AUTO_SEED above, so it opens the database named in .env.local.
  // The same function the "Set up your gym" form on the sign-in page uses; it saves everything or nothing.
  const { createClubWithOwner } = await import("../src/club-setup");
  const { slug } = await createClubWithOwner({ name, owner, email, password, country, currency, timezone });

  console.log(`Created "${name}" (${slug}). Sign in at /login as ${email}.`);
  console.log(
    "Next: add your plans under Plans, then add members." +
      (passwordFromCommandLine ? " The password was typed on the command line, so it is in your shell history: change it in Settings after signing in." : ""),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    if (e instanceof Cancelled) console.log("Cancelled. Nothing was created.");
    else if (e instanceof GaveUp) console.error(e.message);
    else console.error(e);
    process.exit(1);
  });
