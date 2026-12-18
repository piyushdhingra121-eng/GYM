// "2-setup": asks a few questions, tests the answers and saves them in the ".env" file of this folder.
import { findClub, openDatabase } from "./db.mjs";
import { describeDatabase, loadSettings, ownEnvFile, saveSettings } from "./env.mjs";
import { explainDatabaseProblem, explainMachineProblem } from "./explain.mjs";
import { findMachines } from "./find.mjs";
import { ask, askHidden, askYesNo, plural, say } from "./say.mjs";
import { ZkClient } from "./zk-client.mjs";

const looksLikeAddress = (s) => /^[A-Za-z0-9.-]+$/.test(s) && s.length >= 3;

async function searchNetwork(port) {
  say("Searching your network for fingerprint machines (this takes about 10 seconds)...");
  const found = await findMachines({
    port,
    onNetworks: (networks) => {
      if (networks.length === 0) say("  This computer is not on a network right now.");
      for (const n of networks) say(`  looking at ${n.base}.1 to ${n.base}.254 (${n.name})`);
    },
  });
  if (found.length === 0) {
    say("  No machine answered. (Is it on, with its network cable plugged in? Is this computer on the same router?)");
    return null;
  }
  say(`  Found ${plural(found.length, "machine")}:`);
  found.forEach((f, i) => {
    const what = [f.name, f.serial ? `serial ${f.serial}` : null, f.needsKey ? "asks for a Comm Key" : null].filter(Boolean).join(", ");
    say(`    ${i + 1}. ${f.host}  port ${f.port}${what ? `  (${what})` : ""}`);
  });
  if (found.length === 1) return (await askYesNo(`Use ${found[0].host}?`)) ? found[0].host : null;
  const pick = Number(await ask(`Which one is yours? Type its number (1 to ${found.length}), or press Enter to type an address yourself: `));
  return Number.isInteger(pick) && pick >= 1 && pick <= found.length ? found[pick - 1].host : null;
}

export async function runSetup() {
  say("Setup: tells this program where your fingerprint machine and your database are.");
  say("You can press Ctrl+C at any time; nothing is saved until the end.");
  say("");
  const current = loadSettings({ need: [] });
  const save = {};

  // ---- 1. the machine ----------------------------------------------------------------------------------------
  say("Step 1 of 2: the fingerprint machine");
  say("  (On the machine: press M/OK, open COMM. (Communication), then Ethernet: it shows the IP address and the port.)");
  let ip = current.ip;
  let port = current.port;
  let commKey = current.commKey;
  for (;;) {
    const typed = await ask(`  Machine IP address${ip ? ` [${ip}]` : ""}${ip ? "" : " (press Enter to search for it)"}: `);
    if (typed) {
      if (!looksLikeAddress(typed)) {
        say("  That does not look like an address. It should look like 192.168.1.50.");
        continue;
      }
      ip = typed;
    } else if (!ip) {
      const found = await searchNetwork(port);
      if (!found) {
        say("  Type the machine's IP address, or press Ctrl+C to stop for now.");
        continue;
      }
      ip = found;
    }
    break;
  }
  for (;;) {
    const typed = await ask(`  Port [${port}] (press Enter unless the machine shows another one): `);
    if (typed === "") break;
    const n = Number(typed);
    if (Number.isInteger(n) && n >= 1 && n <= 65535) {
      port = n;
      break;
    }
    say("  A port is a whole number from 1 to 65535.");
  }
  for (;;) {
    const typed = await ask(`  Comm Key [${commKey}] (on the machine: COMM., PC Connection. 0 means none is set): `);
    if (typed === "") break;
    const n = Number(typed);
    if (Number.isInteger(n) && n >= 0 && n <= 999999) {
      commKey = n;
      break;
    }
    say("  The Comm Key is a number from 0 to 999999.");
  }
  say("  Testing the connection...");
  const zk = new ZkClient({ host: ip, port, commKey });
  let machineOk = false;
  try {
    await zk.connect();
    const serial = await zk.option("~SerialNumber");
    const name = (await zk.option("~DeviceName")) ?? (await zk.option("~Platform"));
    say(`  Connected to the machine${name ? ` ${name}` : ""}${serial ? ` (serial ${serial})` : ""}.`);
    machineOk = true;
  } catch (err) {
    for (const line of explainMachineProblem(err, { ip, port })) say(`  ${line}`);
  } finally {
    await zk.close();
  }
  if (!machineOk && !(await askYesNo("  Save these machine settings anyway?", false))) {
    say("Nothing was saved. Run this again when the machine can be reached.");
    return 1;
  }
  save.MACHINE_IP = ip;
  save.MACHINE_PORT = port;
  save.MACHINE_KEY = commKey;

  // ---- 2. the database ---------------------------------------------------------------------------------------
  say("");
  say("Step 2 of 2: the database (the same online database the website uses)");
  let url = current.databaseUrl;
  let token = current.databaseToken;
  const shared = current.from.DATABASE_URL === "..\\.env.local";
  if (url && shared) {
    say(`  Found the website's own settings (${current.from.DATABASE_URL}): database ${describeDatabase(url)}. Using those.`);
  } else {
    if (url) {
      say(`  Current database: ${describeDatabase(url)}.`);
      if (!(await askYesNo("  Keep it?"))) url = "";
    }
    if (!url) {
      say("  In the Turso website: open your database, copy its address (it starts with libsql://), and make a NEW key (token) for this computer.");
      for (;;) {
        url = await ask("  Database address: ");
        if (/^(libsql|https?|wss?):\/\/\S+$/i.test(url)) break;
        say("  It should start with libsql:// or https://");
      }
      token = "";
    }
    if (!token && !/^file:/i.test(url)) {
      token = await askHidden("  Database key (typing is hidden, paste it and press Enter): ");
      token = token.replace(/\s+/g, "");
    }
    save.DATABASE_URL = url;
    if (token) save.DATABASE_AUTH_TOKEN = token;
  }
  say("  Testing the database...");
  const db = openDatabase({ url, token });
  try {
    const gym = await findClub(db, current.clubId);
    say(`  Connected. Gym found: ${gym.name}.`);
  } catch (err) {
    for (const line of explainDatabaseProblem(err)) say(`  ${line}`);
    if (!(await askYesNo("  Save anyway?", false))) {
      say("Nothing was saved.");
      return 1;
    }
  }

  saveSettings(save);
  say("");
  say(`Saved in ${ownEnvFile()}`);
  say("Next: double-click 3-test.bat to check everything, then 4-run.bat to start copying check-ins.");
  return 0;
}
