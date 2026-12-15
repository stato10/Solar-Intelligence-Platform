"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteBattery } from "../actions";

/** Two-step delete in place (no browser confirm dialog). */
export function DeleteBatteryButton({ id, name }: { id: string; name: string }) {
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!armed) {
    return <Button variant="ghost" className="h-10 rounded-xl text-muted-foreground" onClick={() => setArmed(true)}>Delete</Button>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Delete ${name}`}>
      <Button
        className="h-10 rounded-xl bg-destructive text-white hover:bg-destructive/90"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await deleteBattery(id);
            if (result.error !== undefined) setError(result.error);
          })
        }
      >
        {pending ? "Deleting…" : "Yes, delete"}
      </Button>
      <Button variant="outline" className="h-10 rounded-xl" disabled={pending} onClick={() => { setArmed(false); setError(null); }}>
        Keep it
      </Button>
      {error ? <p role="alert" className="w-full text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
