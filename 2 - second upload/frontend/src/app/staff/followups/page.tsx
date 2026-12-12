import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { getContext } from "@backend/auth";
import { q } from "@backend/db";
import { firstParam, loadMembers, loadTemplates, templateVars } from "@backend/queries";
import { fmtDate, fmtShort, todayStr } from "@backend/time";
import { renderTemplate } from "@backend/phone";
import { addSuggested } from "@backend/actions/followups";
import { SubmitButton } from "@/components/client";
import {
  AddFollowupButton,
  FOLLOWUP_REASONS,
  FollowupActions,
  FollowupItem,
  followupTemplateKey,
  type FollowupRow,
} from "@/components/followup-parts";
import { Avatar, Card, EmptyState, PageHeader, Tabs } from "@/components/ui";

export const metadata = { title: "Follow-ups" };

interface DoneRow {
  id: number;
  reason: string;
  outcome: string | null;
  done_at: string | null;
  member_id: number | null;
  name: string;
  photo_v: number | null;
}

export default async function FollowupsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { club } = await getContext();
  const today = todayStr(club.timezone);
  const tab = ["due", "upcoming", "done"].includes(firstParam(sp.tab)) ? firstParam(sp.tab) : "due";

  const [members, templates, open, done] = await Promise.all([
    loadMembers(club.id, today),
    loadTemplates(club.id),
    q<FollowupRow>(
      `SELECT f.id, f.reason, f.note, f.due_on, f.member_id, f.lead_id,
              COALESCE(m.name, l.name) AS name, COALESCE(m.phone, l.phone) AS phone, m.whatsapp AS whatsapp, m.photo_v AS photo_v
       FROM followups f
       LEFT JOIN members m ON m.id = f.member_id
       LEFT JOIN leads l ON l.id = f.lead_id
       WHERE f.club_id = ? AND f.status = 'open'
       ORDER BY f.due_on, f.id`,
      [club.id],
    ),
    tab === "done"
      ? q<DoneRow>(
          `SELECT f.id, f.reason, f.outcome, f.done_at, f.member_id,
                  COALESCE(m.name, l.name) AS name, m.photo_v AS photo_v
           FROM followups f
           LEFT JOIN members m ON m.id = f.member_id
           LEFT JOIN leads l ON l.id = f.lead_id
           WHERE f.club_id = ? AND f.status = 'done'
           ORDER BY f.done_at DESC, f.id DESC LIMIT 40`,
          [club.id],
        )
      : Promise.resolve([] as DoneRow[]),
  ]);

  const byId = new Map(members.map((m) => [m.id, m]));
  const dueNow = open.filter((f) => f.due_on <= today);
  const upcoming = open.filter((f) => f.due_on > today);
  const shown = tab === "upcoming" ? upcoming : dueNow;

  const textFor = (f: FollowupRow) => {
    const m = f.member_id ? byId.get(f.member_id) : undefined;
    const vars = m
      ? templateVars(m, club)
      : { name: f.name, first_name: f.name.split(" ")[0], club: club.name, plan: "", end_date: "", days_left: "" };
    return renderTemplate(templates.find((t) => t.key === followupTemplateKey(f.reason))?.body ?? "", vars);
  };

  // Members who need a nudge but have nothing scheduled yet.
  const scheduled = new Set(open.filter((f) => f.member_id).map((f) => f.member_id));
  const renewNudge = members.filter((m) => m.state === "expiring" && !scheduled.has(m.id));
  const winBack = members.filter((m) => m.state === "expired" && (m.days_left ?? -999) >= -30 && !scheduled.has(m.id));
  const suggestions = [
    { reason: "renewal", list: renewNudge, text: "ending this week" },
    { reason: "expired", list: winBack, text: "expired in the last 30 days" },
  ].filter((s) => s.list.length > 0);

  const picker = members.map((m) => ({ id: m.id, name: m.name, member_no: m.member_no, phone: m.phone }));

  return (
    <>
      <PageHeader
        title="Follow-ups"
        subtitle="People to call or message, so renewals and enquiries don't slip"
        actions={<AddFollowupButton today={today} members={picker} variant="primary" />}
      />

      <Tabs
        items={[
          { href: "/staff/followups", label: "Due now", count: dueNow.length, active: tab === "due" },
          { href: "/staff/followups?tab=upcoming", label: "Upcoming", count: upcoming.length, active: tab === "upcoming" },
          { href: "/staff/followups?tab=done", label: "Done", active: tab === "done" },
        ]}
      />

      {tab === "due" && suggestions.length > 0 && (
        <Card className="mb-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning">
              <Lightbulb className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">Suggested follow-ups</h2>
              <p className="text-sm text-muted">Members with no follow-up scheduled yet.</p>
              <ul className="mt-3 space-y-2">
                {suggestions.map((s) => (
                  <li key={s.reason} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="text-sm">
                      <span className="font-semibold">{s.list.length}</span> {s.list.length === 1 ? "member" : "members"} {s.text}
                    </span>
                    <form action={addSuggested}>
                      <input type="hidden" name="ids" value={s.list.map((m) => m.id).join(",")} />
                      <input type="hidden" name="reason" value={s.reason} />
                      <SubmitButton variant="primary" pendingText="Adding…">
                        Add all for today
                      </SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      )}

      <Card>
        {tab === "done" ? (
          done.length === 0 ? (
            <EmptyState title="Nothing completed yet">Finished follow-ups and what happened will show up here.</EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {done.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <Avatar id={f.member_id ?? undefined} name={f.name} photoV={f.photo_v ?? 0} size={40} />
                  <div className="min-w-0 flex-1">
                    <Link href={f.member_id ? `/staff/members/${f.member_id}` : "/staff/enquiries"} prefetch={false} className="line-clamp-2 break-words font-semibold leading-snug">
                      {f.name}
                    </Link>
                    <div className="line-clamp-2 break-words text-sm text-muted">
                      {FOLLOWUP_REASONS[f.reason] ?? "Follow-up"}
                      {f.outcome ? ` · ${f.outcome}` : ""}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{f.done_at ? fmtShort(f.done_at.slice(0, 10)) : ""}</span>
                </li>
              ))}
            </ul>
          )
        ) : shown.length === 0 ? (
          <EmptyState title={tab === "due" ? "You're all caught up" : "Nothing scheduled ahead"}>
            {tab === "due"
              ? "No follow-ups are due. Use “Add follow-up” to schedule one."
              : `Scheduled follow-ups will appear here. Today is ${fmtDate(today)}.`}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((f) => (
              <FollowupItem key={f.id} f={f} club={club} text={textFor(f)} today={today} actions={<FollowupActions f={f} today={today} />} />
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
