// The "Set up your gym" form creates an owner account while nobody is signed in, so it must not be open to whoever can
// reach the website. It is offered only on the computer that runs the app, and only while no gym exists yet (the second
// part is checked where the gym is saved, in club-setup.ts).
import { headers } from "next/headers";

type HeaderReader = { get(name: string): string | null };

const loopback = (address: string) => {
  const a = address.trim().toLowerCase().replace(/^::ffff:/, "");
  return a === "::1" || /^127(\.\d{1,3}){3}$/.test(a);
};

/**
 * True only when the request reached this computer by its own name (localhost, 127.0.0.1) and came from this computer.
 *
 * Next.js fills in x-forwarded-for with the real address of the other end when the request didn't bring one, so a
 * phone or laptop on the same Wi-Fi shows up there even if it types "localhost" as the site name.
 * It is a safeguard, not a lock: someone on your own network who forges both headers by hand could get past it.
 * That is why the form exists only until the first gym has been created.
 */
export function isThisComputer(h: HeaderReader): boolean {
  const host = (h.get("host") ?? "").trim().toLowerCase();
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  if (name !== "localhost" && name !== "127.0.0.1" && name !== "[::1]") return false;
  if (h.get("forwarded") || h.get("x-real-ip")) return false; // something sits in between, like a proxy or a tunnel
  const forwardedHost = h.get("x-forwarded-host");
  if (forwardedHost && forwardedHost.trim().toLowerCase() !== host) return false; // a proxy serving another site name
  const from = h.get("x-forwarded-for");
  if (from && !from.split(",").every(loopback)) return false;
  return true;
}

export async function canSetUpHere(): Promise<boolean> {
  return isThisComputer(await headers());
}
