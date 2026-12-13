// The app's name and the owner's name: change them here and everything (page titles, login page, the "Set up your gym"
// form) follows.
export const BRAND = { name: "Alpha Elite", ownerName: "Noor", tagline: "Gym & studio management" } as const;

export type Role = "owner" | "manager" | "staff";
export type MemberState = "active" | "expiring" | "expired" | "frozen" | "noplan";

export interface Club {
  id: number;
  slug: string;
  name: string;
  phone: string | null;
  address: string | null;
  brand_color: string;
  country_code: string;
  currency: string;
  timezone: string;
}

export interface SessionUser {
  staffId: number;
  clubId: number;
  role: Role;
  name: string;
}

export interface MemberRow {
  id: number;
  member_no: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  joined_on: string;
  photo_v: number;
  ms_id: number | null;
  plan_name: string | null;
  ms_status: "active" | "paused" | "cancelled" | null;
  start_date: string | null;
  end_date: string | null;
  ms_price: number | null;
  last_contact_at: string | null;
  last_contact_channel: string | null;
  state: MemberState;
  days_left: number | null;
}

export interface Plan {
  id: number;
  name: string;
  description: string | null;
  price: number; // minor units (paise)
  duration_days: number;
  active: number;
}

export interface Template {
  key: string;
  label: string;
  body: string;
}

export type FormState = { ok?: boolean; error?: string; message?: string };

/** What adding members to a group answers with (the Members list uses it to offer "Open group"). */
export type GroupResult = FormState & { groupId?: number; groupName?: string };

/** What sending a group's WhatsApp link from the website answers with (the Group page shows it as it goes). */
export interface LinkSendResult {
  /** "denied" = not allowed for this staff member (problem says why); "not_ready" = no messaging account that can do it. */
  state: "ok" | "no_group" | "no_link" | "not_ready" | "denied";
  /** The messaging service accepted the message. */
  sent: number;
  /** The number was rejected (not on WhatsApp, not a valid number…). The reason is kept on the person's row. */
  failed: number;
  /** Left alone: already sent, joined, no usable number, not in this group, or someone else is sending it right now. */
  skipped: number;
  /** People who were not tried: the messaging service refused or couldn't be reached, or the time for this round ran out. */
  untried: number[];
  /** The messaging service refused or couldn't be reached (not one person's fault), so the run stopped. */
  error?: string;
  /** state "not_ready" or "denied": what is wrong. */
  problem?: string;
}

export const STATE_LABEL: Record<MemberState, string> = {
  active: "Active",
  expiring: "Weekly expires",
  expired: "Expired",
  frozen: "Frozen",
  noplan: "No plan",
};

/** Owners and managers see money and settings; front-desk staff don't. */
export function can(role: Role, _what: "revenue" | "plans" | "settings" | "export") {
  return role === "owner" || role === "manager";
}
