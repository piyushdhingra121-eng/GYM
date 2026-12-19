import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle, Pencil, Phone, Plus, RefreshCw, Snowflake, StickyNote, Trash2 } from "lucide-react";
import { getContext } from "@backend/auth";
import { q, q1 } from "@backend/db";
import { dayWord, fmtClock, machineNumberOf, memberVisits } from "@backend/checkins";
import { groupsOfMember } from "@backend/groups";
import { allowedNow, entryKind, loadMemberEntryFacts } from "@backend/machine-access";
import { memberFootprint } from "@backend/membership-ops";
import { addDaysStr, diffDays, fmtDate, fmtDay, fmtShort, fmtStamp, todayStr } from "@backend/time";
import { loadMembers, loadPlans, loadTemplates, templateVars } from "@backend/queries";
import { fmtMoney } from "@backend/money";
import { prettyPhone } from "@backend/phone";
import { can } from "@backend/types";
import { cancelMembership, freezeMembership, saveMembership, unfreezeMembership } from "@backend/actions/memberships";
import { addNote, removeMember } from "@backend/actions/members";
import { setMemberReminders } from "@backend/actions/reminders";
import { ActionForm, CloseDialogButton, ConfirmButton, ContactActions, DialogButton, SubmitButton } from "@/components/client";
import { MachineEntryCard } from "@/components/machine-entry";
import { MembershipForm, type MembershipInitial } from "@/components/membership-form";
import { expiryInfo, templateKeyFor } from "@/components/member-parts";
import { AddFollowupButton, DoneButton, FOLLOWUP_REASONS } from "@/components/followup-parts";
import { Avatar, BackLink, Badge, Card, CardHeader, EmptyState, StateBadge, buttonCls, inputCls } from "@/components/ui";

interface MemberDetails {
  gender: string | null;
  address: string | null;
  notes: string | null;
  reminders_off: number;
}
interface MsRecord {
  id: number;
  plan_id: number | null;
  plan_name: string;
  status: "active" | "paused" | "cancelled";
  start_date: string;
  end_date: string;
  price: number;
  note: string | null;
}
interface PayRecord {
  id: number;
  amount: number;
  kind: string;
  method: string;
  status: string;
  paid_on: string;
}
interface FuRecord {
  id: number;
  reason: string;
  note: string | null;
  due_on: string;
}
interface LogRecord {
  id: number;
  channel: string;
  note: string | null;
  created_at: string;
  staff_name: string | null;
}

const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", card: "Card", bank: "Bank transfer" };
const KIND: Record<string, string> = { new: "New member", renewal: "Renewal", other: "Other" };
const REMINDER_WORD: Record<string, string> = { sent: "sent", pending: "being sent", retry: "will be tried again", failed: "failed" };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { club } = await getContext();
  const row = await q1<{ name: string }>("SELECT name FROM members WHERE id = ? AND club_id = ?", [Number(id), club.id]);
  return { title: row?.name ?? "Member" };
}

function membershipBadge(ms: MsRecord, today: string) {
  if (ms.status === "cancelled") return <Badge tone="danger">Cancelled</Badge>;
  if (ms.status === "paused") return <Badge tone="info">Frozen</Badge>;
  if (ms.end_date < today) return <Badge>Ended</Badge>;
  if (ms.start_date > today) return <Badge tone="brand">Upcoming</Badge>;
  return <Badge tone="success">Running</Badge>;
}

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memberId = Number(id);
  if (!Number.isInteger(memberId)) notFound();

  const { club, user } = await getContext();
  const today = todayStr(club.timezone);
  // Only owners and managers can remove a member (the action checks this again), so only they get the extra count.
  const canRemove = can(user.role, "settings");

  // Everything is asked for in one go, the club's member list included: the database can be far away, and every
  // separate round of questions costs a full trip there and back. Nothing below is used before the member is found
  // to belong to this club (otherwise: "not found"), so asking early shows nothing to anyone.
  const [members, details, memberships, payments, followups, log, templates, plans, lastReminder, memberGroups, footprint, visits, entry] = await Promise.all([
    loadMembers(club.id, today),
    q<MemberDetails>("SELECT gender, address, notes, reminders_off FROM members WHERE id = ? AND club_id = ?", [memberId, club.id]),
    q<MsRecord>(
      `SELECT id, plan_id, plan_name, status, start_date, end_date, price, note FROM memberships
       WHERE member_id = ? AND club_id = ? ORDER BY end_date DESC, id DESC`,
      [memberId, club.id],
    ),
    q<PayRecord>(
      `SELECT id, amount, kind, method, status, paid_on FROM payments
       WHERE member_id = ? AND club_id = ? ORDER BY paid_on DESC, id DESC LIMIT 30`,
      [memberId, club.id],
    ),
    q<FuRecord>(
      `SELECT id, reason, note, due_on FROM followups
       WHERE member_id = ? AND club_id = ? AND status = 'open' ORDER BY due_on, id`,
      [memberId, club.id],
    ),
    q<LogRecord>(
      `SELECT c.id, c.channel, c.note, c.created_at, s.name AS staff_name
       FROM contact_log c LEFT JOIN staff s ON s.id = c.staff_id
       WHERE c.member_id = ? AND c.club_id = ? ORDER BY c.created_at DESC, c.id DESC LIMIT 25`,
      [memberId, club.id],
    ),
    loadTemplates(club.id),
    loadPlans(club.id),
    q1<{ status: string; provider: string; updated_at: string }>(
      "SELECT status, provider, updated_at FROM reminder_log WHERE member_id = ? AND club_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1",
      [memberId, club.id],
    ),
    groupsOfMember(club.id, memberId),
    canRemove ? memberFootprint(memberId, club.id) : Promise.resolve(null),
    memberVisits(club.id, memberId, today),
    loadMemberEntryFacts(club.id, memberId),
  ]);

  const m = members.find((x) => x.id === memberId);
  if (!m) notFound();

  const d = details[0];
  const remindersOff = Number(d?.reminders_off) === 1;
  const cur = memberships.find((ms) => ms.id === m.ms_id);
  const info = expiryInfo(m);
  const vars = templateVars(m, club);

  // Renewal defaults: start the day after the current plan ends (or today if it already ended), same plan and length.
  const curPlan = plans.find((p) => p.id === cur?.plan_id);
  const renewStart = cur && cur.end_date >= today ? addDaysStr(cur.end_date, 1) : today;
  const length = curPlan?.duration_days ?? (cur ? diffDays(cur.end_date, cur.start_date) + 1 : 30);
  const renewInitial: MembershipInitial = {
    plan_id: cur?.plan_id ?? null,
    start_date: renewStart,
    end_date: addDaysStr(renewStart, length - 1),
    price: curPlan?.price ?? cur?.price ?? 0,
  };

  const detailRows: [string, string | null][] = [
    ["Phone", prettyPhone(m.phone, club.country_code)],
    ["WhatsApp", m.whatsapp ? prettyPhone(m.whatsapp, club.country_code) : null],
    ["Email", m.email],
    ["Gender", d?.gender ? d.gender[0].toUpperCase() + d.gender.slice(1) : null],
    ["Address", d?.address ?? null],
    ["Notes", d?.notes ?? null],
  ];

  // What the "Remove member" screen lists as going away with them.
  const gone: string[] = ["their contact details and notes"];
  if (footprint) {
    if (footprint.plans) gone.push(plural(footprint.plans, "plan"));
    if (footprint.payments) gone.push(`${plural(footprint.payments, "payment")} (${fmtMoney(footprint.paid, club.currency)} paid)`);
    if (footprint.followups) gone.push(plural(footprint.followups, "follow-up"));
    if (footprint.notes) gone.push(`${footprint.notes} ${footprint.notes === 1 ? "call, WhatsApp or note entry" : "call, WhatsApp and note entries"}`);
    if (footprint.texts) gone.push(`${plural(footprint.texts, "automatic renewal text")} on record`);
    if (footprint.emails) gone.push(`${plural(footprint.emails, "automatic email")} on record`);
    if (footprint.groups) gone.push(`their place in ${plural(footprint.groups, "group")}`);
    if (footprint.visits) gone.push(`their ${plural(footprint.visits, "check-in")} from the fingerprint machine`);
    if (footprint.photo) gone.push("their photo");
  }
  // The fingerprint machine keeps its own list of people; the website never changes it.
  const machineNo = machineNumberOf(m.member_no);
  const sharesMachineNo = machineNo != null && members.some((x) => x.id !== m.id && machineNumberOf(x.member_no) === machineNo);
  // Does the machine accept them? (Only the machine program changes the machine; this is what it has been told to do.)
  const letIn = allowedNow(entry.allow, m.end_date, today);
  const entryState = entryKind({
    stopExpired: entry.rules.stopExpired,
    state: m.state,
    memberNo: m.member_no,
    shared: sharesMachineNo,
    allowed: letIn,
    stoppedOnMachine: entry.stoppedOnMachine,
  });
  // Always worth showing to an expired member (that is who it is for); for everybody else only once the rule is on.
  const showEntry = m.state === "expired" || entry.rules.stopExpired || entry.stoppedOnMachine;
  const lastVisit = visits.lastAt;
  const lastWord = lastVisit ? dayWord(lastVisit.slice(0, 10), today) : "";
  const lastVisitText = lastVisit ? `${lastWord.charAt(0).toUpperCase()}${lastWord.slice(1)}, ${fmtClock(lastVisit)}` : "";
  const planWarning =
    cur && m.state === "frozen"
      ? "Their plan is frozen, not finished."
      : cur && (m.state === "active" || m.state === "expiring")
        ? `Their plan is still running until ${fmtDate(cur.end_date)}.`
        : null;

  return (
    <>
      <BackLink href="/staff/members" label="Members" />

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar id={m.id} name={m.name} photoV={m.photo_v} size={72} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{m.name}</h1>
              <StateBadge state={m.state} />
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {m.member_no} · Joined {fmtDate(m.joined_on)}
            </p>
            <p className="mt-0.5 text-sm text-muted">{prettyPhone(m.phone, club.country_code)}</p>
          </div>
          <Link href={`/staff/members/${m.id}/edit`} className={buttonCls("secondary", "md")}>
            <Pencil className="size-4" /> Edit
          </Link>
        </div>
        <div className="mt-4 border-t border-border pt-4">
          <ContactActions
            compact={false}
            phone={m.phone}
            whatsapp={m.whatsapp}
            cc={club.country_code}
            memberId={m.id}
            templates={templates}
            vars={vars}
            defaultTemplate={templateKeyFor(m.state)}
          />
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Membership" />
            <div className="p-4 sm:p-5">
              {cur ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-lg font-bold">{cur.plan_name}</div>
                      <div className="text-sm text-muted">
                        {fmtDate(cur.start_date)} → {fmtDate(cur.end_date)}
                      </div>
                      <div className={`mt-1 text-sm ${info.cls}`}>{info.text}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular text-lg font-bold">{fmtMoney(cur.price, club.currency)}</div>
                      <div className="text-xs text-muted">plan price</div>
                    </div>
                  </div>
                  {cur.note && <p className="mt-2 text-sm text-muted">Note: {cur.note}</p>}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <DialogButton
                      variant="primary"
                      label={
                        <>
                          <RefreshCw className="size-4" /> Renew
                        </>
                      }
                      title="Renew membership"
                    >
                      <MembershipForm
                        mode="renew"
                        memberId={m.id}
                        plans={plans}
                        currency={club.currency}
                        today={today}
                        initial={renewInitial}
                        action={saveMembership}
                      />
                    </DialogButton>
                    <DialogButton
                      label={
                        <>
                          <Pencil className="size-4" /> Edit
                        </>
                      }
                      title="Edit membership"
                    >
                      <MembershipForm
                        mode="edit"
                        memberId={m.id}
                        membershipId={cur.id}
                        plans={plans}
                        currency={club.currency}
                        today={today}
                        initial={{
                          plan_id: cur.plan_id,
                          status: cur.status,
                          start_date: cur.start_date,
                          end_date: cur.end_date,
                          price: cur.price,
                          note: cur.note,
                        }}
                        action={saveMembership}
                      />
                    </DialogButton>
                    {m.state === "frozen" ? (
                      <form action={unfreezeMembership.bind(null, cur.id)}>
                        <SubmitButton variant="secondary" size="md">
                          <Snowflake className="size-4" /> Unfreeze
                        </SubmitButton>
                      </form>
                    ) : m.state === "active" || m.state === "expiring" ? (
                      <form action={freezeMembership.bind(null, cur.id)}>
                        <SubmitButton variant="secondary" size="md">
                          <Snowflake className="size-4" /> Freeze
                        </SubmitButton>
                      </form>
                    ) : null}
                    <form action={cancelMembership.bind(null, cur.id)}>
                      <ConfirmButton size="md" confirmText="Tap again to cancel">
                        Cancel plan
                      </ConfirmButton>
                    </form>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted">{memberships.length ? "No running plan." : "No plan yet."}</p>
                  <DialogButton
                    variant="primary"
                    label={
                      <>
                        <Plus className="size-4" /> Add membership
                      </>
                    }
                    title="Add membership"
                  >
                    <MembershipForm mode="assign" memberId={m.id} plans={plans} currency={club.currency} today={today} action={saveMembership} />
                  </DialogButton>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-sm sm:px-5">
              <div className="min-w-0">
                <span className="font-medium">Automatic renewal text</span>{" "}
                <Badge tone={remindersOff ? "neutral" : "success"}>{remindersOff ? "Off" : "On"}</Badge>
                {lastReminder && (
                  <p className="mt-0.5 text-xs text-muted">
                    Last text {REMINDER_WORD[lastReminder.status] ?? lastReminder.status} {fmtStamp(lastReminder.updated_at, club.timezone)}
                    {lastReminder.provider === "practice" ? " (practice, not delivered)" : ""}
                  </p>
                )}
              </div>
              <form action={setMemberReminders.bind(null, m.id, remindersOff)}>
                <SubmitButton variant="ghost" size="sm">
                  {remindersOff ? "Turn on" : "Turn off"}
                </SubmitButton>
              </form>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Follow-ups and notes"
              action={<AddFollowupButton today={today} memberId={m.id} size="sm" label="Follow-up" />}
            />
            {followups.length > 0 && (
              <ul className="mt-2 divide-y divide-border">
                {followups.map((f) => {
                  const diff = diffDays(f.due_on, today);
                  return (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
                      <div className="min-w-0">
                        <div className="font-medium">
                          {FOLLOWUP_REASONS[f.reason] ?? "Follow-up"}
                          {f.note ? <span className="font-normal text-muted"> · {f.note}</span> : null}
                        </div>
                        <Badge tone={diff < 0 ? "danger" : diff === 0 ? "warning" : "neutral"} className="mt-1">
                          {diff < 0 ? `Overdue since ${fmtShort(f.due_on)}` : diff === 0 ? "Due today" : `Due ${fmtShort(f.due_on)}`}
                        </Badge>
                      </div>
                      <DoneButton id={f.id} name={m.name} today={today} />
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="border-t border-border px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
              <ActionForm action={addNote.bind(null, m.id)} submitLabel="Add note" className="space-y-2">
                <input name="note" required maxLength={1000} placeholder="Write a note about this member…" aria-label="Note" className={inputCls} />
              </ActionForm>
              {log.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Calls, WhatsApp messages and notes will show up here.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {log.map((e) => (
                    <li key={e.id} className="flex gap-3">
                      <span
                        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${
                          e.channel === "whatsapp" ? "bg-success-soft text-success" : e.channel === "call" ? "bg-info-soft text-info" : "bg-surface-2 text-muted"
                        }`}
                      >
                        {e.channel === "whatsapp" ? <MessageCircle className="size-4" /> : e.channel === "call" ? <Phone className="size-4" /> : <StickyNote className="size-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          {e.channel === "whatsapp"
                            ? `Opened WhatsApp${e.note ? ` (${e.note.replace("Template: ", "")} message)` : ""}`
                            : e.channel === "call"
                              ? "Started a call"
                              : e.note}
                        </p>
                        <p className="text-xs text-muted">
                          {e.staff_name ? `${e.staff_name} · ` : ""}
                          {fmtStamp(e.created_at, club.timezone)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Details" />
            <dl className="space-y-3 p-4 text-sm sm:p-5">
              {detailRows
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs font-medium text-muted">{k}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap break-words">{v}</dd>
                  </div>
                ))}
            </dl>
          </Card>

          <Card>
            <CardHeader title="Groups" />
            <div className="p-4 sm:p-5">
              {memberGroups.length === 0 ? (
                <p className="text-sm text-muted">
                  Not in any group yet. Tick them on the{" "}
                  <Link href="/staff/members" className="font-medium text-brand hover:underline">
                    Members list
                  </Link>{" "}
                  to add them to one.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {memberGroups.map((g) => (
                    <li key={g.id}>
                      <Link
                        href={`/staff/groups/${g.id}`}
                        className="inline-flex items-center rounded-full bg-brand-soft px-3 py-2 text-sm font-medium text-brand hover:bg-brand/20"
                      >
                        {g.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          {showEntry && (
            <MachineEntryCard
              memberId={m.id}
              kind={entryState}
              machineNo={machineNo}
              planEnd={m.end_date}
              expired={m.state === "expired"}
              allow={letIn && entry.allow ? entry.allow : null}
              rules={entry.rules}
              canSeeSettings={canRemove}
            />
          )}

          <Card>
            <CardHeader title="Gym visits" subtitle="From the fingerprint machine" />
            <div className="p-4 text-sm sm:p-5">
              {machineNo == null ? (
                <p className="text-muted">This member number does not end in a number, so the fingerprint machine cannot be linked to them.</p>
              ) : sharesMachineNo ? (
                <p className="text-muted">
                  Another member has the same machine ID ({machineNo}), so their visits cannot be told apart. Give each member a number that ends
                  differently.
                </p>
              ) : (
                <>
                  <p className="text-muted">
                    Machine ID: <strong className="text-text">{machineNo}</strong>. Save their finger on the machine under this ID.
                  </p>
                  {lastVisit == null ? (
                    <p className="mt-3 text-muted">No check-ins yet.</p>
                  ) : (
                    <>
                      <dl className="mt-3 space-y-3">
                        <div>
                          <dt className="text-xs font-medium text-muted">Last visit</dt>
                          <dd className="mt-0.5 font-medium">{lastVisitText}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-muted">Came on</dt>
                          <dd className="mt-0.5">{plural(visits.days30, "day")} of the last 30</dd>
                        </div>
                      </dl>
                      <ul className="mt-3 divide-y divide-border">
                        {visits.recent.map((v) => (
                          <li key={v.day} className="flex items-center justify-between gap-3 py-2">
                            <span>{fmtDay(v.day)}</span>
                            <span className="text-muted">
                              {fmtClock(v.first)}
                              {v.count > 1 ? ` · ${plural(v.count, "check-in")}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Plan history" />
            {memberships.length === 0 ? (
              <EmptyState title="No plans yet" />
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {memberships.map((ms) => (
                  <li key={ms.id} className="flex items-center gap-2 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{ms.plan_name}</div>
                      <div className="text-xs text-muted">
                        {fmtShort(ms.start_date)} → {fmtDate(ms.end_date)} · {fmtMoney(ms.price, club.currency)}
                      </div>
                    </div>
                    {membershipBadge(ms, today)}
                    <DialogButton
                      variant="ghost"
                      size="icon"
                      ariaLabel={`Edit ${ms.plan_name} membership`}
                      label={<Pencil className="size-4" />}
                      title="Edit membership"
                    >
                      <MembershipForm
                        mode="edit"
                        memberId={m.id}
                        membershipId={ms.id}
                        plans={plans}
                        currency={club.currency}
                        today={today}
                        initial={{
                          plan_id: ms.plan_id,
                          status: ms.status,
                          start_date: ms.start_date,
                          end_date: ms.end_date,
                          price: ms.price,
                          note: ms.note,
                        }}
                        action={saveMembership}
                      />
                    </DialogButton>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Payments" />
            {payments.length === 0 ? (
              <EmptyState title="No payments recorded" />
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0">
                      <div className="tabular font-semibold">{fmtMoney(p.amount, club.currency)}</div>
                      <div className="text-xs text-muted">
                        {fmtDate(p.paid_on)} · {METHOD[p.method] ?? p.method} · {KIND[p.kind] ?? p.kind}
                      </div>
                    </div>
                    {p.status === "refunded" && <Badge tone="warning">Refunded</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {footprint && (
            <Card>
              <CardHeader title="Remove member" />
              <div className="space-y-3 p-4 text-sm sm:p-5">
                <p className="text-muted">
                  Added by mistake, or entered twice? You can remove them for good. If they have just stopped coming, leave them as
                  they are: they already show under Expired.
                </p>
                <DialogButton
                  label={
                    <>
                      <Trash2 className="size-4 text-danger" /> Remove member
                    </>
                  }
                  title={`Remove ${m.name}?`}
                >
                  <ActionForm
                    action={removeMember.bind(null, m.id)}
                    submitLabel="Remove permanently"
                    pendingLabel="Removing…"
                    submitVariant="danger"
                    footer={<CloseDialogButton>Keep member</CloseDialogButton>}
                  >
                    <div className="space-y-3 text-sm">
                      <p>
                        <strong>{m.name}</strong> ({m.member_no}) will be taken out of your gym for good, together with everything saved about
                        them:
                      </p>
                      <ul className="list-disc space-y-0.5 pl-5">
                        {gone.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                      {planWarning && <p className="rounded-lg bg-warning-soft px-3 py-2 font-medium text-warning">{planWarning}</p>}
                      {footprint.payments > 0 && (
                        <p className="rounded-lg bg-warning-soft px-3 py-2 text-warning">
                          Their payments also leave the Revenue pages, so past months will show less money.
                        </p>
                      )}
                      {footprint.visits > 0 && (
                        <p className="rounded-lg bg-info-soft px-3 py-2 text-info">
                          The fingerprint machine itself is not changed. Remove them from it too, or they will keep showing up on the Check-ins page as an
                          unknown ID.
                        </p>
                      )}
                      <p className="font-medium">There is no undo.</p>
                    </div>
                  </ActionForm>
                </DialogButton>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
