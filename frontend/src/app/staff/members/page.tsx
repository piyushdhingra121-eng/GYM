import { MembersView, type MembersSearchParams } from "@/components/members-view";

export const metadata = { title: "Members" };

export default async function MembersPage({ searchParams }: { searchParams: Promise<MembersSearchParams> }) {
  return <MembersView searchParams={await searchParams} />;
}
