import type { CSSProperties, ReactNode } from "react";
import { BRAND, can, type Club, type SessionUser } from "@backend/types";
import { logout } from "@backend/actions/auth";
import { NavWatcher, PageArea, TopBar, type NavItem } from "./nav";

function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-xl bg-brand text-white" style={{ width: size, height: size }}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
      </svg>
    </span>
  );
}

export function StaffShell({
  club,
  user,
  badges,
  children,
}: {
  club: Club;
  user: SessionUser;
  badges: { expiring: number; followups: number };
  children: ReactNode;
}) {
  const manager = can(user.role, "settings");
  const main: NavItem[] = [
    { href: "/staff", label: "Home", icon: "dashboard" },
    { href: "/staff/members", label: "Members", icon: "members" },
    { href: "/staff/checkins", label: "Check-ins", icon: "checkins" },
    { href: "/staff/active", label: "Active", icon: "active" },
    { href: "/staff/weekly-expires", label: "Weekly expires", icon: "expiring", badge: badges.expiring },
    { href: "/staff/followups", label: "Follow-ups", icon: "followups", badge: badges.followups },
    { href: "/staff/expired", label: "Expired", icon: "expired" },
    { href: "/staff/enquiries", label: "Enquiries", icon: "enquiries" },
    { href: "/staff/groups", label: "Groups", icon: "groups" },
  ];
  const manage: NavItem[] = manager
    ? [
        { href: "/staff/revenue", label: "Revenue", icon: "revenue" },
        { href: "/staff/plans", label: "Plans", icon: "plans" },
        { href: "/staff/reminders", label: "Reminders", icon: "reminders" },
        { href: "/staff/settings", label: "Settings", icon: "settings" },
      ]
    : [];

  return (
    <div style={{ "--brand": club.brand_color } as CSSProperties} className="min-h-dvh">
      <NavWatcher>
        <TopBar
          logo={<LogoMark />}
          clubName={club.name}
          appName={BRAND.name}
          userName={user.name}
          role={user.role === "staff" ? "Front desk" : user.role}
          main={main}
          manage={manage}
          signOut={logout}
        />
        {/* Nothing sits along the bottom edge of the screen any more; the extra room below keeps the last lines clear of anything floating over a page (such as the small Netlify badge). */}
        <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-5 lg:px-8 lg:pb-12 lg:pt-8">
          <PageArea>{children}</PageArea>
        </main>
      </NavWatcher>
    </div>
  );
}
