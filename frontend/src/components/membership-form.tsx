"use client";

import { useState } from "react";
import { ActionForm } from "./client";
import { Field, inputCls } from "./ui";
import { fmtMoney, toMajor } from "@backend/money";
import { addDaysStr } from "@backend/time";
import type { FormState, Plan } from "@backend/types";

export interface MembershipInitial {
  plan_id: number | null;
  status?: string;
  start_date: string;
  end_date: string;
  price: number; // minor units
  note?: string | null;
}

const major = (minor: number) => String(toMajor(minor));
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Plan / dates / price / (payment) inputs shared by "add membership", "renew", "edit" and the
 * "add member" form. Picking a plan fills in the price and end date; everything stays editable.
 */
export function MembershipFields({
  mode,
  plans,
  currency,
  today,
  initial,
  optional = false,
}: {
  mode: "assign" | "renew" | "edit";
  plans: Plan[];
  currency: string;
  today: string;
  initial?: MembershipInitial;
  /** New-member form: the whole block stays hidden until a plan is chosen. */
  optional?: boolean;
}) {
  const initialPlan = initial?.plan_id ? String(initial.plan_id) : "";
  const [planId, setPlanId] = useState(initialPlan);
  const [start, setStart] = useState(initial?.start_date ?? today);
  const [end, setEnd] = useState(initial?.end_date ?? "");
  const [price, setPrice] = useState(initial ? major(initial.price) : "");
  const [record, setRecord] = useState(true);
  const [payAmount, setPayAmount] = useState(initial ? major(initial.price) : "");
  const [payEdited, setPayEdited] = useState(false);

  const plan = plans.find((p) => String(p.id) === planId);
  const choices = plans.filter((p) => p.active || String(p.id) === initialPlan);

  function choosePlan(id: string) {
    setPlanId(id);
    const p = plans.find((x) => String(x.id) === id);
    if (!p) return;
    setPrice(major(p.price));
    if (!payEdited) setPayAmount(major(p.price));
    if (isDay(start)) setEnd(addDaysStr(start, p.duration_days - 1));
  }

  function changeStart(s: string) {
    setStart(s);
    if (plan && isDay(s)) setEnd(addDaysStr(s, plan.duration_days - 1));
  }

  function changePrice(v: string) {
    setPrice(v);
    if (!payEdited) setPayAmount(v);
  }

  const showRest = !optional || planId !== "";

  return (
    <div className="space-y-4">
      <Field label="Plan">
        <select name="plan_id" value={planId} onChange={(e) => choosePlan(e.target.value)} className={inputCls}>
          <option value="">{optional ? "No plan yet (add later)" : "Custom (set price and dates)"}</option>
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {fmtMoney(p.price, currency)} · {p.duration_days} days{p.active ? "" : " (archived)"}
            </option>
          ))}
        </select>
      </Field>

      {showRest && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date">
              <input type="date" name="start_date" required value={start} onChange={(e) => changeStart(e.target.value)} className={inputCls} />
            </Field>
            <Field label="End date">
              <input type="date" name="end_date" required value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <p className="-mt-2 text-xs text-muted">The end date fills in from the plan length. Change it to give extra days.</p>

          <div className={mode === "edit" ? "grid grid-cols-2 gap-3" : ""}>
            <Field label={`Price (${currency})`}>
              <input
                type="number"
                name="price"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                value={price}
                onChange={(e) => changePrice(e.target.value)}
                className={inputCls}
              />
            </Field>
            {mode === "edit" && (
              <Field label="Status">
                <select name="status" defaultValue={initial?.status ?? "active"} className={inputCls}>
                  <option value="active">Active</option>
                  <option value="paused">Frozen</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </Field>
            )}
          </div>

          <Field label="Note (optional)">
            <input name="note" defaultValue={initial?.note ?? ""} maxLength={200} placeholder="e.g. 10% discount, paid in two parts" className={inputCls} />
          </Field>

          {mode !== "edit" && (
            <div className="rounded-xl border border-border p-3">
              <label className="flex items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  name="record_payment"
                  checked={record}
                  onChange={(e) => setRecord(e.target.checked)}
                  className="size-4 accent-[var(--brand)]"
                />
                Record the payment received
              </label>
              {record && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Field label="Amount paid">
                    <input
                      type="number"
                      name="pay_amount"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={payAmount}
                      onChange={(e) => {
                        setPayAmount(e.target.value);
                        setPayEdited(true);
                      }}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Paid by">
                    <select name="pay_method" defaultValue="upi" className={inputCls}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                      <option value="bank">Bank transfer</option>
                    </select>
                  </Field>
                  <Field label="Payment date" className="col-span-2">
                    <input type="date" name="paid_on" defaultValue={today} className={inputCls} />
                  </Field>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Add / renew / edit a membership (used inside dialogs on the member profile). */
export function MembershipForm({
  mode,
  memberId,
  membershipId,
  plans,
  currency,
  today,
  initial,
  action,
}: {
  mode: "assign" | "renew" | "edit";
  memberId: number;
  membershipId?: number;
  plans: Plan[];
  currency: string;
  today: string;
  initial?: MembershipInitial;
  action: (fd: FormData) => Promise<FormState>;
}) {
  return (
    <ActionForm
      action={action}
      submitLabel={mode === "renew" ? "Renew membership" : mode === "assign" ? "Add membership" : "Save changes"}
    >
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="member_id" value={memberId} />
      {membershipId ? <input type="hidden" name="membership_id" value={membershipId} /> : null}
      <MembershipFields mode={mode} plans={plans} currency={currency} today={today} initial={initial} />
    </ActionForm>
  );
}
