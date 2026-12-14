"use client";

import * as React from "react";
import { dotsSvg, solidSvg } from "@/components/iso/iso-kit";
import { follow, useInView, useLoop, useReadout, useStillness } from "@/components/iso/react/live";
import { lampAt, needleAt } from "./frame";
import {
  SUNRISE,
  SUNSET,
  dayFraction,
  energyShareBy,
  hourReadout,
  partReadout,
  restingReadout,
  type AnatomyPart,
  type SolarAnatomyInput,
} from "./model";
import { HEIGHT, WIDTH } from "./view";

/** Hours of the tour per second of real time: one day in about ten seconds. */
const TOUR_RATE = 1.2;
const DUSK_HOLD = 1.6;
export const REST_HOUR = 12;

function lampMarkup(hour: number) {
  const lamp = lampAt(dayFraction(hour));
  return [
    solidSvg(lamp.carriage, { tone: "mid", crease: "faint" }),
    solidSvg(lamp.head, { tone: "mid", crease: "faint" }),
    solidSvg(lamp.lens, { tone: "hi", crease: "none", lit: true }),
    dotsSvg([lamp.knob], { size: 0.6, tone: "mid" }),
  ].join("");
}

const PARTS = new Set<AnatomyPart>(["sun", "dust", "heat", "meter"]);

interface SolarAnatomyLiveProps {
  input: SolarAnatomyInput;
  label: string;
  below: React.ReactNode;
  above: React.ReactNode;
}

export function SolarAnatomyLive({ input, label, below, above }: SolarAnatomyLiveProps) {
  const lamp = React.useRef<SVGGElement>(null);
  const needle = React.useRef<SVGPathElement>(null);
  const { anchor, say } = useReadout<HTMLDivElement>();
  const inView = useInView(anchor);
  const still = useStillness();

  const state = React.useRef({ hour: REST_HOUR, target: REST_HOUR, shown: REST_HOUR, touring: true, hold: 0, part: null as AnatomyPart | null, rewinding: false });
  const restingLamp = React.useMemo(() => lampMarkup(REST_HOUR), []);

  const paint = React.useCallback(
    (hour: number) => {
      if (lamp.current) lamp.current.innerHTML = lampMarkup(hour);
      needle.current?.setAttribute("d", needleAt(energyShareBy(hour)));
      const s = state.current;
      say(s.part ? partReadout(input, s.part, hour) : hourReadout(input, hour));
    },
    [input, say],
  );

  const kick = useLoop((dt, calm) => {
    const s = state.current;
    if (s.touring && !calm) {
      if (s.rewinding) {
        s.target = SUNRISE;
        if (Math.abs(s.shown - SUNRISE) < 0.02) s.rewinding = false;
      } else if (s.target >= SUNSET) {
        s.hold += dt;
        if (s.hold > DUSK_HOLD) {
          s.hold = 0;
          s.rewinding = true;
        }
      } else {
        s.target = Math.min(SUNSET, s.target + TOUR_RATE * dt);
      }
    }
    s.shown = follow(s.shown, s.target, dt, s.rewinding ? 0.35 : 0.12, calm);
    paint(s.shown);
    return s.touring ? !calm : s.shown !== s.target;
  }, inView && !still);

  React.useEffect(() => {
    if (still) {
      const s = state.current;
      s.touring = false;
      s.target = s.shown = REST_HOUR;
      paint(REST_HOUR);
      say(restingReadout(input));
    }
  }, [still, paint, say, input]);

  const scrubTo = (hour: number) => {
    const s = state.current;
    s.touring = false;
    s.rewinding = false;
    s.target = Math.min(SUNSET, Math.max(SUNRISE, hour));
    kick();
  };

  const resume = () => {
    const s = state.current;
    s.part = null;
    if (still) {
      say(restingReadout(input));
      return;
    }
    s.touring = true;
    s.hold = 0;
    kick();
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / Math.max(1, box.width);
    const s = state.current;
    const part = (event.target as Element).closest?.("[data-part]")?.getAttribute("data-part") as AnatomyPart | null;
    s.part = part && PARTS.has(part) ? part : null;
    scrubTo(SUNRISE + share * (SUNSET - SUNRISE));
    if (still) paint(s.target);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const s = state.current;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      s.part = null;
      scrubTo(s.target + (event.key === "ArrowRight" ? 0.5 : -0.5));
      if (still) paint(s.target);
    } else if (event.key === "Escape") {
      resume();
    }
  };

  return (
    <div
      ref={anchor}
      className="iso-stage sa-stage"
      tabIndex={0}
      aria-label={`${label} Use the left and right arrow keys to move the sun through the day.`}
      onPointerMove={onPointerMove}
      onPointerLeave={resume}
      onBlur={resume}
      onKeyDown={onKeyDown}
    >
      <svg className="iso-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label} focusable="false">
        {below}
        <path ref={needle} className="iso-line sa-needle" data-tone="hi" d={needleAt(energyShareBy(REST_HOUR))} />
        {above}
        <g ref={lamp} data-part="sun" dangerouslySetInnerHTML={{ __html: restingLamp }} />
      </svg>
    </div>
  );
}

