import { PageSkeleton } from "@/components/skeleton";

/** What every staff page shows while it is being fetched (the menu and the top bar stay where they are). */
export default function Loading() {
  return <PageSkeleton />;
}
