"use client";

import Link from "next/link";
import { ActionForm, PhotoPicker } from "./client";
import { MembershipFields } from "./membership-form";
import { Field, buttonCls, inputCls } from "./ui";
import type { FormState, Plan } from "@backend/types";

export interface MemberFormValues {
  id: number;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  gender: string | null;
  address: string | null;
  notes: string | null;
  photo_v: number;
}

/** Add a member (with an optional first plan) or edit an existing one. */
export function MemberForm({
  action,
  member,
  plans,
  currency,
  today,
  cancelHref,
  submitLabel,
}: {
  action: (fd: FormData) => Promise<FormState>;
  member?: MemberFormValues;
  /** Only passed when adding a member: shows the "start a plan now" block. */
  plans?: Plan[];
  currency: string;
  today: string;
  cancelHref: string;
  submitLabel: string;
}) {
  return (
    <ActionForm
      action={action}
      submitLabel={submitLabel}
      className="space-y-6"
      footer={
        <Link href={cancelHref} className={buttonCls("secondary", "md")}>
          Cancel
        </Link>
      }
    >
      <PhotoPicker initialUrl={member?.photo_v ? `/api/photos/${member.id}?v=${member.photo_v}` : null} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" className="sm:col-span-2">
          <input name="name" required minLength={2} defaultValue={member?.name ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Phone number" hint="Used for call and WhatsApp buttons">
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            required
            defaultValue={member?.phone ?? ""}
            placeholder="98765 43210"
            autoComplete="off"
            className={inputCls}
          />
        </Field>
        <Field label="WhatsApp number" hint="Leave blank if it's the same as the phone number">
          <input name="whatsapp" type="tel" inputMode="tel" defaultValue={member?.whatsapp ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Email" hint="Used for the automatic emails, if they are switched on.">
          <input name="email" type="email" defaultValue={member?.email ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Gender">
          <select name="gender" defaultValue={member?.gender ?? ""} className={inputCls}>
            <option value="">Prefer not to say</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <input name="address" defaultValue={member?.address ?? ""} autoComplete="off" className={inputCls} />
        </Field>
        <Field label="Notes" hint="Only staff can see this" className="sm:col-span-2">
          <textarea name="notes" rows={3} defaultValue={member?.notes ?? ""} className={`${inputCls} min-h-24`} />
        </Field>
      </div>

      {plans && (
        <div className="border-t border-border pt-5">
          <h2 className="mb-3 text-base font-semibold">Membership</h2>
          <MembershipFields mode="assign" plans={plans} currency={currency} today={today} optional />
        </div>
      )}
    </ActionForm>
  );
}
