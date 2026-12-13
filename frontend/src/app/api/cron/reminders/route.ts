import { timingSafeEqual } from "node:crypto";
import { flushEmails } from "@backend/emails";
import { runAllClubs } from "@backend/reminders";

// For hosting that has its own scheduler (Vercel Cron, GitHub Actions, cron-job.org, ...): call this once an
// hour or so with the header "Authorization: Bearer <CRON_SECRET>". Safe to call as often as you like.
// It sends the renewal texts that are due, and the automatic emails that are still waiting (ones that could not go out
// the first time).
function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

async function handle(req: Request) {
  if (!authorized(req)) return Response.json({ ok: false }, { status: 401 });
  const [clubs, emails] = await Promise.all([
    runAllClubs(),
    flushEmails().catch((e) => {
      console.error("[email] run failed:", e);
      return null;
    }),
  ]);
  return Response.json({ ok: true, clubs, emails });
}

export const GET = handle;
export const POST = handle;
