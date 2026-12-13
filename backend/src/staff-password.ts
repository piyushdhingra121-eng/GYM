// Gives an existing staff account a new password (and, when asked, a new email): the part of  npm run password:reset
// that touches the database. Nothing from the website framework in here, so a command can import it.
import bcrypt from "bcryptjs";
import { q, q1, tx, type Stmt } from "./db";
import { passwordProblem, validEmail } from "./club-rules";

export type StaffAccount = { id: number; name: string; email: string; role: string; active: number; club: string };

/** Something the person can fix, said in plain words (a password that is too short, an email that is taken). */
export class LoginChangeProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoginChangeProblem";
  }
}

/** Every staff account, with the name of its gym, oldest first. */
export function listStaffAccounts(): Promise<StaffAccount[]> {
  return q<StaffAccount>(
    "SELECT s.id, s.name, s.email, s.role, s.active, c.name AS club FROM staff s JOIN clubs c ON c.id = s.club_id ORDER BY s.id",
  );
}

/**
 * Saves a new password for one account, and a new email too when one is given, in one all-or-nothing step. It also
 * forgets the wrong-password notes of the old and the new email (see login-limit.ts), so the sign-in lock can't hold up
 * the first sign-in with the new details. Throws LoginChangeProblem when something can't be used.
 *
 * Anyone already signed in as this account stays signed in until their sign-in runs out: a sign-in is a signed cookie
 * (see auth.ts), not something the database can call back.
 */
export async function changeStaffLogin(staffId: number, change: { password: string; email?: string }): Promise<{ email: string }> {
  const problem = passwordProblem(change.password);
  if (problem) throw new LoginChangeProblem(problem);

  const account = await q1<{ club_id: number; email: string }>("SELECT club_id, email FROM staff WHERE id = ?", [staffId]);
  if (!account) throw new LoginChangeProblem("That account is not in the database any more.");

  const oldEmail = account.email.trim().toLowerCase();
  const asked = change.email?.trim().toLowerCase();
  const newEmail = asked && asked !== oldEmail ? asked : undefined; // an empty answer, or the same email, changes nothing
  if (newEmail) {
    if (!validEmail(newEmail)) throw new LoginChangeProblem("That doesn't look like an email address.");
    const taken = await q1("SELECT 1 AS taken FROM staff WHERE club_id = ? AND lower(email) = ? AND id <> ?", [account.club_id, newEmail, staffId]);
    if (taken) throw new LoginChangeProblem("Someone else in this gym already signs in with that email.");
  }

  const hash = await bcrypt.hash(change.password, 10); // the same strength as Settings and the "Set up your gym" form
  const statements: Stmt[] = [
    newEmail
      ? { sql: "UPDATE staff SET password_hash = ?, email = ? WHERE id = ?", args: [hash, newEmail, staffId] }
      : { sql: "UPDATE staff SET password_hash = ? WHERE id = ?", args: [hash, staffId] },
    { sql: "DELETE FROM login_failures WHERE email = ?", args: [oldEmail] },
  ];
  if (newEmail) statements.push({ sql: "DELETE FROM login_failures WHERE email = ?", args: [newEmail] });
  await tx(statements);
  return { email: newEmail ?? account.email };
}
