import * as React from "react";
import { Dots, Line, Solid, Wire } from "@/components/iso/react/draw";
import { ARCH } from "./arch";
import { BENCH, CABLES, DUST, INVERTER_ART, METER, MOUNT, PANEL, THERMO } from "./geometry";
import { columnTo } from "./frame";
import { dustCount, heatColumn, type SolarAnatomyInput } from "./model";
import { POST_BACK_Y } from "./view";

/**
 * Static parts as server-built JSX, in painter's order. Every element prop
 * root has a stable key (see the anatomy skill's react.md: large-page trap).
 * Hover targets are plain <g data-part>, handled by delegation in live.tsx.
 */

const BENCH_ART = (
  <g key="bench">
    <path className="iso-halo" d={BENCH.halo} />
    {BENCH.feet.map((parts, index) => (
      <g key={index}>
        {parts.map((paths, part) => (
          <Solid key={part} paths={paths} tone={part ? "mid" : "lo"} crease="faint" />
        ))}
      </g>
    ))}
    <Solid paths={BENCH.slab} tone="mid" crease="faint" />
    <Line d={BENCH.groove} tone="lo" />
    <Line d={BENCH.screwRings} tone="lo" />
    <Dots points={BENCH.screws} size={0.5} tone="mid" />
    <Solid paths={BENCH.label} tone="lo" crease="none" />
    <Line d={BENCH.labelLine} tone="faint" />
    <Line d={BENCH.labelRule} tone="lo" free />
    <Dots points={BENCH.labelScrews} size={0.45} tone="mid" />
  </g>
);

const backPosts = MOUNT.posts.filter((post) => post.y === POST_BACK_Y);
const frontPosts = MOUNT.posts.filter((post) => post.y !== POST_BACK_Y);

const MOUNT_ART = (
  <g key="mount">
    {MOUNT.pads.map((paths, index) => (
      <Solid key={index} paths={paths} tone="lo" crease="faint" />
    ))}
    <Dots points={MOUNT.padScrews} size={0.45} tone="mid" />
    {backPosts.map((post, index) => (
      <Solid key={`b${index}`} paths={post.paths} tone="mid" crease="faint" />
    ))}
    <Solid paths={MOUNT.backRail} tone="mid" crease="faint" />
    <Dots points={MOUNT.backRailScrews} size={0.45} tone="mid" />
    {MOUNT.sideRails.map((paths, index) => (
      <Solid key={`s${index}`} paths={paths} tone="mid" crease="faint" />
    ))}
    {frontPosts.map((post, index) => (
      <Solid key={`f${index}`} paths={post.paths} tone="mid" crease="faint" />
    ))}
  </g>
);

function panelArt(dust: number) {
  return (
    <g key="panel">
      <Solid paths={PANEL.body} tone="hi" crease="faint" />
      <Line d={PANEL.frameInner} tone="mid" />
      <Line d={PANEL.gaps} tone="lo" />
      <Line d={PANEL.bars} tone="faint" />
      <Dots points={PANEL.frameScrews} size={0.4} tone="mid" />
      <g data-part="dust">
        <Dots points={DUST.slice(0, dust)} size={0.38} tone="mid" />
      </g>
      <Solid paths={PANEL.box} tone="mid" crease="faint" />
      <Line d={PANEL.boxLine} tone="faint" />
      <Solid paths={PANEL.gland} tone="mid" crease="none" />
    </g>
  );
}

const INVERTER_PART = (
  <g key="inverter">
    <path className="iso-halo" d={INVERTER_ART.halo} />
    <Solid paths={INVERTER_ART.feet} tone="lo" crease="faint" />
    <Solid paths={INVERTER_ART.body} tone="mid" crease="faint" />
    <Line d={INVERTER_ART.plateLine} tone="faint" />
    <Line d={INVERTER_ART.fins} tone="lo" />
    <Dots points={INVERTER_ART.screws} size={0.45} tone="mid" />
    <Line d={INVERTER_ART.window} tone="lo" />
    <Line d={INVERTER_ART.vents} tone="lo" />
    <Dots points={[INVERTER_ART.led]} size={0.7} tone="hi" />
  </g>
);

const CABLE_IN = (
  <g key="cable-in">
    <Wire from={CABLES.panelToInverter.from} to={CABLES.panelToInverter.to} via={CABLES.panelToInverter.via} tone="mid" />
  </g>
);

function thermoArt(heatShare: number) {
  return (
    <g key="thermo" data-part="heat">
      <path className="iso-halo" d={THERMO.halo} />
      <Solid paths={THERMO.foot} tone="lo" crease="faint" />
      <Line d={THERMO.footRing} tone="faint" />
      <Solid paths={THERMO.bulb} tone="mid" crease="none" />
      <Solid paths={THERMO.tube} tone="mid" crease="none" />
      <Solid paths={THERMO.scale} tone="mid" crease="faint" />
      <Line d={THERMO.minor} tone="lo" />
      <Line d={THERMO.major} tone="mid" />
      <Solid paths={THERMO.cap} tone="mid" crease="none" />
      <path className="iso-line sa-column" data-tone="hi" d={columnTo(heatShare)} />
    </g>
  );
}

const METER_BODY = (
  <g key="meter">
    <path className="iso-halo" d={METER.halo} />
    <Solid paths={METER.foot} tone="lo" crease="faint" />
    <Solid paths={METER.body} tone="mid" crease="none" />
    <Line d={METER.knurl} tone="lo" />
    <Solid paths={METER.bezel} tone="mid" crease="none" />
    <Line d={METER.minor} tone="lo" />
    <Line d={METER.major} tone="mid" />
  </g>
);

const METER_HUB = (
  <g key="meter-hub">
    <Solid paths={METER.hub} tone="hi" crease="none" />
  </g>
);

const CABLE_OUT = (
  <g key="cable-out">
    <Wire from={CABLES.inverterToMeter.from} to={CABLES.inverterToMeter.to} via={CABLES.inverterToMeter.via} tone="mid" />
  </g>
);

const ARCH_ART = (
  <g key="arch">
    {ARCH.pedestals.map((paths, index) => (
      <Solid key={index} paths={paths} tone="mid" crease="faint" />
    ))}
    <Line d={ARCH.pedestalGrooves} tone="faint" />
    <Dots points={ARCH.pedestalScrews} size={0.45} tone="mid" />
    <g className="iso-solid">
      {ARCH.quads.map((quad, index) =>
        quad.top ? (
          <path key={index} className="iso-top" d={quad.d} />
        ) : (
          <path key={index} className="iso-shade" data-shade={quad.shade} d={quad.d} />
        ),
      )}
      <path className="iso-shade" data-shade={3} d={ARCH.front} />
      <path className="iso-line" data-tone="faint" d={ARCH.outerBack} />
      <path className="iso-line" data-tone="faint" d={ARCH.innerBack} />
      <path className="iso-line iso-edge" data-tone="mid" d={ARCH.outerFront} />
      <path className="iso-line iso-edge" data-tone="mid" d={ARCH.innerFront} />
      <path className="iso-line iso-edge" data-tone="mid" d={ARCH.ends} />
    </g>
    <Line d={ARCH.minor} tone="lo" />
    <Line d={ARCH.major} tone="mid" />
  </g>
);

/** Everything below the moving needle, then everything between needle and lamp. */
export function sceneOf(input: SolarAnatomyInput) {
  const below = (
    <g key="below">
      {BENCH_ART}
      {MOUNT_ART}
      {panelArt(dustCount(input.soilingLossPercent))}
      {INVERTER_PART}
      {CABLE_IN}
      {thermoArt(heatColumn(input.heatLossPercent))}
      {CABLE_OUT}
      <g key="meter-part" data-part="meter">
        {METER_BODY}
      </g>
    </g>
  );
  const above = (
    <g key="above">
      {METER_HUB}
      {ARCH_ART}
    </g>
  );
  return { below, above };
}
