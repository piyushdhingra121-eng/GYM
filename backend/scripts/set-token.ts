// Saves your Turso token safely:  npm run db:token
// You paste the token into this window (it isn't shown), the command checks it with the database, and only a token
// that works is written into .env.local. The token is never printed, and it never goes on a command line (a command
// line is saved in the shell history). Afterwards it runs the same test as  npm run db:check.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createClient } from "@libsql/client";
import { databaseUrl, envFile, projectRoot } from "../src/paths";
import { explain, isAuthError } from "../src/db-explain";
import { cleanToken, looksLikeToken, withSetting } from "./env-text";
import { describeDatabase, loadEnv } from "./load-env";
import { askHidden, Cancelled } from "./prompt";

// What the shell handed to this command, before .env.local is read. The check at the end has to read .env.local
// itself, exactly like the app does, so it starts from this copy and not from the settings loaded below.
const startingEnv = { ...process.env };
loadEnv();

let secret = ""; // the pasted token, kept only so it can be blanked out of any message
const scrub = (text: string) => (secret ? text.split(secret).join("[token]") : text);

const KEY = "DATABASE_AUTH_TOKEN";
const CHECK_SECONDS = 20;

/** Asks the database to answer one trivial question with this token. */
async function tryToken(url: string, token: string): Promise<{ ok: true } | { ok: false; why: string }> {
  const client = createClient({ url, authToken: token });
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      client.execute("SELECT 1"),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("TIMED_OUT")), CHECK_SECONDS * 1000);
      }),
    ]);
    return { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (message === "TIMED_OUT") {
      return { ok: false, why: `The database didn't answer within ${CHECK_SECONDS} seconds. Check your internet connection and run this again.` };
    }
    if (isAuthError(message)) {
      return {
        ok: false,
        why:
          "The database refused this token. Check that it was made for this database, that you copied all of it, and that it hasn't expired. " +
          "If you're not sure, create a new token in the Turso dashboard and run  npm run db:token  again.",
      };
    }
    return { ok: false, why: explain(e) };
  } finally {
    if (timer) clearTimeout(timer);
    client.close();
  }
}

/** Puts the token into .env.local, changing nothing else in the file. Returns what happened to the file. */
function saveToken(file: string, token: string): "saved" | "unchanged" {
  const before = fs.readFileSync(file, "utf8");
  const { text } = withSetting(before, KEY, token);
  if (text === before) return "unchanged";
  // Written to a side file first and then swapped in, so a crash half-way can't leave .env.local (which also holds the
  // login secret) cut short.
  const side = `${file}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(side, text, "utf8");
    try {
      fs.renameSync(side, file);
    } catch {
      fs.writeFileSync(file, text, "utf8"); // some Windows setups briefly lock the file; writing straight into it still works
      fs.rmSync(side, { force: true });
    }
  } catch (e) {
    fs.rmSync(side, { force: true });
    throw e;
  }
  return "saved";
}

async function main(): Promise<number> {
  console.log("Save your Turso token");
  console.log("It is checked with the database first, and saved in .env.local only if it works. It is never shown or printed.\n");

  const url = databaseUrl();
  console.log(`Database: ${describeDatabase()}`);
  if (url.startsWith("file:")) {
    console.log(
      "That is the local file, which needs no token. To use Turso, put its address in .env.local first " +
        '(README, "Using a hosted database", step 3), then run this again.',
    );
    return 0;
  }
  if (!/^(libsql|https?|wss?):\/\//i.test(url)) {
    console.error("DATABASE_URL in .env.local doesn't look like an address. It should start with libsql:// (Turso). Fix that line first, then run this again.");
    return 1;
  }
  const file = envFile();
  if (!fs.existsSync(file)) {
    console.error(`There is no .env.local in ${projectRoot()}, so there is nowhere to save the token. Copy .env.example to .env.local and fill in DATABASE_URL first.`);
    return 1;
  }
  if (startingEnv[KEY] !== undefined || startingEnv.DATABASE_URL !== undefined) {
    console.log(
      "\nNote: this window already has DATABASE_URL or DATABASE_AUTH_TOKEN set, and those win over .env.local. " +
        "Clear them (in PowerShell: Remove-Item Env:DATABASE_URL, Env:DATABASE_AUTH_TOKEN) or the saved token won't be used.",
    );
  }
  if (process.env[KEY]?.trim()) console.log("\nA token is already saved. The one you paste now replaces it, but only if it works.");

  console.log("");
  const raw = await askHidden("Paste the token and press Enter (nothing shows while you paste, and that is normal): ");
  const token = cleanToken(raw);
  secret = token;
  if (!token) {
    console.error("Nothing was pasted, so nothing was saved. Run it again, paste the token (Ctrl+V, or right-click), then press Enter.");
    return 1;
  }
  if (/^(libsql|https?|wss?):\/\//i.test(token) || /\.turso\.io/i.test(token)) {
    console.error("That is the database address, not the token, so nothing was saved. The token is the much longer text that starts with eyJ.");
    return 1;
  }
  if (!looksLikeToken(token)) {
    console.error(
      "That doesn't look like a Turso token, so nothing was saved. A token is one long line of letters and numbers with two dots in it, " +
        "and it starts with eyJ. Make sure you copied all of it.",
    );
    return 1;
  }
  console.log(`Got it: ${token.length} characters. Checking it with the database...`);

  const result = await tryToken(url, token);
  if (!result.ok) {
    console.error(`\nNothing was saved. ${scrub(result.why)}`);
    return 1;
  }
  console.log("The database accepted the token.");

  const saved = saveToken(file, token);
  console.log(saved === "saved" ? "Saved in .env.local (that file stays on this computer)." : "That token was already saved in .env.local.");

  console.log("\nChecking the saved settings, the same way the app reads them:\n");
  const check = spawnSync("npm run --silent db:check", { shell: true, stdio: "inherit", cwd: projectRoot(), env: startingEnv });
  if (check.status !== 0) {
    console.error("\nThe token is saved, but the check above found a problem. Its last lines say what to do.");
    return 1;
  }
  console.log("\nNext: restart the app. Press Ctrl+C in the window where it runs, then start it again with  npm run dev");
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    if (e instanceof Cancelled) console.log("Cancelled. Nothing was saved.");
    else console.error(scrub(e instanceof Error ? e.message : String(e)));
    process.exit(1);
  },
);
