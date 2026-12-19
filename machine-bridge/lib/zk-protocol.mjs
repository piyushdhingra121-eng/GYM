// The "PC connection" language of ZKTeco-style fingerprint machines (Identix, K30, F18, ...), as far as this program
// needs it. It is written from the public descriptions of that language (the open-source pyzk project and the
// "zk-protocol" notes), not from any vendor program. Nearly everything here READS from the machine. The only command that
// changes something is USER_WRQ ("save this person's record"), used for exactly one purpose: flipping a person's
// on/off switch (see zk-client.mjs writeUser and access.mjs).

export const MAGIC = Buffer.from([0x50, 0x50, 0x82, 0x7d]);

/** Command and answer codes. */
export const CMD = Object.freeze({
  USER_WRQ: 8,
  GET_USERS: 9,
  GET_OPTION: 11,
  GET_LOGS: 13,
  GET_SIZES: 50,
  GET_TIME: 201,
  EVENTS: 500,
  CONNECT: 1000,
  EXIT: 1001,
  REFRESH_DATA: 1013,
  GET_VERSION: 1100,
  AUTH: 1102,
  PREPARE_DATA: 1500,
  DATA: 1501,
  FREE_DATA: 1502,
  PREPARE_BUFFER: 1503,
  READ_BUFFER: 1504,
  ACK_OK: 2000,
  ACK_ERROR: 2001,
  ACK_DATA: 2002,
  ACK_RETRY: 2003,
  ACK_REPEAT: 2004,
  ACK_UNAUTH: 2005,
});

export function codeName(code) {
  for (const [name, value] of Object.entries(CMD)) if (value === code) return name;
  return `code ${code}`;
}

/** An answer that means "yes, here you go". */
export const isOkCode = (code) => code === CMD.ACK_OK || code === CMD.PREPARE_DATA || code === CMD.DATA;

/**
 * The checksum of a packet (the packet without its 8-byte start marker, with the checksum field set to 0): the 16-bit
 * little-endian words are added up, the carries are folded back in, and the result is inverted.
 */
export function checksum(payload) {
  let sum = 0;
  for (let i = 0; i + 1 < payload.length; i += 2) sum += payload[i] | (payload[i + 1] << 8);
  if (payload.length % 2 === 1) sum += payload[payload.length - 1];
  while (sum > 0xffff) sum = (sum & 0xffff) + Math.floor(sum / 0x10000);
  return ~sum & 0xffff;
}

/** One request, ready to send: start marker + length + (command, checksum, session, reply number, data). */
export function buildPacket(command, session, reply, data = Buffer.alloc(0)) {
  const payload = Buffer.alloc(8 + data.length);
  payload.writeUInt16LE(command, 0);
  payload.writeUInt16LE(0, 2);
  payload.writeUInt16LE(session, 4);
  payload.writeUInt16LE(reply, 6);
  data.copy(payload, 8);
  payload.writeUInt16LE(checksum(payload), 2);
  const head = Buffer.alloc(8);
  MAGIC.copy(head, 0);
  head.writeUInt32LE(payload.length, 4);
  return Buffer.concat([head, payload]);
}

/** Splits one payload (what follows the 8-byte start marker and length) into its parts. */
export function parsePayload(payload) {
  return {
    code: payload.readUInt16LE(0),
    checksum: payload.readUInt16LE(2),
    session: payload.readUInt16LE(4),
    reply: payload.readUInt16LE(6),
    data: Buffer.from(payload.subarray(8)),
  };
}

/** True when the checksum written in a payload is the right one. */
export function checksumIsRight(payload) {
  const copy = Buffer.from(payload);
  const written = copy.readUInt16LE(2);
  copy.writeUInt16LE(0, 2);
  return checksum(copy) === written;
}

/**
 * The answer to "the machine asked for its Comm Key": the key, scrambled together with the session number.
 * `key` is the Comm Key number (0 to 999999) shown in the machine's menu under COMM.
 */
export function makeCommKey(key, session, ticks = 50) {
  let k = 0;
  for (let i = 0; i < 32; i++) k = ((k << 1) | ((key >>> i) & 1)) >>> 0; // the 32 bits of the key, in reverse order
  k = (k + session) >>> 0;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(k);
  b[0] ^= 0x5a; // Z
  b[1] ^= 0x4b; // K
  b[2] ^= 0x53; // S
  b[3] ^= 0x4f; // O
  const swapped = Buffer.from([b[2], b[3], b[0], b[1]]); // the two 16-bit halves trade places
  const t = ticks & 0xff;
  return Buffer.from([swapped[0] ^ t, swapped[1] ^ t, t, swapped[3] ^ t]);
}

// ---- Dates and times -------------------------------------------------------------------------------------------

/**
 * The machine keeps a time as one number: seconds, minutes, hours, days (31 per "month"), months (12 per "year"),
 * years since 2000. It has no time zone: it is the clock on the machine's own wall.
 */
export function decodeZkTime(value) {
  let t = value >>> 0;
  const second = t % 60;
  t = Math.floor(t / 60);
  const minute = t % 60;
  t = Math.floor(t / 60);
  const hour = t % 24;
  t = Math.floor(t / 24);
  const day = (t % 31) + 1;
  t = Math.floor(t / 31);
  const month = (t % 12) + 1;
  t = Math.floor(t / 12);
  return { year: t + 2000, month, day, hour, minute, second };
}

/** The opposite of decodeZkTime (used by the pretend machine in the tests). */
export function encodeZkTime({ year, month, day, hour, minute, second }) {
  const days = ((year % 100) * 12 + (month - 1)) * 31 + (day - 1);
  return (days * 86400 + (hour * 60 + minute) * 60 + second) >>> 0;
}

const pad = (n, width = 2) => String(n).padStart(width, "0");

/** "2026-12-18 17:55:03" */
export function stampText({ year, month, day, hour, minute, second }) {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** A real calendar date and time (the number format allows "31 November"; a real clock never shows one). */
export function isRealTime({ year, month, day, hour, minute, second }) {
  return (
    year >= 2000 &&
    year <= 2099 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  );
}
