// Runs the automatic reminders (and sends any automatic emails still waiting) every few minutes while the app is
// running (a plain timer inside the server).
// On hosting that doesn't keep a server running (serverless: Netlify, Vercel, AWS Lambda) this timer switches itself
// off, because the program is paused between visits; there the host's own scheduler calls /api/cron/reminders instead
// (see README; on Netlify that is netlify/functions/reminders.mts). Running both is harmless: every text is
// claimed in the database before it is sent, so nobody is texted twice.
import { flushEmails } from "./emails";
import { runAllClubs } from "./reminders";
import { isServerless } from "./runtime";

const EVERY_MS = 15 * 60 * 1000;

type G = typeof globalThis & { __reminderTimer?: NodeJS.Timeout };
const g = globalThis as G;

export function startReminderScheduler() {
  if (process.env.REMINDER_SCHEDULER === "false" || isServerless() || g.__reminderTimer) return;

  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      for (const { club, result } of await runAllClubs()) {
        if (result.sent || result.failed || result.retry) {
          console.log(`[reminders] ${club}: ${result.sent} sent, ${result.retry} to try again, ${result.failed} failed`);
        }
      }
    } catch (e) {
      console.error("[reminders] run failed:", e);
    }
    try {
      // The automatic emails (member joined, renewed, cancelled) that are still waiting, for instance because the mail server was down.
      const mail = await flushEmails();
      if (mail.sent || mail.failed || mail.retry) {
        console.log(`[email] ${mail.sent} sent, ${mail.retry} to try again, ${mail.failed} failed`);
      }
    } catch (e) {
      console.error("[email] run failed:", e);
    } finally {
      busy = false;
    }
  };

  g.__reminderTimer = setInterval(tick, EVERY_MS);
  g.__reminderTimer.unref(); // never keeps the server alive on its own
  setTimeout(tick, 30_000).unref(); // a first look shortly after the app starts
}
