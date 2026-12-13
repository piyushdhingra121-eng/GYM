// Sends one email through a mail account of your own (SMTP), with the nodemailer library.
//
// Everything is read from environment variables, never from the database, because it contains the mail account's
// password (in .env.local on your computer, or in Netlify's / Cloudflare's variables online):
//   (nothing set)         nothing is connected, so nothing is sent
//   EMAIL_PROVIDER=practice   pretends to send, so the Settings screen can be tried without a mail account
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM   really sends (README, "Automatic emails")
//
// Gmail:  SMTP_HOST=smtp.gmail.com  SMTP_PORT=465  SMTP_USER=you@gmail.com  SMTP_PASS=<16-letter app password>
import nodemailer from "nodemailer";
import tls from "node:tls";
import { isCloudflareWorkers } from "./runtime";

export interface MailInfo {
  name: "none" | "practice" | "smtp";
  /** Shown on the Settings screen: the mail server's name, "Practice mode" or "Not connected". */
  label: string;
  /** False when nothing is connected, or the settings are incomplete or wrong. */
  ready: boolean;
  /** What is wrong, when a mail account is set up but not usable. */
  problem?: string;
  /** The address the emails come from. */
  from?: string;
}

/** `retryable` = worth trying again later (the server was busy or unreachable, or the account settings can still be fixed). */
export type MailResult = { ok: true; ref: string | null } | { ok: false; error: string; retryable: boolean };

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** The name shown next to the sender's address, normally the gym's name. */
  fromName: string;
}

const env = (k: string) => process.env[k]?.trim() ?? "";

// One address, nothing else: no spaces, commas, semicolons, quotes or brackets, so a field can never name a second
// recipient or smuggle in extra mail headers.
const EMAIL = /^[^\s@,;<>"'()[\]\\:]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export function isEmail(s: string | null | undefined): s is string {
  return !!s && s.length <= 254 && EMAIL.test(s);
}

/**
 * Text for a single line (a subject, a name): control characters, line breaks and runs of spaces become one space.
 * (\s already covers the Unicode line and paragraph separators. They are deliberately not written out in the first
 * pattern: the production build copies them into the code as raw characters, which a regular expression can't contain.
 * The range up to \u009f is the old "C1" controls, among them the "next line" character.)
 */
export function oneLine(s: string, max = 200): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const isLoopback = (host: string) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host.toLowerCase());
const isGmail = (host: string) => /(^|\.)(gmail|googlemail)\.com$/i.test(host);

/** Google shows an app password as four groups of four letters. It works without the spaces, and a pasted one often keeps them. */
export const cleanPassword = (host: string, pass: string) => (isGmail(host) ? pass.replace(/\s+/g, "") : pass);

interface Smtp {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

/** The mail account's settings, or what is wrong with them. */
function readSmtp(): { smtp: Smtp } | { problem: string } {
  const host = env("SMTP_HOST");
  if (/^[a-z]+:\/\//i.test(host) || /[\s/]/.test(host)) {
    return { problem: "SMTP_HOST should be just the mail server's name, for example smtp.gmail.com (no https:// and no spaces)." };
  }

  const portText = env("SMTP_PORT");
  const port = portText ? Number(portText) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { problem: "SMTP_PORT should be a number such as 465 or 587." };
  }
  const secureText = env("SMTP_SECURE").toLowerCase();
  if (secureText && secureText !== "true" && secureText !== "false") return { problem: "SMTP_SECURE should be true or false, or left out." };
  // Port 465 starts encrypted straight away; the others start plain and switch to encrypted (STARTTLS).
  const secure = secureText ? secureText === "true" : port === 465;

  const user = env("SMTP_USER");
  const pass = cleanPassword(host, env("SMTP_PASS"));
  if (!!user !== !!pass) return { problem: "SMTP_USER and SMTP_PASS go together: set both, or leave both out." };
  if (!user && !isLoopback(host)) {
    return { problem: "Missing SMTP_USER and SMTP_PASS: the mail server needs the account's address and password." };
  }

  const fromText = env("SMTP_FROM") || user;
  const address = (/<([^<>]+)>\s*$/.exec(fromText)?.[1] ?? fromText).trim();
  if (!isEmail(address)) {
    return { problem: "Add SMTP_FROM, the address the emails should come from (for example you@gmail.com)." };
  }
  return { smtp: { host, port, secure, user, pass, from: address } };
}

export function mailInfo(): MailInfo {
  if (env("EMAIL_PROVIDER").toLowerCase() === "practice") return { name: "practice", label: "Practice mode", ready: true };
  const host = env("SMTP_HOST");
  if (!host) return { name: "none", label: "Not connected", ready: false };
  const r = readSmtp();
  if ("problem" in r) return { name: "smtp", label: host, ready: false, problem: r.problem };
  return { name: "smtp", label: host, ready: true, from: r.smtp.from };
}

/** Turns what went wrong into one plain sentence, and says whether trying again later could help. */
function describe(e: unknown, smtp: Smtp): { error: string; retryable: boolean } {
  const err = (e ?? {}) as { code?: string; responseCode?: number; response?: string; message?: string };
  const code = String(err.code ?? "");
  const status = Number(err.responseCode ?? 0);
  const said = oneLine(String(err.response || err.message || e), 220);

  let error: string;
  let retryable = true;
  if (code === "EAUTH" || status === 535 || status === 534 || status === 530) {
    error = `The mail server did not accept the sign-in (${said}). ${
      isGmail(smtp.host)
        ? "For Gmail, use an app password (16 letters) from your Google account, not your normal password."
        : "Check SMTP_USER and SMTP_PASS."
    }`;
  } else if (code === "ETLS") {
    error = `The mail server ${smtp.host} would not switch to an encrypted connection on port ${smtp.port} (${said}). Gmail and most others use port 465 or 587.`;
  } else if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET"].includes(code)) {
    error = `Could not reach the mail server ${smtp.host} on port ${smtp.port} (${said}).`;
  } else if (code === "EENVELOPE" || (status >= 500 && status !== 421)) {
    // The server read our message and refused it: a wrong or blocked address, or a message it dislikes. Trying again won't change that.
    error = `The mail server refused this email (${said}).`;
    retryable = false;
  } else {
    error = `The email could not be sent (${said}).`;
  }
  // Belt and braces: whatever the server echoed back, the password must never end up in the log or on screen.
  if (smtp.pass.length >= 4) error = error.split(smtp.pass).join("***");
  return { error: error.slice(0, 400), retryable };
}

/**
 * Cloudflare only, and only for a connection that is encrypted from the first byte (port 465).
 *
 * nodemailer looks the mail server's name up itself and then connects to the bare number (IP address) it found. A
 * Cloudflare Worker cannot check the certificate of a bare number, so that connection is refused ("proxy request
 * failed, cannot connect"). Here the connection is opened by the server's NAME instead and handed over as already
 * encrypted. Port 587, which starts plain and then switches to encrypted, works without this.
 */
export function openEncryptedSocket(
  options: { host?: string; port?: string | number },
  callback: (err: Error | null, socketOptions?: { connection: tls.TLSSocket; secured: boolean }) => void,
): void {
  let socket: tls.TLSSocket;
  try {
    socket = tls.connect({ host: options.host, port: Number(options.port), servername: options.host });
  } catch (e) {
    callback(Object.assign(e instanceof Error ? e : new Error(String(e)), { code: "ESOCKET" }));
    return;
  }
  let finished = false;
  const done = (err?: Error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    socket.off("secureConnect", onConnected);
    socket.off("error", done);
    if (err) {
      socket.destroy();
      callback(Object.assign(err, { code: (err as { code?: string }).code ?? "ESOCKET" }));
    } else {
      callback(null, { connection: socket, secured: true });
    }
  };
  const onConnected = () => done();
  const timer = setTimeout(() => done(Object.assign(new Error("Connection timeout"), { code: "ETIMEDOUT" })), 8_000);
  socket.once("secureConnect", onConnected);
  socket.once("error", done);
}

/** Sends one email. Never throws. */
export async function sendMail(info: MailInfo, mail: Mail): Promise<MailResult> {
  if (!isEmail(mail.to)) return { ok: false, error: "That email address does not look right.", retryable: false };
  if (info.name === "practice") return { ok: true, ref: null };
  const r = info.name === "smtp" && info.ready ? readSmtp() : null;
  if (!r || "problem" in r) {
    return { ok: false, error: r ? r.problem : "No mail account is connected.", retryable: false };
  }
  const { smtp } = r;

  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    // Never send the password over a plain connection: if the server can't switch to encryption, stop. (The only
    // exception is a mail catcher on this same computer, which is for trying things out.)
    requireTLS: !smtp.secure && !isLoopback(smtp.host),
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
    ...(smtp.secure && isCloudflareWorkers() ? { getSocket: openEncryptedSocket } : {}),
  });
  try {
    const sent = await transport.sendMail({
      from: { name: oneLine(mail.fromName, 80).replace(/["<>]/g, ""), address: smtp.from },
      to: mail.to,
      subject: oneLine(mail.subject),
      text: mail.text,
      html: mail.html,
    });
    if (sent.accepted?.length === 0) return { ok: false, error: "The mail server did not accept the recipient's address.", retryable: false };
    return { ok: true, ref: sent.messageId ?? null };
  } catch (e) {
    return { ok: false, ...describe(e, smtp) };
  } finally {
    transport.close();
  }
}
