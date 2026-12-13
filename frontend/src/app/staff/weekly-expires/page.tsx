import { MembersView, type MembersSearchParams } from "@/components/members-view";

export const metadata = { title: "Weekly expires" };

export default async function WeeklyExpiresPage({ searchParams }: { searchParams: Promise<MembersSearchParams> }) {
  return <MembersView filter="expiring" searchParams={await searchParams} />;
}
