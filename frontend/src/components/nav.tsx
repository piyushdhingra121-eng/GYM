"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BellRing,
  CalendarClock,
  EllipsisVertical,
  FingerprintPattern,
  IndianRupee,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Settings,
  Tag,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { PageSkeleton } from "./skeleton";
import { Avatar, cn } from "./ui";

const ICONS = {
  dashboard: LayoutDashboard,
  members: Users,
  checkins: FingerprintPattern,
  active: UserCheck,
  expiring: CalendarClock,
  followups: ListChecks,
  expired: UserX,
  enquiries: UserPlus,
  groups: UsersRound,
  revenue: IndianRupee,
  plans: Tag,
  reminders: BellRing,
  settings: Settings,
};

export interface NavItem {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  /** A number shown next to the name (for example members whose plan ends this week). */
  badge?: number;
}

function isActive(pathname: string, href: string) {
  return href === "/staff" ? pathname === "/staff" : pathname === href || pathname.startsWith(href + "/");
}

function Count({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span className="tabular ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-bold leading-5 text-white">
      {n > 99 ? "99+" : n}
    </span>
  );
}

function MenuLink({ item, active, onTap }: { item: NavItem; active: boolean; onTap: () => void }) {
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      onClick={onTap}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] font-medium transition-colors active:bg-surface-2",
        active ? "bg-brand-soft text-brand" : "text-text hover:bg-surface-2",
      )}
    >
      <Icon className={cn("size-5 shrink-0", active ? "text-brand" : "text-muted")} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <Count n={item.badge} />
    </Link>
  );
}

/**
 * The bar across the top of every staff page, with ONE button at its right end (three dots, like a browser's menu).
 * A tap on it opens the menu from the right edge, on phones and on computers alike.
 *
 * The menu is always on the page (just slid out of sight), so opening it is only a change of style on this device:
 * it never waits for the server. The links in it are fetched ahead of time, so a tap on one answers at once too.
 */
export function TopBar({
  logo,
  clubName,
  appName,
  userName,
  role,
  main,
  manage,
  signOut,
}: {
  logo: ReactNode;
  clubName: string;
  appName: string;
  userName: string;
  role: string;
  main: NavItem[];
  manage: NavItem[];
  signOut: () => Promise<void>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const kebab = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const items = [...main, ...manage];
  const waiting = items.reduce((n, i) => n + (i.badge ?? 0), 0);
  const hrefs = items.map((i) => i.href).join("|");

  const close = useCallback((giveFocusBack: boolean) => {
    setOpen(false);
    if (giveFocusBack) kebab.current?.focus({ preventScroll: true });
  }, []);

  // A new page (a tapped link, or the browser's Back button) always closes the menu.
  useEffect(() => setOpen(false), [pathname]);

  // Ask for the pages ahead of time, so a tap on one of them shows its loading screen straight away.
  useEffect(() => {
    const timer = window.setTimeout(() => hrefs.split("|").forEach((h) => router.prefetch(h)), 600);
    return () => window.clearTimeout(timer);
  }, [hrefs, router]);

  // While the menu is open: the page behind it stays put, Esc closes it, Tab stays inside it.
  useEffect(() => {
    if (!open) return;
    const body = document.body;
    const before = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`; // the page must not jump sideways when its scrollbar goes
    closeButton.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const focusable = panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      body.style.overflow = before.overflow;
      body.style.paddingRight = before.paddingRight;
    };
  }, [open, close]);

  const tapped = () => close(false);

  return (
    <>
      {/* A plain background, not a see-through blurred one: the blur is slow to repaint on cheaper phones while the page scrolls under it. */}
      <header className="pt-safe sticky top-0 z-30 border-b border-border bg-surface">
        <div className="flex h-14 items-center gap-3 px-4 lg:h-16 lg:px-8">
          {logo}
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold leading-tight">{clubName}</div>
            <div className="hidden truncate text-xs text-muted lg:block">{appName}</div>
          </div>
          <button
            ref={kebab}
            type="button"
            aria-label={waiting > 0 ? "Open menu (some things need attention)" : "Open menu"}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls="staff-menu"
            onClick={() => setOpen(true)}
            className="relative grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-brand transition hover:bg-brand/20 active:scale-95 active:bg-brand/25"
          >
            <EllipsisVertical className="size-6" />
            {waiting > 0 && <span aria-hidden className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-danger ring-2 ring-surface" />}
          </button>
        </div>
      </header>

      {/* Outside the header on purpose: the header's blur would make a fixed box inside it follow the header instead of the screen. */}
      <div className={cn("fixed inset-0 z-50", !open && "pointer-events-none")} inert={!open}>
        <div
          onClick={() => close(true)}
          className={cn(
            "absolute inset-0 touch-none bg-black/50 transition-opacity duration-200 motion-reduce:transition-none",
            open ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          id="staff-menu"
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className={cn(
            "absolute inset-y-0 right-0 flex w-[min(20rem,86vw)] flex-col bg-surface duration-200 ease-out will-change-transform motion-reduce:transition-none",
            // A transition follows the style it moves INTO: opening makes the panel visible at once (so the keyboard focus can
            // move into it), closing keeps it visible until it has slid out of sight.
            open ? "visible translate-x-0 shadow-2xl transition-transform" : "invisible translate-x-full transition-[transform,visibility]",
          )}
        >
          <div className="pt-safe flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={userName} size={40} />
              <div className="min-w-0">
                <div className="truncate font-semibold leading-tight">{userName}</div>
                <div className="truncate text-sm capitalize text-muted">{role}</div>
              </div>
            </div>
            <button
              ref={closeButton}
              type="button"
              aria-label="Close menu"
              onClick={() => close(true)}
              className="grid size-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-text active:bg-surface-2"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Everything, Sign out included, scrolls clear of the bottom edge of the screen: that is where a floating badge
              (Netlify's, for one) can sit, and nothing to tap should be underneath it. */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-24 pt-3">
            <nav aria-label="Main">
              <ul className="space-y-1">
                {main.map((it) => (
                  <li key={it.href}>
                    <MenuLink item={it} active={isActive(pathname, it.href)} onTap={tapped} />
                  </li>
                ))}
              </ul>
              {manage.length > 0 && (
                <>
                  <p className="mt-4 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">Manage</p>
                  <ul className="space-y-1">
                    {manage.map((it) => (
                      <li key={it.href}>
                        <MenuLink item={it} active={isActive(pathname, it.href)} onTap={tapped} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </nav>

            <form action={signOut} className="mt-3 border-t border-border pt-3">
              <button
                type="submit"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium text-danger transition-colors hover:bg-surface-2 active:bg-surface-2"
              >
                <LogOut className="size-5" />
                Sign out
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}

const Busy = createContext(false);

/**
 * Watches for a tap on a link (or a search) that leads to another page, from the tap until the new page is on screen.
 * A thin moving line runs along the top edge at once, and if the wait goes on for more than a moment the page area
 * shows a grey outline of a page (see PageArea). So every tap gets an answer, whatever the database takes.
 */
export function NavWatcher({ children }: { children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const finished = useCallback(() => setBusy(false), []);

  // Never leave the line (or the outline) up for ever, if a tap ended up changing nothing.
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setBusy(false), 8000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    const here = () => location.pathname + location.search;

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return; // other sites, phone/WhatsApp links, file downloads
      if (url.pathname + url.search === here()) return; // same page (or only a #part of it)
      setBusy(true);
    };

    // A search or filter on a list page is a form that goes to the same page with new words in the address.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || (form.method || "get").toLowerCase() !== "get") return;
      const action = form.getAttribute("action");
      if (!action || !action.startsWith("/")) return;
      const url = new URL(action, location.href);
      const data = new URLSearchParams();
      new FormData(form).forEach((value, key) => typeof value === "string" && value !== "" && data.append(key, value));
      url.search = data.toString();
      if (url.pathname + url.search === here()) return;
      setBusy(true);
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, []);

  return (
    <Busy.Provider value={busy}>
      <Suspense fallback={null}>
        <Arrived onArrive={finished} />
      </Suspense>
      {busy && (
        <div aria-hidden className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-[80] h-[3px] overflow-hidden">
          <span className="block h-full w-1/3 bg-brand" />
        </div>
      )}
      {children}
    </Busy.Provider>
  );
}

/** Reports when the address of the page (its path or its search words) has changed: the wait is over. */
function Arrived({ onArrive }: { onArrive: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => onArrive(), [pathname, search, onArrive]);
  return null;
}

/**
 * The page itself. While a tap's wait goes on, a grey outline of a page is laid over it, a moment after the tap
 * (so a quick answer shows no flash). Pages that were fetched ahead of time show their own outline instead.
 */
export function PageArea({ children }: { children: ReactNode }) {
  const busy = useContext(Busy);
  return (
    <>
      {children}
      {busy && (
        <div className="nav-cover fixed inset-x-0 bottom-0 top-[calc(3.5rem+1px+env(safe-area-inset-top))] z-20 overflow-hidden bg-bg lg:top-[calc(4rem+1px+env(safe-area-inset-top))]">
          <div className="mx-auto w-full max-w-6xl px-4 pt-5 lg:px-8 lg:pt-8">
            <PageSkeleton />
          </div>
        </div>
      )}
    </>
  );
}
