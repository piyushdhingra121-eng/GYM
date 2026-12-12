// Asking questions in the terminal, for the setup commands (db:token, club:create).
// A secret (a token, a password) is read without showing it on screen and never goes on a command line, because a
// command line is saved in the shell history. When the answers are piped in (a script), they are read line by line.
import readline from "node:readline";

/** Thrown when the person gives up (Ctrl+C), so a command can stop without saving anything. */
export class Cancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "Cancelled";
  }
}

export type Typing = { text: string; done: boolean; cancelled: boolean };

/**
 * Applies one chunk of typing (or one paste) to the text collected so far.
 * Kept free of any terminal, so it can be tested on its own.
 */
export function applyTyping(text: string, chunk: string): Typing {
  let out = text;
  for (let i = 0; i < chunk.length; i++) {
    const c = chunk[i];
    if (c === "\x1b") {
      // An arrow key, Home or Delete, or the markers some terminals put around pasted text (ESC [ 200 ~ ... ESC [ 201 ~):
      // skip the whole sequence, so none of it ends up in the answer.
      const next = chunk[i + 1];
      if (next === "[") {
        let j = i + 2;
        while (j < chunk.length && !(chunk.charCodeAt(j) >= 0x40 && chunk.charCodeAt(j) <= 0x7e)) j++;
        i = j;
      } else if (next === "O") {
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (c === "\r" || c === "\n") return { text: out, done: true, cancelled: false };
    if (c === "\x03") return { text: out, done: false, cancelled: true }; // Ctrl+C
    if (c === "\x04") return out ? { text: out, done: true, cancelled: false } : { text: out, done: false, cancelled: true }; // Ctrl+D
    if (c === "\x7f" || c === "\b") {
      out = Array.from(out).slice(0, -1).join(""); // Backspace (by whole characters)
      continue;
    }
    if (c === "\x15") {
      out = ""; // Ctrl+U clears the line
      continue;
    }
    if (c < " ") continue; // any other control key (Tab, Ctrl+A, ...) is ignored
    out += c;
  }
  return { text: out, done: false, cancelled: false };
}

/** What the hidden reader needs from the keyboard. process.stdin has it all, and a stand-in does in tests. */
export type RawInput = {
  setRawMode(on: boolean): unknown;
  setEncoding(encoding: "utf8"): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: "data", listener: (chunk: string) => void): unknown;
  off(event: "data", listener: (chunk: string) => void): unknown;
};

/** Reads one line from the keyboard without showing it. Works for a paste too. */
export function readHidden(question: string, input: RawInput, output: { write(s: string): unknown }): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const finish = (cancelled: boolean) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      if (cancelled) reject(new Cancelled());
      else resolve(text);
    };
    const onData = (chunk: string) => {
      const r = applyTyping(text, chunk);
      text = r.text;
      if (r.cancelled) finish(true);
      else if (r.done) finish(false);
    };
    output.write(question);
    input.setEncoding("utf8");
    input.setRawMode(true); // from now on the terminal no longer shows the keys, and Ctrl+C arrives here as a key
    input.resume();
    input.on("data", onData);
  });
}

// When the answers come from a pipe or a file instead of a person: one line per question.
const piped: { lines: string[]; waiting?: (line: string) => void; ended: boolean; started: boolean } = {
  lines: [],
  ended: false,
  started: false,
};

function nextPipedLine(): Promise<string> {
  if (!piped.started) {
    piped.started = true;
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.on("line", (line) => {
      const waiting = piped.waiting;
      piped.waiting = undefined;
      if (waiting) waiting(line);
      else piped.lines.push(line);
    });
    rl.on("close", () => {
      piped.ended = true;
      const waiting = piped.waiting;
      piped.waiting = undefined;
      waiting?.("");
    });
  }
  const line = piped.lines.shift();
  if (line !== undefined) return Promise.resolve(line);
  if (piped.ended) return Promise.resolve("");
  return new Promise((resolve) => {
    piped.waiting = resolve;
  });
}

const interactive = () => Boolean(process.stdin.isTTY) && typeof process.stdin.setRawMode === "function";

/** Asks a question and returns what was typed. Ctrl+C throws Cancelled. */
export async function ask(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    process.stdout.write(`${question}\n`);
    return nextPipedLine();
  }
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (answer) => {
      answered = true;
      rl.close();
      resolve(answer);
    });
    rl.on("SIGINT", () => rl.close()); // Ctrl+C
    rl.on("close", () => {
      if (!answered) reject(new Cancelled()); // Ctrl+C or Ctrl+D
    });
  });
}

/** Asks for something private (a token, a password): the typing is not shown. Ctrl+C throws Cancelled. */
export async function askHidden(question: string): Promise<string> {
  if (!interactive()) {
    process.stdout.write(`${question}\n`);
    return nextPipedLine();
  }
  return readHidden(question, process.stdin as unknown as RawInput, process.stdout);
}
