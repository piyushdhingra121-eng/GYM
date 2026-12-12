import Link from "next/link";
import { CalendarClock, ListChecks, Plus, UserCheck, UserX } from "lucide-react";
import { getContext } from "@backend/auth";
import { q } from "@backend/db";
import { can } from "@backend/types";
import { fmtDay, todayStr } from "@backend/time";
import {
  countStates,
  followupCounts,
  loadMembers,
  loadTemplates,
  revenueByMonth,
  revenueLastMonthToDate,
  templateVars,
} from "@backend/queries";
import { fmtMoney } from "@backend/money";
import { renderTemplate } from "@backend/phone";
import { Card, CardHeader, EmptyState, PageHeader, StatTile, buttonCls } from "@/components/ui";
import { Donut, RevenueBars } from "@/components/charts";
import { MemberRowItem } from "@/components/member-parts";
import { FollowupItem, followupTemplateKey, type FollowupRow } from "@/components/followup-parts";

export const metadata = { title: "Dashboard" };

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default async function Dashboard() {
  const { user, club } = await getContext();
  const today = todayStr(club.timezone);
  const showMoney = can(user.role, "revenue");

  const [members, fu, templates, rev, lastSame, due] = await Promise.all([
    loadMembers(club.id, today),
    followupCounts(club.id, today),
    loadTemplates(club.id),
    showMoney ? revenueByMonth(club.id, today, 12) : Promise.resolve(null),
    showMoney ? revenueLastMonthToDate(club.id, today) : Promise.resolve(0),
    q<FollowupRow>(
      `SELECT f.id, f.reason, f.note, f.due_on, f.member_id, f.lead_id,
              COALESCE(m.name, l.name) AS name, COALESCE(m.phone, l.phone) AS phone, m.whatsapp, m.photo_v
       FROM followups f
       LEFT JOIN members m ON m.id = f.member_id
       LEFT JOIN leads l ON l.id = f.lead_id
       WHERE f.club_id = ? AND f.status = 'open' AND f.due_on <= ?
       ORDER BY f.due_on, f.id LIMIT 5`,
      [club.id, today],
    ),
  ]);

  const counts = countStates(members);
  const byId = new Map(members.map((m) => [m.id, m]));
  const expiring = members
    .filter((m) => m.state === "expiring")
    .sort((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0));
  const expiredRecent = members.filter((m) => m.state === "expired" && (m.days_left ?? -999) >= -30).length;
  const newThisMonth = members.filter((m) => m.joined_on.slice(0, 7) === today.slice(0, 7)).length;

  const thisMonth = rev?.[rev.length - 1];
  const delta = thisMonth && lastSame > 0 ? Math.round(((thisMonth.total - lastSame) / lastSame) * 100) : null;
  const total12 = rev?.reduce((a, r) => a + r.total, 0) ?? 0;

  const dueRows = due.map((f) => {
    const m = f.member_id ? byId.get(f.member_id) : undefined;
    const vars = m
      ? templateVars(m, club)
      : { name: f.name, first_name: f.name.split(" ")[0], club: club.name, plan: "", end_date: "", days_left: "" };
    const body = templates.find((t) => t.key === followupTemplateKey(f.reason))?.body ?? "";
    return { f, text: renderTemplate(body, vars) };
  });

  const slices = [
    { label: "Active", value: counts.active, color: "var(--success)" },
    { label: "Weekly expires", value: counts.expiring, color: "var(--warning)" },
    { label: "Expired", value: counts.expired, color: "var(--danger)" },
    { label: "Frozen", value: counts.frozen, color: "var(--info)" },
    { label: "No plan", value: counts.noplan, color: "var(--muted)" },
  ];

  const donut = (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-4 text-base font-semibold">Members by status</h2>
      <Donut
        slices={slices}
        center={
          <>
            <div className="tabular text-2xl font-bold leading-none">{members.length}</div>
            <div className="mt-1 text-[11px] text-muted">members</div>
          </>
        }
      />
      <p className="mt-4 border-t border-border pt-3 text-sm text-muted">
        <span className="font-semibold text-text">{newThisMonth}</span> joined this month
      </p>
    </Card>
  );

  return (
    <>
      <PageHeader
        title={`${greeting(club.timezone)}, ${user.name.split(" ")[0]}`}
        subtitle={fmtDay(today)}
        actions={
          <Link href="/staff/members/new" className={buttonCls("primary")}>
            <Plus className="size-5" /> Add member
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile href="/staff/active" label="Active members" value={counts.active} hint="Valid beyond this week" tone="success" icon={<UserCheck className="size-5" />} />
        <StatTile href="/staff/weekly-expires" label="Weekly expires" value={counts.expiring} hint="Ending in the next 7 days" tone="warning" icon={<CalendarClock className="size-5" />} />
        <StatTile href="/staff/followups" label="Follow-ups" value={fu.due} hint={`Due or overdue · ${fu.open} open`} tone="info" icon={<ListChecks className="size-5" />} />
        <StatTile href="/staff/expired" label="Expired" value={counts.expired} hint={`${expiredRecent} in the last 30 days`} tone="danger" icon={<UserX className="size-5" />} />
      </div>

      {rev ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Card className="p-4 sm:p-5 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">Revenue by month</h2>
                <p className="text-sm text-muted">
                  Last 12 months · <span className="font-semibold text-text">{fmtMoney(total12, club.currency)}</span>
                </p>
              </div>
              <div className="text-right">
                <div className="tabular text-xl font-bold">{fmtMoney(thisMonth?.total ?? 0, club.currency)}</div>
                <div className="text-xs text-muted">
                  this month
                  {delta != null && (
                    <span className={delta >= 0 ? " font-semibold text-success" : " font-semibold text-danger"}>
                      {" "}
                      {delta >= 0 ? "+" : ""}
                      {delta}% vs same days last month
                    </span>
                  )}
                </div>
              </div>
            </div>
            <RevenueBars data={rev} currency={club.currency} />
            <Link href="/staff/revenue" className="-mb-2 mt-1 inline-block py-2 text-sm font-semibold text-brand">
              See monthly breakdown →
            </Link>
          </Card>
          {donut}
        </div>
      ) : (
        <div className="mt-4 max-w-xl">{donut}</div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Weekly expires"
            subtitle="Memberships ending in the next 7 days"
            action={
              <Link href="/staff/weekly-expires" className="-my-2 py-2 text-sm font-semibold text-brand">
                View all
              </Link>
            }
          />
          {expiring.length === 0 ? (
            <EmptyState title="Nothing expiring this week" />
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {expiring.slice(0, 5).map((m) => (
                <MemberRowItem key={m.id} m={m} club={club} templates={templates} showLast={false} />
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Follow-ups due"
            subtitle="Due today or overdue"
            action={
              <Link href="/staff/followups" className="-my-2 py-2 text-sm font-semibold text-brand">
                View all
              </Link>
            }
          />
          {dueRows.length === 0 ? (
            <EmptyState title="You're all caught up" />
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {dueRows.map(({ f, text }) => (
                <FollowupItem key={f.id} f={f} club={club} text={text} today={today} />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
