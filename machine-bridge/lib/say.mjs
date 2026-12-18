// What the program says on screen, and how it asks questions. Plain words, plain ASCII (the Windows console does not
// show fancy characters reliably).
import readline from "node:readline";

const pad = (n) => String(n).padStart(2, "0");

/** "2026-12-18 17:55:03", this computer's own time. */
export function nowText(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const say = (line = "") => console.log(line);

/** A line with the time in front, for the long-running sync. */
export const log = (line) => console.log(`${nowText()}  ${line}`);

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** The person gave up (Ctrl+C), so nothing is saved. */
export class Cancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "Cancelled";
  }
}

function applyTyping(text, chunk) {
  let out = text;
  for (let i = 0; i < chunk.length; i++) {
    const c = chunk[i];
    if (c === "\x1b") {
      const next = chunk[i + 1];
      if (next === "[") {
        let j = i + 2;
        while (j < chunk.length && !(chunk.charCodeAt(j) >= 0x40 && chunk.charCodeAt(j) <= 0x7e)) j++;
        i = j;
      } else {
        i += next === "O" ? 2 : 1;
      }
      continue;
    }
    if (c === "\r" || c === "\n") return { text: out, done: true, cancelled: false };
    if (c === "\x03") return { text: out, done: false, cancelled: true };
    if (c === "\x04") return out ? { text: out, done: true, cancelled: false } : { text: out, done: false, cancelled: true };
    if (c === "\x7f" || c === "\b") {
      out = Array.from(out).slice(0, -1).join("");
      continue;
    }
    if (c === "\x15") {
      out = "";
      continue;
    }
    if (c < " ") continue;
    out += c;
  }
  return { text: out, done: false, cancelled: false };
}

// Answers that come from a pipe (a script) instead of a person: one line per question.
const piped = { lines: [], waiting: undefined, ended: false, started: false };
function nextPipedLine() {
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
      if (waiting) waiting("");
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

/** Asks a question and returns what was typed. */
export async function ask(question) {
  if (!process.stdin.isTTY) {
    process.stdout.write(`${question}\n`);
    return (await nextPipedLine()).trim();
  }
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (answer) => {
      answered = true;
      rl.close();
      resolve(answer.trim());
    });
    rl.on("SIGINT", () => rl.close());
    rl.on("close", () => {
      if (!answered) reject(new Cancelled());
    });
  });
}

/** Asks for something private (the database key): the typing is not shown. */
export async function askHidden(question) {
  if (!interactive()) {
    process.stdout.write(`${question}\n`);
    return (await nextPipedLine()).trim();
  }
  return new Promise((resolve, reject) => {
    let text = "";
    const input = process.stdin;
    const finish = (cancelled) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (cancelled) reject(new Cancelled());
      else resolve(text.trim());
    };
    const onData = (chunk) => {
      const r = applyTyping(text, chunk);
      text = r.text;
      if (r.cancelled) finish(true);
      else if (r.done) finish(false);
    };
    process.stdout.write(question);
    input.setEncoding("utf8");
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

/** Yes/no question; Enter picks `fallback`. */
export async function askYesNo(question, fallback = true) {
  const answer = (await ask(`${question} ${fallback ? "(Y/n)" : "(y/N)"} `)).toLowerCase();
  if (answer === "") return fallback;
  return answer.startsWith("y");
}
