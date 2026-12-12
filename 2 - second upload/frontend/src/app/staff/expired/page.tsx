import { MembersView, type MembersSearchParams } from "@/components/members-view";

export const metadata = { title: "Expired members" };

export default async function ExpiredPage({ searchParams }: { searchParams: Promise<MembersSearchParams> }) {
  return <MembersView filter="expired" searchParams={await searchParams} />;
}
