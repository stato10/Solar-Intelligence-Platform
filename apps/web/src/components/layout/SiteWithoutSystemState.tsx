import Link from "next/link";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteWithoutSystemError } from "@/lib/api/dashboard";

/** Empty state for an owner's site that has no solar system yet (TECH_DEBT X20). */
export function SiteWithoutSystemState() {
  return (
    <section className="space-y-6">
      <article className="glass-card rounded-2xl p-8 text-center">
        <Inbox className="mx-auto h-8 w-8 text-muted-foreground/50" aria-hidden />
        <p className="mt-3 text-sm text-muted-foreground">{new SiteWithoutSystemError().message}</p>
        <Button asChild className="mt-4">
          <Link href="/settings">Add your system</Link>
        </Button>
      </article>
    </section>
  );
}
