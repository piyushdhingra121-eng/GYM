import { Plus } from "lucide-react";
import { requireManager } from "@backend/auth";
import { q } from "@backend/db";
import { databaseSummary } from "@backend/db-status";
import { loadEmailHistory, loadEmailSettings, type EmailHistoryRow } from "@backend/emails";
import { fmtAgo } from "@backend/checkins";
import { loadAllowed, loadMachineRules, previewStops, rulesHealth, rulesNotice } from "@backend/machine-access";
import { mailInfo } from "@backend/mailer";
import { loadMembers, loadTemplates } from "@backend/queries";
import { saveEmailSettings, sendTestEmail } from "@backend/actions/email";
import { saveMachineRules } from "@backend/actions/machine";
import { addStaff, changePassword, saveClub, saveTemplate, setStaffActive } from "@backend/actions/settings";
import { fmtStamp, todayStr } from "@backend/time";
import { ActionForm, DialogButton, SubmitButton } from "@/components/client";
import { EmailForm, TestEmailButton } from "@/components/email-parts";
import { MachineRulesForm } from "@/components/machine-parts";
import { MachineSteps } from "@/components/machine-steps";
import { Badge, Card, CardHeader, Field, PageHeader, inputCls, type Tone } from "@/components/ui";

export const metadata = { title: "Settings" };

interface StaffRow {
  id: number;
  name: string;
  email: string;
  role: "owner" | "manager" | "staff";
  active: number;
}

const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Dhaka", "Asia/Karachi", "Europe/London", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];
const TOKENS = ["{first_name}", "{name}", "{club}", "{plan}", "{end_date}", "{days_left}"];

/** How one line of "Recent emails" is labelled. */
function emailStatus(h: EmailHistoryRow): { label: string; tone: Tone } {
  if (h.status === "sent") return h.provider === "practice" ? { label: "Practice", tone: "warning" } : { label: "Sent", tone: "success" };
  if (h.status === "failed") return { label: "Not sent", tone: "danger" };
  if (h.status === "retry") return { label: "Trying again", tone: "warning" };
  return { label: "Waiting", tone: "info" };
}

const KIND_LABEL: Record<EmailHistoryRow["kind"], string> = { joined: "New member", renewed: "Renewal", cancelled: "Cancelled", test: "Test" };

export default async function SettingsPage() {
  const { club, user } = await requireManager("settings");
  const today = todayStr(club.timezone);
  const [templates, staff, email, emails, rules, allowed, members] = await Promise.all([
    loadTemplates(club.id),
    q<StaffRow>("SELECT id, name, email, role, active FROM staff WHERE club_id = ? ORDER BY (role = 'owner') DESC, name", [club.id]),
    loadEmailSettings(club.id),
    loadEmailHistory(club.id),
    loadMachineRules(club.id),
    loadAllowed(club.id),
    loadMembers(club.id, today),
  ]);
  const isOwner = user.role === "owner";
  const preview = previewStops(members, allowed, today);
  const machineHealth = rulesHealth(rules);
  const notice = rulesNotice(rules);
  // This page has just read from the database, so it is connected; the summary only says which one it is.
  const db = databaseSummary();
  const mail = mailInfo();

  return (
    <>
      <PageHeader title="Settings" subtitle="Your club, automatic emails, WhatsApp messages and team" />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="mb-4 text-base font-semibold">Club profile</h2>
            <ActionForm action={saveClub} submitLabel="Save settings">
              <Field label="Club name">
                <input name="name" required minLength={2} defaultValue={club.name} className={inputCls} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Phone">
                  <input name="phone" type="tel" defaultValue={club.phone ?? ""} className={inputCls} />
                </Field>
                <Field label="Brand colour">
                  <input name="brand_color" type="color" defaultValue={club.brand_color} className="block h-11 w-full cursor-pointer rounded-xl border border-border bg-surface p-1" />
                </Field>
              </div>
              <Field label="Address">
                <input name="address" defaultValue={club.address ?? ""} className={inputCls} />
              </Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Country code" hint="91 = India">
                  <input name="country_code" inputMode="numeric" required defaultValue={club.country_code} className={inputCls} />
                </Field>
                <Field label="Currency">
                  <input name="currency" required maxLength={3} defaultValue={club.currency} className={`${inputCls} uppercase`} />
                </Field>
                <Field label="Timezone">
                  <input name="timezone" required list="zones" defaultValue={club.timezone} className={inputCls} />
                  <datalist id="zones">
                    {ZONES.map((z) => (
                      <option key={z} value={z} />
                    ))}
                  </datalist>
                </Field>
              </div>
            </ActionForm>
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold">Automatic emails</h2>
              {mail.name === "smtp" && mail.ready && <Badge tone="success">Connected</Badge>}
              {mail.name === "smtp" && !mail.ready && <Badge tone="danger">Needs attention</Badge>}
              {mail.name === "practice" && <Badge tone="warning">Practice mode</Badge>}
              {mail.name === "none" && <Badge tone="neutral">Not connected</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">
              Get an email, and let your members get one, when someone joins, renews or cancels. Emails go out by themselves, soon after you save the change.
            </p>

            {mail.name === "smtp" && mail.ready && (
              <p className="mt-2 break-words text-sm">
                Sending from <span className="font-medium">{mail.from}</span> through {mail.label}.
              </p>
            )}
            {mail.name === "smtp" && !mail.ready && (
              <p role="alert" className="mt-3 break-words rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger">
                {mail.problem} Fix it where the app runs (Netlify&apos;s environment variables, or the .env.local file), then deploy or restart the app.
              </p>
            )}
            {mail.name === "practice" && (
              <p className="mt-3 rounded-xl bg-warning-soft px-3.5 py-3 text-sm text-warning">
                Practice mode: the emails are put on the list below, but nothing is really sent. Add your mail account settings to send for real.
              </p>
            )}
            {mail.name === "none" && (
              <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3.5 text-sm">
                <p className="font-medium">One-time set-up: connect your mail account</p>
                <p className="mt-1 text-muted">
                  The emails are sent from a mail account of your own (a Gmail account works well). Add these four settings where the app runs: Netlify, under
                  Site configuration, Environment variables; or the .env.local file on your computer. Then deploy or restart the app.
                </p>
                <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
                  <dt>
                    <code className="rounded bg-surface px-1.5 py-0.5 text-xs">SMTP_HOST</code>
                  </dt>
                  <dd className="break-words">smtp.gmail.com</dd>
                  <dt>
                    <code className="rounded bg-surface px-1.5 py-0.5 text-xs">SMTP_PORT</code>
                  </dt>
                  <dd>465</dd>
                  <dt>
                    <code className="rounded bg-surface px-1.5 py-0.5 text-xs">SMTP_USER</code>
                  </dt>
                  <dd className="break-words">your Gmail address</dd>
                  <dt>
                    <code className="rounded bg-surface px-1.5 py-0.5 text-xs">SMTP_PASS</code>
                  </dt>
                  <dd className="break-words">an app password from your Google account (16 letters, not your normal password)</dd>
                </dl>
                <p className="mt-2.5 text-muted">
                  The password stays in those settings: it is never saved in the app&apos;s database and never shown on screen. Step by step, with Gmail:
                  README, “Automatic emails”.
                </p>
              </div>
            )}

            <div className="mt-4">
              <EmailForm action={saveEmailSettings} initial={email} />
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <TestEmailButton action={sendTestEmail} address={email.admin_email} />
            </div>

            {emails.length > 0 && (
              <div className="mt-4 border-t border-border pt-4">
                <h3 className="text-sm font-medium">Recent emails</h3>
                <ul className="mt-1 divide-y divide-border">
                  {emails.map((h) => {
                    const s = emailStatus(h);
                    return (
                      <li key={h.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="break-words text-sm font-medium">{h.subject}</div>
                          <div className="break-words text-xs text-muted">
                            {KIND_LABEL[h.kind]} · to {h.to_email} · {fmtStamp(h.updated_at, club.timezone)}
                          </div>
                          {h.error && h.status !== "sent" && <div className="mt-0.5 break-words text-xs text-danger">{h.error}</div>}
                        </div>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold">Fingerprint machine</h2>
              <Badge tone={rules.stopExpired ? "success" : "neutral"}>{rules.stopExpired ? "Stopping expired members" : "Not stopping anyone"}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">
              Choose whether the machine at your gym door accepts members whose plan has expired. On a member&apos;s page you can let one person in anyway.
            </p>

            <div className="mt-4">
              <MachineRulesForm action={saveMachineRules} initialOn={rules.stopExpired} />
            </div>

            <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
              <p>
                {preview.wouldStop === 0 && preview.allowed === 0
                  ? "Right now nobody with an expired plan would be stopped."
                  : `Right now ${preview.wouldStop === 1 ? "1 expired member" : `${preview.wouldStop} expired members`} would be stopped${
                      preview.allowed > 0 ? ` (and ${preview.allowed} let in anyway)` : ""
                    }. Only people who are saved on the machine are affected.`}
              </p>
              {preview.unmatched > 0 && (
                <p className="text-muted">
                  {preview.unmatched === 1 ? "1 expired member cannot" : `${preview.unmatched} expired members cannot`} be linked to the machine (their member number does not end in a
                  number, or another member has the same one), so they are never stopped.
                </p>
              )}
              {rules.stopExpired && machineHealth.state === "ok" && (
                <p className="text-muted">
                  The machine program checked {fmtAgo(machineHealth.minutes ?? 0)} ago
                  {rules.stoppedNow != null ? ` and has ${rules.stoppedNow === 1 ? "1 person" : `${rules.stoppedNow} people`} switched off at the machine` : ""}.
                </p>
              )}
              {notice && (
                <p role={notice.tone === "danger" ? "alert" : "status"} className={`break-words rounded-xl px-3.5 py-3 ${notice.tone === "danger" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"}`}>
                  {notice.text}
                </p>
              )}
              {/* With the switch on and no test yet, the warning box above already says this. */}
              {!(rules.stopExpired && machineHealth.state === "untested") && (
                <p className="text-muted">
                  {rules.verifiedAt
                    ? `Tested on your machine on ${fmtStamp(rules.verifiedAt, club.timezone)}: it really refuses a person who is switched off.`
                    : "Not tested on your machine yet. Before anyone is switched off, run 5-try-one-person.bat once on the gym computer: it checks, with one person you choose, that your machine really refuses a switched-off person."}
                </p>
              )}
              <p className="text-muted">
                It only works while the machine program (4-run) is running on the gym computer. Administrators saved on the machine are never stopped, and
                nobody&apos;s fingerprints are deleted: a stopped member is just switched off, and switched on again when they renew or when you turn this off.
              </p>
              <div className="pt-1">
                <MachineSteps />
              </div>
            </div>
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold">Where your data is kept</h2>
              <Badge tone={db.kind === "file" ? "warning" : "success"}>{db.kind === "file" ? "Practice data" : "Connected"}</Badge>
            </div>
            <p className="mt-2 text-sm font-medium">{db.where}</p>
            <p className="mt-1 text-sm text-muted">
              {db.kind === "file"
                ? "This copy of the app is using a file on this computer, not your Turso database. What you save here stays on this computer. To use Turso, put DATABASE_URL and DATABASE_AUTH_TOKEN in .env.local and start the app again (README, “Using a hosted database”)."
                : "Everything you save in the app is stored there, so it is the same on every computer and phone."}
            </p>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <h2 className="mb-1 text-base font-semibold">Your account</h2>
            <p className="mb-4 text-sm text-muted">Signed in as {user.name}.</p>
            <ActionForm action={changePassword} submitLabel="Change password">
              <Field label="Current password">
                <input name="current" type="password" required autoComplete="current-password" className={inputCls} />
              </Field>
              <Field label="New password" hint="At least 8 characters">
                <input name="next" type="password" required minLength={8} autoComplete="new-password" className={inputCls} />
              </Field>
            </ActionForm>
          </Card>

          {isOwner && (
            <Card>
              <CardHeader
                title="Team"
                subtitle="Who can sign in"
                action={
                  <DialogButton
                    size="sm"
                    label={
                      <>
                        <Plus className="size-4" /> Add
                      </>
                    }
                    title="Add team member"
                  >
                    <ActionForm action={addStaff} submitLabel="Add team member">
                      <Field label="Name">
                        <input name="name" required minLength={2} autoComplete="off" className={inputCls} />
                      </Field>
                      <Field label="Email (used to sign in)">
                        <input name="email" type="email" required autoComplete="off" className={inputCls} />
                      </Field>
                      <Field label="Temporary password" hint="At least 8 characters. They can change it in Settings.">
                        <input name="password" type="password" required minLength={8} autoComplete="new-password" className={inputCls} />
                      </Field>
                      <Field label="Role" hint="Front desk can't see revenue, plans or settings.">
                        <select name="role" defaultValue="staff" className={inputCls}>
                          <option value="staff">Front desk</option>
                          <option value="manager">Manager</option>
                        </select>
                      </Field>
                    </ActionForm>
                  </DialogButton>
                }
              />
              <ul className="mt-2 divide-y divide-border">
                {staff.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{s.name}</div>
                      <div className="break-words text-sm text-muted">{s.email}</div>
                    </div>
                    <Badge tone={s.role === "owner" ? "brand" : s.role === "manager" ? "info" : "neutral"}>
                      {s.role === "staff" ? "Front desk" : s.role[0].toUpperCase() + s.role.slice(1)}
                    </Badge>
                    {s.role !== "owner" && s.id !== user.staffId && (
                      <form action={setStaffActive.bind(null, s.id, !s.active)}>
                        <SubmitButton variant="ghost" size="sm">
                          {s.active ? "Deactivate" : "Reactivate"}
                        </SubmitButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Card className="mt-4 p-4 sm:p-5">
        <h2 className="text-base font-semibold">WhatsApp messages</h2>
        <p className="mt-1 text-sm text-muted">
          These fill in automatically when staff tap the WhatsApp button. Use these tokens to insert details:
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {TOKENS.map((t) => (
            <code key={t} className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">
              {t}
            </code>
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {templates.map((t) => (
            <div key={t.key} className="rounded-xl border border-border p-4">
              <ActionForm action={saveTemplate} submitLabel="Save message">
                <input type="hidden" name="key" value={t.key} />
                <Field label={t.label}>
                  <textarea name="body" required rows={5} maxLength={800} defaultValue={t.body} className={`${inputCls} min-h-28`} />
                </Field>
              </ActionForm>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
