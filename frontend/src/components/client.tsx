"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import { Camera, MessageCircle, Phone, Search, Upload, X } from "lucide-react";
import { buttonCls, cn, inputCls, type Size, type Variant } from "./ui";
import { searchMembers } from "@backend/member-search";
import { renderTemplate, telLink, waLink } from "@backend/phone";
import type { FormState, Template } from "@backend/types";

/* ---------- Dialog (bottom sheet on phones, centered modal on desktop) ---------- */

const DialogCtx = createContext<{ close: () => void } | null>(null);
export const useDialog = () => useContext(DialogCtx);

export function DialogButton({
  label,
  title,
  variant = "secondary",
  size = "md",
  className,
  ariaLabel,
  children,
}: {
  label: ReactNode;
  title: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  /** Needed when the label is only an icon. */
  ariaLabel?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button type="button" aria-label={ariaLabel} className={buttonCls(variant, size, className)} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-surface shadow-2xl sm:max-w-lg sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2 className="text-lg font-bold">{title}</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className={buttonCls("ghost", "icon")}>
                <X className="size-5" />
              </button>
            </div>
            <div className="overflow-y-auto px-5 py-4 pb-safe">
              <DialogCtx.Provider value={{ close: () => setOpen(false) }}>{children}</DialogCtx.Provider>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Forms ---------- */

/**
 * Calls a server action with the form's FormData. Keeps what the user typed when the action
 * returns an error, closes the surrounding dialog on success.
 */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  pendingLabel = "Saving…",
  submitVariant = "primary",
  className,
  block,
  footer,
}: {
  action: (fd: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel?: string;
  /** What the button says while the action is running. */
  pendingLabel?: string;
  submitVariant?: Variant;
  className?: string;
  block?: boolean;
  footer?: ReactNode;
}) {
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  const dlg = useDialog();
  const ref = useRef<HTMLFormElement>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    start(async () => {
      const res = await action(fd);
      // An action that redirects (e.g. after creating a member) resolves without a result while the router navigates.
      if (!res) return;
      setState(res);
      if (res.ok) {
        dlg?.close();
        if (!dlg) ref.current?.reset();
      }
    });
  }

  return (
    <form ref={ref} onSubmit={onSubmit} className={cn("space-y-4", className)}>
      {children}
      {state.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && !dlg && (
        <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
          {state.message}
        </p>
      )}
      <div className={cn("flex gap-2 pt-1", block ? "flex-col" : "justify-end")}>
        {footer}
        <button type="submit" disabled={pending} className={buttonCls(submitVariant, block ? "lg" : "md", block ? "w-full" : "")}>
          {pending ? pendingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}

/** A button for inside a dialog that only closes it ("Keep member", "Not now"). */
export function CloseDialogButton({ children, variant = "secondary", size = "md" }: { children: ReactNode; variant?: Variant; size?: Size }) {
  const dlg = useDialog();
  return (
    <button type="button" onClick={() => dlg?.close()} className={buttonCls(variant, size)}>
      {children}
    </button>
  );
}

/**
 * A green note at the top of a page after something was done on another page ("Member removed"). The page address carries
 * `?<param>=1` to ask for it; the note takes that out of the address again, so a reload doesn't show it a second time.
 */
export function FlashNotice({ param, children }: { param: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(param)) return;
    url.searchParams.delete(param);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [param]);
  if (!open) return null;
  return (
    <div role="status" className="mb-4 flex items-start justify-between gap-3 rounded-xl bg-success-soft px-4 py-3 text-sm text-success">
      <span className="min-w-0">{children}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setOpen(false)} className="-m-1 shrink-0 rounded-md p-1 hover:bg-black/10">
        <X className="size-4" />
      </button>
    </div>
  );
}

/** Submit button for plain <form action={serverAction}> forms. */
export function SubmitButton({
  children,
  pendingText,
  variant = "secondary",
  size = "sm",
  className,
}: {
  children: ReactNode;
  pendingText?: string;
  variant?: Variant;
  size?: Size;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonCls(variant, size, className)}>
      {pending ? (pendingText ?? "…") : children}
    </button>
  );
}

/** First tap arms the button, second tap submits the surrounding form. */
export function ConfirmButton({
  children,
  confirmText = "Tap again to confirm",
  variant = "danger",
  size = "sm",
}: {
  children: ReactNode;
  confirmText?: string;
  variant?: Variant;
  size?: Size;
}) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      // Always a plain button. If its type were switched to "submit" by the first tap, the browser would
      // submit the form during that same tap, and the "tap again" step would never be seen.
      type="button"
      disabled={pending}
      onClick={(e) => {
        if (!armed) {
          setArmed(true);
          return;
        }
        // Second tap: send the form and disarm right away, so the button is back to normal once the action
        // finishes (when the page stays put, a leftover "tap again" would invite an accidental second action).
        setArmed(false);
        e.currentTarget.form?.requestSubmit();
      }}
      className={buttonCls(armed || pending ? variant : "secondary", size)}
    >
      {pending ? "Working…" : armed ? confirmText : children}
    </button>
  );
}

/** A <select> that saves immediately through a server action. */
export function ActionSelect({
  value,
  options,
  action,
  className,
  label,
}: {
  value: string;
  options: { value: string; label: string }[];
  action: (value: string) => Promise<void>;
  className?: string;
  label: string;
}) {
  const [v, setV] = useState(value);
  const [pending, start] = useTransition();
  useEffect(() => setV(value), [value]);
  return (
    <select
      aria-label={label}
      value={v}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        setV(next);
        start(() => action(next));
      }}
      className={cn(
        "h-9 rounded-lg border border-border bg-surface px-2 text-sm font-medium outline-none focus:border-brand disabled:opacity-60",
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * The search box of a GET form. It always shows what the address says (so "Clear" links, the back button and the tabs
 * never leave old words in the box), has a button to empty it, and the keyboard's Enter / Search key sends the form.
 * Clearing a search that is showing results sends the form at once, so the full list comes back.
 */
export function SearchField({
  name,
  defaultValue,
  placeholder,
  label,
}: {
  name: string;
  defaultValue: string;
  placeholder: string;
  label: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [shown, setShown] = useState(defaultValue);
  if (defaultValue !== shown) {
    // The address changed (a link or the back button): show its words.
    setShown(defaultValue);
    setValue(defaultValue);
  }
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-0 flex-1 basis-56">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input
        ref={box}
        type="search"
        name={name}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        className={cn(inputCls, "h-11 pl-10 pr-10 [&::-webkit-search-cancel-button]:appearance-none")}
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            const input = box.current;
            setValue("");
            // The form reads the box itself, so empty it right now; React only redraws it a moment later.
            if (input) input.value = "";
            input?.focus();
            if (defaultValue !== "") input?.form?.requestSubmit();
          }}
          className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/** A <select> inside a GET form that re-submits the form as soon as it changes (sorting, filtering). */
export function AutoSubmitSelect({
  name,
  defaultValue,
  options,
  label,
  className,
}: {
  name: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  label: string;
  className?: string;
}) {
  return (
    <select
      name={name}
      aria-label={label}
      defaultValue={defaultValue}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
      className={cn(
        // 16px on phones: iPhones zoom the page in when a control with smaller text is tapped.
        "h-11 rounded-xl border border-border bg-surface px-3 text-base outline-none focus:border-brand sm:text-[15px]",
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Type-to-search member chooser; submits the chosen member's id as a hidden field. */
export function MemberPicker({
  members,
  name = "member_id",
}: {
  members: { id: number; name: string; member_no: string; phone: string | null }[];
  name?: string;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  // Best match first, however the name, number or ID was typed (see backend/src/member-search.ts).
  const matches = searchMembers(members, text, (m) => m).items.slice(0, 8);

  return (
    <div className="relative">
      <input type="hidden" name={name} value={picked ?? ""} readOnly />
      <input
        value={text}
        placeholder="Search by name, phone or member ID"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setPicked(null);
          setOpen(true);
        }}
        className="block w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base text-text outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/15 sm:text-[15px]"
      />
      {open && picked == null && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-border bg-surface py-1 shadow-lg">
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-muted">No member found</li>}
          {matches.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"
                onClick={() => {
                  setPicked(m.id);
                  setText(`${m.name} · ${m.member_no}`);
                  setOpen(false);
                }}
              >
                <span className="truncate font-medium">{m.name}</span>
                <span className="shrink-0 text-xs text-muted">
                  {m.member_no}
                  {m.phone ? ` · …${m.phone.replace(/\D/g, "").slice(-4)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- Photo picker (camera on phones, file chooser on desktop) ---------- */

async function toSquareJpeg(file: File, side = 400, quality = 0.82): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  canvas
    .getContext("2d")!
    .drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, side, side);
  bmp.close?.();
  return canvas.toDataURL("image/jpeg", quality);
}

export function PhotoPicker({ initialUrl, name = "photo" }: { initialUrl?: string | null; name?: string }) {
  const [preview, setPreview] = useState<string | null>(initialUrl ?? null);
  const [data, setData] = useState("");
  const [removed, setRemoved] = useState(false);
  const [err, setErr] = useState("");

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await toSquareJpeg(file);
      setData(url);
      setPreview(url);
      setRemoved(false);
      setErr("");
    } catch {
      setErr("Could not read that image. Try another one.");
    }
  }

  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-2 text-muted">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Member photo preview" className="size-full object-cover" />
          ) : (
            <Camera className="size-7" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className={buttonCls("secondary", "sm", "cursor-pointer")}>
            <Camera className="size-4" /> Take photo
            <input type="file" accept="image/*" capture="user" className="sr-only" onChange={onFile} />
          </label>
          <label className={buttonCls("secondary", "sm", "cursor-pointer")}>
            <Upload className="size-4" /> Upload
            <input type="file" accept="image/*" className="sr-only" onChange={onFile} />
          </label>
          {preview && (
            <button
              type="button"
              className={buttonCls("ghost", "sm")}
              onClick={() => {
                setPreview(null);
                setData("");
                setRemoved(true);
              }}
            >
              Remove
            </button>
          )}
        </div>
      </div>
      {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      <input type="hidden" name={name} value={data} readOnly />
      <input type="hidden" name={`${name}_remove`} value={removed ? "1" : ""} readOnly />
    </div>
  );
}

/* ---------- WhatsApp / call buttons ---------- */

export function ContactActions({
  phone,
  whatsapp,
  cc,
  memberId,
  leadId,
  text,
  templates,
  vars,
  defaultTemplate,
  compact = true,
}: {
  phone: string | null;
  whatsapp?: string | null;
  cc: string;
  memberId?: number;
  leadId?: number;
  /** Ready-made message (compact mode). */
  text?: string;
  /** Full mode: pick a template, values filled from vars. */
  templates?: Template[];
  vars?: Record<string, string>;
  defaultTemplate?: string;
  compact?: boolean;
}) {
  const [key, setKey] = useState(defaultTemplate ?? templates?.[0]?.key ?? "");
  const message = templates ? renderTemplate(templates.find((t) => t.key === key)?.body ?? "", vars ?? {}) : (text ?? "");
  const wa = waLink(whatsapp || phone, message, cc);
  const tel = telLink(phone, cc);

  function log(channel: "whatsapp" | "call") {
    fetch("/api/contact-log", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId, leadId, channel, template: key || undefined }),
      keepalive: true,
    }).catch(() => {});
  }

  const size: Size = compact ? "icon" : "md";
  return (
    <div className={cn("flex items-center gap-2", !compact && "flex-wrap")}>
      {!compact && templates && templates.length > 0 && (
        <select
          aria-label="Message template"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 text-base outline-none focus:border-brand sm:flex-none sm:text-[15px]"
        >
          {templates.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      <a
        href={wa ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Message on WhatsApp"
        title={wa ? "Message on WhatsApp" : "No valid WhatsApp number"}
        aria-disabled={!wa}
        onClick={() => wa && log("whatsapp")}
        className={cn(buttonCls("whatsapp", size), !wa && "pointer-events-none opacity-40")}
      >
        <MessageCircle className="size-5" />
        {!compact && "WhatsApp"}
      </a>
      <a
        href={tel ?? undefined}
        aria-label="Call"
        title={tel ? "Call" : "No valid phone number"}
        aria-disabled={!tel}
        onClick={() => tel && log("call")}
        className={cn(buttonCls("secondary", size), !tel && "pointer-events-none opacity-40")}
      >
        <Phone className="size-5" />
        {!compact && "Call"}
      </a>
    </div>
  );
}
