// The wording of the automatic emails: who gets what, and how it looks. Plain functions with no database and no
// sending, so they are easy to read and to test. To change a sentence, change it here.
import { fmtMoney } from "./money";
import { oneLine } from "./mailer";
import { fmtDate } from "./time";

export type EmailKind = "joined" | "renewed" | "cancelled";
export type Audience = "admin" | "member";

export interface ClubFacts {
  name: string;
  phone: string | null;
  currency: string;
  brand_color: string;
}

/** What one email is about. Everything the wording needs is in here, so the text never depends on later changes. */
export interface EmailFacts {
  kind: EmailKind;
  name: string;
  member_no: string;
  phone: string | null;
  email: string | null;
  /** The membership concerned. None when a member joined without a plan. */
  plan: { name: string; start: string; end: string; price: number } | null;
  /** Money recorded together with it, if any (minor units, like everywhere else). */
  payment: { amount: number; method: string } | null;
  /** The member's first plan ever: it "started" rather than being "renewed". */
  first: boolean;
  /** The staff member who saved the change. */
  by: string;
}

export interface BuiltEmail {
  subject: string;
  body: string;
}

const METHOD: Record<string, string> = { cash: "cash", upi: "UPI", card: "card", bank: "bank transfer" };

/** Every value that comes from someone typing is put on one line, so a name can't break the layout or add a header. */
const v = (s: string | null | undefined) => oneLine(s ?? "", 120);
const lines = (...parts: (string | null | false | undefined)[]) => parts.filter((p): p is string => !!p).join("\n");
const blocks = (...parts: (string | null | false | undefined)[]) => parts.filter((p): p is string => !!p).join("\n\n");

export const firstName = (name: string) => v(name).split(" ")[0] || "there";

/** The dates (and money) of the plan. The member's own email already says the plan's name in its first sentence. */
function planLines(club: ClubFacts, f: EmailFacts, audience: Audience): string | null {
  const p = f.plan;
  if (!p) return null;
  const admin = audience === "admin";
  return lines(
    admin && `Plan: ${v(p.name)}`,
    `Starts: ${fmtDate(p.start)}`,
    `Ends: ${fmtDate(p.end)}`,
    admin && p.price > 0 && `Price: ${fmtMoney(p.price, club.currency)}`,
    f.payment && `Paid: ${fmtMoney(f.payment.amount, club.currency)} (${METHOD[f.payment.method] ?? v(f.payment.method)})`,
  );
}

export function buildEmail(club: ClubFacts, audience: Audience, f: EmailFacts): BuiltEmail {
  const gym = v(club.name);
  const plan = f.plan ? v(f.plan.name) : "membership";
  const phone = club.phone ? v(club.phone) : null;
  const tag = `${v(f.name)} (${v(f.member_no)})`;

  // To the gym itself: short, and easy to scan.
  if (audience === "admin") {
    const who = lines(
      `Name: ${v(f.name)}`,
      `Member number: ${v(f.member_no)}`,
      f.phone && `Phone: ${v(f.phone)}`,
      f.email && `Email: ${v(f.email)}`,
    );
    if (f.kind === "joined") {
      return {
        subject: `New member: ${tag}`,
        body: blocks(`A new member joined ${gym}.`, who, planLines(club, f, audience), `Added by ${v(f.by)}.`),
      };
    }
    if (f.kind === "renewed") {
      return {
        subject: `${f.first ? "Plan started" : "Renewed"}: ${tag} - ${plan}`,
        body: blocks(
          `A membership was ${f.first ? "started" : "renewed"} at ${gym}.`,
          who,
          planLines(club, f, audience),
          `Saved by ${v(f.by)}.`,
        ),
      };
    }
    return {
      subject: `Cancelled: ${tag} - ${plan}`,
      body: blocks(
        `A membership was cancelled at ${gym}.`,
        who,
        f.plan && lines(`Plan: ${plan}`, `Was due to end: ${fmtDate(f.plan.end)}`),
        `Cancelled by ${v(f.by)}.`,
      ),
    };
  }

  // To the member: friendly, and it says where to call.
  const hi = `Hi ${firstName(f.name)},`;
  const questions = phone ? `Any questions? Call us on ${phone}.` : null;
  if (f.kind === "joined") {
    return {
      subject: `Welcome to ${gym}!`,
      body: blocks(
        hi,
        `Welcome to ${gym}! We are glad to have you with us.\nYour member number is ${v(f.member_no)}.`,
        f.plan && lines(`Your ${plan} membership`, planLines(club, f, audience)),
        questions,
        `See you at the gym!\n${gym}`,
      ),
    };
  }
  if (f.kind === "renewed") {
    return {
      subject: f.first ? `Your ${gym} membership is active` : `Your ${gym} membership is renewed`,
      body: blocks(
        hi,
        f.first ? `Your ${plan} membership at ${gym} is now active.` : `Thank you! Your ${plan} membership at ${gym} has been renewed.`,
        planLines(club, f, audience),
        questions,
        `Thank you,\n${gym}`,
      ),
    };
  }
  return {
    subject: `Your ${gym} membership has been cancelled`,
    body: blocks(
      hi,
      `Your ${plan} membership at ${gym} has been cancelled.${f.plan ? ` It was due to run until ${fmtDate(f.plan.end)}.` : ""}`,
      phone
        ? `If this is a mistake, or you would like to join again, please call us on ${phone}.`
        : "If this is a mistake, or you would like to join again, please tell us at the gym.",
      `Thank you for being with us.\n${gym}`,
    ),
  };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** White text on a dark brand colour, dark text on a light one. */
function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const light = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return light > 0.65 ? "#1c2430" : "#ffffff";
}

/**
 * The same words as a simple web-style email: a band in the gym's colour with its name, then the text. Everything is
 * escaped, so nothing typed into the app can turn into markup. The plain text is sent along as well.
 */
export function toHtml(clubName: string, brandColor: string, body: string): string {
  const brand = /^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor : "#0f9d8a";
  const paragraphs = body
    .split(/\n{2,}/)
    .map((block) => `<p style="margin:0 0 16px">${block.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("");
  return (
    `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1c2430">` +
    `<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">` +
    `<div style="background:${brand};color:${textOn(brand)};padding:16px 20px;font-size:18px;font-weight:bold">${escapeHtml(v(clubName))}</div>` +
    `<div style="padding:20px 20px 4px;font-size:15px;line-height:1.55">${paragraphs}</div>` +
    `</div></body></html>`
  );
}
