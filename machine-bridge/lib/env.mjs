// Settings. They come from (first wins): real environment variables, the file ".env" in this folder, and, when this
// folder sits inside the gym website's project, that project's ".env.local" (which already holds the database
// address and key). The machine's own settings are only ever SAVED to ".env" in this folder, never to ".env.local".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const bridgeDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ownEnvFile = () => path.join(bridgeDir, ".env");
export const projectEnvFile = () => path.join(bridgeDir, "..", ".env.local");

/** Reads the text of a settings file: KEY=value lines, "#" comments, optional quotes. */
export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).replace(/^﻿/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quoted = value.length >= 2 && ((value[0] === '"' && value.at(-1) === '"') || (value[0] === "'" && value.at(-1) === "'"));
    value = quoted ? value.slice(1, -1) : value.replace(/\s+#.*$/, "");
    out[m[1]] = value;
  }
  return out;
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Sets KEY=value in the text of a settings file and keeps every other line as it was (line endings included). */
export function withSetting(text, key, value) {
  const line = new RegExp(`^([ \\t]*(?:export[ \\t]+)?${escapeRegExp(key)}[ \\t]*=)[^\\r\\n]*`, "gm");
  let replaced = 0;
  const next = text.replace(line, (_all, head) => {
    replaced++;
    return head + value;
  });
  if (replaced > 0) return next;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lead = text === "" || /\n$/.test(text) ? "" : eol;
  return `${text}${lead}${key}=${value}${eol}`;
}

const HEADER =
  "# Settings for the fingerprint machine program (machine-bridge).\n" +
  "# This file can contain the database key. Keep it on this computer: never upload it or send it to anyone.\n";

/** Saves settings into the ".env" of this folder (created if it is not there). Other lines are kept. */
export function saveSettings(updates, file = ownEnvFile()) {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    text = HEADER;
  }
  for (const [key, value] of Object.entries(updates)) text = withSetting(text, key, String(value));
  const side = `${file}.saving`;
  fs.writeFileSync(side, text, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(side, file);
}

const readEnvFile = (file) => {
  try {
    return parseEnv(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
};

/**
 * Everything the program needs to know, with plain-words problems listed in `problems` (an empty list means all fine).
 * `need` says which parts matter for the command being run: "machine" and/or "database".
 */
export function loadSettings({ env = process.env, need = ["machine", "database"] } = {}) {
  const own = readEnvFile(ownEnvFile());
  const project = readEnvFile(projectEnvFile());
  const from = {};
  const pick = (key) => {
    const candidates = [
      [env[key], "environment"],
      [own[key], ".env"],
      [project[key], "..\\.env.local"],
    ];
    for (const [value, where] of candidates) {
      if (typeof value === "string" && value.trim() !== "") {
        from[key] = where;
        return value.trim();
      }
    }
    return "";
  };

  const problems = [];
  const ip = pick("MACHINE_IP");
  const portText = pick("MACHINE_PORT");
  const keyText = pick("MACHINE_KEY");
  const clubText = pick("MACHINE_CLUB");
  const everyText = pick("MACHINE_SYNC_SECONDS");
  // MACHINE_STOP_EXPIRED=off: this computer NEVER changes who the machine lets in, whatever the website says.
  const neverChange = ["off", "no", "false", "0"].includes(pick("MACHINE_STOP_EXPIRED").toLowerCase());
  const databaseUrl = pick("DATABASE_URL");
  const databaseToken = pick("DATABASE_AUTH_TOKEN");

  const whole = (text, name, min, max, fallback) => {
    if (text === "") return fallback;
    const n = Number(text);
    if (!Number.isInteger(n) || n < min || n > max) {
      problems.push(`${name} must be a whole number from ${min} to ${max} (it is "${text}").`);
      return fallback;
    }
    return n;
  };
  const port = whole(portText, "MACHINE_PORT", 1, 65535, 4370);
  const commKey = whole(keyText, "MACHINE_KEY", 0, 999999, 0);
  const clubId = clubText === "" ? null : whole(clubText, "MACHINE_CLUB", 1, 1e9, null);
  const everySeconds = whole(everyText, "MACHINE_SYNC_SECONDS", 10, 3600, 30);

  if (need.includes("machine") && !ip) {
    problems.push("The machine's address is not set. Run 2-setup.bat (or put MACHINE_IP=... in the .env file).");
  }
  if (need.includes("database") && !databaseUrl) {
    problems.push("The database address is not set. Run 2-setup.bat (or put DATABASE_URL=... and DATABASE_AUTH_TOKEN=... in the .env file).");
  }
  if (need.includes("database") && /\.turso\.io/i.test(databaseUrl) && !databaseToken) {
    problems.push("The database key is not set (DATABASE_AUTH_TOKEN). Run 2-setup.bat to enter it.");
  }
  return { ip, port, commKey, clubId, everySeconds, neverChange, databaseUrl, databaseToken, from, problems };
}

/** Where a database lives, in a few words, without the key: "xyz.turso.io" or "a file on this computer". */
export function describeDatabase(url) {
  if (!url) return "none";
  if (/^file:/i.test(url)) return "a file on this computer";
  try {
    return new URL(url.replace(/^libsql:/i, "https:")).hostname;
  } catch {
    return "an address that does not look right";
  }
}
