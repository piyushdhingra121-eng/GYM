// The questions club:create asks when it is started without details:  npm run club:create
// The password is typed hidden and twice, so it never appears on screen or in the shell history.
// The rules for an email and a password are the ones in ../src/club-rules, shared with the "Set up your gym" form.
import { MIN_PASSWORD, passwordProblem, validEmail } from "../src/club-rules";
import { ask, askHidden } from "./prompt";

export type Asker = { ask(question: string): Promise<string>; askHidden(question: string): Promise<string> };
const terminal: Asker = { ask, askHidden };

const TRIES = 3;

export type ClubDetails = { name: string; owner: string; email: string; password: string };

/** Three unusable answers in a row: stop, with a message that is already in plain words. */
export class GaveUp extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GaveUp";
  }
}

async function askUntil(
  io: Asker,
  say: (line: string) => void,
  question: string,
  ok: (answer: string) => boolean,
  hint: string,
): Promise<string> {
  for (let i = 0; i < TRIES; i++) {
    const answer = (await io.ask(question)).trim();
    if (ok(answer)) return answer;
    say(hint);
  }
  throw new GaveUp(`No usable answer after ${TRIES} tries, so nothing was created. Run the command again when you are ready.`);
}

async function askNewPassword(io: Asker, say: (line: string) => void): Promise<string> {
  for (let i = 0; i < TRIES; i++) {
    const first = await io.askHidden(`Choose a password, at least ${MIN_PASSWORD} characters (nothing shows while you type): `);
    const problem = passwordProblem(first);
    if (problem) {
      say(problem);
      continue;
    }
    const again = await io.askHidden("Type the same password once more: ");
    if (again !== first) {
      say("The two didn't match, so let's do the password again.");
      continue;
    }
    say(`Password set (${first.length} characters).`);
    return first;
  }
  throw new GaveUp(`The password wasn't set after ${TRIES} tries, so nothing was created. Run the command again when you are ready.`);
}

/** Asks only for what wasn't given. A value that was given but can't be used (a too-short password) is asked for again. */
export async function askClubDetails(
  have: { name?: string; owner?: string; email?: string; password?: string },
  io: Asker = terminal,
  say: (line: string) => void = console.log,
): Promise<ClubDetails> {
  const name = have.name?.trim() || (await askUntil(io, say, "Gym name (for example Alpha Elite Gym): ", (a) => a.length > 0, "Please type the name of your gym."));
  const owner = have.owner?.trim() || (await io.ask("Your name, shown in the app as the owner (press Enter to skip): ")).trim() || "Owner";
  const email = (
    have.email && validEmail(have.email)
      ? have.email
      : await askUntil(io, say, "Your email address (you sign in with it): ", validEmail, "That doesn't look like an email address. Please try again.")
  ).toLowerCase();
  const password = have.password && passwordProblem(have.password) === null ? have.password : await askNewPassword(io, say);
  return { name, owner, email, password };
}
