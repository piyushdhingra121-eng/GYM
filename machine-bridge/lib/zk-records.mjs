// Turning the bytes a machine sends into people and check-ins. Different machines (and different firmware versions of
// the same machine) pack the same facts into records of different sizes; the layouts here are the ones that are known
// from the open-source pyzk project and from the public protocol notes.
import { decodeZkTime, isRealTime, stampText } from "./zk-protocol.mjs";

/** The machine sent something this program does not know how to read. */
export class LayoutError extends Error {
  constructor(message) {
    super(message);
    this.name = "LayoutError";
  }
}

const text = (buf) => {
  const end = buf.indexOf(0);
  const slice = end >= 0 ? buf.subarray(0, end) : buf;
  return slice.toString("utf8").replace(/�/g, "").trim();
};

/** A machine ID as it is compared with the member numbers: digits lose leading zeros ("0007" = "7"); anything else stays as typed. */
export function normalizeId(value) {
  const s = String(value ?? "").replace(/\0/g, "").trim();
  if (/^\d+$/.test(s)) return s.replace(/^0+(?=\d)/, "");
  return s;
}

const MARKER = Buffer.from([0xff, 0x32, 0x35, 0x35, 0, 0, 0, 0, 0]); // some firmware puts this in front of a record

/** Which record size (in bytes) a bulk read used: the total divided by the record count, or a good guess. */
function pickRecordSize(totalBytes, count, sizes, looksRight) {
  if (count > 0 && totalBytes % count === 0 && sizes.includes(totalBytes / count)) return totalBytes / count;
  const fits = sizes.filter((s) => totalBytes % s === 0 && totalBytes >= s);
  for (const s of fits) if (looksRight(s)) return s;
  return fits.length === 1 ? fits[0] : 0;
}

/**
 * People saved on the machine.
 * `raw` is what the machine sent: 4 bytes with the total size, then the records.
 * Returns [{ uid, userId, name, privilege, card, rec }]. `rec` is a private copy of the person's whole record, byte for
 * byte, so that it can be written back with nothing changed but the on/off switch (see recordWithSwitch).
 */
export function parseUsers(raw, count) {
  if (raw.length <= 4) return [];
  const total = Math.min(raw.readUInt32LE(0), raw.length - 4);
  const body = raw.subarray(4, 4 + total);
  // Without a count to divide by, the newer (72-byte) layout is the better bet.
  const size = pickRecordSize(total, count, [72, 28], () => true);
  if (size !== 28 && size !== 72) {
    throw new LayoutError(`The machine lists its people in records of ${count > 0 ? Math.round(total / count) : "an unknown number of"} bytes, which this program does not know.`);
  }
  const people = [];
  for (let at = 0; at + size <= body.length; at += size) {
    const rec = body.subarray(at, at + size);
    if (size === 28) {
      people.push({
        uid: rec.readUInt16LE(0),
        privilege: rec[2],
        name: text(rec.subarray(8, 16)),
        card: rec.readUInt32LE(16),
        userId: normalizeId(String(rec.readUInt32LE(24))),
        rec: Buffer.from(rec),
      });
    } else {
      people.push({
        uid: rec.readUInt16LE(0),
        privilege: rec[2],
        name: text(rec.subarray(11, 35)),
        card: rec.readUInt32LE(35),
        userId: normalizeId(text(rec.subarray(48, 72))),
        rec: Buffer.from(rec),
      });
    }
  }
  return people;
}

// The "permission" byte of a person (the third byte of the record) holds two things, as the public protocol notes say:
//   bit 0      = 1 when the person is switched OFF (the machine does not accept them), 0 when they are switched on
//   bits 1 - 3 = what the person may do on the machine: 0 = common user, 1 = enroller, 3 = admin, 7 = super admin
// This program only ever flips bit 0, and only for common users: it never touches an admin or an enroller.
export const OFF_BIT = 0x01;
export const LEVEL_BITS = 0x0e;

/** A person who only uses the machine (not an enroller or admin: those are never switched off by this program). */
export const isCommonUser = (person) => (person.privilege & LEVEL_BITS) === 0;

/** The machine is not accepting this person. */
export const isSwitchedOff = (person) => (person.privilege & OFF_BIT) === OFF_BIT;

/** A copy of a person's record with the on/off switch set (off = true) or cleared. Every other byte stays exactly as it was. */
export function recordWithSwitch(rec, off) {
  const copy = Buffer.from(rec);
  copy[2] = off ? copy[2] | OFF_BIT : copy[2] & ~OFF_BIT & 0xff;
  return copy;
}

function plausible(rec, size) {
  const t = size === 16 ? rec.readUInt32LE(4) : size === 8 ? rec.readUInt32LE(3) : rec.readUInt32LE(27);
  return isRealTime(decodeZkTime(t));
}

/**
 * Check-ins stored on the machine.
 * `raw` is what the machine sent: 4 bytes with the total size, then the records.
 * `people` (from parseUsers) is only needed for machines that store a short internal number instead of the ID.
 * Returns { size, records: [{ userId, stamp, verify, state }] } in the order the machine keeps them.
 */
export function parseAttendance(raw, count, people = []) {
  if (raw.length <= 4) return { size: 0, records: [] };
  const total = Math.min(raw.readUInt32LE(0), raw.length - 4);
  const body = raw.subarray(4, 4 + total);
  const size = pickRecordSize(total, count, [40, 16, 8], (s) => {
    for (let at = 0, n = 0; at + s <= body.length && n < 20; at += s, n++) if (!plausible(body.subarray(at, at + s), s)) return false;
    return true;
  });
  if (size === 0) {
    throw new LayoutError(
      `The machine keeps its check-ins in records of ${count > 0 ? Math.round(total / count) : "an unknown number of"} bytes, which this program does not know.`,
    );
  }
  const byUid = new Map(people.map((p) => [p.uid, p.userId]));
  const records = [];
  let at = 0;
  while (at + size <= body.length) {
    if (size === 40 && body.subarray(at, at + MARKER.length).equals(MARKER)) {
      at += MARKER.length;
      if (at + size > body.length) break;
    }
    const rec = body.subarray(at, at + size);
    at += size;
    let userId;
    let verify;
    let state;
    let time;
    if (size === 40) {
      userId = normalizeId(text(rec.subarray(2, 26)));
      verify = rec[26];
      time = rec.readUInt32LE(27);
      state = rec[31];
    } else if (size === 16) {
      userId = normalizeId(String(rec.readUInt32LE(0)));
      time = rec.readUInt32LE(4);
      verify = rec[8];
      state = rec[9];
    } else {
      const uid = rec.readUInt16LE(0);
      userId = normalizeId(byUid.get(uid) ?? String(uid));
      verify = rec[2];
      time = rec.readUInt32LE(3);
      state = rec[7];
    }
    const parts = decodeZkTime(time);
    if (!isRealTime(parts) || userId === "") continue;
    records.push({ userId, stamp: stampText(parts), parts, verify, state });
  }
  return { size, records };
}
