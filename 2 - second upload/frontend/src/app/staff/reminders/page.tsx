import Link from "next/link";
import { requireManager } from "@backend/auth";
import { providerInfo, type ProviderInfo } from "@backend/messaging";
import { WHATSAPP_TEMPLATE_TEXT, templateVars, whatsappValues } from "@backend/message-vars";
import {
  SEND_FROM_HOUR,
  SEND_UNTIL_HOUR,
  loadReminderHistory,
  loadReminderRows,
  loadReminderSettings,
  type ReminderHistoryRow,
  type ReminderRow,
  type ReminderStatus,
} from "@backend/reminders";
import { addDaysStr, fmtShort, fmtStamp, relDays, todayStr } from "@backend/time";
import { prettyPhone } from "@backend/phone";
import { saveReminderSettings, sendRemindersNow } from "@backend/actions/reminders";
import { ContactActions } from "@/components/client";
import { ReminderForm, SendNowButton } from "@/components/reminder-parts";
import { Avatar, Badge, Card, CardHeader, EmptyState, PageHeader, type Tone } from "@/components/ui";

export const metadata = { title: "Reminders" };

const STATUS: Record<ReminderStatus, { label: string; tone: Tone }> = {
  due: { label: "Will be texted", tone: "brand" },
  pending: { label: "Sending…", tone: "info" },
  sent: { label: "Sent", tone: "success" },
  retry: { label: "Will try again", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  opted_out: { label: "Reminders off", tone: "neutral" },
  no_phone: { label: "No number", tone: "warning" },
};

const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

function ProviderBanner({ p }: { p: ProviderInfo }) {
  let tone = "bg-warning-soft text-warning";
  let title = "No messaging account is connected";
  let text =
    "Nothing is sent automatically yet. Until one is connected, use the WhatsApp buttons below to remind members yourself. The README explains how to connect one (see “Automatic texts”).";
  if (p.name === "practice") {
    tone = "bg-info-soft text-info";
    title = "Practice mode";
    text = "Texts are recorded here but nobody receives them. Set MESSAGING_PROVIDER=twilio and your Twilio details in .env.local to send for real.";
  } else if (p.name === "twilio" && p.ready && p.template) {
    tone = "bg-success-soft text-success";
    title = `Connected: ${p.label}`;
    text =
      "Texts go out as your approved WhatsApp template, so what members read is fixed by that template. The message box below only changes the WhatsApp buttons you tap yourself.";
  } else if (p.name === "twilio" && p.ready && p.sandbox) {
    title = "WhatsApp sandbox: for testing only";
    text =
      "Only phones that joined your Twilio sandbox in the last 24 hours get these texts. To text real members, create a WhatsApp template and set TWILIO_WHATSAPP_TEMPLATE_SID to its ID.";
  } else if (p.name === "twilio" && p.ready) {
    tone = "bg-success-soft text-success";
    title = `Connected: ${p.label}`;
    text = "Texts are sent through your Twilio account.";
  } else if (p.name === "twilio") {
    tone = "bg-danger-soft text-danger";
    title = "Twilio isn't fully set up";
    text = p.problem ?? "";
  }
  return (
    <div role="status" className={`mb-4 rounded-2xl px-4 py-3 text-sm ${tone}`}>
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5">{text}</p>
    </div>
  );
}

function RowBadge({ r }: { r: ReminderRow }) {
  if (r.status === "sent" && r.provider === "practice") return <Badge>Practice, not delivered</Badge>;
  const s = STATUS[r.status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

function HistoryBadge({ h }: { h: ReminderHistoryRow }) {
  if (h.status === "sent" && h.provider === "practice") return <Badge>Practice, not delivered</Badge>;
  const s = STATUS[h.status];
  return <Badge tone={s.tone}>{h.status === "sent" ? "Sent" : s.label}</Badge>;
}

export default async function RemindersPage() {
  const { club } = await requireManager("settings");
  const today = todayStr(club.timezone);
  const provider = providerInfo();
  const settings = await loadReminderSettings(club.id);
  const [rows, history] = await Promise.all([loadReminderRows(club, settings, provider, today), loadReminderHistory(club.id)]);

  const waiting = rows.filter((r) => r.status === "due" || r.status === "retry").length;
  const sent = rows.filter((r) => r.status === "sent").length;
  const sendable = rows.filter((r) => r.to && (r.status === "due" || r.status === "retry" || r.status === "failed")).length;
  const sample = templateVars(
    { name: "Aarav Sharma", plan_name: "Monthly", end_date: addDaysStr(today, settings.days_before), days_left: settings.days_before, ms_price: null },
    club,
  );

  return (
    <>
      <PageHeader title="Reminders" subtitle="Automatic texts before a plan ends" />
      <ProviderBanner p={provider} />

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 sm:p-5 lg:col-span-2">
          <h2 className="mb-4 text-base font-semibold">Automatic reminders</h2>
          <ReminderForm
            action={saveReminderSettings}
            sampleVars={sample}
            initial={{ enabled: settings.enabled, days_before: settings.days_before, body: settings.body }}
          />
          <p className="mt-4 text-xs text-muted">
            Texts go out between {hour(SEND_FROM_HOUR)} and {hour(SEND_UNTIL_HOUR)} ({club.timezone}), only while the app is running. A member
            can be left out from their profile.
          </p>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader
            title="Coming up"
            subtitle={`Plans ending in the next ${settings.days_before} days · ${waiting} waiting · ${sent} sent`}
            action={provider.ready ? <SendNowButton action={sendRemindersNow} count={sendable} /> : undefined}
          />
          {rows.length === 0 ? (
            <EmptyState title="No plans are ending soon">Members whose plan ends in the next {settings.days_before} days will show up here.</EmptyState>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {rows.map((r) => (
                <li key={r.membership_id} className="px-4 py-3 sm:px-5">
                  <div className="flex items-center gap-3">
                    <Avatar id={r.member_id} name={r.name} photoV={r.photo_v} size={40} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/staff/members/${r.member_id}`} prefetch={false} className="-my-1.5 block truncate py-1.5 font-medium hover:underline">
                        {r.name}
                      </Link>
                      <div className="break-words text-sm text-muted">
                        {r.plan_name} · ends {fmtShort(r.end_date)} ({relDays(r.days_left)})
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <RowBadge r={r} />
                        <span className="text-xs text-muted">{r.to ? prettyPhone(r.to, club.country_code) : "No usable phone number"}</span>
                      </div>
                    </div>
                    {r.status !== "sent" && r.status !== "opted_out" && (
                      <ContactActions
                        phone={r.phone}
                        whatsapp={r.whatsapp}
                        cc={club.country_code}
                        memberId={r.member_id}
                        text={r.text}
                      />
                    )}
                  </div>
                  {r.error && r.status !== "sent" && <p className="mt-1.5 text-xs text-danger">{r.error}</p>}
                  <details className="mt-1.5 text-xs text-muted">
                    <summary className="cursor-pointer select-none">Message</summary>
                    {provider.template ? (
                      <p className="mt-1 break-words">Fills in your WhatsApp template with: {r.values.join(" · ")}</p>
                    ) : (
                      <p className="mt-1 whitespace-pre-wrap break-words">{r.text}</p>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {provider.name === "twilio" && provider.channel === "whatsapp" && (
        <Card className="mt-4 p-4 sm:p-5">
          <details open={!provider.template}>
            <summary className="cursor-pointer select-none text-base font-semibold">WhatsApp template</summary>
            <p className="mt-2 text-sm text-muted">
              WhatsApp only lets a business start a chat with a message that Meta has approved ahead of time. In Twilio, create a template
              (category Utility, language English) with exactly this text, then put its ID in .env.local as TWILIO_WHATSAPP_TEMPLATE_SID.
            </p>
            <pre className="mt-3 select-all whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3.5 font-sans text-sm">{WHATSAPP_TEMPLATE_TEXT}</pre>
            <p className="mt-3 text-xs font-medium text-muted">Example values (Twilio asks for one per blank when you submit the template)</p>
            <ol className="mt-1.5 space-y-1 text-sm">
              {whatsappValues(sample).map((v, i) => (
                <li key={i}>
                  <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{"{{" + (i + 1) + "}}"}</code> <span className="ml-1">{v}</span>
                </li>
              ))}
            </ol>
          </details>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader title="Recent texts" subtitle="The last 30 automatic and manual reminders" />
        {history.length === 0 ? (
          <EmptyState title="Nothing sent yet">Once reminders go out, each one is listed here with whether it was delivered to the messaging service.</EmptyState>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {history.map((h) => (
              <li key={h.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <Link href={`/staff/members/${h.member_id}`} prefetch={false} className="-my-1.5 block truncate py-1.5 font-medium hover:underline">
                    {h.name}
                  </Link>
                  <div className="text-xs text-muted">
                    {fmtStamp(h.updated_at, club.timezone)} · plan ends {fmtShort(h.end_date)} · {prettyPhone(h.to_phone, club.country_code)}
                  </div>
                  {h.error && <p className="mt-1 text-xs text-danger">{h.error}</p>}
                </div>
                <HistoryBadge h={h} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
