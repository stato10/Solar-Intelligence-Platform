import { FlaskConical } from "lucide-react";

const WORKS = [
  "Every page, with one sample site",
  "The what-if simulator",
  "Upgrade Studio and the battery earnings calculator, which run the real calculation engine on your numbers",
];
const LIMITS = [
  "AI: the explanations are rule-based text, not written by AI",
  "Weather, sun and inverter readings are test data",
  "Nothing is saved or sent, and there is no sign-up",
];
const CONNECTIONS = [
  "OpenAI, for the AI explanations",
  "PVGIS and Open-Meteo, for sun and weather (OpenWeather is the backup)",
  "OpenCage, to find an address",
  "SolarEdge or PVOutput, for inverter readings",
  "A PostgreSQL database, for accounts and saved sites",
];

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

/** Shown on top of every page of the public demo. */
export function DemoNotice() {
  return (
    <aside aria-label="About this demo" className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <p className="flex items-start gap-2.5 text-sm leading-6 text-foreground">
        <FlaskConical className="mt-1 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <strong className="font-semibold">Partial demo with test data.</strong> The full version needs
          connections to AI, weather and inverter services, which are off here.
        </span>
      </p>
      <details className="mt-1 pl-6.5">
        <summary className="cursor-pointer text-sm font-medium text-primary">What works and what doesn&apos;t</summary>
        <div className="mt-3 grid gap-5 md:grid-cols-3">
          <List title="Works here" items={WORKS} />
          <List title="Limited here" items={LIMITS} />
          <List title="The full version connects to" items={CONNECTIONS} />
        </div>
      </details>
    </aside>
  );
}
