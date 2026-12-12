// Which database the app is using, in plain words. The website prints it in the terminal when it starts (so
// `npm run dev` tells you straight away whether it reached Turso) and the Settings page shows it too.
// Nothing here ever contains the token.
import path from "node:path";
import { q1 } from "./db";
import { explain, locationOf } from "./db-explain";
import { databaseSetupProblem, databaseUrl, isTursoUrl, projectRoot } from "./paths";
import { isServerless } from "./runtime";

export interface DatabaseSummary {
  /** "turso" = a hosted Turso database, "file" = a file on this computer, "other" = some other address. */
  kind: "turso" | "file" | "other";
  /** One line for the terminal, e.g. "the Turso cloud database your-database-yourname.aws-ap-south-1.turso.io". */
  label: string;
  /** A shorter line for the Settings page, without the address. */
  where: string;
}

export function databaseSummary(): DatabaseSummary {
  const url = databaseUrl();
  if (url.startsWith("file:")) {
    const file = url.slice("file:".length).split("?")[0];
    const relative = path.relative(projectRoot(), file).replace(/\\/g, "/");
    const shown = relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? relative : file;
    return { kind: "file", label: `the local file ${shown}`, where: "A file on this computer" };
  }
  if (isTursoUrl(url)) {
    const host = new URL(url.replace(/^libsql:/i, "https:")).host;
    const where = locationOf(url);
    return { kind: "turso", label: `the Turso cloud database ${host}`, where: where ? `Turso cloud database, ${where}` : "Turso cloud database" };
  }
  return { kind: "other", label: "a hosted database", where: "A hosted database" };
}

type G = typeof globalThis & { __dbAnnounced?: boolean };

/**
 * Says in the terminal which database this is and connects to it right away, so the first page isn't the one that
 * finds out the database is unreachable. The website calls this when it starts. It never throws, and it is not waited
 * for: starting the website must not be held up by a slow database.
 */
export async function announceDatabase(): Promise<void> {
  const g = globalThis as G;
  // Not while the site is being built, and not on function-style hosting (Netlify), where there is no terminal to
  // read and every extra trip to the database costs time on a cold start.
  if (g.__dbAnnounced || isServerless() || process.env.NEXT_PHASE === "phase-production-build") return;
  g.__dbAnnounced = true;

  const db = databaseSummary();
  const problem = databaseSetupProblem();
  if (problem) {
    console.warn(`[database] ${problem}`);
    return;
  }
  if (db.kind === "file") {
    console.log(
      `[database] Using ${db.label}. This is practice data kept on this computer, not your Turso database. ` +
        'To use Turso, put DATABASE_URL and DATABASE_AUTH_TOKEN in .env.local (README, "Using a hosted database").',
    );
  } else if (process.env.AUTO_SEED !== "false") {
    // Connecting fills an empty database with demo clubs and members unless AUTO_SEED is false. That must never
    // happen to a real database just because the website started.
    console.warn(
      `[database] Using ${db.label}, but AUTO_SEED=false is missing from .env.local. Add it, so an empty real database ` +
        "is never filled with demo members. Not connecting yet: the first page you open will connect.",
    );
    return;
  } else {
    console.log(`[database] Connecting to ${db.label} ...`);
  }

  const started = Date.now();
  try {
    const row = await q1<{ clubs: number; members: number }>(
      "SELECT (SELECT COUNT(*) FROM clubs) AS clubs, (SELECT COUNT(*) FROM members) AS members",
    );
    const clubs = Number(row?.clubs ?? 0);
    const members = Number(row?.members ?? 0);
    console.log(
      `[database] Connected to ${db.label} in ${Date.now() - started} ms. ` +
        `It holds ${clubs} ${clubs === 1 ? "gym" : "gyms"} and ${members} ${members === 1 ? "member" : "members"}.`,
    );
  } catch (e) {
    g.__dbAnnounced = false; // a restart (or the next check) may find it working
    console.error(`[database] Could not connect to ${db.label}: ${explain(e)}`);
  }
}
