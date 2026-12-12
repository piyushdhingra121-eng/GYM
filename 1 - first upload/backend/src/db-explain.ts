// Plain-words explanations of database problems, shared by the setup commands (db:check and db:token) and by the
// message the website prints in the terminal when it starts (db-status.ts).

// Turso puts the region in the address, e.g. alpha-elite-noor.aws-ap-south-1.turso.io
const REGIONS: Record<string, string> = {
  "aws-ap-south-1": "Mumbai",
  "aws-ap-southeast-1": "Singapore",
  "aws-ap-southeast-2": "Sydney",
  "aws-ap-northeast-1": "Tokyo",
  "aws-eu-west-1": "Ireland",
  "aws-eu-central-1": "Frankfurt",
  "aws-us-east-1": "Virginia, USA",
  "aws-us-east-2": "Ohio, USA",
  "aws-us-west-2": "Oregon, USA",
};

export function locationOf(url: string): string | undefined {
  try {
    const host = new URL(url.replace(/^libsql:/i, "https:")).hostname;
    const code = /\.(aws-[a-z0-9-]+)\.turso\.io$/i.exec(host)?.[1]?.toLowerCase();
    return code ? `${REGIONS[code] ?? "another region"} (${code})` : undefined;
  } catch {
    return undefined;
  }
}

/** True when the database answered "you are not allowed in": a missing, wrong, expired or revoked token. */
export function isAuthError(message: string): boolean {
  return /\b(401|403)\b|unauthor|forbidden|authenticat|\bjwt\b|invalid token|token (is )?(expired|invalid|revoked)/i.test(message);
}

/** Turns the low-level error into something a gym owner can act on. */
export function explain(e: unknown, tokenMissing = false): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/URL_INVALID|URL_SCHEME_NOT_SUPPORTED|URL_PARAM_NOT_SUPPORTED|not in a valid format|invalid url/i.test(msg)) {
    return "DATABASE_URL isn't a valid address. It should start with libsql:// (Turso) or file: (a local file).";
  }
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|fetch failed/i.test(msg)) {
    return "Could not reach the database. Check DATABASE_URL (it looks like libsql://name-yourname.aws-ap-south-1.turso.io) and your internet connection.";
  }
  if (isAuthError(msg)) {
    if (tokenMissing) {
      // Turso answers an unknown database name with 404/502, so a 401 means the address itself is right.
      return (
        "The address is right (the database answered), but it wants a token and DATABASE_AUTH_TOKEN is empty. " +
        "Create a token for this database in the Turso dashboard, then run  npm run db:token  and paste it when asked " +
        '(or type it right after DATABASE_AUTH_TOKEN= in .env.local: README, "Using a hosted database", step 3). ' +
        "Then run this check again."
      );
    }
    return (
      "The database refused the token. DATABASE_AUTH_TOKEN must be a token made for this database, copied in full, and not expired. " +
      "To replace it, run  npm run db:token  and paste a new one."
    );
  }
  // Turso answers 502 (or 404) when the database name in the address doesn't exist, so a typo looks like this too.
  const status = /\b(404|5\d\d)\b/.exec(msg)?.[1] ?? (/not found/i.test(msg) ? "404" : undefined);
  if (status) {
    return (
      `The address didn't lead to a database (HTTP ${status}). Check DATABASE_URL against the one in the Turso dashboard: ` +
      "a typo in the name, or a deleted database, gives this. If it matches exactly, it may be a short outage, so try again in a minute."
    );
  }
  return msg;
}
