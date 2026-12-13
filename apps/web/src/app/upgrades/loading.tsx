import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return <section aria-label="Loading upgrade studio" aria-busy="true" className="space-y-6"><Skeleton className="h-48 w-full rounded-3xl" /><Skeleton className="h-80 w-full rounded-3xl" /><span className="sr-only">Loading your system details…</span></section>;
}
