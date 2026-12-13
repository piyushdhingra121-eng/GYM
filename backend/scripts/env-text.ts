// Small text helpers for tokens pasted into the terminal and for the settings file (.env.local).

/** Tidies a pasted token: surrounding quotes, a pasted "DATABASE_AUTH_TOKEN=" in front, and any line breaks or spaces. */
export function cleanToken(raw: string): string {
  return raw
    .trim()
    .replace(/^(export\s+)?DATABASE_AUTH_TOKEN\s*=\s*/i, "")
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "")
    .replace(/\s+/g, "");
}

/** A Turso token is a JWT: three blocks of letters, digits, "-" and "_", joined by two dots (it starts with eyJ). */
export function looksLikeToken(token: string): boolean {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Sets KEY=value in the text of a settings file. Every other line is kept exactly as it was, line endings included.
 * A line that already sets the key gets the new value; if there is none, the setting is added at the end.
 * (A commented-out "# KEY=" line is not a setting, so it is left alone.)
 */
export function withSetting(text: string, key: string, value: string): { text: string; replaced: number } {
  const line = new RegExp(`^([ \\t]*(?:export[ \\t]+)?${escapeRegExp(key)}[ \\t]*=)[^\\r\\n]*`, "gm");
  let replaced = 0;
  const next = text.replace(line, (_all, head: string) => {
    replaced++;
    return head + value;
  });
  if (replaced > 0) return { text: next, replaced };
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lead = text === "" || /\n$/.test(text) ? "" : eol;
  return { text: `${text}${lead}${key}=${value}${eol}`, replaced: 0 };
}
