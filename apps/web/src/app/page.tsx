import Link from "next/link";
import { ArrowRight, BatteryCharging, ChartNoAxesCombined, Check, Gauge, Layers3, MoveUpRight, SunMedium, Wrench, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";

const paths = [
  { icon: Zap, title: "Use more. Export less.", text: "Explore moving flexible demand into the hours your panels produce.", number: "01" },
  { icon: BatteryCharging, title: "Take your solar into the evening.", text: "Model battery storage against your surplus, demand, and tariff.", number: "02" },
  { icon: Layers3, title: "Make room for more generation.", text: "Compare panel expansion before committing to new hardware.", number: "03" },
];

export default function Home() {
  return <div className="space-y-8 pb-12 text-foreground">
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs"><span className="flex items-center gap-2 font-medium text-muted-foreground"><SunMedium className="size-4 text-primary" /> Solar Intelligence <span className="mx-1 text-border">/</span> For solar owners</span><Link href="/auth" className="flex items-center gap-2 rounded-lg px-3 py-2 hover:bg-muted">Sign in <ArrowRight className="size-3.5" /></Link></div>
    <section className="relative overflow-hidden rounded-3xl border bg-card p-6 sm:p-10 xl:p-12">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-primary/5" aria-hidden />
      <div className="relative grid items-center gap-12 xl:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-primary"><SunMedium className="size-3.5" /> You already generate energy. Make more of it.</p>
          <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl 2xl:text-6xl">The next chapter<br />for your <span className="text-primary">solar.</span></h1>
          <p className="mt-6 max-w-lg text-sm leading-7 text-muted-foreground sm:text-base">Understand the system on your roof. Find what could work harder. Build a clear upgrade plan around your energy, your home, and your priorities.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Button asChild size="lg"><Link href="/upgrades">Explore my upgrade options <ArrowRight className="size-4" /></Link></Button><Button asChild size="lg" variant="outline"><Link href="/dashboard">View my system</Link></Button></div>
          <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><Check className="size-3.5 text-primary" /> Start with your existing panels</span><span className="flex items-center gap-1.5"><Check className="size-3.5 text-primary" /> Explore before you buy</span></div>
        </div>
        <div className="rounded-2xl border bg-background/80 p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between border-b pb-4"><span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Your upgrade roadmap</span><span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-medium text-primary">Built around you</span></div>
          <div className="mt-5 flex items-center gap-3"><div className="flex size-11 items-center justify-center rounded-xl border bg-card"><SunMedium className="size-6 text-primary" /></div><div><p className="text-sm font-semibold">Your existing solar system</p><p className="mt-1 text-xs text-muted-foreground">The starting point for every decision</p></div></div>
          <div className="my-4 ml-5 h-5 border-l border-dashed border-primary/40" aria-hidden />
          <div className="space-y-2">{paths.map(({ icon: Icon, title, number }) => <Link href="/upgrades" key={number} className="group flex items-center gap-3 rounded-xl border bg-card px-4 py-4 transition-colors hover:border-primary/50"><Icon className="size-4 shrink-0 text-primary" /><span className="flex-1 text-xs font-medium">{title}</span><MoveUpRight className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></Link>)}</div>
          <p className="mt-5 text-[11px] leading-5 text-muted-foreground">Compare every option with keeping your system as it is. See the assumptions behind every estimate.</p>
        </div>
      </div>
    </section>
    <section className="py-4"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">One roof. More possibilities.</p><h2 className="mt-3 text-2xl font-semibold tracking-tight">Find the improvement that fits.</h2></div><Link href="/upgrades" className="flex items-center gap-2 text-xs font-medium text-primary">Open Upgrade Studio <ArrowRight className="size-3.5" /></Link></div>
      <div className="mt-6 grid gap-4 md:grid-cols-3">{paths.map(({ icon: Icon, title, text, number }) => <article key={number} className="rounded-2xl border bg-card p-6"><div className="flex justify-between"><Icon className="size-6 text-primary" /><span className="font-mono text-[11px] text-muted-foreground">/{number}</span></div><h3 className="mt-6 text-base font-semibold">{title}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{text}</p></article>)}</div>
    </section>
    <section className="grid gap-6 rounded-3xl border bg-card p-6 sm:p-8 lg:grid-cols-[0.85fr_1.15fr]"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Know what you have</p><h2 className="mt-3 text-2xl font-semibold tracking-tight">A better upgrade starts<br />with a healthier system.</h2><p className="mt-4 max-w-md text-sm leading-7 text-muted-foreground">Use your performance, maintenance, and savings views to understand the baseline before deciding what comes next.</p></div><div className="grid gap-3">{[{ href: "/dashboard", icon: Gauge, title: "Understand performance", text: "Production, losses, and the signals that need attention." }, { href: "/maintenance", icon: Wrench, title: "Protect your investment", text: "Review maintenance concerns before adding more hardware." }, { href: "/savings", icon: ChartNoAxesCombined, title: "See the value of your energy", text: "Follow the financial picture behind your solar system." }].map(({ href, icon: Icon, title, text }) => <Link key={href} href={href} className="flex items-start gap-4 rounded-xl border bg-background/60 p-4 transition-colors hover:bg-muted"><Icon className="mt-0.5 size-5 shrink-0 text-primary" /><div className="flex-1"><h3 className="text-sm font-medium">{title}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">{text}</p></div><ArrowRight className="mt-1 size-4 text-muted-foreground" /></Link>)}</div></section>
    <footer className="flex flex-wrap justify-between gap-3 border-t pt-5 text-[11px] text-muted-foreground"><span>Solar Intelligence / More from the energy you own.</span><Link href="/onboarding" className="hover:text-primary">Add your existing system →</Link></footer>
  </div>;
}
