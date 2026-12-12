import { MembersView, type MembersSearchParams } from "@/components/members-view";

export const metadata = { title: "Active members" };

export default async function ActivePage({ searchParams }: { searchParams: Promise<MembersSearchParams> }) {
  return <MembersView filter="active" searchParams={await searchParams} />;
}
