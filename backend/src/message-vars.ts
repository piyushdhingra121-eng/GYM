import { fmtDate, relDays } from "./time";
import type { Club, MemberRow } from "./types";

/** Values for {tokens} in message templates (the WhatsApp buttons and the automatic reminders). */
export function templateVars(
  m: Pick<MemberRow, "name" | "plan_name" | "end_date" | "days_left" | "ms_price">,
  club: Pick<Club, "name">,
): Record<string, string> {
  return {
    name: m.name,
    first_name: m.name.split(" ")[0],
    club: club.name,
    plan: m.plan_name ?? "membership",
    end_date: m.end_date ? fmtDate(m.end_date) : "",
    days_left: m.days_left == null ? "" : relDays(m.days_left),
  };
}

// WhatsApp only lets a business start a chat with a message template that Meta has approved. A template is plain
// text with numbered blanks, so the automatic WhatsApp texts fill in these blanks (always in this order) instead
// of sending free text.
export const WHATSAPP_TEMPLATE_FIELDS = ["first_name", "plan", "club", "end_date", "days_left"] as const;

/** The wording to create the template with (in Twilio's Content Template Builder). */
export const WHATSAPP_TEMPLATE_TEXT =
  "Hi {{1}}, your {{2}} membership at {{3}} ends on {{4}} ({{5}}). Please renew to keep your access. Thank you!";

/** The template's blanks for one member, in order. WhatsApp rejects empty, multi-line or widely spaced values. */
export function whatsappValues(vars: Record<string, string>): string[] {
  return WHATSAPP_TEMPLATE_FIELDS.map((k) => (vars[k] ?? "").replace(/\s+/g, " ").trim() || "-");
}

/**
 * The same, for the message that sends a WhatsApp group's invite link. It is a second template, because it needs its own
 * wording. Blanks, in order: {{1}} first name, {{2}} group name, {{3}} gym name, {{4}} the invite link. The text ends with
 * fixed words because WhatsApp refuses a template that starts or ends with a blank.
 */
export const WHATSAPP_GROUP_TEMPLATE_TEXT = "Hi {{1}}! Join the {{2}} WhatsApp group of {{3}} here: {{4}} See you there!";

export function whatsappGroupValues(firstName: string, group: string, club: string, link: string): string[] {
  return [firstName, group, club, link].map((v) => v.replace(/\s+/g, " ").trim() || "-");
}

/** A template with its numbered blanks filled in ("Hi {{1}}" + ["Aarav"] gives "Hi Aarav"), to show what a member will read. */
export function fillTemplate(text: string, values: string[]): string {
  return text.replace(/\{\{(\d+)\}\}/g, (whole, n: string) => values[Number(n) - 1] ?? whole);
}
