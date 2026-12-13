// The scripts run outside Next.js, which is what normally reads settings files, so they read .env.local themselves.
// It lives in the main project folder, shared with the website (see frontend/next.config.ts).
import fs from "node:fs";
import path from "node:path";
import { databaseUrl, envFile, projectRoot } from "../src/paths";

/** Reads .env.local. A setting that is already in the environment wins over the file. */
export function loadEnv(): void {
  const file = envFile();
  if (!fs.existsSync(file)) return; // no settings file yet: the defaults apply
  try {
    process.loadEnvFile(file);
  } catch (e) {
    // The owner must hear about this, because the script would otherwise quietly use the local file
    // instead of the hosted database.
    console.warn(
      `Warning: could not read .env.local (${e instanceof Error ? e.message : e}). Using the default settings, ` +
        "which means the local file, not a hosted database.",
    );
  }
}

/** Where the app keeps its data, in words that are safe to print (never the token). */
export function describeDatabase(): string {
  const url = databaseUrl();
  if (url.startsWith("file:")) {
    const file = url.slice("file:".length).split("?")[0];
    const relative = path.relative(projectRoot(), file).replace(/\\/g, "/");
    return `the local file ${relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : file}`;
  }
  if (!/^(libsql|https?|wss?):\/\//i.test(url)) return "a hosted database (but DATABASE_URL doesn't look like an address)";
  try {
    return `the hosted database ${new URL(url.replace(/^libsql:/i, "https:")).host}`;
  } catch {
    return "a hosted database (but DATABASE_URL doesn't look like an address)";
  }
}
