"use client";
import { Button } from "@/components/ui/button";

export default function Error({ reset }: { reset: () => void }) {
  return <section className="rounded-2xl border bg-card p-8 text-card-foreground"><h1 className="text-2xl font-semibold">Your upgrade studio could not load</h1><p className="my-4 text-muted-foreground">Please retry. Any draft saved on this device is still available.</p><Button onClick={reset}>Try again</Button></section>;
}
