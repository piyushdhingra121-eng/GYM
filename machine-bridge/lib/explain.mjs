// Turning errors into plain words: what went wrong and what to do about it.
import { MachineError } from "./zk-client.mjs";
import { LayoutError } from "./zk-records.mjs";

/** Problems with the machine (network, Comm Key, unknown formats). Returns a list of lines. */
export function explainMachineProblem(err, { ip, port }) {
  const where = `${ip} (port ${port})`;
  if (err instanceof LayoutError) {
    return [
      err.message,
      "Please send the model name of the machine (menu: System Info) so support for it can be added.",
      "(Nothing was changed on the machine or in the database.)",
    ];
  }
  if (!(err instanceof MachineError)) return [`Unexpected problem while talking to the machine: ${err && err.message ? err.message : err}`];
  switch (err.kind) {
    case "unreachable":
    case "timeout":
      return [
        `Could not reach the machine at ${where}.`,
        "  - Is the machine switched on, with its network cable plugged in?",
        "  - Is this computer on the same router (same network) as the machine?",
        "  - Did the machine's address change? On the machine press M/OK, open COMM. (Communication), then Ethernet, to see its IP address.",
        "    Running 2-setup.bat again can search the network for it.",
      ];
    case "refused":
      return [
        `Something answered at ${ip}, but port ${port} is closed there.`,
        "  - The address may belong to another device (a router, a computer). Check the machine's IP address in its menu: M/OK, COMM., Ethernet.",
        "  - If the address is right, the machine may use another port number (also shown under Ethernet).",
        "  - Very old machines connect in another way (UDP) that this program does not use yet.",
      ];
    case "not-a-machine":
      return [
        `Something answered at ${where}, but not the way a fingerprint machine does.`,
        "  - Check that the IP address is the machine's (menu: M/OK, COMM., Ethernet).",
      ];
    case "needs-key":
      return [
        "The machine asks for its Comm Key (a number kept in its settings), and none was given.",
        "  - On the machine: M/OK, COMM., PC Connection (or Comm Key). Write down the number.",
        "  - Put it in the .env file as MACHINE_KEY=<number> (or run 2-setup.bat and type it when asked).",
      ];
    case "wrong-key":
      return [
        "The machine did not accept the Comm Key.",
        "  - Check the number on the machine: M/OK, COMM., PC Connection (or Comm Key).",
        "  - It is saved as MACHINE_KEY in the .env file (or run 2-setup.bat again).",
      ];
    case "closed":
      return [
        "The machine hung up in the middle of the conversation.",
        "  - This can happen while someone is using its menu, or while it restarts. It is tried again by itself.",
      ];
    default:
      return [err.message];
  }
}

/** Problems with the database. Returns a list of lines. */
export function explainDatabaseProblem(err) {
  const text = String(err && err.message ? err.message : err);
  if (/\b401\b|unauthori[sz]ed|invalid.*(token|jwt)|jwt/i.test(text)) {
    return [
      "The database did not accept the key (DATABASE_AUTH_TOKEN).",
      "  - It may have been removed or changed in Turso. Make a new one there and run 2-setup.bat to enter it.",
    ];
  }
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|fetch failed|network|socket/i.test(text)) {
    return [
      "Could not reach the database over the internet.",
      "  - Check this computer's internet connection. Nothing is lost: the machine keeps every check-in, and the program sends them when the internet is back.",
    ];
  }
  if (/URL_INVALID|invalid url|not a valid url/i.test(text)) {
    return ["The database address (DATABASE_URL) does not look right. It should start with libsql:// or https://."];
  }
  return [`The database said: ${text}`];
}
