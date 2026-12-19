// Alpha Elite machine program: copies check-ins from the gym's fingerprint machine into the gym's online database.
//
//   node bridge.mjs setup        asks a few questions and saves them (the 2-setup.bat file does this)
//   node bridge.mjs find         searches this computer's network for the machine
//   node bridge.mjs check        read-only test of the machine and the database (3-test.bat)
//   node bridge.mjs sync         keeps copying new check-ins; Ctrl+C stops it (4-run.bat)
//   node bridge.mjs sync --once  one visit, then stop
//   node bridge.mjs try-one      switches ONE person off and on again to prove the machine obeys the switch (5-try-one-person.bat)
//   node bridge.mjs release      switches everybody on again and turns the website's switch off (6-let-everyone-in.bat)
import { runRelease, runTryOne } from "./lib/access-tools.mjs";
import { runCheck } from "./lib/check.mjs";
import { loadSettings } from "./lib/env.mjs";
import { findMachines } from "./lib/find.mjs";
import { Cancelled, plural, say } from "./lib/say.mjs";
import { runSetup } from "./lib/setup.mjs";
import { runSync } from "./lib/sync.mjs";

const [command = "help", ...rest] = process.argv.slice(2);

function flagValue(name) {
  const at = rest.indexOf(`--${name}`);
  return at >= 0 ? rest[at + 1] : undefined;
}

function stopIfProblems(settings) {
  if (settings.problems.length === 0) return;
  for (const p of settings.problems) say(`Problem: ${p}`);
  process.exit(1);
}

async function main() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 20) {
    say(`This program needs Node.js 20 or newer (this computer has ${process.versions.node}). Install the current "LTS" version from nodejs.org.`);
    return 1;
  }
  switch (command) {
    case "setup":
      return runSetup();

    case "find": {
      const settings = loadSettings({ need: [] });
      const port = Number(flagValue("port")) || settings.port;
      const hosts = flagValue("host")?.split(",").map((h) => h.trim()).filter(Boolean);
      const found = await findMachines({
        port,
        hosts,
        onNetworks: (networks) => {
          if (networks.length === 0) say("This computer is not on a network right now.");
          for (const n of networks) say(`Looking at ${n.base}.1 to ${n.base}.254 (${n.name}) on port ${port}...`);
        },
      });
      say("");
      if (found.length === 0) {
        say("No fingerprint machine answered. Is it on, with its network cable plugged in, and is this computer on the same router?");
        return 1;
      }
      say(`Found ${plural(found.length, "machine")}:`);
      for (const f of found) {
        const what = [f.name, f.serial ? `serial ${f.serial}` : null, f.needsKey ? "asks for a Comm Key" : null].filter(Boolean).join(", ");
        say(`  ${f.host}  port ${f.port}${what ? `  (${what})` : ""}`);
      }
      say("");
      say("Run 2-setup.bat and give it the address of yours.");
      return 0;
    }

    case "check": {
      const settings = loadSettings({ need: ["machine"] });
      stopIfProblems(settings);
      return runCheck(settings);
    }

    case "sync": {
      const settings = loadSettings({ need: ["machine", "database"] });
      stopIfProblems(settings);
      return runSync(settings, { once: rest.includes("--once") });
    }

    case "try-one": {
      const settings = loadSettings({ need: ["machine", "database"] });
      stopIfProblems(settings);
      return runTryOne(settings);
    }

    case "release": {
      // The database is optional here: when it cannot be reached, this computer is set to leave the machine alone instead.
      const settings = loadSettings({ need: ["machine"] });
      stopIfProblems(settings);
      return runRelease(settings);
    }

    default:
      say("Alpha Elite machine program");
      say("  node bridge.mjs setup        ask a few questions and save the answers");
      say("  node bridge.mjs find         search the network for the machine");
      say("  node bridge.mjs check        read-only test");
      say("  node bridge.mjs sync         keep copying check-ins into the database (Ctrl+C stops it)");
      say("  node bridge.mjs sync --once  one visit, then stop");
      say("  node bridge.mjs try-one      one-person test: switch one person off and on again");
      say("  node bridge.mjs release      let everybody in again (the panic button)");
      return command === "help" ? 0 : 1;
  }
}

// A problem nobody planned for must not stop a program that is meant to run for weeks: say it and carry on.
process.on("unhandledRejection", (err) => {
  say(`Unexpected problem (the program keeps going): ${err && err.message ? err.message : err}`);
});

main().then(
  (code) => {
    process.exitCode = code ?? 0;
  },
  (err) => {
    if (err instanceof Cancelled) {
      say("");
      say("Cancelled. Nothing was saved.");
      process.exitCode = 1;
      return;
    }
    say(`Stopped by a problem: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  },
);
