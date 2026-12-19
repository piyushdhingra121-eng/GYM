// Talking to the machine over the network (TCP). Everything here only READS, with ONE exception: writeUser() (below) saves
// a person's record, and access.mjs uses it only to flip that person's on/off switch. Nothing here changes the machine's
// settings or check-ins, and nothing clears anything. One ZkClient = one visit to the machine: connect, ask, close.
import net from "node:net";
import {
  CMD,
  MAGIC,
  buildPacket,
  codeName,
  decodeZkTime,
  isOkCode,
  makeCommKey,
  parsePayload,
  stampText,
} from "./zk-protocol.mjs";
import { parseAttendance, parseUsers } from "./zk-records.mjs";

/**
 * Something went wrong with the machine. `kind` says what, so the screen can explain it in plain words:
 * unreachable, refused, timeout, closed, not-a-machine, needs-key, wrong-key, no (the machine said no), layout.
 */
export class MachineError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "MachineError";
    this.kind = kind;
  }
}

const EMPTY = Buffer.alloc(0);
const MAX_CHUNK = 0xffc0; // the most a machine is asked for in one piece (just under 64 KB)
const MAX_FRAME = 32 * 1024 * 1024;

function translate(err, host, port) {
  const code = err && err.code;
  if (code === "ECONNREFUSED") return new MachineError("refused", `Something is at ${host}, but nothing answers on port ${port}.`);
  if (code === "ECONNRESET" || code === "EPIPE") return new MachineError("closed", "The machine hung up.");
  if (["ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EHOSTDOWN", "ENETDOWN", "EADDRNOTAVAIL"].includes(code)) {
    return new MachineError("unreachable", `Could not reach ${host}.`);
  }
  return new MachineError("unreachable", `Network problem while reaching ${host}: ${err && err.message ? err.message : err}`);
}

function openSocket(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    socket.setNoDelay(true);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new MachineError("timeout", `No answer from ${host} within ${Math.round(timeoutMs / 1000)} seconds.`));
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      socket.destroy();
      reject(translate(err, host, port));
    });
  });
}

/** Cuts the stream of bytes coming from the machine into whole answers. */
class FrameStream {
  #buf = Buffer.alloc(0);
  #failure = null;
  #wake = null;
  #seen = false;

  constructor(socket, host, port) {
    socket.on("data", (chunk) => {
      this.#buf = Buffer.concat([this.#buf, chunk]);
      this.#poke();
    });
    socket.on("error", (err) => this.#fail(translate(err, host, port)));
    socket.on("close", () => this.#fail(new MachineError("closed", "The machine closed the connection.")));
  }

  #fail(error) {
    this.#failure ??= error;
    this.#poke();
  }

  #poke() {
    const wake = this.#wake;
    if (wake) wake();
  }

  #take() {
    for (;;) {
      if (this.#buf.length < 8) return null;
      if (!this.#buf.subarray(0, 4).equals(MAGIC)) {
        if (!this.#seen) throw new MachineError("not-a-machine", "Something answered, but not the way a fingerprint machine does.");
        // Out of step (it should not happen): look for the next start marker.
        const at = this.#buf.indexOf(MAGIC, 1);
        this.#buf = at < 0 ? this.#buf.subarray(Math.max(0, this.#buf.length - 3)) : this.#buf.subarray(at);
        if (at < 0) return null;
        continue;
      }
      const length = this.#buf.readUInt32LE(4);
      if (length < 8 || length > MAX_FRAME) throw new MachineError("not-a-machine", "The machine sent an answer this program does not understand.");
      if (this.#buf.length < 8 + length) return null;
      const payload = this.#buf.subarray(8, 8 + length);
      this.#buf = this.#buf.subarray(8 + length);
      this.#seen = true;
      return parsePayload(payload);
    }
  }

  /** The next whole answer, or an error when it takes longer than `timeoutMs` or the connection breaks. */
  next(timeoutMs) {
    return new Promise((resolve, reject) => {
      let timer;
      const done = (fn, value) => {
        clearTimeout(timer);
        this.#wake = null;
        fn(value);
      };
      const attempt = () => {
        let frame;
        try {
          frame = this.#take();
        } catch (err) {
          return done(reject, err);
        }
        if (frame) return done(resolve, frame);
        if (this.#failure) return done(reject, this.#failure);
        this.#wake = attempt;
      };
      timer = setTimeout(() => done(reject, new MachineError("timeout", "The machine took too long to answer.")), timeoutMs);
      attempt();
    });
  }
}

const upToNul = (buf) => {
  const end = buf.indexOf(0);
  return (end >= 0 ? buf.subarray(0, end) : buf).toString("utf8").trim();
};

export class ZkClient {
  /** @param {{host: string, port?: number, commKey?: number, connectTimeoutMs?: number, replyTimeoutMs?: number, dataTimeoutMs?: number}} options */
  constructor({ host, port = 4370, commKey = 0, connectTimeoutMs = 6000, replyTimeoutMs = 12000, dataTimeoutMs = 25000 }) {
    this.host = host;
    this.port = port;
    this.commKey = commKey;
    this.connectTimeoutMs = connectTimeoutMs;
    this.replyTimeoutMs = replyTimeoutMs;
    this.dataTimeoutMs = dataTimeoutMs;
    this.socket = null;
    this.frames = null;
    this.session = 0;
    this.reply = 0;
  }

  async connect() {
    this.socket = await openSocket(this.host, this.port, this.connectTimeoutMs);
    this.frames = new FrameStream(this.socket, this.host, this.port);
    this.session = 0;
    this.reply = 0;
    try {
      let answer = await this.#ask(CMD.CONNECT);
      this.session = answer.session;
      if (answer.code === CMD.ACK_UNAUTH) {
        answer = await this.#ask(CMD.AUTH, makeCommKey(this.commKey, this.session));
        if (answer.code === CMD.ACK_UNAUTH) {
          throw new MachineError(
            this.commKey ? "wrong-key" : "needs-key",
            this.commKey ? "The machine did not accept the Comm Key." : "The machine asks for its Comm Key.",
          );
        }
      }
      if (!isOkCode(answer.code)) throw new MachineError("no", `The machine did not accept the connection (${codeName(answer.code)}).`);
    } catch (err) {
      this.socket.destroy();
      this.socket = null;
      throw err;
    }
  }

  /** Says goodbye (so the machine frees its connection) and hangs up. Never throws. */
  async close() {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    try {
      if (!socket.destroyed) {
        socket.write(buildPacket(CMD.EXIT, this.session, this.reply));
        await this.frames.next(1500).catch(() => {});
      }
    } catch {
      // nothing to do: we are hanging up anyway
    }
    socket.destroy();
  }

  async #ask(command, data = EMPTY, timeoutMs = this.replyTimeoutMs) {
    if (!this.socket) throw new MachineError("closed", "Not connected to the machine.");
    this.socket.write(buildPacket(command, this.session, this.reply, data));
    this.reply = (this.reply + 1) % 65535;
    for (;;) {
      const frame = await this.frames.next(timeoutMs);
      if (frame.code === CMD.EVENTS) continue; // a live notification nobody asked for
      return frame;
    }
  }

  /** One text setting of the machine ("~SerialNumber", "~DeviceName", "~Platform", "MAC"), or null when it has none. */
  async option(name) {
    const answer = await this.#ask(CMD.GET_OPTION, Buffer.from(`${name}\0`, "latin1"));
    if (!isOkCode(answer.code) || answer.data.length === 0) return null;
    const line = upToNul(answer.data);
    const eq = line.indexOf("=");
    return (eq >= 0 ? line.slice(eq + 1) : line).trim() || null;
  }

  async firmware() {
    const answer = await this.#ask(CMD.GET_VERSION);
    return isOkCode(answer.code) ? upToNul(answer.data) || null : null;
  }

  /** The machine's own clock: { year, month, day, hour, minute, second, text }. */
  async time() {
    const answer = await this.#ask(CMD.GET_TIME);
    if (!isOkCode(answer.code) || answer.data.length < 4) return null;
    const parts = decodeZkTime(answer.data.readUInt32LE(0));
    return { ...parts, text: stampText(parts) };
  }

  /** What the machine is. */
  async info() {
    return {
      serial: await this.option("~SerialNumber"),
      deviceName: await this.option("~DeviceName"),
      platform: await this.option("~Platform"),
      mac: await this.option("MAC"),
      firmware: await this.firmware(),
      time: await this.time(),
    };
  }

  /** How many people and check-ins the machine holds, and how many it can hold. */
  async sizes() {
    const answer = await this.#ask(CMD.GET_SIZES);
    if (!isOkCode(answer.code) || answer.data.length < 80) throw new MachineError("no", "The machine would not say how much it holds.");
    const f = [];
    for (let i = 0; i < 20; i++) f.push(answer.data.readInt32LE(i * 4));
    const out = {
      users: f[4],
      fingers: f[6],
      records: f[8],
      cards: f[12],
      fingersCap: f[14],
      usersCap: f[15],
      recordsCap: f[16],
      faces: 0,
      facesCap: 0,
    };
    if (answer.data.length >= 92) {
      out.faces = answer.data.readInt32LE(80);
      out.facesCap = answer.data.readInt32LE(88);
    }
    return out;
  }

  /** Everyone saved on the machine (names, IDs). Fingerprint data is not asked for and not read. */
  async users(count) {
    if (count === 0) return [];
    const raw = await this.#readBuffered(CMD.GET_USERS, 5, 0);
    return parseUsers(raw, count);
  }

  /**
   * The ONLY thing in this file that changes the machine: saves one person's record (the machine replaces the record
   * that has the same internal number). Callers pass a record exactly as users() read it (`person.rec`), with nothing
   * changed but the on/off bit made by recordWithSwitch(), so the name, ID, card, password and fingerprints stay as they were.
   */
  async writeUser(rec) {
    if (!Buffer.isBuffer(rec) || (rec.length !== 28 && rec.length !== 72)) {
      throw new MachineError("layout", "A person's record has a size this program does not know, so nothing was written.");
    }
    const answer = await this.#ask(CMD.USER_WRQ, rec);
    if (!isOkCode(answer.code)) throw new MachineError("no", `The machine did not accept the change to a person (${codeName(answer.code)}).`);
  }

  /** Tells the machine to reload its list of people after changes (without it a change may not count until the machine restarts). */
  async refresh() {
    const answer = await this.#ask(CMD.REFRESH_DATA);
    if (!isOkCode(answer.code)) throw new MachineError("no", `The machine did not accept the refresh after the change (${codeName(answer.code)}).`);
  }

  /** Every check-in the machine has kept, oldest first (the order the machine keeps them in). */
  async attendance(count, people = []) {
    if (count === 0) return { size: 0, records: [] };
    const raw = await this.#readBuffered(CMD.GET_LOGS, 0, 0);
    return parseAttendance(raw, count, people);
  }

  /** Asks the machine to get a big list ready and then fetches it piece by piece. */
  async #readBuffered(command, fct, ext) {
    const ask = Buffer.alloc(11);
    ask.writeInt8(1, 0);
    ask.writeInt16LE(command, 1);
    ask.writeInt32LE(fct, 3);
    ask.writeInt32LE(ext, 7);
    const first = await this.#ask(CMD.PREPARE_BUFFER, ask, this.dataTimeoutMs);
    if (first.code === CMD.DATA) return first.data; // a short list comes straight back
    if (first.code !== CMD.ACK_OK || first.data.length < 5) {
      throw new MachineError("no", `The machine would not hand over its list (${codeName(first.code)}). Try again in a minute.`);
    }
    const total = first.data.readUInt32LE(1);
    const parts = [];
    for (let start = 0; start < total; start += MAX_CHUNK) {
      parts.push(await this.#readChunk(start, Math.min(MAX_CHUNK, total - start)));
    }
    await this.#ask(CMD.FREE_DATA).catch(() => {}); // lets the machine drop its working copy
    return Buffer.concat(parts);
  }

  async #readChunk(start, size) {
    const ask = Buffer.alloc(8);
    ask.writeInt32LE(start, 0);
    ask.writeInt32LE(size, 4);
    const first = await this.#ask(CMD.READ_BUFFER, ask, this.dataTimeoutMs);
    if (first.code === CMD.DATA) {
      // The whole piece in one answer. (A machine may also split it over several answers.)
      const parts = [first.data];
      let got = first.data.length;
      while (got < size) {
        const more = await this.frames.next(this.dataTimeoutMs);
        if (more.code !== CMD.DATA) throw new MachineError("no", `The machine's list stopped early (${codeName(more.code)}).`);
        parts.push(more.data);
        got += more.data.length;
      }
      return Buffer.concat(parts);
    }
    if (first.code !== CMD.PREPARE_DATA || first.data.length < 4) {
      throw new MachineError("no", `The machine's list stopped early (${codeName(first.code)}).`);
    }
    const announced = first.data.readUInt32LE(0);
    const parts = [];
    let got = 0;
    while (got < announced) {
      const more = await this.frames.next(this.dataTimeoutMs);
      if (more.code !== CMD.DATA) throw new MachineError("no", `The machine's list stopped early (${codeName(more.code)}).`);
      parts.push(more.data);
      got += more.data.length;
    }
    // A closing "OK" follows the data. Some machines leave it out, so a quiet line is not an error.
    await this.frames.next(2000).catch((err) => {
      if (!(err instanceof MachineError) || err.kind !== "timeout") throw err;
    });
    return Buffer.concat(parts);
  }
}

/**
 * Quick test used by the network search: does a fingerprint machine answer at host:port?
 * Returns null when nothing (or something else) answers, otherwise { needsKey }.
 */
export async function probeMachine(host, port = 4370, { connectTimeoutMs = 700, replyTimeoutMs = 2500 } = {}) {
  let socket;
  try {
    socket = await openSocket(host, port, connectTimeoutMs);
  } catch {
    return null;
  }
  try {
    const frames = new FrameStream(socket, host, port);
    socket.write(buildPacket(CMD.CONNECT, 0, 0));
    const answer = await frames.next(replyTimeoutMs);
    if (answer.code === CMD.ACK_UNAUTH) return { needsKey: true };
    if (isOkCode(answer.code)) {
      socket.write(buildPacket(CMD.EXIT, answer.session, 1));
      return { needsKey: false };
    }
    return null;
  } catch {
    return null;
  } finally {
    socket.destroy();
  }
}
