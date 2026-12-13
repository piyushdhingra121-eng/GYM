"use client";

import { ActionForm } from "@/components/client";
import { Field, inputCls } from "@/components/ui";
import { setUpGym } from "@backend/actions/setup";
import { PasswordInput } from "./password-input";

/** The one-time "Set up your gym" form: creates the gym and its owner login, then signs the owner in. */
export function SetupForm({ defaultGymName, defaultOwnerName }: { defaultGymName: string; defaultOwnerName: string }) {
  return (
    <ActionForm action={setUpGym} submitLabel="Create my gym" block>
      <Field label="Gym name">
        <input name="name" required maxLength={80} defaultValue={defaultGymName} autoComplete="organization" className={inputCls} />
      </Field>
      <Field label="Your name" hint={`Shown in the app, for example “Good afternoon, ${defaultOwnerName}”. If you empty it, the app says “Owner”.`}>
        <input name="owner" maxLength={60} defaultValue={defaultOwnerName} autoComplete="name" className={inputCls} />
      </Field>
      <Field label="Your email" hint="You sign in with this.">
        <input name="email" type="email" inputMode="email" autoComplete="username" required placeholder="you@yourgym.com" className={inputCls} />
      </Field>
      <Field label="Password" hint="At least 8 characters. Tap the eye to check what you typed, and write it down somewhere safe.">
        <PasswordInput name="password" autoComplete="new-password" minLength={8} />
      </Field>
    </ActionForm>
  );
}
