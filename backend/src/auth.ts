import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { q1 } from "./db";
import { can, type Club, type Role, type SessionUser } from "./types";

const COOKIE = "rw_session";
const MAX_AGE = 60 * 60 * 24 * 14; // 14 days

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is not set");
    return new TextEncoder().encode("dev-only-insecure-secret-change-me-0123456789");
  }
  return new TextEncoder().encode(s);
}

export async function createSession(u: SessionUser) {
  const token = await new SignJWT({ ...u })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    return {
      staffId: Number(payload.staffId),
      clubId: Number(payload.clubId),
      role: payload.role as Role,
      name: String(payload.name),
    };
  } catch {
    return null;
  }
});

/** Signed-in staff member + their club, or redirect to /login. Re-checks that the account is still active. */
export const getContext = cache(async (): Promise<{ user: SessionUser; club: Club }> => {
  const s = await getSession();
  if (!s) redirect("/login");
  // One question to the database, not two one after the other: every page and every tap starts here, and when the
  // database is far away (Turso) each question costs a full trip there and back.
  const row = await q1<Club & { staff_name: string; role: Role; active: number }>(
    `SELECT s.name AS staff_name, s.role, s.active,
            c.id, c.slug, c.name, c.phone, c.address, c.brand_color, c.country_code, c.currency, c.timezone
     FROM staff s JOIN clubs c ON c.id = s.club_id
     WHERE s.id = ? AND s.club_id = ?`,
    [s.staffId, s.clubId],
  );
  if (!row || !row.active) redirect("/login");
  const club: Club = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    phone: row.phone,
    address: row.address,
    brand_color: row.brand_color,
    country_code: row.country_code,
    currency: row.currency,
    timezone: row.timezone,
  };
  return { user: { ...s, name: row.staff_name, role: row.role }, club };
});

/** For pages and actions limited to owners/managers. */
export async function requireManager(what: "revenue" | "plans" | "settings" | "export" = "settings") {
  const ctx = await getContext();
  if (!can(ctx.user.role, what)) redirect("/staff");
  return ctx;
}
