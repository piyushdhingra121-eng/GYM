import Link from "next/link";
import Form from "next/form";
import { FingerprintPattern, TriangleAlert, UserRoundX, Users } from "lucide-react";
import { getContext } from "@backend/auth";
import { loadAllowed, loadMachineRules, loadStopped } from "@backend/machine-access";
import { firstParam, loadMembers } from "@backend/queries";
import {
  describeClockDifference,
  fmtAgo,
  fmtClock,
  loadMachines,
  loadPunches,
  machineHealth,
  matchDay,
  validDay,
  type MachineRow,
} from "@backend/checkins";
import { addDaysStr, fmtDay, fmtShort, todayStr } from "@backend/time";
import { can } from "@backend/types";
import { MachineRulesSummary } from "@/components/machine-entry";
import { MachineSteps } from "@/components/machine-steps";
import { expiryInfo } from "@/components/member-parts";
import { Avatar, Badge, Card, CardHeader, EmptyState, PageHeader, StateBadge, StatTile, Tabs, buttonCls, cn, inputCls } from "@/components/ui";

export const metadata = { title: "Check-ins" };

const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;
const people = (n: number) => (n === 1 ? "1 person" : `${n.toLocaleString("en-IN")} people`);

/** What the page says about one machine: reached or not, and anything the front desk should fix. */
function MachineStatus({ machine }: { machine: MachineRow }) {
  const health = machineHealth(machine);
  const clock = machine.clock_diff_seconds;
  const clockOff = clock != null && Math.abs(clock) >= 90;
  return (
    <Card className="mb-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <FingerprintPattern className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{machine.name || "Fingerprint machine"}</h2>
            <Badge tone={health.state === "ok" ? "success" : health.state === "problem" ? "danger" : "warning"}>
              {health.state === "ok" ? "Connected" : health.state === "problem" ? "Cannot reach it" : "No news"}
            </Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted">
            {health.minutesSinceSeen != null ? `Last reached ${fmtAgo(health.minutesSinceSeen)} ago` : "Not reached yet"}
            {machine.punches_on_machine != null ? ` · ${plural(machine.punches_on_machine, "check-in")} saved on it` : ""}
            {machine.users_on_machine != null ? ` · ${people(machine.users_on_machine)} on it` : ""}
          </p>
          {health.state === "problem" && (
            <p className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {machine.last_error} Check-ins stay on the machine, and are copied here as soon as it can be reached again.
            </p>
          )}
          {health.state === "silent" && (
            <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
              The gym computer has not reported for a while. Is it switched on, with the machine program (4-run) running and the internet working?
            </p>
          )}
          {clockOff && (
            <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
              The machine&rsquo;s clock is {describeClockDifference(clock)}. Check-in times follow the machine&rsquo;s clock, so set it right in its menu
              (System, Date/Time).
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

export default async function CheckinsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { club, user } = await getContext();
  const today = todayStr(club.timezone);
  const yesterday = addDaysStr(today, -1);
  const asked = firstParam(sp.day);
  const day = validDay(asked) && asked <= today ? asked : today;

  const [members, punches, machines, rules, stopped, allowed] = await Promise.all([
    loadMembers(club.id, today),
    loadPunches(club.id, day),
    loadMachines(club.id),
    loadMachineRules(club.id),
    loadStopped(club.id),
    loadAllowed(club.id),
  ]);
  const { visits, unknown } = matchDay(punches, members);
  const notRunning = visits.filter((v) => v.member.state === "expired" || v.member.state === "frozen" || v.member.state === "noplan").length;
  const memberCheckins = visits.reduce((sum, v) => sum + v.count, 0);

  const tabs = [
    { href: "/staff/checkins", label: "Today", active: day === today },
    { href: `/staff/checkins?day=${yesterday}`, label: "Yesterday", active: day === yesterday },
  ];
  if (day !== today && day !== yesterday) tabs.push({ href: `/staff/checkins?day=${day}`, label: fmtShort(day), active: true });

  return (
    <>
      <PageHeader title="Check-ins" subtitle={`${fmtDay(day)} · who came in through the fingerprint machine`} />

      {machines.length === 0 ? (
        <Card className="mb-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning">
              <FingerprintPattern className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">The fingerprint machine is not connected yet</h2>
              <p className="mt-0.5 text-sm text-muted">
                A small program on a computer in your gym copies every check-in from the machine to this page. Follow the steps below once. Then the
                machine shows up here and so do the check-ins.
              </p>
            </div>
          </div>
          {/* Outside the icon row, so the steps get the whole width of the card (it matters on a phone). */}
          <div className="mt-3">
            <MachineSteps setupOpen />
          </div>
        </Card>
      ) : (
        machines.map((m) => <MachineStatus key={m.id} machine={m} />)
      )}

      <MachineRulesSummary
        rules={rules}
        members={members}
        stopped={stopped}
        allowed={allowed}
        today={today}
        canSeeSettings={can(user.role, "settings")}
      />

      <Tabs items={tabs} />
      <Form action="/staff/checkins" className="mb-4 flex flex-wrap items-center gap-2">
        <label htmlFor="checkin-day" className="text-sm font-medium">
          Another day
        </label>
        <div className="w-44">
          <input id="checkin-day" type="date" name="day" defaultValue={day} max={today} required className={cn(inputCls, "h-11")} />
        </div>
        <button type="submit" className={buttonCls("secondary")}>
          Show
        </button>
      </Form>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="col-span-2 sm:col-span-1">
          <StatTile label="Members in" value={visits.length} hint={plural(memberCheckins, "check-in")} tone="success" icon={<Users className="size-5" />} />
        </div>
        <StatTile
          label="Plan not running"
          value={notRunning}
          hint="expired, frozen or no plan"
          tone={notRunning > 0 ? "danger" : "success"}
          icon={<TriangleAlert className="size-5" />}
        />
        <StatTile
          label="Unknown IDs"
          value={unknown.length}
          hint="not on your member list"
          tone={unknown.length > 0 ? "warning" : "success"}
          icon={<UserRoundX className="size-5" />}
        />
      </div>

      <Card>
        <CardHeader title="Members who came" subtitle="The latest arrival is at the top" />
        {visits.length === 0 ? (
          <EmptyState title={day === today ? "Nobody has checked in yet today" : "No check-ins on this day"}>
            {machines.length === 0 ? "Check-ins appear here once the machine is connected." : "Each time someone uses their finger on the machine, they are listed here."}
          </EmptyState>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {visits.map((v) => {
              const m = v.member;
              const info = expiryInfo(m);
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <Avatar id={m.id} name={m.name} photoV={m.photo_v} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`/staff/members/${m.id}`} prefetch={false} className="line-clamp-2 break-words font-semibold leading-snug">
                        {m.name}
                      </Link>
                      <StateBadge state={m.state} />
                    </div>
                    <div className="text-sm text-muted">
                      {m.member_no} · <span className={info.cls}>{info.text}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="tabular font-semibold">{fmtClock(v.first)}</div>
                    {v.count > 1 && <div className="text-xs text-muted">{plural(v.count, "check-in")}</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {unknown.length > 0 && (
        <Card className="mt-4">
          <CardHeader
            title="Not on your member list"
            subtitle="The machine knows these IDs, but no member's number ends in them (AE-0007 is ID 7). Add the person with a matching member number, or change their ID on the machine."
          />
          <ul className="mt-2 divide-y divide-border">
            {unknown.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <span className="inline-flex h-10 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 px-1 text-[13px] font-semibold text-muted">
                  <span className="truncate">{u.id}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 break-words font-semibold leading-snug">{u.name || `ID ${u.id}`}</div>
                  <div className="text-sm text-muted">
                    {u.sharedBy.length > 0 ? `Members ${u.sharedBy.join(" and ")} have the same ID, so it can't be told who this is.` : `ID ${u.id}: no member has this number.`}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular font-semibold">{fmtClock(u.first)}</div>
                  {u.count > 1 && <div className="text-xs text-muted">{plural(u.count, "check-in")}</div>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
