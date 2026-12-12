import { getContext } from "@backend/auth";
import { loadPlans } from "@backend/queries";
import { todayStr } from "@backend/time";
import { createMember } from "@backend/actions/members";
import { MemberForm } from "@/components/member-form";
import { BackLink, Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Add member" };

export default async function NewMemberPage() {
  const { club } = await getContext();
  const plans = await loadPlans(club.id);
  return (
    <>
      <BackLink href="/staff/members" label="Members" />
      <PageHeader title="Add member" subtitle="Photo, contact details and, if you like, their first plan" />
      <Card className="max-w-2xl p-4 sm:p-6">
        <MemberForm
          action={createMember}
          plans={plans}
          currency={club.currency}
          today={todayStr(club.timezone)}
          cancelHref="/staff/members"
          submitLabel="Add member"
        />
      </Card>
    </>
  );
}
