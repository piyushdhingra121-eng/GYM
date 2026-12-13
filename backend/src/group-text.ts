// The parts of "groups" that are plain text handling: cleaning up an invite link, the invite message, checking a
// list of member ids. No database in here, so the browser code (the Groups page) can use it as well.
import { renderTemplate } from "./phone";

type Failure = { error: string };

/** The most members one action may touch (the list of ids comes from the browser, so it gets a ceiling). */
export const MAX_SELECTION = 5000;

/** Member ids sent from the browser: only whole positive numbers, no repeats, at most `max` of them. */
export function parseIds(value: unknown, max = MAX_SELECTION): { ids: number[] } | Failure {
  const list: unknown[] = Array.isArray(value) ? value : [];
  if (list.length > max) return { error: `Select up to ${max} members at a time.` };
  const ids = [...new Set(list.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  if (ids.length === 0) return { error: "Select at least one member." };
  return { ids };
}

const BAD_LINK =
  "That doesn't look like a WhatsApp group invite link. It should look like https://chat.whatsapp.com/… " +
  "(in WhatsApp: open the group, tap Group info, then Invite via link, then Copy link).";

const INVITE_CODE = /^[A-Za-z0-9_-]{16,40}$/;

/**
 * Cleans up what people paste as the group's invite link (with or without https://, with a "?mode=…" tail) into
 * https://chat.whatsapp.com/<code>. Only that address is accepted, since the link is shown on screen and sent to members.
 */
export function parseInviteLink(raw: string): { link: string | null } | Failure {
  const text = raw.trim();
  if (!text) return { link: null };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { error: BAD_LINK };
  }
  const code = url.pathname.replace(/^\/+|\/+$/g, "");
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (!web || url.hostname.toLowerCase() !== "chat.whatsapp.com" || !INVITE_CODE.test(code)) return { error: BAD_LINK };
  return { link: `https://chat.whatsapp.com/${code}` };
}

/** The link is checked when it is saved; this makes sure nothing but a WhatsApp invite is ever sent or turned into a clickable link. */
export const isInviteLink = (link: string) => link.startsWith("https://chat.whatsapp.com/");

export const DEFAULT_INVITE_MESSAGE = "Hi {first_name}! Join the {group} WhatsApp group of {club} here: {link}";

export interface InviteGroup {
  name: string;
  wa_link: string | null;
  invite_message: string | null;
}

/** The message that opens in WhatsApp for one member. */
export function inviteText(group: InviteGroup, memberName: string, clubName: string): string {
  const body = group.invite_message?.trim() || DEFAULT_INVITE_MESSAGE;
  return renderTemplate(body, {
    name: memberName,
    first_name: memberName.trim().split(/\s+/)[0] || memberName,
    group: group.name,
    club: clubName,
    link: group.wa_link ?? "",
  });
}
