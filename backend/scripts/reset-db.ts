// Wipes the local database and re-creates it with fresh demo data:  npm run db:reset
import fs from "node:fs";
import { databaseUrl } from "../src/paths";

async function main() {
  // This script doesn't read .env.local, so it always means the local file, unless the shell itself sets DATABASE_URL.
  const url = databaseUrl();
  if (!url.startsWith("file:")) {
    console.error(
      "db:reset only resets the local file, and DATABASE_URL points at a hosted database, so nothing was changed.\n" +
        "To start over on a hosted database, delete it in its dashboard and create a new one.",
    );
    process.exit(1);
  }
  const file = url.slice("file:".length).split("?")[0];
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    fs.rmSync(f, { force: true });
  }
  const { getDb } = await import("../src/db");
  const db = await getDb();
  const r = await db.execute(
    "SELECT (SELECT COUNT(*) FROM clubs) AS clubs, (SELECT COUNT(*) FROM members) AS members",
  );
  console.log(`Database reset. Clubs: ${r.rows[0][0]}, members: ${r.rows[0][1]}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
