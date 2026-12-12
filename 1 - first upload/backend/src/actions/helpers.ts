import type { FormState } from "../types";

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const orNull = (s: string) => (s ? s : null);
export const fail = (error: string): FormState => ({ error });
export const done = (message?: string): FormState => ({ ok: true, message });
