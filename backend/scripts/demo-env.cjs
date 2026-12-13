// Used by "npm run dev:demo": starts the app on the local demo database even while .env.local points at Turso.
// A setting that is already in the environment wins over .env.local (see frontend/next.config.ts), so setting
// them here, before Next.js starts, is enough. Nothing in .env.local is changed.
const path = require("node:path");

process.env.DATABASE_URL = "file:" + path.resolve(__dirname, "..", "data", "repwise.db").replace(/\\/g, "/");
process.env.DEMO_LOGIN = "true"; // show the "Continue as Noor" button
process.env.AUTO_SEED = "true"; // if the demo file was deleted, make a fresh one

console.log("[demo] Using the local demo database (backend/data/repwise.db). .env.local is left alone.");
