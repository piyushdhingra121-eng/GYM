import Link from "next/link";
import Form from "next/form";
import { Plus } from "lucide-react";
import { getContext } from "@backend/auth";
import { MAX_SELECTION } from "@backend/group-text";
import { loadGroups } from "@backend/groups";
import { searchMembers } from "@backend/member-search";
import { countStates, firstParam, loadMembers, loadTemplates } from "@backend/queries";
import { todayStr } from "@backend/time";
import type { MemberRow, MemberState } from "@backend/types";
import { AutoSubmitSelect, FlashNotice, SearchField } from "./client";
import { MemberRowItem } from "./member-parts";
import { BulkBar, SelectHeader, SelectionProvider } from "./member-select";
import { Card, EmptyState, PageHeader, Tabs, buttonCls, cn } from "./ui";

export type StatusFilter = MemberState | "all";
export type MembersSearchParams = Record<string, string | string[] | undefined>;

type Sort = "name" | "joined" | "ends" | "ends_desc";

const PAGE_SIZE = 30;
const FILTERS: StatusFilter[] = ["all", "active", "expiring", "expired", "frozen", "noplan"];
const SORTS: Sort[] = ["name", "joined", "ends", "ends_desc"];

/** Each status has its own page; frozen / no plan live on /staff/members?status=… */
const PATH: Record<StatusFilter, string> = {
  all: "/staff/members",
  active: "/staff/active",
  expiring: "/staff/weekly-expires",
  expired: "/staff/expired",
  frozen: "/staff/members",
  noplan: "/staff/members",
};

const TAB_LABEL: Record<StatusFilter, string> = {
  all: "All",
  active: "Active",
  expiring: "Weekly expires",
  expired: "Expired",
  frozen: "Frozen",
  noplan: "No plan",
};

const COPY: Record<StatusFilter, { title: string; subtitle: string }> = {
  all: { title: "Members", subtitle: "Everyone who has joined the club" },
  active: { title: "Active members", subtitle: "Plans running for more than another week" },
  expiring: { title: "Weekly expires", subtitle: "Plans ending in the next 7 days. A quick message now saves the renewal." },
  expired: { title: "Expired", subtitle: "Plans that have ended. Win them back with a message or call." },
  frozen: { title: "Frozen members", subtitle: "Memberships on hold" },
  noplan: { title: "No plan yet", subtitle: "Members who haven't been given a plan" },
};

const DEFAULT_SORT: Record<StatusFilter, Sort> = {
  all: "name",
  active: "name",
  expiring: "ends",
  expired: "ends_desc",
  frozen: "name",
  noplan: "joined",
};

const SORT_LABEL: Record<Sort, string> = {
  name: "Name (A–Z)",
  joined: "Newest members",
  ends: "Ends soonest",
  ends_desc: "Ends latest",
};

const RANGES = [
  { v: "", label: "All expired" },
  { v: "30", label: "Last 30 days" },
  { v: "90", label: "1–3 months ago" },
  { v: "old", label: "Older" },
];

function inRange(m: MemberRow, range: string) {
  const d = m.days_left ?? 0;
  if (range === "30") return d >= -30;
  if (range === "90") return d < -30 && d >= -90;
  if (range === "old") return d < -90;
  return true;
}

function sortMembers(list: MemberRow[], sort: Sort) {
  const byName = (a: MemberRow, b: MemberRow) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return [...list].sort((a, b) => {
    if (sort === "joined") return b.joined_on.localeCompare(a.joined_on) || b.id - a.id;
    if (sort === "ends") return (a.end_date ?? "9999").localeCompare(b.end_date ?? "9999") || byName(a, b);
    if (sort === "ends_desc") return (b.end_date ?? "").localeCompare(a.end_date ?? "") || byName(a, b);
    return byName(a, b);
  });
}

function url(path: string, params: Record<string, string>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `${path}?${s}` : path;
}

/** The searchable, sortable member list behind Members / Active / Weekly expires / Expired. */
export async function MembersView({ filter, searchParams }: { filter?: StatusFilter; searchParams: MembersSearchParams }) {
  const { club } = await getContext();
  const today = todayStr(club.timezone);
  const [all, templates, groups] = await Promise.all([loadMembers(club.id, today), loadTemplates(club.id), loadGroups(club.id)]);

  const wanted = firstParam(searchParams.status) as StatusFilter;
  const status: StatusFilter = filter ?? (FILTERS.includes(wanted) ? wanted : "all");
  const basePath = PATH[status];
  const statusInUrl = status === "frozen" || status === "noplan" ? status : "";

  const q = firstParam(searchParams.q).trim().slice(0, 80);
  const range = status === "expired" ? firstParam(searchParams.range) : "";
  const askedSort = firstParam(searchParams.sort) as Sort;
  const pickedSort: Sort | null = SORTS.includes(askedSort) ? askedSort : null;
  const sort: Sort = pickedSort ?? DEFAULT_SORT[status];
  // While searching, the best match comes first, unless someone chose another order.
  const bestMatchFirst = q !== "" && pickedSort === null;
  const page = Math.max(1, Math.floor(Number(firstParam(searchParams.page))) || 1);

  // The search looks at everyone, so the tabs can say where the matches are (a member who has expired is not under "Active").
  const found = q ? searchMembers(all, q, (m) => m, { cc: club.country_code }) : null;
  const pool = found ? found.items : all;
  const counts = countStates(pool);
  const countFor = (s: StatusFilter) => (s === "all" ? pool.length : counts[s]);

  const inTab = pool.filter((m) => status === "all" || m.state === status);
  const elsewhere = pool.length - inTab.length;
  let list = range ? inTab.filter((m) => inRange(m, range)) : inTab;
  if (!bestMatchFirst) list = sortMembers(list, sort);

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const rows = list.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  const from = list.length ? (cur - 1) * PAGE_SIZE + 1 : 0;

  const sortParam = pickedSort ?? "";
  const pageHref = (p: number) => url(basePath, { status: statusInUrl, q, sort: sortParam, range, page: p > 1 ? String(p) : "" });
  const rangeHref = (v: string) => url(basePath, { q, sort: sortParam, range: v });
  const clearHref = url(basePath, { status: statusInUrl });
  const allHref = url(PATH.all, { q });

  // "auto" = the usual order of this list (or, while searching, the best match first).
  const sortOptions = [
    { value: "auto", label: q ? "Best match" : SORT_LABEL[DEFAULT_SORT[status]] },
    ...SORTS.filter((s) => q || s !== DEFAULT_SORT[status]).map((s) => ({ value: s, label: SORT_LABEL[s] })),
  ];
  const sortChoice = pickedSort && (q || pickedSort !== DEFAULT_SORT[status]) ? pickedSort : "auto";

  const copy = COPY[status];

  return (
    <>
      <PageHeader
        title={copy.title}
        subtitle={copy.subtitle}
        actions={
          <Link href="/staff/members/new" className={buttonCls("primary")}>
            <Plus className="size-5" /> Add member
          </Link>
        }
      />

      {firstParam(searchParams.removed) === "1" && (
        <FlashNotice param="removed">Member removed, together with their plans, payments and notes.</FlashNotice>
      )}

      <Tabs
        items={FILTERS.map((s) => ({
          href: url(PATH[s], { status: s === "frozen" || s === "noplan" ? s : "", q }),
          label: TAB_LABEL[s],
          count: countFor(s),
          active: s === status,
        }))}
      />

      <Form action={basePath} className="mb-4 flex flex-wrap gap-2">
        {statusInUrl && <input type="hidden" name="status" value={statusInUrl} />}
        {range && <input type="hidden" name="range" value={range} />}
        <SearchField name="q" defaultValue={q} placeholder="Search name, phone or member ID" label="Search members" />
        <AutoSubmitSelect
          key={q ? "searching" : "listing"}
          name="sort"
          label="Sort members"
          defaultValue={sortChoice}
          options={sortOptions}
        />
        <button type="submit" className={buttonCls("secondary")}>
          Search
        </button>
      </Form>

      {found?.similar && pool.length > 0 && (
        <p role="status" className="mb-4 rounded-lg bg-info-soft px-3 py-2 text-sm text-info">
          No exact match for “{q}”. Showing the closest names.
        </p>
      )}
      {q !== "" && elsewhere > 0 && list.length > 0 && (
        <p className="mb-4 text-sm text-muted">
          {elsewhere} more {elsewhere === 1 ? "member matches" : "members match"} in other lists.{" "}
          <Link href={allHref} className="font-semibold text-brand">
            Show all {pool.length}
          </Link>
        </p>
      )}

      {status === "expired" && (
        <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {RANGES.map((r) => (
            <Link
              key={r.v}
              href={rangeHref(r.v)}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition",
                range === r.v ? "bg-brand-soft text-brand" : "bg-surface-2 text-muted hover:text-text",
              )}
            >
              {r.label}
            </Link>
          ))}
        </div>
      )}

      {/* Changing the search or filter starts a fresh selection; moving between pages keeps it. */}
      <SelectionProvider
        key={`${status}|${q}|${range}`}
        pageIds={rows.map((m) => m.id)}
        allIds={list.length <= MAX_SELECTION ? list.map((m) => m.id) : null}
      >
        <Card>
          {rows.length === 0 ? (
            <EmptyState title={q ? (status === "all" ? `No members match “${q}”` : `No one in this list matches “${q}”`) : "No members here yet"}>
              {q ? (
                <div className="space-y-2">
                  {elsewhere > 0 ? (
                    <p>
                      <Link href={allHref} className="font-semibold text-brand">
                        Show the {elsewhere === 1 ? "1 match" : `${elsewhere} matches`} in the other lists
                      </Link>
                    </p>
                  ) : (
                    <p>
                      Try only the first name, the last 4 digits of the phone number, or the member ID (like AE-0007).
                    </p>
                  )}
                  <p>
                    <Link href={clearHref} className="font-semibold text-brand">
                      Clear search
                    </Link>
                  </p>
                </div>
              ) : status === "all" ? (
                "Add your first member to get started."
              ) : (
                "Members will appear here as their plans change."
              )}
            </EmptyState>
          ) : (
            <>
              <SelectHeader />
              <ul className="divide-y divide-border">
                {rows.map((m) => (
                  <MemberRowItem key={m.id} m={m} club={club} templates={templates} selectable />
                ))}
              </ul>
            </>
          )}
        </Card>

        {list.length > 0 && (
          <div className="mt-4 flex items-center justify-between gap-3 text-sm text-muted">
            <span>
              Showing {from}–{from + rows.length - 1} of {list.length}
            </span>
            {pages > 1 && (
              <div className="flex gap-2">
                {cur > 1 ? (
                  <Link href={pageHref(cur - 1)} className={buttonCls("secondary", "sm")}>
                    Previous
                  </Link>
                ) : null}
                <span className="grid h-9 place-items-center px-1 tabular">
                  {cur} / {pages}
                </span>
                {cur < pages ? (
                  <Link href={pageHref(cur + 1)} className={buttonCls("secondary", "sm")}>
                    Next
                  </Link>
                ) : null}
              </div>
            )}
          </div>
        )}

        <BulkBar groups={groups.map((g) => ({ id: g.id, name: g.name }))} />
      </SelectionProvider>
    </>
  );
}
