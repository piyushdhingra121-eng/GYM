// Sends one text message through the provider chosen with MESSAGING_PROVIDER (see README):
//   (not set)  nothing is connected, so nothing is sent
//   practice   pretends to send, so the Reminders page can be tried without an account
//   twilio     really sends, by SMS or WhatsApp (needs a Twilio account). WhatsApp only lets a business start a
//              chat with a message template that Meta has approved, so there it sends that template.
// Credentials come from environment variables only; they are never stored in the database.

export type Channel = "sms" | "whatsapp";

export interface ProviderInfo {
  name: "none" | "practice" | "twilio";
  /** Shown on the Reminders page. */
  label: string;
  /** Which of a member's numbers to prefer: the phone for SMS, the WhatsApp number for WhatsApp. */
  channel: Channel;
  /** False when nothing is connected, or the Twilio settings are incomplete. */
  ready: boolean;
  /** What's missing, when a provider is chosen but not ready. */
  problem?: string;
  /** WhatsApp: the approved template (a Twilio Content SID, "HX…") that every text is sent as. Not set for SMS or the sandbox. */
  template?: string;
  /** WhatsApp: true while testing with Twilio's free sandbox, where plain text reaches phones that joined in the last 24 hours. */
  sandbox?: boolean;
  /** True when the Twilio account details are complete, even if a WhatsApp template is still missing (see groupSending). */
  account?: boolean;
  /** WhatsApp: the approved template for WhatsApp group invites ("HX…"), TWILIO_WHATSAPP_GROUP_TEMPLATE_SID. */
  groupTemplate?: string;
  /** Set when TWILIO_WHATSAPP_GROUP_TEMPLATE_SID is filled in but doesn't look like a template ID. */
  groupTemplateProblem?: string;
}

/** `status` is the HTTP status Twilio answered with; it is missing when Twilio could not be reached at all. */
export type SendResult = { ok: true; ref: string | null } | { ok: false; error: string; retryable: boolean; status?: number };

const env = (k: string) => process.env[k]?.trim() ?? "";

const TEMPLATE_ID = /^HX[0-9a-f]{32}$/i;

/** The group-invite template from the settings (the reminder template is a separate one, with its own wording). */
function groupTemplateSetting(): Pick<ProviderInfo, "groupTemplate" | "groupTemplateProblem"> {
  const id = env("TWILIO_WHATSAPP_GROUP_TEMPLATE_SID");
  if (!id) return {};
  if (!TEMPLATE_ID.test(id)) {
    return { groupTemplateProblem: "TWILIO_WHATSAPP_GROUP_TEMPLATE_SID should be HX followed by 32 letters and numbers, as shown next to your template in Twilio." };
  }
  return { groupTemplate: id };
}

export function providerInfo(): ProviderInfo {
  const name = env("MESSAGING_PROVIDER").toLowerCase();
  if (name === "practice") return { name: "practice", label: "Practice mode", channel: "sms", ready: true };

  if (name === "twilio") {
    // TWILIO_FROM is a number ("+1555…") or a WhatsApp sender ("whatsapp:+1555…"); a Messaging Service can be used instead.
    const channel: Channel = env("TWILIO_FROM").toLowerCase().startsWith("whatsapp:") ? "whatsapp" : "sms";
    const missing = [
      !env("TWILIO_ACCOUNT_SID") && "TWILIO_ACCOUNT_SID",
      !env("TWILIO_AUTH_TOKEN") && "TWILIO_AUTH_TOKEN",
      !env("TWILIO_FROM") && !env("TWILIO_MESSAGING_SERVICE_SID") && "TWILIO_FROM",
    ].filter(Boolean);
    if (missing.length) {
      return { name: "twilio", label: "Twilio", channel, ready: false, problem: `Missing ${missing.join(", ")} in .env.local.` };
    }
    if (channel === "whatsapp") {
      // WhatsApp refuses plain text to anyone who hasn't written to you in the last 24 hours, so real sending needs a template.
      const label = "Twilio WhatsApp";
      const group = groupTemplateSetting();
      const template = env("TWILIO_WHATSAPP_TEMPLATE_SID");
      if (template.toLowerCase() === "sandbox") {
        return { name: "twilio", label: "Twilio WhatsApp sandbox", channel, ready: true, sandbox: true, account: true, ...group };
      }
      if (!template) {
        return {
          name: "twilio",
          label,
          channel,
          ready: false,
          account: true,
          ...group,
          problem:
            "WhatsApp only delivers templates that Meta has approved. Add TWILIO_WHATSAPP_TEMPLATE_SID (your template's HX… ID) to .env.local, or set it to sandbox while you test with Twilio's free WhatsApp sandbox.",
        };
      }
      if (!TEMPLATE_ID.test(template)) {
        return {
          name: "twilio",
          label,
          channel,
          ready: false,
          account: true,
          ...group,
          problem: "TWILIO_WHATSAPP_TEMPLATE_SID should be HX followed by 32 letters and numbers, as shown next to your template in Twilio.",
        };
      }
      return { name: "twilio", label, channel, ready: true, template, account: true, ...group };
    }
    return { name: "twilio", label: "Twilio SMS", channel, ready: true, account: true };
  }

  return { name: "none", label: "Not connected", channel: "sms", ready: false };
}

export type GroupSending =
  | { ok: true; info: ProviderInfo; template: boolean }
  /** needsTemplate: everything else is set up and only the WhatsApp group-invite template is missing. */
  | { ok: false; reason: "none" | "practice" | "problem"; problem: string; needsTemplate?: boolean };

/**
 * Can the website send WhatsApp-group invite links by itself, and how? Only a real messaging account can: practice mode
 * only pretends, so it counts as "no". A WhatsApp sender needs its own approved template for this (the reminder template
 * has other wording), unless it is Twilio's free sandbox. `info` is what to hand to sendText.
 */
export function groupSending(info: ProviderInfo = providerInfo()): GroupSending {
  if (info.name === "none") return { ok: false, reason: "none", problem: "No messaging account is connected." };
  if (info.name === "practice") return { ok: false, reason: "practice", problem: "Practice mode only pretends to send, so nothing would reach anyone." };
  if (!info.account) return { ok: false, reason: "problem", problem: info.problem ?? "Twilio isn't fully set up." };
  if (info.channel === "sms" || info.sandbox) return { ok: true, info, template: false };
  if (info.groupTemplate) return { ok: true, info: { ...info, ready: true, template: info.groupTemplate }, template: true };
  return {
    ok: false,
    reason: "problem",
    needsTemplate: true,
    problem:
      info.groupTemplateProblem ??
      "WhatsApp only delivers templates that Meta has approved. Create the group-invite template (its wording is shown below) in Twilio and add its ID as TWILIO_WHATSAPP_GROUP_TEMPLATE_SID in your settings (.env.local, or Netlify's environment variables), or set TWILIO_WHATSAPP_TEMPLATE_SID=sandbox while you test.",
  };
}

/** What the log keeps for a text: the message itself, or for a WhatsApp template the values it was filled in with. */
export function loggedBody(info: ProviderInfo, body: string, values: string[]): string {
  return info.template ? `WhatsApp template ${info.template}: ${values.join(" | ")}` : body;
}

/**
 * `to` is a phone number as digits with the country code (e.g. 919876543210). Never throws.
 * `values` fill in the numbered blanks of a WhatsApp template ({{1}}, {{2}}, …); every other provider sends `body`.
 */
export async function sendText(info: ProviderInfo, to: string, body: string, values: string[] = []): Promise<SendResult> {
  if (info.name === "practice") return { ok: true, ref: null };
  if (info.name !== "twilio" || !info.ready) {
    return { ok: false, error: "No messaging account is connected.", retryable: false };
  }

  const sid = env("TWILIO_ACCOUNT_SID");
  const from = env("TWILIO_FROM");
  const form = new URLSearchParams({ To: `${info.channel === "whatsapp" ? "whatsapp:" : ""}+${to}` });
  if (info.template) {
    // A template is sent by its ID with its blanks filled in; Twilio won't take a Body next to it.
    form.set("ContentSid", info.template);
    form.set("ContentVariables", JSON.stringify(Object.fromEntries(values.map((v, i) => [String(i + 1), v]))));
  } else {
    form.set("Body", body);
  }
  if (from) form.set("From", from);
  else form.set("MessagingServiceSid", env("TWILIO_MESSAGING_SERVICE_SID"));

  const base = env("TWILIO_API_BASE") || "https://api.twilio.com"; // the override exists for tests only
  try {
    const res = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${sid}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
    if (res.ok) return { ok: true, ref: data.sid ?? null };
    const error = data.message ? `${data.message}${data.code ? ` (code ${data.code})` : ""}` : `Twilio answered with status ${res.status}.`;
    // A rejected number or message won't get better by trying again. A busy or broken service, or wrong
    // account details (401/403, fixable by the owner), might, so those are retried later.
    const retryable = res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500;
    return { ok: false, error: error.slice(0, 300), retryable, status: res.status };
  } catch (e) {
    return { ok: false, error: `Could not reach Twilio: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), retryable: true };
  }
}
