// A PRETEND fingerprint machine for the tests: it talks the same network language as a real ZKTeco-style machine (Identix,
// K40, F18, ...) as far as the machine program uses it, keeps its people and check-ins in memory, and can be told to misbehave
// (refuse a change, ignore it, damage a record, hang up) so that the safety checks of the machine program can be tried.
// It is never used for anything but tests. It listens on 127.0.0.1 only.
import net from "node:net";
import { CMD, buildPacket, encodeZkTime, parsePayload } from "../../machine-bridge/lib/zk-protocol.mjs";

const SESSION = 4242;
const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
};

/** One person as the machine stores it (the same layouts the program reads: 72 bytes on newer firmware, 28 on older). */
export function userRecord({ uid, userId, name = "", privilege = 0, password = "", card = 0, group = "1" }, size = 72) {
  const rec = Buffer.alloc(size);
  rec.writeUInt16LE(uid, 0);
  rec[2] = privilege;
  if (size === 72) {
    rec.write(password.slice(0, 8), 3, "latin1");
    rec.write(name, 11, 24, "utf8");
    rec.writeUInt32LE(card, 35);
    rec.write(String(group).slice(0, 7), 40, "latin1");
    rec.write(String(userId), 48, 24, "latin1");
  } else {
    rec.write(password.slice(0, 5), 3, "latin1");
    rec.write(name, 8, 8, "utf8");
    rec.writeUInt32LE(card, 16);
    rec[21] = Number(group) & 0xff;
    rec.writeUInt32LE(Number(userId), 24);
  }
  return rec;
}

const idOf = (rec) => {
  if (rec.length === 28) return String(rec.readUInt32LE(24));
  const raw = rec.subarray(48, 72);
  const end = raw.indexOf(0);
  return (end >= 0 ? raw.subarray(0, end) : raw).toString("latin1");
};

/** "0007" and "7" are the same ID (as the program compares them). */
const norm = (s) => (/^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s);

/** A check-in as the machine stores it (40 bytes): uid, user ID text, how, time, in/out. */
function punchRecord({ userId, stamp, verify = 1, state = 0 }) {
  const rec = Buffer.alloc(40);
  rec.writeUInt16LE(Number(userId) & 0xffff, 0);
  rec.write(String(userId), 2, 24, "latin1");
  rec[26] = verify;
  const [d, t] = stamp.split(" ");
  const [year, month, day] = d.split("-").map(Number);
  const [hour, minute, second] = t.split(":").map(Number);
  rec.writeUInt32LE(encodeZkTime({ year, month, day, hour, minute, second }), 27);
  rec[31] = state;
  return rec;
}

export class FakeMachine {
  /**
   * users: [{ uid, userId, name, privilege, password, card, group }]   punches: [{ userId, stamp, verify, state }]
   * behave (can be changed while the machine runs; a number means "for the next N times", true means always):
   *   rejectWrites  answers "no" to a saved person        ignoreWrites  says "ok" but changes nothing
   *   mangleName    wipes the name of the person written   collateral    also flips the on/off bit of the NEXT person
   *   failRefresh   answers "no" to the refresh command    dropAfterWrites  hangs up after that many saved people
   *   ignoresFlag   (door) accepts everybody even when switched off      inline  sends short lists in one answer
   */
  constructor({ users = [], punches = [], recordSize = 72, serial = "FAKE0000001", behave = {}, now = { year: 2026, month: 12, day: 19, hour: 10, minute: 0, second: 0 } } = {}) {
    this.size = recordSize;
    this.recs = users.map((u) => userRecord(u, recordSize));
    this.punches = punches;
    this.serial = serial;
    this.behave = { ...behave };
    this.clock = now;
    this.log = [];
    this.writes = [];
    this.writeCount = 0;
    this.refreshes = 0;
    this.sockets = new Set();
    this.server = net.createServer((socket) => this.#onSocket(socket));
    this.port = 0;
  }

  async listen() {
    await new Promise((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.port = this.server.address().port;
    return this.port;
  }

  async close() {
    for (const s of this.sockets) s.destroy();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** How many times a command (a CMD code) has been received. */
  count(code) {
    return this.log.filter((c) => c === code).length;
  }

  /** A person's saved record (a copy), found by User ID text, or undefined. */
  record(userId) {
    const rec = this.recs.find((r) => norm(idOf(r)) === norm(String(userId)));
    return rec ? Buffer.from(rec) : undefined;
  }

  /** Is this person switched off? (Bit 0 of the permission byte.) */
  isOff(userId) {
    const rec = this.record(userId);
    return rec ? (rec[2] & 1) === 1 : undefined;
  }

  /** Every person's record, in order (copies). */
  snapshot() {
    return this.recs.map((r) => Buffer.from(r));
  }

  /** What the door does when this person puts a finger on the machine. */
  fingerTry(userId) {
    const rec = this.record(userId);
    if (!rec) return "unknown";
    if (this.behave.ignoresFlag) return "accepted";
    return rec[2] & 1 ? "refused" : "accepted";
  }

  /** Is this misbehaviour on right now? A number counts down. */
  #take(name) {
    const v = this.behave[name];
    if (v === true) return true;
    if (typeof v === "number" && v > 0) {
      this.behave[name] = v - 1;
      return true;
    }
    return false;
  }

  #onSocket(socket) {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", () => {});
    let buf = Buffer.alloc(0);
    const state = { prepared: null };
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 8) return;
        const length = buf.readUInt32LE(4);
        if (buf.length < 8 + length) return;
        const payload = buf.subarray(8, 8 + length);
        buf = buf.subarray(8 + length);
        if (state.dropped) continue; // it has hung up: whatever still arrives is ignored
        this.#handle(socket, state, parsePayload(payload));
      }
    });
  }

  #usersBody() {
    return Buffer.concat(this.recs);
  }

  #handle(socket, state, req) {
    const reply = (code, data = Buffer.alloc(0)) => socket.write(buildPacket(code, SESSION, req.reply, data));
    this.log.push(req.code);
    switch (req.code) {
      case CMD.CONNECT:
        return reply(CMD.ACK_OK);
      case CMD.EXIT:
        reply(CMD.ACK_OK);
        return socket.end();
      case CMD.GET_OPTION: {
        const name = req.data.toString("latin1").replace(/\0[\s\S]*$/, "");
        const values = { "~SerialNumber": this.serial, "~DeviceName": "FakeK40", "~Platform": "ZMM220_TFT", MAC: "00:17:61:00:00:01" };
        return name in values ? reply(CMD.ACK_OK, Buffer.from(`${name}=${values[name]}\0`, "latin1")) : reply(CMD.ACK_OK);
      }
      case CMD.GET_VERSION:
        return reply(CMD.ACK_OK, Buffer.from("Ver 6.60 Fake\0", "latin1"));
      case CMD.GET_TIME:
        return reply(CMD.ACK_OK, u32(encodeZkTime(this.clock)));
      case CMD.GET_SIZES: {
        const d = Buffer.alloc(92);
        d.writeInt32LE(this.recs.length, 16); // people
        d.writeInt32LE(this.recs.length, 24); // fingerprints
        d.writeInt32LE(this.punches.length, 32); // check-ins
        d.writeInt32LE(3000, 60); // room for people
        d.writeInt32LE(100000, 64); // room for check-ins
        return reply(CMD.ACK_OK, d);
      }
      case CMD.PREPARE_BUFFER: {
        const command = req.data.readInt16LE(1);
        const body = command === CMD.GET_USERS ? this.#usersBody() : command === CMD.GET_LOGS ? Buffer.concat(this.punches.map(punchRecord)) : Buffer.alloc(0);
        state.prepared = Buffer.concat([u32(body.length), body]);
        if (this.behave.inline && state.prepared.length < 60000) return reply(CMD.DATA, state.prepared);
        return reply(CMD.ACK_OK, Buffer.concat([Buffer.from([0]), u32(state.prepared.length)]));
      }
      case CMD.READ_BUFFER: {
        const start = req.data.readInt32LE(0);
        const size = req.data.readInt32LE(4);
        const piece = (state.prepared ?? Buffer.alloc(0)).subarray(start, start + size);
        reply(CMD.PREPARE_DATA, u32(piece.length));
        for (let at = 0; at < piece.length; at += 1000) reply(CMD.DATA, piece.subarray(at, at + 1000));
        return reply(CMD.ACK_OK);
      }
      case CMD.FREE_DATA:
        state.prepared = null;
        return reply(CMD.ACK_OK);
      case CMD.USER_WRQ: {
        this.writes.push(Buffer.from(req.data));
        if (this.#take("rejectWrites") || req.data.length !== this.size) return reply(CMD.ACK_ERROR);
        const uid = req.data.readUInt16LE(0);
        const at = this.recs.findIndex((r) => r.readUInt16LE(0) === uid);
        if (!this.#take("ignoreWrites")) {
          const next = Buffer.from(req.data);
          if (this.#take("mangleName")) next.fill(0, this.size === 72 ? 11 : 8, this.size === 72 ? 35 : 16);
          if (at >= 0) {
            this.recs[at] = next;
            if (this.#take("collateral")) {
              const other = (at + 1) % this.recs.length;
              if (other !== at) this.recs[other][2] ^= 1;
            }
          } else {
            this.recs.push(next);
          }
        }
        this.writeCount++;
        reply(CMD.ACK_OK);
        const limit = this.behave.dropAfterWrites;
        if (typeof limit === "number" && limit > 0 && this.writeCount >= limit) {
          // hang up right after the answer (end() lets the answer get out first)
          state.dropped = true;
          socket.end();
          setTimeout(() => socket.destroy(), 30);
        }
        return;
      }
      case CMD.REFRESH_DATA:
        this.refreshes++;
        return reply(this.#take("failRefresh") ? CMD.ACK_ERROR : CMD.ACK_OK);
      default:
        return reply(CMD.ACK_OK);
    }
  }
}
