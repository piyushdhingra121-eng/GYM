import Link from "next/link";
import { Pencil, Plus, UserPlus } from "lucide-react";
import { getContext } from "@backend/auth";
import { q } from "@backend/db";
import { firstParam, loadTemplates } from "@backend/queries";
import { diffDays, fmtShort, todayStr } from "@backend/time";
import { prettyPhone, renderTemplate } from "@backend/phone";
import { convertLead, saveLead, setLeadStatus } from "@backend/actions/leads";
import { ActionForm, ActionSelect, ContactActions, DialogButton } from "@/components/client";
import { AddFollowupButton } from "@/components/followup-parts";
import { Avatar, Badge, Card, EmptyState, Field, PageHeader, Tabs, buttonCls, inputCls } from "@/components/ui";

export const metadata = { title: "Enquiries" };

interface Lead {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  source: string;
  interest: string | null;
  status: "new" | "contacted" | "trial" | "joined" | "lost";
  notes: string | null;
  member_id: number | null;
  created_at: string;
  next_followup: string | null;
}

const STATUS_OPTIONS = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "trial", label: "Trial" },
  { value: "joined", label: "Joined" },
  { value: "lost", label: "Lost" },
];
const SOURCES = ["walk-in", "phone call", "instagram", "facebook", "google", "justdial", "website", "referral", "other"];
const TABS = [
  { key: "open", label: "Open", match: (s: string) => s === "new" || s === "contacted" || s === "trial" },
  { key: "joined", label: "Joined", match: (s: string) => s === "joined" },
  { key: "lost", label: "Lost", match: (s: string) => s === "lost" },
  { key: "all", label: "All", match: () => true },
];

function LeadFields({ lead }: { lead?: Lead }) {
  const source = (lead?.source ?? "walk-in").toLowerCase();
  const sources = SOURCES.includes(source) ? SOURCES : [...SOURCES, source];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input name="name" required minLength={2} defaultValue={lead?.name ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Phone number">
          <input name="phone" type="tel" inputMode="tel" required defaultValue={lead?.phone ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Email (optional)">
          <input name="email" type="email" defaultValue={lead?.email ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Where did they hear about us?">
          <select name="source" defaultValue={source} className={`${inputCls} capitalize`}>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Interested in" className="sm:col-span-2">
          <input name="interest" defaultValue={lead?.interest ?? ""} placeholder="e.g. Quarterly plan, personal training" className={inputCls} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea name="notes" rows={2} defaultValue={lead?.notes ?? ""} className={`${inputCls} min-h-20`} />
        </Field>
        {!lead && (
          <Field label="Follow up on (optional)" className="sm:col-span-2">
            <input name="follow_on" type="date" className={inputCls} />
          </Field>
        )}
      </div>
    </>
  );
}

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { club } = await getContext();
  const today = todayStr(club.timezone);
  const tab = TABS.find((t) => t.key === firstParam(sp.tab)) ?? TABS[0];

  const [leads, templates] = await Promise.all([
    q<Lead>(
      `SELECT l.id, l.name, l.phone, l.email, l.source, l.interest, l.status, l.notes, l.member_id, l.created_at,
              (SELECT MIN(due_on) FROM followups f WHERE f.lead_id = l.id AND f.status = 'open') AS next_followup
       FROM leads l WHERE l.club_id = ? ORDER BY l.created_at DESC, l.id DESC`,
      [club.id],
    ),
    loadTemplates(club.id),
  ]);
  const body = templates.find((t) => t.key === "enquiry")?.body ?? "";
  const rows = leads.filter((l) => tab.match(l.status));

  return (
    <>
      <PageHeader
        title="Enquiries"
        subtitle="People who asked about joining. Follow up, then turn them into members."
        actions={
          <DialogButton
            variant="primary"
            label={
              <>
                <Plus className="size-5" /> Add enquiry
              </>
            }
            title="Add enquiry"
          >
            <ActionForm action={saveLead.bind(null, null)} submitLabel="Add enquiry">
              <LeadFields />
            </ActionForm>
          </DialogButton>
        }
      />

      <Tabs
        items={TABS.map((t) => ({
          href: t.key === "open" ? "/staff/enquiries" : `/staff/enquiries?tab=${t.key}`,
          label: t.label,
          count: leads.filter((l) => t.match(l.status)).length,
          active: t.key === tab.key,
        }))}
      />

      <Card>
        {rows.length === 0 ? (
          <EmptyState title="No enquiries here">Add people who walk in or message you, so nobody gets forgotten.</EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((l) => {
              const first = l.name.split(" ")[0];
              const text = renderTemplate(body, { name: l.name, first_name: first, club: club.name, plan: l.interest ?? "", end_date: "", days_left: "" });
              const fu = l.next_followup ? diffDays(l.next_followup, today) : null;
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                  <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                    <Avatar name={l.name} size={44} />
                    <div className="min-w-0">
                      <div className="line-clamp-2 break-words font-semibold leading-snug">{l.name}</div>
                      <div className="break-words text-sm text-muted">
                        {prettyPhone(l.phone, club.country_code)}
                        {l.interest ? ` · ${l.interest}` : ""}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        <span className="capitalize">{l.source}</span>
                        <span>· Added {fmtShort(l.created_at.slice(0, 10))}</span>
                        {fu != null && l.status !== "joined" && l.status !== "lost" && (
                          <Badge tone={fu < 0 ? "danger" : fu === 0 ? "warning" : "neutral"}>
                            {fu < 0 ? "Follow-up overdue" : fu === 0 ? "Follow up today" : `Follow up ${fmtShort(l.next_followup)}`}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  <ActionSelect
                    label={`Status for ${l.name}`}
                    value={l.status}
                    options={STATUS_OPTIONS}
                    action={setLeadStatus.bind(null, l.id)}
                  />
                  <ContactActions phone={l.phone} cc={club.country_code} leadId={l.id} text={text} />

                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    {l.member_id ? (
                      <Link href={`/staff/members/${l.member_id}`} prefetch={false} className={buttonCls("soft", "sm")}>
                        View member
                      </Link>
                    ) : (
                      <DialogButton
                        variant="soft"
                        size="sm"
                        label={
                          <>
                            <UserPlus className="size-4" /> Make member
                          </>
                        }
                        title={`Make ${first} a member`}
                      >
                        <ActionForm action={convertLead.bind(null, l.id)} submitLabel="Create member">
                          <p className="text-sm text-muted">This creates a member profile. You can pick their plan and take a photo on the next screen.</p>
                          <Field label="Name">
                            <input name="name" required defaultValue={l.name} className={inputCls} />
                          </Field>
                          <Field label="Phone number">
                            <input name="phone" type="tel" required defaultValue={l.phone ?? ""} className={inputCls} />
                          </Field>
                        </ActionForm>
                      </DialogButton>
                    )}
                    <AddFollowupButton today={today} leadId={l.id} size="sm" label="Follow-up" />
                    <DialogButton
                      variant="ghost"
                      size="icon"
                      ariaLabel={`Edit ${l.name}`}
                      label={<Pencil className="size-4" />}
                      title="Edit enquiry"
                    >
                      <ActionForm action={saveLead.bind(null, l.id)} submitLabel="Save changes">
                        <LeadFields lead={l} />
                      </ActionForm>
                    </DialogButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
