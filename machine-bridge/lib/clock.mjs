// Clock helpers. The machine's time has no time zone: it is "what the clock on the wall says". Comparing it with
// this computer's time therefore means looking at this computer's clock in the gym's time zone.

const pad = (n, width = 2) => String(n).padStart(width, "0");

/** The wall-clock time now in a time zone, as { year, month, day, hour, minute, second }. */
export function wallClockNow(timeZone, at = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(at);
  } catch {
    return {
      year: at.getFullYear(),
      month: at.getMonth() + 1,
      day: at.getDate(),
      hour: at.getHours(),
      minute: at.getMinutes(),
      second: at.getSeconds(),
    };
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute"), second: get("second") };
}

export const asMillis = (t) => Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);

/** "2026-12-18 17:55:03" for a wall-clock time. */
export const stampOf = (t) => `${pad(t.year, 4)}-${pad(t.month)}-${pad(t.day)} ${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`;

/** A stamp moved by some seconds (stamps are wall-clock text, so this is plain date arithmetic). */
export function shiftStamp(stamp, seconds) {
  const [d, t] = stamp.split(" ");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi, s] = t.split(":").map(Number);
  const moved = new Date(Date.UTC(y, mo - 1, da, h, mi, s) + seconds * 1000);
  return moved.toISOString().slice(0, 19).replace("T", " ");
}

/** How far the machine's clock is ahead (+) or behind (-) this computer's, in seconds. */
export function clockDifferenceSeconds(machineTime, timeZone) {
  return Math.round((asMillis(machineTime) - asMillis(wallClockNow(timeZone))) / 1000);
}

/** "5 minutes ahead", "2 hours behind", "right". */
export function describeDifference(seconds) {
  const abs = Math.abs(seconds);
  if (abs < 90) return "right";
  const unit = abs >= 3600 ? `${Number((abs / 3600).toFixed(1))} hours` : `${Math.round(abs / 60)} minutes`;
  return `${unit} ${seconds > 0 ? "ahead" : "behind"}`;
}
