// Builds, tries out or publishes the website for Cloudflare Workers, from the main folder, on any computer
// (Windows, Mac, Linux, and Cloudflare's own build server):
//
//   npm run build:cloudflare     makes the Worker (frontend/.open-next); this is Cloudflare's "Build command"
//   npm run preview:cloudflare   builds it, then runs it on your own computer in Cloudflare's engine (workerd)
//   npm run deploy:cloudflare    builds it and publishes it with wrangler (needs you to be signed in to Cloudflare)
//
// It only sets CLOUDFLARE_BUILD=1, which makes the website's settings file (frontend/next.config.ts) build the
// Cloudflare way, and then runs the matching command of the frontend folder.
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const commands = { build: "cf:build", preview: "cf:preview", deploy: "cf:deploy" };
const what = process.argv[2] || "build";
if (!Object.hasOwn(commands, what)) {
  console.error(`Unknown command "${what}". Use one of: ${Object.keys(commands).join(", ")}.`);
  process.exit(1);
}

const root = path.resolve(__dirname, "..", "..");
const result = spawnSync("npm", ["run", commands[what], "-w", "repwise-frontend"], {
  cwd: root,
  stdio: "inherit",
  shell: true, // on Windows npm is npm.cmd, which only a shell can start
  env: { ...process.env, CLOUDFLARE_BUILD: "1" },
});
process.exit(result.status ?? 1);
