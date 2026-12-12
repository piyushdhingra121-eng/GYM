import { getContext } from "@backend/auth";
import { StaffShell } from "@/components/shell";
import { countStates, followupCounts, loadMembers } from "@backend/queries";
import { todayStr } from "@backend/time";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { user, club } = await getContext();
  const today = todayStr(club.timezone);
  const [members, fu] = await Promise.all([loadMembers(club.id, today), followupCounts(club.id, today)]);
  const c = countStates(members);
  return (
    <StaffShell club={club} user={user} badges={{ expiring: c.expiring, followups: fu.due }}>
      {children}
    </StaffShell>
  );
}
