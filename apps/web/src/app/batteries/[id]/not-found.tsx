import Link from "next/link";

export default function NotFound() {
  return (
    <section className="glass-card rounded-2xl p-8 text-card-foreground">
      <h1 className="text-2xl font-semibold">Battery not found</h1>
      <p className="my-4 text-muted-foreground">It may have been deleted, or it belongs to another site.</p>
      <Link href="/batteries" className="text-sm font-medium text-primary underline-offset-4 hover:underline">Back to batteries</Link>
    </section>
  );
}
