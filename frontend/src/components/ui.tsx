import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { STATE_LABEL, type MemberState } from "@backend/types";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export type Variant = "primary" | "secondary" | "soft" | "ghost" | "danger" | "whatsapp";
export type Size = "sm" | "md" | "lg" | "icon";

export function buttonCls(variant: Variant = "secondary", size: Size = "md", extra?: string) {
  const base =
    "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition active:scale-[.98] disabled:pointer-events-none disabled:opacity-60";
  const sizes: Record<Size, string> = {
    sm: "h-9 px-3 text-sm",
    md: "h-11 px-4 text-[15px]",
    lg: "h-12 px-5 text-base",
    icon: "size-10",
  };
  const variants: Record<Variant, string> = {
    primary: "bg-brand text-white shadow-sm hover:bg-brand-strong",
    secondary: "border border-border bg-surface text-text hover:bg-surface-2",
    soft: "bg-brand-soft text-brand hover:bg-brand/20",
    ghost: "text-muted hover:bg-surface-2 hover:text-text",
    danger: "bg-danger text-white hover:opacity-90",
    whatsapp: "bg-[#25d366] text-white hover:bg-[#1fb857]",
  };
  return cn(base, sizes[size], variants[variant], extra);
}

export const inputCls =
  "block w-full rounded-xl border border-border bg-surface px-3.5 py-2.5 text-base text-text outline-none transition placeholder:text-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:opacity-60 sm:text-[15px]";

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  // min-w-0 lets cards shrink inside grid/flex parents so long nowrap text can't push the page wider than the screen.
  return <section className={cn("min-w-0 rounded-2xl border border-border bg-surface", className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{title}</h2>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";
const TONES: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
  brand: "bg-brand-soft text-brand",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone], className)}>
      {children}
    </span>
  );
}

const STATE_TONE: Record<MemberState, Tone> = {
  active: "success",
  expiring: "warning",
  expired: "danger",
  frozen: "info",
  noplan: "neutral",
};

export function StateBadge({ state, className }: { state: MemberState; className?: string }) {
  return (
    <Badge tone={STATE_TONE[state]} className={className}>
      {STATE_LABEL[state]}
    </Badge>
  );
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function hue(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function Avatar({ id, name, photoV = 0, size = 40, className }: { id?: number; name: string; photoV?: number; size?: number; className?: string }) {
  const style = { width: size, height: size };
  if (id && photoV > 0) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/photos/${id}?v=${photoV}`}
        alt=""
        loading="lazy"
        style={style}
        className={cn("shrink-0 rounded-full bg-surface-2 object-cover", className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{ ...style, background: `hsl(${hue(name)} 42% 40%)`, fontSize: Math.round(size * 0.38) }}
      className={cn("inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white", className)}
    >
      {initials(name)}
    </span>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    // The padding makes the tap area taller without moving anything (the negative top margin and the smaller bottom margin cancel it).
    <Link href={href} className="-mt-2 mb-1 inline-flex items-center gap-1.5 py-2 text-sm font-medium text-muted hover:text-text">
      <ArrowLeft className="size-4" /> {label}
    </Link>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatTile({
  href,
  label,
  value,
  hint,
  tone = "brand",
  icon,
}: {
  href?: string;
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Exclude<Tone, "neutral">;
  icon?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-muted">{label}</span>
        {icon && <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", TONES[tone])}>{icon}</span>}
      </div>
      <div className="tabular mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </>
  );
  const cls = "block min-w-0 rounded-2xl border border-border bg-surface p-4 transition hover:border-brand/50 hover:shadow-sm";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Tabs({ items }: { items: { href: string; label: string; count?: number; active: boolean }[] }) {
  return (
    <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      {items.map((t) => (
        <Link
          key={t.href + t.label}
          href={t.href}
          className={cn(
            "inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition",
            t.active ? "border-brand bg-brand text-white" : "border-border bg-surface text-muted hover:text-text",
          )}
        >
          {t.label}
          {t.count != null && (
            <span className={cn("tabular rounded-full px-1.5 text-xs", t.active ? "bg-white/25" : "bg-surface-2")}>{t.count}</span>
          )}
        </Link>
      ))}
    </div>
  );
}
