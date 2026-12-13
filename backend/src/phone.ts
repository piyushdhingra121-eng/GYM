/** Normalise a phone number to digits with country code (e.g. 919876543210), or null if unusable. */
export function normalizePhone(raw: string | null | undefined, cc = "91"): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10) d = cc + d;
  else if (d.length === 11 && d.startsWith("0")) d = cc + d.slice(1);
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export function waLink(raw: string | null | undefined, text: string | undefined, cc = "91"): string | null {
  const n = normalizePhone(raw, cc);
  if (!n) return null;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

export function telLink(raw: string | null | undefined, cc = "91"): string | null {
  const n = normalizePhone(raw, cc);
  return n ? `tel:+${n}` : null;
}

export function prettyPhone(raw: string | null | undefined, cc = "91"): string {
  const n = normalizePhone(raw, cc);
  if (!n) return raw ?? "—";
  if (n.startsWith(cc) && n.length === cc.length + 10) {
    const local = n.slice(cc.length);
    return `+${cc} ${local.slice(0, 5)} ${local.slice(5)}`;
  }
  return `+${n}`;
}

/** Replace {tokens} in a message template. Unknown tokens are left untouched. */
export function renderTemplate(body: string, vars: Record<string, string>) {
  return body.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}
