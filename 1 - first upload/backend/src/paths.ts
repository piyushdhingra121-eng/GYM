// Where things live on disk. The program can be started from the main folder, from frontend/ or from backend/,
// so paths are worked out from the project layout instead of from whichever folder it happened to start in.
import fs from "node:fs";
import path from "node:path";
import { isCloudflareWorkers, isServerless } from "./runtime";

/** The main project folder: the one that holds both the frontend and backend folders. */
export function projectRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "frontend")) && fs.existsSync(path.join(dir, "backend"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/** The settings file (.env.local), shared by the website and the backend commands. */
export const envFile = () => path.join(projectRoot(), ".env.local");

/** The local database file, used when DATABASE_URL isn't set. */
export const localDbFile = () => path.join(projectRoot(), "backend", "data", "repwise.db");

/** The database address the app should use: DATABASE_URL if it is set, otherwise the local file. */
export function databaseUrl(): string {
  // A blank value (a line left empty in .env.local) counts as "not set".
  return process.env.DATABASE_URL?.trim() || `file:${localDbFile().replace(/\\/g, "/")}`;
}

/**
 * The address handed to the database driver. A hosted database is normally reached over a live connection
 * (libsql://). Function-style hosting (Netlify) pauses the program between visits, so there it is reached with plain
 * HTTPS requests instead: the same database, the same token.
 */
export function databaseClientUrl(): string {
  const url = databaseUrl();
  return isServerless() ? url.replace(/^libsql:/i, "https:") : url;
}

/** The key for a hosted database. Pasted tokens often carry stray spaces, so they are trimmed. */
export function databaseToken(): string | undefined {
  return process.env.DATABASE_AUTH_TOKEN?.trim() || undefined;
}

/** True for a Turso address (libsql://name-owner.aws-ap-south-1.turso.io). Turso never answers without a token. */
export function isTursoUrl(url: string): boolean {
  try {
    return new URL(url.replace(/^libsql:/i, "https:")).hostname.toLowerCase().endsWith(".turso.io");
  } catch {
    return false;
  }
}

/**
 * A mistake in the database settings that would otherwise only show up as a bare "HTTP 401" from the server.
 * Returns plain words saying what to do, or undefined when the settings look usable.
 */
export function databaseSetupProblem(): string | undefined {
  // A Worker has no disk to keep a database file on, so without an address there is nothing to connect to.
  if (isCloudflareWorkers() && !process.env.DATABASE_URL?.trim()) {
    return (
      "DATABASE_URL is not set, and a Cloudflare Worker has no local file to fall back on. " +
      "In Cloudflare open the Worker, then Settings, Variables and Secrets, and add DATABASE_URL (the https:// address " +
      "of your Turso database) and DATABASE_AUTH_TOKEN (as a Secret), then deploy again."
    );
  }
  if (isTursoUrl(databaseUrl()) && !databaseToken()) {
    return (
      "DATABASE_URL points at a Turso database, but DATABASE_AUTH_TOKEN is empty, and Turso refuses connections without a token. " +
      "Create a token for this database in the Turso dashboard, then in the project folder run  npm run db:token  and paste it when asked " +
      '(typing it right after DATABASE_AUTH_TOKEN= in .env.local works too: README, "Using a hosted database", step 3).'
    );
  }
  return undefined;
}

/** For a local file database, make sure its folder exists. A hosted database skips this (some hosts have read-only disks). */
export function ensureDbFolder(url: string): void {
  if (!url.startsWith("file:")) return;
  const file = url.slice("file:".length).split("?")[0];
  if (file && file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
}
