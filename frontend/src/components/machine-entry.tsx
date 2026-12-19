import Link from "next/link";
import { FingerprintPattern } from "lucide-react";
import { allowMemberEntry, stopMemberEntry } from "@backend/actions/machine";
import { fmtAgo, machineNumberOf } from "@backend/checkins";
import {
  ALLOW_CHOICES,
  DEFAULT_ALLOW,
  UNTIL_RENEW,
  allowedNow,
  rulesHealth,
  rulesNotice,
  type AllowedRow,
  type EntryKind,
  type MachineRules,
  type StoppedRow,
} from "@backend/machine-access";
import { fmtDate, fmtDay } from "@backend/time";
import type { MemberRow } from "@backend/types";
import { ActionForm, SubmitButton } from "./client";
import { Badge, Card, CardHeader, Field, inputCls, type Tone } from "./ui";

/** "until Mon, 22 Dec" or "until they renew". */
const untilWords = (until: string) => (until === UNTIL_RENEW ? "until they renew" : `until ${fmtDay(until)}`);

/** A warning line when the machine program is not doing its job (only worth saying while the switch is on). */
function ProgramNote({ rules }: { rules: MachineRules }) {
  const notice = rulesNotice(rules);
  if (!notice) return null;
  return <p className={`break-words rounded-lg px-3 py-2 text-sm ${notice.tone === "danger" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"}`}>{notice.text}</p>;
}

interface View {
  tone: Tone;
  badge: string;
  text: string;
}

/**
 * Anything that is "going to happen within a minute" needs the machine program to be working. When it is not (the one-person
 * test has not passed, or the gym computer is off), the card must not promise it: "test" or "program" says what is missing.
 */
function waitingFor(rules: MachineRules): "test" | "program" | null {
  const state = rulesHealth(rules).state;
  return state === "ok" ? null : state === "untested" ? "test" : "program";
}

function viewOf(p: MemberEntryProps): View {
  const ended = p.planEnd ? ` Their plan ended on ${fmtDate(p.planEnd)}.` : "";
  const until = p.allow ? untilWords(p.allow.until_date) : "";
  const by = p.allow?.allowed_by ? ` by ${p.allow.allowed_by}` : "";
  const waiting = waitingFor(p.rules);
  const needsProgram = "as soon as the machine program on the gym computer is working (see below)";
  switch (p.kind) {
    case "off":
      return {
        tone: "neutral",
        badge: "Not stopped",
        text: p.canSeeSettings
          ? "The machine accepts everybody at the moment. To stop members whose plan has expired, turn on “Stop members whose plan has expired” in Settings, under Fingerprint machine."
          : "The machine accepts everybody at the moment. An owner or manager can turn on stopping expired members in Settings.",
      };
    case "unmatched":
      return { tone: "neutral", badge: "Not linked", text: "This member number does not end in a number, so the machine cannot be linked to them. They are never stopped." };
    case "shared":
      return { tone: "neutral", badge: "Not linked", text: `Another member has the same machine ID (${p.machineNo}), so nobody with that ID is stopped. Give each member a number that ends differently.` };
    case "running":
      return { tone: "success", badge: "Accepted", text: "Their plan is running, so the machine accepts them." };
    case "opening":
      return waiting
        ? { tone: "warning", badge: "Not accepted yet", text: `The machine accepts them again ${needsProgram}.` }
        : { tone: "success", badge: "Accepted soon", text: "The machine accepts them again within a minute." };
    case "left":
      return { tone: "neutral", badge: "Left as it is", text: "Their plan is frozen or has not started. The machine is left as it is for them." };
    case "stopped":
      return { tone: "danger", badge: "Stopped", text: `The fingerprint machine does not accept them.${ended} It accepts them again as soon as they renew.` };
    case "stopping":
      if (waiting === "test") {
        return { tone: "warning", badge: "Not stopped yet", text: `The machine still accepts them for now.${ended} Once your machine has passed the one-person test (see below), they are stopped until they renew.` };
      }
      if (waiting) {
        return { tone: "warning", badge: "Not stopped yet", text: `The machine still accepts them. They are stopped ${needsProgram}.${ended} It accepts them again as soon as they renew.` };
      }
      return { tone: "danger", badge: "Being stopped", text: `The machine stops accepting them within a minute.${ended} It accepts them again as soon as they renew.` };
    case "allowed":
      return { tone: "warning", badge: "Let in anyway", text: `Let in${by} ${until}, although their plan has expired.${ended} The machine accepts them.` };
    case "allowing":
      return {
        tone: "warning",
        badge: "Let in anyway",
        text: waiting ? `Let in${by} ${until}. The machine accepts them ${needsProgram}.${ended}` : `Let in${by} ${until}. The machine accepts them again within a minute.${ended}`,
      };
  }
}

export interface MemberEntryProps {
  memberId: number;
  kind: EntryKind;
  machineNo: string | null;
  /** The end date of the member's current plan. */
  planEnd: string | null;
  /** The member is expired, so staff may let them in. */
  expired: boolean;
  allow: { until_date: string; allowed_by: string | null } | null;
  rules: MachineRules;
  /** Owners and managers (they can open Settings). */
  canSeeSettings: boolean;
}

/** On a member's page: does the fingerprint machine accept this person, and the choice to let an expired member in anyway. */
export function MachineEntryCard(p: MemberEntryProps) {
  const v = viewOf(p);
  const letIn = p.kind === "allowed" || p.kind === "allowing";
  const canAllow = p.expired && (p.kind === "stopped" || p.kind === "stopping");
  return (
    <Card>
      <CardHeader title="Fingerprint entry" subtitle="Does the machine accept them?" action={<Badge tone={v.tone}>{v.badge}</Badge>} />
      <div className="space-y-3 p-4 text-sm sm:p-5">
        <p className="break-words">{v.text}</p>

        {canAllow && (
          <div className="rounded-xl border border-border p-3.5">
            <p className="mb-2.5 font-medium">Let them in anyway?</p>
            <ActionForm action={allowMemberEntry.bind(null, p.memberId)} submitLabel="Let them in" pendingLabel="Saving…" className="space-y-3">
              <Field label="For how long">
                <select name="for" defaultValue={DEFAULT_ALLOW} className={inputCls}>
                  {ALLOW_CHOICES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
            </ActionForm>
            <p className="mt-2 text-xs text-muted">If you do nothing they are stopped. When they renew, the machine accepts them again by itself.</p>
          </div>
        )}

        {letIn && (
          <form action={stopMemberEntry.bind(null, p.memberId)}>
            <SubmitButton variant="secondary" size="md" pendingText="Saving…">
              Stop letting them in
            </SubmitButton>
          </form>
        )}

        <ProgramNote rules={p.rules} />
      </div>
    </Card>
  );
}

const tell = (m: MemberRow) => `${m.member_no} · plan ended ${m.end_date ? fmtDate(m.end_date) : "—"}`;

/** On the Check-ins page: is stopping expired members on, and who is stopped or let in right now. */
export function MachineRulesSummary({
  rules,
  members,
  stopped,
  allowed,
  today,
  canSeeSettings,
}: {
  rules: MachineRules;
  members: MemberRow[];
  stopped: StoppedRow[];
  allowed: AllowedRow[];
  today: string;
  canSeeSettings: boolean;
}) {
  const byId = new Map<string, MemberRow[]>();
  for (const m of members) {
    const id = machineNumberOf(m.member_no);
    if (id) byId.set(id, [...(byId.get(id) ?? []), m]);
  }
  const allow = new Map(allowed.map((a) => [a.member_id, a]));
  const letIn = members.filter((m) => m.state === "expired" && allowedNow(allow.get(m.id), m.end_date, today));
  const off = stopped.map((s) => {
    const found = byId.get(s.device_user_id);
    return { id: s.device_user_id, member: found && found.length === 1 ? found[0] : null };
  });
  const people = (n: number) => (n === 1 ? "1 person" : `${n.toLocaleString("en-IN")} people`);
  const h = rulesHealth(rules);

  return (
    <Card className="mb-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <FingerprintPattern className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">Expired members at the machine</h2>
            <Badge tone={rules.stopExpired ? "success" : "neutral"}>{rules.stopExpired ? "On" : "Off"}</Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted">
            {rules.stopExpired
              ? `${people(off.length)} switched off at the machine now · ${people(letIn.length)} let in anyway${h.minutes != null ? ` · checked ${fmtAgo(h.minutes)} ago` : ""}`
              : canSeeSettings
                ? "Nobody is stopped. Turn it on in Settings, under Fingerprint machine."
                : "Nobody is stopped. An owner or manager can turn it on in Settings."}
          </p>
          <div className="mt-2 empty:hidden">
            <ProgramNote rules={rules} />
          </div>

          {rules.stopExpired && (off.length > 0 || letIn.length > 0) && (
            <details className="mt-3 rounded-xl border border-border">
              <summary className="cursor-pointer select-none px-3.5 py-2.5 text-sm font-medium">Who</summary>
              <div className="border-t border-border px-3.5 py-2 text-sm">
                {off.length > 0 && (
                  <>
                    <h3 className="py-1 text-xs font-semibold uppercase tracking-wide text-muted">Switched off</h3>
                    <ul className="divide-y divide-border">
                      {off.map((o) => (
                        <li key={o.id} className="py-2">
                          {o.member ? (
                            <>
                              <Link href={`/staff/members/${o.member.id}`} prefetch={false} className="break-words font-medium hover:underline">
                                {o.member.name}
                              </Link>
                              <div className="text-xs text-muted">{tell(o.member)}</div>
                            </>
                          ) : (
                            <>
                              <span className="font-medium">ID {o.id}</span>
                              <div className="text-xs text-muted">Not on your member list.</div>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {letIn.length > 0 && (
                  <>
                    <h3 className="py-1 text-xs font-semibold uppercase tracking-wide text-muted">Let in anyway</h3>
                    <ul className="divide-y divide-border">
                      {letIn.map((m) => (
                        <li key={m.id} className="py-2">
                          <Link href={`/staff/members/${m.id}`} prefetch={false} className="break-words font-medium hover:underline">
                            {m.name}
                          </Link>
                          <div className="text-xs text-muted">
                            {tell(m)} · {untilWords(allow.get(m.id)!.until_date)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </details>
          )}
        </div>
      </div>
    </Card>
  );
}
