"use client";

import { ActionForm } from "@/components/client";
import { Field, inputCls } from "@/components/ui";
import { login } from "@backend/actions/auth";
import { PasswordInput } from "./password-input";

export function LoginForm({ clubs }: { clubs: { id: number; name: string }[] }) {
  return (
    <ActionForm action={login} submitLabel="Sign in" block>
      <Field label="Club">
        <select name="club" required defaultValue={clubs[0]?.id} className={inputCls}>
          {clubs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Email">
        <input name="email" type="email" inputMode="email" autoComplete="username" required placeholder="you@yourgym.com" className={inputCls} />
      </Field>
      <Field label="Password">
        <PasswordInput name="password" autoComplete="current-password" />
      </Field>
    </ActionForm>
  );
}
