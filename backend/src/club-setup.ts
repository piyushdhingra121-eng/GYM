// Creates a club with its owner account and the default message templates. One function for both ways of doing it:
// the command (npm run club:create) and the "Set up your gym" form on the sign-in page.
import bcrypt from "bcryptjs";
import { getDb } from "./db";
import { clubSlug, passwordProblem, validEmail } from "./club-rules";

export type NewClub = {
  name: string;
  /** Shown in the app as the owner. Empty means "Owner". */
  owner: string;
  email: string;
  password: string;
  /** Phone country code, digits only. Default 91. */
  country?: string;
  /** Default INR. */
  currency?: string;
  /** Default Asia/Kolkata. */
  timezone?: string;
};

export type CreatedClub = { clubId: number; staffId: number; slug: string };

/**
 * Saves the club, its owner and the default templates in ONE transaction: either all of it is saved or none of it,
 * so a failure half-way can never leave behind a club that has no owner.
 *
 * With onlyIfFirst it returns null, and saves nothing, when any club already exists. That check runs inside the same
 * write transaction as the inserts, so two people pressing the button at the same moment cannot both succeed.
 */
export function createClubWithOwner(input: NewClub, opts?: { onlyIfFirst?: false }): Promise<CreatedClub>;
export function createClubWithOwner(input: NewClub, opts: { onlyIfFirst: boolean }): Promise<CreatedClub | null>;
export async function createClubWithOwner(input: NewClub, opts: { onlyIfFirst?: boolean } = {}): Promise<CreatedClub | null> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const problem = !name ? "A club needs a name." : !validEmail(email) ? "That email address doesn't look right." : passwordProblem(input.password);
  if (problem) throw new Error(problem);

  const { DEFAULT_TEMPLATES } = await import("./seed");
  const db = await getDb();
  const hash = await bcrypt.hash(input.password, 10); // before the transaction, so the database isn't held while hashing
  const now = new Date().toISOString();

  const tx = await db.transaction("write");
  try {
    if (opts.onlyIfFirst && Number((await tx.execute("SELECT COUNT(*) AS n FROM clubs")).rows[0][0]) > 0) {
      await tx.rollback();
      return null;
    }
    const base = clubSlug(name);
    let slug = base;
    for (let n = 2; (await tx.execute({ sql: "SELECT 1 FROM clubs WHERE slug = ?", args: [slug] })).rows.length; n++) {
      slug = `${base}-${n}`;
    }

    const club = await tx.execute({
      sql: "INSERT INTO clubs (slug, name, country_code, currency, timezone, created_at) VALUES (?,?,?,?,?,?)",
      args: [
        slug,
        name,
        (input.country ?? "91").replace(/\D/g, "") || "91",
        (input.currency ?? "INR").toUpperCase(),
        input.timezone ?? "Asia/Kolkata",
        now,
      ],
    });
    const clubId = Number(club.lastInsertRowid);
    const staff = await tx.execute({
      sql: "INSERT INTO staff (club_id, name, email, password_hash, role, created_at) VALUES (?,?,?,?,'owner',?)",
      args: [clubId, input.owner.trim() || "Owner", email, hash, now],
    });
    await tx.batch(
      DEFAULT_TEMPLATES.map(([key, label, body]) => ({
        sql: "INSERT INTO templates (club_id, key, label, body) VALUES (?,?,?,?)",
        args: [clubId, key, label, body],
      })),
    );
    await tx.commit();
    return { clubId, staffId: Number(staff.lastInsertRowid), slug };
  } catch (e) {
    await tx.rollback().catch(() => {});
    throw e;
  } finally {
    tx.close();
  }
}
