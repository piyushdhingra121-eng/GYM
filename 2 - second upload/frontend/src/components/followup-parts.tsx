import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Plus, Trash2 } from "lucide-react";
import { ActionForm, ActionSelect, ConfirmButton, ContactActions, DialogButton, MemberPicker } from "./client";
import { Avatar, Badge, Field, inputCls, type Size, type Variant } from "./ui";
import { completeFollowup, addFollowup, removeFollowup, snoozeFollowup } from "@backend/actions/followups";
import { diffDays, relDays } from "@backend/time";
import type { Club } from "@backend/types";

export const FOLLOWUP_REASONS: Record<string, string> = {
  renewal: "Renewal",
  expired: "Win-back",
  enquiry: "Enquiry",
  payment: "Payment",
  other: "Follow-up",
};

export function followupTemplateKey(reason: string): string {
  if (reason === "renewal") return "renewal";
  if (reason === "expired") return "expired";
  if (reason === "enquiry") return "enquiry";
  return "followup";
}

export interface FollowupRow {
  id: number;
  reason: string;
  note: string | null;
  due_on: string;
  member_id: number | null;
  lead_id: number | null;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  photo_v: number | null;
  last_contact_at?: string | null;
}

export function FollowupItem({
  f,
  club,
  text,
  today,
  actions,
}: {
  f: FollowupRow;
  club: Club;
  text: string;
  today: string;
  actions?: ReactNode;
}) {
  const diff = diffDays(f.due_on, today);
  const overdue = diff < 0;
  const due = (
    <Badge tone={overdue ? "danger" : diff === 0 ? "warning" : "neutral"}>
      {overdue ? `Overdue · ${relDays(diff)}` : diff === 0 ? "Due today" : `Due ${relDays(diff)}`}
    </Badge>
  );
  return (
    // The row adapts to its OWN width (a container query, like the member rows): in a narrow card or on a phone the due badge
    // sits under the name so the text and the contact buttons share one line; with room to spare it moves out beside the buttons.
    <li className="@container">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
        <Link
          href={f.member_id ? `/staff/members/${f.member_id}` : "/staff/enquiries"}
          prefetch={false}
          className="flex min-w-0 flex-1 basis-52 items-center gap-3"
        >
          <Avatar id={f.member_id ?? undefined} name={f.name} photoV={f.photo_v ?? 0} size={40} />
          <div className="min-w-0">
            <div className="line-clamp-2 break-words font-semibold leading-snug">{f.name}</div>
            <div className="line-clamp-2 break-words text-sm text-muted">
              {FOLLOWUP_REASONS[f.reason] ?? "Follow-up"}
              {f.note ? ` · ${f.note}` : ""}
            </div>
            <div className="mt-1 @lg:hidden">{due}</div>
          </div>
        </Link>
        <div className="hidden @lg:block">{due}</div>
        <ContactActions
          phone={f.phone}
          whatsapp={f.whatsapp}
          cc={club.country_code}
          memberId={f.member_id ?? undefined}
          leadId={f.lead_id ?? undefined}
          text={text}
        />
        {actions}
      </div>
    </li>
  );
}

/** "Done" dialog: what happened, and optionally when to follow up again. */
export function DoneButton({ id, name, today, variant = "soft" }: { id: number; name: string; today: string; variant?: Variant }) {
  return (
    <DialogButton
      label={
        <>
          <Check className="size-4" /> Done
        </>
      }
      title={`Follow-up · ${name}`}
      variant={variant}
      size="sm"
    >
      <ActionForm action={completeFollowup.bind(null, id)} submitLabel="Mark done">
        <Field label="What happened?" hint="Optional. Saved to the member's activity.">
          <textarea name="outcome" rows={3} maxLength={500} placeholder="e.g. Will renew on Friday" className={`${inputCls} min-h-20`} />
        </Field>
        <Field label="Follow up again on (optional)">
          <input type="date" name="next_due" min={today} className={inputCls} />
        </Field>
      </ActionForm>
    </DialogButton>
  );
}

/** Done + snooze + delete controls for a follow-up row. */
export function FollowupActions({ f, today }: { f: FollowupRow; today: string }) {
  return (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <DoneButton id={f.id} name={f.name} today={today} />
      <ActionSelect
        key={f.due_on}
        label="Snooze follow-up"
        value=""
        action={snoozeFollowup.bind(null, f.id)}
        options={[
          { value: "", label: "Snooze…" },
          { value: "1", label: "Tomorrow" },
          { value: "3", label: "In 3 days" },
          { value: "7", label: "Next week" },
        ]}
      />
      <form action={removeFollowup.bind(null, f.id)} className="ml-auto sm:ml-0">
        <ConfirmButton confirmText="Delete?" size="sm">
          <Trash2 className="size-4" aria-label="Delete follow-up" />
        </ConfirmButton>
      </form>
    </div>
  );
}

/** "Add follow-up" dialog. Pass memberId / leadId to fix who it is for, or `members` to let staff pick. */
export function AddFollowupButton({
  today,
  memberId,
  leadId,
  members,
  variant = "secondary",
  size = "md",
  label = "Add follow-up",
}: {
  today: string;
  memberId?: number;
  leadId?: number;
  members?: { id: number; name: string; member_no: string; phone: string | null }[];
  variant?: Variant;
  size?: Size;
  label?: string;
}) {
  return (
    <DialogButton
      label={
        <>
          <Plus className="size-4" /> {label}
        </>
      }
      title="Add follow-up"
      variant={variant}
      size={size}
    >
      <ActionForm action={addFollowup} submitLabel="Add follow-up">
        {memberId ? <input type="hidden" name="member_id" value={memberId} /> : null}
        {leadId ? <input type="hidden" name="lead_id" value={leadId} /> : null}
        {members && (
          <div>
            <span className="mb-1.5 block text-sm font-medium">Member</span>
            <MemberPicker members={members} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Reason">
            <select name="reason" defaultValue={leadId ? "enquiry" : "renewal"} className={inputCls}>
              {Object.entries(FOLLOWUP_REASONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Due on">
            <input type="date" name="due_on" defaultValue={today} className={inputCls} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <input name="note" maxLength={300} placeholder="e.g. Ask about the summer offer" className={inputCls} />
        </Field>
      </ActionForm>
    </DialogButton>
  );
}
