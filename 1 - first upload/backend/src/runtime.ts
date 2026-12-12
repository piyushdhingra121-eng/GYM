// Where the app is running. Function-style hosting (Netlify, Vercel, AWS Lambda, Cloudflare Workers) starts the
// program when someone visits and pauses it afterwards: there is no always-on server, so a timer inside the program
// can't be relied on.

/**
 * True when the code runs inside a Cloudflare Worker. Cloudflare documents this check: a Worker's "browser" is
 * called Cloudflare-Workers. (Nothing else on this list reports that.)
 */
export function isCloudflareWorkers(): boolean {
  return (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent === "Cloudflare-Workers";
}

/** True on hosting that runs the site as short-lived functions instead of one always-on server. */
export function isServerless(): boolean {
  const e = process.env;
  // Netlify sets NETLIFY=true while it builds the site, but its documentation lists only URL, SITE_NAME and SITE_ID
  // as built-in variables that exist while the site is running, so those three together are the sign of a running
  // Netlify site. (All three at once is very unlikely anywhere else.)
  const netlifyRunning = !!e.SITE_ID && !!e.SITE_NAME && !!e.URL;
  return isCloudflareWorkers() || e.NETLIFY === "true" || netlifyRunning || !!e.AWS_LAMBDA_FUNCTION_NAME || !!e.VERCEL;
}
