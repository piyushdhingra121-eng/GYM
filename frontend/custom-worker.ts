// The Cloudflare Worker's front door. The website itself is made by the adapter during the build
// (.open-next/worker.js); this file wraps it and adds the scheduled job.
//
// Cloudflare runs scheduled() on the timetable in wrangler.jsonc (every 30 minutes). It knocks on the website's own
// reminders door, /api/cron/reminders, with the secret, exactly like the Netlify job does. The website then texts
// whoever is due (between 9 am and 8 pm club time) and sends any automatic email that could not go out at once;
// everything is claimed in the database first, so nobody is texted or emailed twice.
//
// Needs CRON_SECRET in the Worker (Settings, Variables and Secrets, type Secret): the same value the website checks.
// SITE_URL is optional (only used to build the address of the call).

// @ts-ignore: the build (opennextjs-cloudflare build) makes this file, so it does not exist until then
import handler from "./.open-next/worker.js";

type Env = { CRON_SECRET?: string; SITE_URL?: string };
type Ctx = { waitUntil(promise: Promise<unknown>): void };
type Website = { fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> };

const website = handler as Website;

export default {
  fetch: website.fetch,

  async scheduled(_controller: unknown, env: Env, ctx: Ctx): Promise<void> {
    const secret = env.CRON_SECRET;
    if (!secret) throw new Error("CRON_SECRET is not set in the Worker, so the website would refuse this call.");

    const site = (env.SITE_URL || "https://scheduled-job.invalid").replace(/\/+$/, "");
    const request = new Request(`${site}/api/cron/reminders`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    const res = await website.fetch(request, env, ctx);
    console.log(`[reminders] ${res.status} ${(await res.text()).slice(0, 500)}`);
    if (!res.ok) throw new Error(`The website answered ${res.status} instead of 200.`);
  },
};
