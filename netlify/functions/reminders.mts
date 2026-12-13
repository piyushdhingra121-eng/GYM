// A Netlify scheduled function. Netlify has no always-on server, so the website's own 15-minute timer can't run
// there (it switches itself off). Instead Netlify runs this every 30 minutes, and it knocks on the website's
// reminders door, /api/cron/reminders, with the secret. The website then texts whoever is due (between 9 am and
// 8 pm club time); every text is claimed in the database first, so nobody is texted twice. The same call also sends
// any automatic email (member joined, renewed, cancelled) that could not go out straight away.
//
// This file sits in the main folder's netlify/functions folder on purpose: Netlify counts that folder from the main
// folder, not from the website's folder (see netlify.toml).
//
// Needs CRON_SECRET in Netlify (Site configuration -> Environment variables): the same value the website checks.
// SITE_URL is optional: set it to the site's address (https://...) only if the log says the address couldn't be found.
// Netlify runs scheduled functions on the published site only, never on deploy previews.

declare const Netlify: { env: { get(name: string): string | undefined } } | undefined;

const setting = (name: string): string =>
  (typeof Netlify !== "undefined" ? Netlify.env.get(name) : undefined) ?? process.env[name] ?? "";

export default async function remindersJob(_req: Request, context?: { site?: { url?: string } }): Promise<void> {
  const secret = setting("CRON_SECRET");
  if (!secret) throw new Error("CRON_SECRET is not set in Netlify, so the website would refuse this call.");

  const site = (setting("SITE_URL") || context?.site?.url || setting("URL")).replace(/\/+$/, "");
  if (!site) {
    throw new Error("Could not find the website's address. Set SITE_URL in Netlify (for example https://your-site.netlify.app).");
  }

  const res = await fetch(`${site}/api/cron/reminders`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(25_000), // Netlify stops a scheduled function after 30 seconds
  });
  const body = (await res.text()).slice(0, 500);
  console.log(`[reminders] ${res.status} ${body}`);
  if (!res.ok) throw new Error(`The website answered ${res.status} instead of 200.`);
}

export const config = { schedule: "*/30 * * * *" };
