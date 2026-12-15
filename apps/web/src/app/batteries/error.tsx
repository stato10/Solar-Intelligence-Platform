"use client";
import { Button } from "@/components/ui/button";

export default function Error({ reset }: { reset: () => void }) {
  return (
    <section className="rounded-2xl border bg-card p-8 text-card-foreground">
      <h1 className="text-2xl font-semibold">Your batteries could not load</h1>
      <p className="my-4 text-muted-foreground">The service did not answer. Nothing was changed; please try again.</p>
      <Button onClick={reset}>Try again</Button>
    </section>
  );
}
