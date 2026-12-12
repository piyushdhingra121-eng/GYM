import { createClient, type Client, type InValue } from "@libsql/client";
import { databaseClientUrl, databaseSetupProblem, databaseToken, ensureDbFolder } from "./paths";
import { isCloudflareWorkers } from "./runtime";
import { SCHEMA } from "./schema";

export type Row = Record<string, any>;
export type Stmt = { sql: string; args?: InValue[] };

type G = typeof globalThis & { __repwiseDb?: Promise<Client>; __repwiseWorkerDb?: Client };
const g = globalThis as G;

/** Columns that were introduced after the first release: [table, column, definition]. Older databases get them in migrate(). */
const LATER_COLUMNS: [string, string, string][] = [
  ["members", "reminders_off", "INTEGER NOT NULL DEFAULT 0"],
  ["member_group_members", "invite_via", "TEXT"],
  ["member_group_members", "invite_state", "TEXT"],
  ["member_group_members", "invite_error", "TEXT"],
  ["member_group_members", "invite_try_at", "TEXT"],
];

/** Adds the columns above to databases created before them. A database that already has them costs two quick questions. */
async function migrate(client: Client) {
  const tables = [...new Set(LATER_COLUMNS.map(([table]) => table))];
  const have = new Set<string>();
  // Asked side by side, so a database far away (Turso) is waited for once, not once per table.
  const answers = await Promise.all(tables.map((t) => client.execute(`PRAGMA table_info(${t})`)));
  answers.forEach((a, i) => a.rows.forEach((r) => have.add(`${tables[i]}.${r[1]}`)));
  for (const [table, column, definition] of LATER_COLUMNS) {
    if (have.has(`${table}.${column}`)) continue;
    try {
      await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch (e) {
      // Another process may have added it between the check and the ALTER.
      if (!/duplicate column/i.test(String(e))) throw e;
    }
  }
}

async function init(): Promise<Client> {
  const problem = databaseSetupProblem(); // e.g. a Turso address with no token: say so, instead of a bare "HTTP 401"
  if (problem) throw new Error(isCloudflareWorkers() ? problem : `${problem} Restart the app after changing .env.local.`);
  const url = databaseClientUrl();
  ensureDbFolder(url); // only a local file needs its folder
  const client = createClient({ url, authToken: databaseToken() });
  // Over plain HTTPS (function-style hosting) every request stands alone, so these settings could not be kept, and
  // each one would only cost another trip to the database.
  if (!/^https?:/i.test(url)) {
    for (const p of ["PRAGMA journal_mode = WAL", "PRAGMA foreign_keys = ON", "PRAGMA busy_timeout = 5000"]) {
      try {
        await client.execute(p);
      } catch {
        /* remote databases may not allow pragmas */
      }
    }
  }
  await client.executeMultiple(SCHEMA);
  await migrate(client);
  // Demo data is for practice on your own computer. A Worker never fills a database with it, even if AUTO_SEED was
  // forgotten there (it would also be far too much work for one visit).
  if (process.env.AUTO_SEED !== "false" && !isCloudflareWorkers()) {
    const r = await client.execute("SELECT COUNT(*) AS n FROM clubs");
    if (Number(r.rows[0][0]) === 0) {
      const { seedDemo } = await import("./seed");
      await seedDemo(client);
    }
  }
  return client;
}

/**
 * Inside a Cloudflare Worker one program serves many visits at the same time, and a visit can only rely on work it
 * started itself: if the visit that began the set-up is cut off (a closed tab), everyone waiting on its half-finished
 * result would wait for ever. So only a FINISHED client is kept and shared. When several visits arrive together on a
 * cold start, each runs the set-up itself, which is safe because every step of it can be repeated.
 */
async function getWorkerDb(): Promise<Client> {
  if (g.__repwiseWorkerDb) return g.__repwiseWorkerDb;
  const client = await init();
  g.__repwiseWorkerDb = client;
  return client;
}

/** One shared client per server process (survives dev hot reloads). */
export function getDb(): Promise<Client> {
  if (isCloudflareWorkers()) return getWorkerDb();
  if (!g.__repwiseDb) {
    g.__repwiseDb = init().catch((e) => {
      g.__repwiseDb = undefined;
      throw e;
    });
  }
  return g.__repwiseDb;
}

export async function q<T = Row>(sql: string, args: InValue[] = []): Promise<T[]> {
  const db = await getDb();
  const r = await db.execute({ sql, args });
  const cols = r.columns;
  return r.rows.map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]]))) as T[];
}

export async function q1<T = Row>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  return (await q<T>(sql, args))[0];
}

export async function exec(sql: string, args: InValue[] = []): Promise<{ id: number; changes: number }> {
  const db = await getDb();
  const r = await db.execute({ sql, args });
  return { id: Number(r.lastInsertRowid ?? 0), changes: r.rowsAffected };
}

/** Run several statements atomically. */
export async function tx(stmts: Stmt[]): Promise<void> {
  const db = await getDb();
  await db.batch(
    stmts.map((s) => ({ sql: s.sql, args: s.args ?? [] })),
    "write",
  );
}
