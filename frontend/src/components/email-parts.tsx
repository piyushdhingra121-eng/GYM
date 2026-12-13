"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { buttonCls, inputCls } from "./ui";
import type { FormState } from "@backend/types";

export interface EmailFormValues {
  admin_email: string;
  to_admin: boolean;
  to_member: boolean;
  on_join: boolean;
  on_renew: boolean;
  on_cancel: boolean;
}

/** A tick box with a title and a line of explanation, in the same style as the reminders switch. `extra` sits below it, outside the label. */
function Tick({
  name,
  checked,
  onChange,
  title,
  hint,
  extra,
}: {
  name: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  title: string;
  hint?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border p-3.5">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          name={name}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-brand"
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          {hint && <span className="block text-sm text-muted">{hint}</span>}
        </span>
      </label>
      {extra && <div className="mt-2.5 pl-8">{extra}</div>}
    </div>
  );
}

/** Who gets an email, and when. */
export function EmailForm({ action, initial }: { action: (fd: FormData) => Promise<FormState>; initial: EmailFormValues }) {
  const [toAdmin, setToAdmin] = useState(initial.to_admin);
  const [toMember, setToMember] = useState(initial.to_member);
  const [onJoin, setOnJoin] = useState(initial.on_join);
  const [onRenew, setOnRenew] = useState(initial.on_renew);
  const [onCancel, setOnCancel] = useState(initial.on_cancel);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => setState(await action(fd)));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Who should get an email?</legend>
        <Tick
          name="to_admin"
          checked={toAdmin}
          onChange={setToAdmin}
          title="Me, the gym"
          hint="A short note each time, so you always know what happened."
          extra={
            <input
              name="admin_email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="your address, e.g. you@gmail.com"
              aria-label="Your email address"
              required={toAdmin}
              defaultValue={initial.admin_email}
              className={inputCls}
            />
          }
        />
        <Tick
          name="to_member"
          checked={toMember}
          onChange={setToMember}
          title="The member"
          hint="A welcome, a receipt or a goodbye, in the member's own inbox. Only members with an email address saved get one."
        />
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">When?</legend>
        <Tick name="on_join" checked={onJoin} onChange={setOnJoin} title="A new member joins" />
        <Tick name="on_renew" checked={onRenew} onChange={setOnRenew} title="A membership is renewed or started" />
        <Tick name="on_cancel" checked={onCancel} onChange={setOnCancel} title="A membership is cancelled" />
      </fieldset>

      {state.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          {state.message}
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={buttonCls("primary", "md")}>
          {pending ? "Saving…" : "Save email settings"}
        </button>
      </div>
    </form>
  );
}

/** Sends one test email to the saved address, and shows what the mail server answered. */
export function TestEmailButton({ action, address }: { action: () => Promise<FormState>; address: string }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setState({});
            start(async () => setState(await action()));
          }}
          className={buttonCls("secondary", "md")}
        >
          {pending ? "Sending…" : "Send a test email"}
        </button>
        <span className="min-w-0 break-words text-sm text-muted">
          {address ? `to ${address}` : "Save your address first, then try it."}
        </span>
      </div>
      {state.error && (
        <p role="alert" className="mt-3 break-words rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="mt-3 break-words rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          {state.message}
        </p>
      )}
    </div>
  );
}
