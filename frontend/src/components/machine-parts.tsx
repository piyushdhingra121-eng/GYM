"use client";

import { useState, useTransition, type FormEvent } from "react";
import { buttonCls } from "./ui";
import type { FormState } from "@backend/types";

/** The switch "Stop members whose plan has expired" (Settings, "Fingerprint machine"). */
export function MachineRulesForm({ action, initialOn }: { action: (fd: FormData) => Promise<FormState>; initialOn: boolean }) {
  const [on, setOn] = useState(initialOn);
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setState({});
    start(async () => setState(await action(fd)));
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="rounded-xl border border-border p-3.5">
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" name="stop_expired" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Stop members whose plan has expired</span>
            <span className="block text-sm text-muted">
              The fingerprint machine stops accepting them the day after their plan ends, and accepts them again as soon as they renew. From a
              member&rsquo;s page you can let one person in anyway.
            </span>
          </span>
        </label>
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
