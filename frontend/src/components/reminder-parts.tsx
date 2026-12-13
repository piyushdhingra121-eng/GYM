"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { buttonCls, Field, inputCls } from "./ui";
import { renderTemplate } from "@backend/phone";
import type { FormState } from "@backend/types";

const TOKENS = ["{first_name}", "{name}", "{club}", "{plan}", "{end_date}", "{days_left}"];

/** The automatic-reminder settings: on/off, how many days before, and the message with a live preview. */
export function ReminderForm({
  action,
  initial,
  sampleVars,
}: {
  action: (fd: FormData) => Promise<FormState>;
  initial: { enabled: boolean; days_before: number; body: string };
  /** Details of a real (or example) member, used for the preview. */
  sampleVars: Record<string, string>;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [days, setDays] = useState(String(initial.days_before));
  const [text, setText] = useState(initial.body);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => setState(await action(fd)));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3.5">
        <input
          type="checkbox"
          name="enabled"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-brand"
        />
        <span>
          <span className="block font-medium">Send reminders automatically</span>
          <span className="block text-sm text-muted">Each member is texted once per plan, when it is about to end.</span>
        </span>
      </label>

      <Field label="How many days before the plan ends?" hint="7 means a member whose plan ends on the 20th is texted on the 13th.">
        <input
          name="days_before"
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className={`${inputCls} max-w-28`}
        />
      </Field>

      <Field label="Message" hint="Plain text works best. About 160 characters is one text.">
        <textarea
          name="body"
          required
          rows={4}
          maxLength={480}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${inputCls} min-h-28`}
        />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {TOKENS.map((t) => (
          <code key={t} className="rounded bg-surface-2 px-1.5 py-0.5 text-xs">
            {t}
          </code>
        ))}
      </div>

      <div className="rounded-xl bg-surface-2 p-3.5">
        <div className="text-xs font-medium text-muted">Preview ({text.length} characters)</div>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{renderTemplate(text, sampleVars)}</p>
      </div>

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
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

/** Texts everyone who is due right now. The first tap arms it, the second sends, so it can't go out by accident. */
export function SendNowButton({ action, count }: { action: () => Promise<FormState>; count: number }) {
  const [armed, setArmed] = useState(false);
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);

  function onClick() {
    if (!armed) {
      setState({});
      setArmed(true);
      return;
    }
    setArmed(false);
    start(async () => setState(await action()));
  }

  // Once everyone has been texted the button goes away, but its result message stays on screen.
  if (count === 0 && !pending && !state.error && !state.message) return null;

  return (
    <div className="flex flex-col items-end gap-1.5">
      {(count > 0 || pending) && (
        <button type="button" onClick={onClick} disabled={pending} className={buttonCls(armed ? "primary" : "secondary", "sm")}>
          {pending ? "Sending…" : armed ? `Tap again to text ${count}` : `Send ${count} now`}
        </button>
      )}
      {state.error && (
        <p role="alert" className="max-w-xs text-right text-xs text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="max-w-xs text-right text-xs text-success">
          {state.message}
        </p>
      )}
    </div>
  );
}
