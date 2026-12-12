// Slows down password guessing at the sign-in page.
//
// Every wrong password is written down, in the database and not in memory (on function-style hosting the program's
// memory is thrown away between visits). When too many pile up, sign-in is paused for a while, and a paused sign-in is
// refused even with the right password. Ordinary typing mistakes stay far below the limits.
import { exec, q1, tx } from "./db";
import { isCloudflareWorkers } from "./runtime";

type Rule = { max: number; minutes: number; sameEmail: boolean; sameDevice: boolean };

const RULES: Rule[] = [
  // The same email from the same device (a phone, a computer): 5 wrong passwords, then a 15 minute pause.
  { max: 5, minutes: 15, sameEmail: true, sameDevice: true },
  // The same email from anywhere: stops guessing that is spread over many devices.
  { max: 20, minutes: 60, sameEmail: true, sameDevice: false },
  // One device trying many emails.
  { max: 30, minutes: 15, sameEmail: false, sameDevice: true },
];

// Nothing older than the longest window is ever looked at.
const KEEP_SECONDS = Math.max(...RULES.map((r) => r.minutes)) * 60;

export type LoginKey = { email: string; ip: string | null };
type HeaderReader = { get(name: string): string | null };

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * The visitor's address as the host reports it, or null when it can't be told (the rules about devices are then
 * skipped, so everyone is not lumped together as one device). Netlify and Fly.io set their own header, and so does
 * Cloudflare (CF-Connecting-IP, trusted only when the code really runs in a Cloudflare Worker, because on any other
 * host a visitor could send that header themselves); the X-Forwarded-For fallback can be faked by a visitor on a host
 * with no proxy in front, which only helps them dodge the per-device rules: the per-email rule still holds.
 */
export function clientIp(h: HeaderReader): string | null {
  const raw =
    (isCloudflareWorkers() ? h.get("cf-connecting-ip") : null) ??
    h.get("x-nf-client-connection-ip") ??
    h.get("fly-client-ip") ??
    h.get("x-forwarded-for")?.split(",")[0] ??
    null;
  const ip = raw?.trim();
  return ip && ip.length <= 64 ? ip : null;
}

export function loginKey(email: string, h: HeaderReader): LoginKey {
  return { email: email.trim().toLowerCase().slice(0, 254), ip: clientIp(h) };
}

/**
 * How long sign-in is paused for this email and device (0 = go ahead), and how many wrong passwords this email has
 * recently had from this device (so a good sign-in knows whether there is anything to clear).
 */
export async function checkLock(key: LoginKey, now = nowSeconds()): Promise<{ waitMinutes: number; sameDeviceFailures: number }> {
  const results = await Promise.all(
    RULES.map(async (r) => {
      if (r.sameDevice && !key.ip) return { wait: 0, n: 0 };
      const where = ["at > ?"];
      const args: (string | number)[] = [now - r.minutes * 60];
      if (r.sameEmail) {
        where.push("email = ?");
        args.push(key.email);
      }
      if (r.sameDevice) {
        where.push("ip = ?");
        args.push(key.ip!);
      }
      const cond = where.join(" AND ");
      const n = Number((await q1<{ n: number }>(`SELECT COUNT(*) AS n FROM login_failures WHERE ${cond}`, args))?.n ?? 0);
      if (n < r.max) return { wait: 0, n };
      // Paused until enough of the oldest wrong passwords have aged out of the window to get back under the limit.
      const edge = await q1<{ at: number }>(
        `SELECT at FROM login_failures WHERE ${cond} ORDER BY at ASC LIMIT 1 OFFSET ?`,
        [...args, n - r.max],
      );
      const until = Number(edge?.at ?? now) + r.minutes * 60;
      return { wait: Math.max(1, Math.ceil((until - now) / 60)), n };
    }),
  );
  return { waitMinutes: Math.max(...results.map((x) => x.wait)), sameDeviceFailures: results[0].n };
}

/** Write down one wrong password (and tidy away the old ones, in the same trip to the database). */
export async function recordFailure(key: LoginKey, now = nowSeconds()): Promise<void> {
  await tx([
    { sql: "INSERT INTO login_failures (email, ip, at) VALUES (?, ?, ?)", args: [key.email, key.ip, now] },
    { sql: "DELETE FROM login_failures WHERE at <= ?", args: [now - KEEP_SECONDS] },
  ]);
}

/** A right password: forget this email's earlier mistakes from this device. */
export async function clearFailures(key: LoginKey): Promise<void> {
  if (!key.ip) return;
  await exec("DELETE FROM login_failures WHERE email = ? AND ip = ?", [key.email, key.ip]);
}

export function lockMessage(minutes: number): string {
  return `Too many wrong tries. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again. Signing in stays paused until then, even with the right password.`;
}
