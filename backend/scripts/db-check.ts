// Checks the database the app is set up to use:  npm run db:check
// It reads .env.local, so it tests exactly what the app will use. It makes no lasting change (the saving and
// transaction tests use a scratch table that is removed again) and it never prints the token.
import { createClient, type Client } from "@libsql/client";
import { databaseToken, databaseUrl, ensureDbFolder, isTursoUrl } from "../src/paths";
import { SCHEMA } from "../src/schema";
import { explain, locationOf } from "../src/db-explain";
import { describeDatabase, loadEnv } from "./load-env";

loadEnv();

async function main() {
  const url = databaseUrl();
  const token = databaseToken();
  const hosted = !url.startsWith("file:");

  console.log(`Database: ${describeDatabase()}`);
  const where = hosted ? locationOf(url) : undefined;
  if (where) console.log(`Location: ${where}`);
  const tokenMissing = isTursoUrl(url) && !token;
  if (tokenMissing) console.log("Warning: DATABASE_AUTH_TOKEN is empty. Turso refuses connections without one.");

  let client: Client | undefined;
  try {
    ensureDbFolder(url); // same as the app: a fresh copy of the project has no data folder yet
    client = createClient({ url, authToken: token });
    const started = Date.now();
    await client.execute("SELECT 1");
    const first = Date.now() - started;
    const next = Date.now();
    for (let i = 0; i < 3; i++) await client.execute("SELECT 1");
    const each = Math.round((Date.now() - next) / 3);
    console.log(`Connected. The first answer took ${first} ms, then about ${each} ms per question.`);
    if (hosted) {
      console.log(
        each <= 100
          ? "Speed: good. The database is close to this computer."
          : "Speed: slow. Every page asks the database several questions, so keep the database in the same part of the world as the app (Mumbai for India).",
      );
    }

    // Saving: the app needs to write, and a read-only token would only fail later with a confusing error.
    try {
      await client.batch(
        [
          "DROP TABLE IF EXISTS zz_connection_check",
          "CREATE TABLE zz_connection_check (x INTEGER)",
          "INSERT INTO zz_connection_check VALUES (1)",
          "SELECT x FROM zz_connection_check",
          "DROP TABLE zz_connection_check",
        ],
        "write",
      );
      console.log("Saving: works (a test entry was saved and removed again).");
    } catch (e) {
      console.log(`Saving: FAILED. The database can be read but not written to (${e instanceof Error ? e.message : e}).`);
      if (hosted) console.log("If the token was made with the read-only option, make a new one without it.");
      process.exitCode = 1;
    }

    // Creating your gym (the form on the sign-in page, and npm run club:create) saves everything in one transaction,
    // all of it or none of it. Try that kind of transaction here with a scratch table, then undo it.
    try {
      const tx = await client.transaction("write");
      try {
        await tx.execute("DROP TABLE IF EXISTS zz_transaction_check");
        await tx.execute("CREATE TABLE zz_transaction_check (x INTEGER)");
        await tx.execute("INSERT INTO zz_transaction_check VALUES (1)");
        await tx.batch(["INSERT INTO zz_transaction_check VALUES (2)"]);
        const inside = Number((await tx.execute("SELECT COUNT(*) FROM zz_transaction_check")).rows[0][0]);
        if (inside !== 2) throw new Error(`expected 2 test entries inside the transaction, found ${inside}`);
        await tx.rollback();
      } finally {
        tx.close();
      }
      const left = Number((await client.execute("SELECT COUNT(*) FROM sqlite_master WHERE name = 'zz_transaction_check'")).rows[0][0]);
      if (left) {
        await client.execute("DROP TABLE IF EXISTS zz_transaction_check");
        throw new Error("undoing the transaction did not work");
      }
      console.log("Transactions: work (all-or-nothing saving, which creating your gym uses; nothing was kept).");
    } catch (e) {
      console.log(`Transactions: FAILED (${e instanceof Error ? e.message : e}). Creating your gym needs this.`);
      process.exitCode = 1;
    }

    const expected = [...SCHEMA.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/gi)].map((m) => m[1]);
    const found = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows;
    const have = new Set(found.map((r) => String(r[0])));
    const missing = expected.filter((t) => !have.has(t));

    let clubs = 0;
    if (missing.length === expected.length) {
      console.log("Tables: none yet. This is a new, empty database; the app creates the tables the first time it starts.");
    } else {
      console.log(
        missing.length
          ? `Tables: ${expected.length - missing.length} of ${expected.length}. Missing: ${missing.join(", ")} (the app adds them when it starts).`
          : `Tables: all ${expected.length} are there.`,
      );
      if (have.has("clubs") && have.has("staff") && have.has("members")) {
        const r = await client.execute(
          "SELECT (SELECT COUNT(*) FROM clubs), (SELECT COUNT(*) FROM staff), (SELECT COUNT(*) FROM members)",
        );
        clubs = Number(r.rows[0][0]);
        console.log(`Contents: ${r.rows[0][0]} club(s), ${r.rows[0][1]} staff account(s), ${r.rows[0][2]} member(s).`);
      }
    }

    if (clubs === 0) {
      console.log(
        process.env.AUTO_SEED === "false"
          ? "No club yet. Create yours with:  npm run club:create  (it asks for your gym's name, your email and a password)."
          : "No club yet, and AUTO_SEED is not set to false, so starting the app now fills this database with demo clubs and members. That suits a test database. For your real one, set AUTO_SEED=false first.",
      );
    }
  } catch (e) {
    console.error(`\nCould not use the database: ${explain(e, tokenMissing)}`);
    process.exitCode = 1;
  } finally {
    client?.close();
  }
}

main().then(() => process.exit());
