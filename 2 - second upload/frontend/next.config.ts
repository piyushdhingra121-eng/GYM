import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

// The main project folder: it holds this frontend folder, the backend folder and the settings file (.env.local).
const root = path.resolve(__dirname, "..");

// Next only reads settings files that sit next to this config. Ours is shared with the backend commands
// (npm run db:check, club:create), so it lives in the main folder and is loaded here.
// A value that is already set in the environment wins over the file.
const envFile = path.join(root, ".env.local");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// True while the website is being built for Cloudflare Workers ("npm run build:cloudflare" sets this, see the README,
// "Putting it online on Cloudflare"). Every other way of building (your computer, Netlify) is left exactly as it was.
const forCloudflare = process.env.CLOUDFLARE_BUILD === "1";

const config: NextConfig = {
  turbopack: {
    // The website imports the backend folder that sits beside it, so Turbopack must treat the main folder as the root.
    root,
    // A Worker can't load the native SQLite driver. For Cloudflare, the database library is swapped for its plain-HTTPS
    // build (the same one the app already uses for Turso on Netlify; it needs an https:// address and no native part).
    ...(forCloudflare ? { resolveAlias: { "@libsql/client": "@libsql/client/http" } } : {}),
  },
  // Native SQLite driver must stay external to the bundler. The mail library (nodemailer) opens its own network
  // connections and loads some parts only when needed, so it is left out of the bundle too. For Cloudflare nothing is
  // left out: the Worker is one bundle, and the build cannot make the links (symlinks) that external libraries need
  // on Windows. (Next keeps @libsql/client out of the bundle on its own, unless it is listed in transpilePackages.)
  serverExternalPackages: forCloudflare ? [] : ["@libsql/client", "libsql", "nodemailer"],
  ...(forCloudflare ? { transpilePackages: ["@libsql/client"] } : {}),
  // Lets you open the dev server from a phone on the same Wi-Fi (http://<pc-ip>:3000).
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*"],
};

export default config;
