import Link from "next/link";
import { ContactActions } from "./client";
import { SelectBox } from "./member-select";
import { Avatar, StateBadge, cn } from "./ui";
import { prettyPhone, renderTemplate } from "@backend/phone";
import { fmtShort, fmtStamp, relDays } from "@backend/time";
import { templateVars } from "@backend/queries";
import type { Club, MemberRow, MemberState, Template } from "@backend/types";

export function expiryInfo(m: MemberRow): { text: string; cls: string } {
  if (m.state === "noplan") return { text: "No plan yet", cls: "text-muted" };
  const d = m.days_left ?? 0;
  if (m.state === "frozen") return { text: `Frozen · ends ${fmtShort(m.end_date)}`, cls: "text-info" };
  if (m.state === "expired") return { text: `Expired ${relDays(d)}`, cls: "text-danger" };
  if (m.state === "expiring") return { text: `Ends ${relDays(d)}`, cls: "font-medium text-warning" };
  return { text: `Ends ${fmtShort(m.end_date)}`, cls: "text-muted" };
}

export function templateKeyFor(state: MemberState): string {
  if (state === "expiring") return "renewal";
  if (state === "expired") return "expired";
  return "followup";
}

export function MemberRowItem({
  m,
  club,
  templates,
  showLast = true,
  selectable = false,
}: {
  m: MemberRow;
  club: Club;
  templates: Template[];
  showLast?: boolean;
  /** Show a tick-box (the Members lists; needs a <SelectionProvider> around it). */
  selectable?: boolean;
}) {
  const body = templates.find((t) => t.key === templateKeyFor(m.state))?.body ?? "";
  const text = renderTemplate(body, templateVars(m, club));
  const info = expiryInfo(m);
  return (
    // The row adapts to its OWN width (a container query), not the screen's: the same row sits in a full-width list and in a
    // narrow dashboard card, and the extra columns (state badge, phone, last contact) only appear where there is room.
    // Container widths: @lg = 512px, @xl = 576px, @2xl = 672px, @4xl = 896px.
    <li className="@container">
      <div className="flex items-center gap-2.5 px-3 py-3 sm:gap-3 sm:px-5">
        {selectable && <SelectBox id={m.id} name={m.name} />}
        {/* prefetch off: a long list must not ask the server about every row that scrolls past (it gains nothing; the loading outline shows at once anyway) */}
        <Link href={`/staff/members/${m.id}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <Avatar id={m.id} name={m.name} photoV={m.photo_v} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {/* A long name wraps onto a second line instead of being cut to a few letters. */}
              <span className="line-clamp-2 min-w-0 break-words font-semibold leading-snug">{m.name}</span>
              {/* @max-xl:hidden, not "hidden @xl:inline-flex": the badge's own inline-flex would win and it would never hide. */}
              <StateBadge state={m.state} className="@max-xl:hidden" />
            </div>
            {selectable && (
              // The phone column further down only appears when the row is wide (@2xl); otherwise the number sits under the
              // name, so photo, name and number are always visible when picking people.
              <div className="break-words text-sm text-muted @2xl:hidden">{prettyPhone(m.phone, club.country_code)}</div>
            )}
            {/* Narrow: the plan on one line and, below it, the end date, which is never cut off. Wide: everything on one line,
                where the plan gives way first. */}
            <div className="flex min-w-0 flex-col text-sm text-muted @lg:flex-row @lg:items-baseline @lg:gap-1.5">
              <span className="min-w-0 @max-lg:break-words @lg:truncate">
                {m.member_no} · {m.plan_name ?? "No plan"}
              </span>
              <span className={cn("@lg:shrink-0 @lg:whitespace-nowrap", info.cls)}>
                <span className="hidden @lg:inline">· </span>
                {info.text}
              </span>
            </div>
          </div>
        </Link>
        <div className="hidden w-36 shrink-0 text-sm text-muted @2xl:block">{prettyPhone(m.phone, club.country_code)}</div>
        {showLast && (
          <div className="hidden w-40 shrink-0 text-sm text-muted @4xl:block">
            {m.last_contact_at
              ? `${m.last_contact_channel === "call" ? "Called" : "WhatsApp"} · ${fmtStamp(m.last_contact_at, club.timezone)}`
              : "Not contacted yet"}
          </div>
        )}
        <ContactActions phone={m.phone} whatsapp={m.whatsapp} cc={club.country_code} memberId={m.id} text={text} />
      </div>
    </li>
  );
}
