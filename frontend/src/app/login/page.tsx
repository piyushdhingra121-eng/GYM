import { redirect } from "next/navigation";
import { q, q1 } from "@backend/db";
import { getSession } from "@backend/auth";
import { databaseSetupProblem } from "@backend/paths";
import { demoLogin } from "@backend/actions/auth";
import { canSetUpHere } from "@backend/setup-guard";
import { DEMO_CLUB_SLUG, DEMO_OWNER_EMAIL } from "@backend/demo";
import { BRAND } from "@backend/types";
import { SubmitButton } from "@/components/client";
import { LoginForm } from "./login-form";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  // A hosted database address is saved but its token is missing. Say so here, in words, instead of a bare "server error".
  const setupProblem = databaseSetupProblem();
  if (setupProblem) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-3xl border border-border bg-surface p-5 shadow-sm sm:p-7">
          <h1 className="text-xl font-bold">Almost there: the database isn’t connected yet</h1>
          <p className="mt-2 text-sm text-muted">{setupProblem} Restart the app after changing .env.local.</p>
          <p className="mt-3 text-sm text-muted">
            To test the address and the token, run <code className="rounded bg-black/10 px-1 py-0.5">npm run db:check</code>.
          </p>
        </div>
      </main>
    );
  }

  const s = await getSession();
  if (s) {
    const ok = await q1("SELECT 1 AS ok FROM staff WHERE id = ? AND club_id = ? AND active = 1", [s.staffId, s.clubId]);
    if (ok) redirect("/staff");
  }
  const clubs = await q<{ id: number; name: string }>("SELECT id, name FROM clubs ORDER BY name");

  // A new database starts empty: there is no gym to sign in to yet. The form that creates it is offered only on the
  // computer that runs the app (see setup-guard.ts), and only while no gym exists.
  const firstRun = clubs.length === 0;
  const setupHere = firstRun && (await canSetUpHere());

  if (firstRun && !setupHere) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
        <div className="rounded-3xl border border-border bg-surface p-5 shadow-sm sm:p-7">
          <h1 className="text-xl font-bold">Almost there: your gym isn’t set up yet</h1>
          <p className="mt-2 text-sm text-muted">
            The database is connected, but there is no gym in it yet, so there is nothing to sign in to.
          </p>
          <p className="mt-3 text-sm text-muted">
            The easiest way: open this page on the computer that runs the app (the address starts with{" "}
            <code className="rounded bg-black/10 px-1 py-0.5">http://localhost</code>). A short form there creates your gym and your
            owner login. For safety it is not offered to other devices.
          </p>
          <p className="mt-3 text-sm text-muted">
            Or, in the project folder, run <code className="rounded bg-black/10 px-1 py-0.5">npm run club:create</code>. It asks for
            your gym’s name (for example {BRAND.name} Gym), your email and a password.
          </p>
        </div>
      </main>
    );
  }

  // One-tap demo sign-in: shown only while DEMO_LOGIN is on and the demo account really exists.
  const demo =
    !firstRun && process.env.DEMO_LOGIN !== "false"
      ? await q1<{ staff: string; club: string }>(
          `SELECT s.name AS staff, c.name AS club FROM staff s JOIN clubs c ON c.id = s.club_id
           WHERE c.slug = ? AND lower(s.email) = ? AND s.active = 1`,
          [DEMO_CLUB_SLUG, DEMO_OWNER_EMAIL],
        )
      : undefined;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-brand text-white shadow-sm">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
          </svg>
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{BRAND.name}</h1>
          <p className="text-sm text-muted">{BRAND.tagline}</p>
        </div>
      </div>

      <div className="rounded-3xl border border-border bg-surface p-5 shadow-sm sm:p-7">
        {firstRun ? (
          <>
            <h2 className="text-xl font-bold">Set up your gym</h2>
            <p className="mb-5 mt-1 text-sm text-muted">One time only. This creates your gym and your owner login, and signs you in.</p>
            <SetupForm defaultGymName={`${BRAND.name} Gym`} defaultOwnerName={BRAND.ownerName} />
          </>
        ) : (
          <>
            <h2 className="text-xl font-bold">Welcome back</h2>
            <p className="mb-5 mt-1 text-sm text-muted">Sign in to manage your members.</p>
            {demo && (
              <>
                <form action={demoLogin}>
                  <SubmitButton variant="soft" size="lg" className="w-full" pendingText="Opening…">
                    Continue as {demo.staff}
                  </SubmitButton>
                  <p className="mt-2 text-center text-xs text-muted">
                    Opens {demo.club} with sample members. No password needed.
                  </p>
                </form>
                <p className="my-5 text-center text-xs font-medium uppercase tracking-wide text-muted">Or sign in with your email</p>
              </>
            )}
            <LoginForm clubs={clubs} />
          </>
        )}
      </div>
    </main>
  );
}
