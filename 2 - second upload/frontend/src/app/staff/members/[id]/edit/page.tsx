import { notFound } from "next/navigation";
import { getContext } from "@backend/auth";
import { q1 } from "@backend/db";
import { todayStr } from "@backend/time";
import { updateMember } from "@backend/actions/members";
import { MemberForm, type MemberFormValues } from "@/components/member-form";
import { BackLink, Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Edit member" };

export default async function EditMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const memberId = Number(id);
  const { club } = await getContext();
  const member = Number.isInteger(memberId)
    ? await q1<MemberFormValues>(
        `SELECT id, name, phone, whatsapp, email, gender, address, notes, photo_v
         FROM members WHERE id = ? AND club_id = ?`,
        [memberId, club.id],
      )
    : undefined;
  if (!member) notFound();

  return (
    <>
      <BackLink href={`/staff/members/${member.id}`} label={member.name} />
      <PageHeader title="Edit member" />
      <Card className="max-w-2xl p-4 sm:p-6">
        <MemberForm
          action={updateMember.bind(null, member.id)}
          member={member}
          currency={club.currency}
          today={todayStr(club.timezone)}
          cancelHref={`/staff/members/${member.id}`}
          submitLabel="Save changes"
        />
      </Card>
    </>
  );
}
