// Rules shared by everything that creates a club: the command (npm run club:create) and the "Set up your gym" form
// on the sign-in page. Nothing from the database or the website framework in here, so both can import it.

export const MIN_PASSWORD = 8;

/** bcrypt reads only the first 72 bytes of a password, so a longer one would be silently cut short. */
export const MAX_PASSWORD_BYTES = 72;

export const validEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s);

/** "Alpha Elite Gym" -> "alpha-elite-gym": the short name a club is stored under. */
export const clubSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "club";

/** What is wrong with a new password, in plain words, or null when it is fine. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Choose a password with at least ${MIN_PASSWORD} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return `That password is too long. Use at most ${MAX_PASSWORD_BYTES} characters.`;
  }
  return null;
}
