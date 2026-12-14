import { Plate } from "@/components/iso/react/draw";
import "@/components/iso/iso.css";
import "./solar-anatomy.css";
import { sceneOf } from "./art";
import { SolarAnatomyLive } from "./live";
import { normalise, restingReadout, type SolarAnatomyInput } from "./model";

interface SolarAnatomyFigureProps {
  input: SolarAnatomyInput;
}

const kwh = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));

/**
 * "How your system works": a solar test bench whose parts carry the site's own
 * numbers. Server component: geometry is built here and only the live part
 * (lamp, needle, readout) ships as client code.
 */
export function SolarAnatomyFigure({ input: raw }: SolarAnatomyFigureProps) {
  const input = normalise(raw);
  const { below, above } = sceneOf(input);
  const label = `A solar panel on a test bench. A sun lamp travels an arch from 06:00 to 18:00; a cable runs from the panel to an inverter and a kWh meter whose needle fills toward today's forecast of ${kwh(input.dailyKwh)} kWh.`;
  return (
    <section aria-label="How your system works" className="iso solar-anatomy">
      <Plate
        fig="Fig 1"
        title="How your system works"
        hint="Move across the figure ← →"
        readout={restingReadout(input)}
        keys={[
          { mark: "lit", label: "The sun, 06:00 → 18:00" },
          { mark: "raised", label: "Panel → inverter → meter" },
          { mark: "dotted", label: `Dust on the glass · −${input.soilingLossPercent.toFixed(1)}%` },
          { mark: "edge", label: `Heat gauge · −${input.heatLossPercent.toFixed(1)}%` },
        ]}
        caption={`Sunlight reaches the panel, the inverter turns its DC into AC, and the meter counts the kWh. The needle fills toward today's forecast of ${kwh(input.dailyKwh)} kWh, spread over an idealised clear-sky day. The dust and the heat gauge show your site's estimated losses.`}
      >
        <SolarAnatomyLive input={input} label={label} below={below} above={above} />
      </Plate>
    </section>
  );
}
