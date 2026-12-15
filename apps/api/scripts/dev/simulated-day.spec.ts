import { summarizeDaylightWeather, weatherAdjustedDayKwh } from "../../src/data-ingestion/period-weather";
import { parseStatusHistory, statusToReadings } from "../../src/telemetry/connectors/pvoutput.connector";
import { SimScenario, SimWeatherHour, simulateDay, slotNoise, toStatusBody } from "./simulated-day";

const DATE = "2026-12-14";
const SYSTEM = { systemSizeKw: 10, lossPercent: 14 };

/** A clear winter day: plane irradiance 07:00-16:00, peak at noon. */
function clearDay(): SimWeatherHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const gti = h >= 8 && h <= 16 ? Math.round(750 * Math.sin(((h - 7) / 10) * Math.PI)) : 0;
    return { time: `${DATE}T${String(h).padStart(2, "0")}:00`, gti, temperatureC: 18 };
  });
}

function dayKwh(scenario: SimScenario, untilMinute?: number): number {
  const records = simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario, untilMinute });
  return (records.at(-1)?.cumulativeWh ?? 0) / 1000;
}

function baselineKwh(): number {
  const hours = clearDay().map((h) => ({ ...h, ghi: h.gti, cloudCoverPercent: 0 }));
  const weather = summarizeDaylightWeather(hours);
  return weatherAdjustedDayKwh({ ...SYSTEM, effectiveIrradiationKwhM2: weather?.effectiveIrradiationKwhM2 ?? null }) as number;
}

describe("simulateDay", () => {
  it("produces the API's weather-adjusted baseline on a healthy day", () => {
    const baseline = baselineKwh();
    expect(baseline).toBeGreaterThan(20);
    expect(Math.abs(dayKwh("healthy") / baseline - 1)).toBeLessThan(0.01);
  });

  it("takes the scenario's share away", () => {
    const healthy = dayKwh("healthy");
    expect(dayKwh("soiling") / healthy).toBeCloseTo(0.85, 2);
    expect(dayKwh("string-fault") / healthy).toBeCloseTo(2 / 3, 2);
    expect(dayKwh("outage") / healthy).toBeLessThan(0.7);
  });

  it("keeps the counter flat during an outage and stops uploads in a gap", () => {
    const outage = simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "outage" });
    const noon = outage.filter((r) => r.minute > 11 * 60 && r.minute <= 14 * 60);
    expect(noon.length).toBe(36);
    expect(new Set(noon.map((r) => r.cumulativeWh)).size).toBe(1);

    const gap = simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "gap" });
    expect(gap.at(-1)?.minute).toBe(12 * 60);
    expect(simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "no-data" })).toEqual([]);
  });

  it("starts at the first producing slot, stops at untilMinute and is repeatable", () => {
    const records = simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "healthy" });
    expect(records[0].minute).toBe(7 * 60 + 5);
    expect(records.at(-1)?.minute).toBe(16 * 60);
    expect(dayKwh("healthy", 12 * 60)).toBeLessThan(dayKwh("healthy"));
    expect(simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "healthy" })).toEqual(records);
  });

  it("produces nothing for hours without weather", () => {
    const hours = clearDay().map((h) => ({ ...h, gti: null }));
    expect(simulateDay({ date: DATE, hours, system: SYSTEM, scenario: "healthy" })).toEqual([]);
  });

  it("keeps the noise within ±1.5 %", () => {
    for (let minute = 5; minute <= 1440; minute += 5) {
      expect(Math.abs(slotNoise(DATE, minute))).toBeLessThanOrEqual(0.015);
    }
  });
});

describe("toStatusBody", () => {
  it("round-trips through the real PVOutput connector parser", () => {
    const records = simulateDay({ date: DATE, hours: clearDay(), system: SYSTEM, scenario: "healthy" });
    const body = toStatusBody(DATE, records, SYSTEM.systemSizeKw);
    expect(body.split(";")[0]).toMatch(/^20261214,07:05,\d+,\d+\.\d{3},\d+$/);
    const readings = statusToReadings(parseStatusHistory(body), "Asia/Jerusalem");
    const totalWh = readings.reduce((sum, r) => sum + r.productionWh, 0);
    expect(totalWh).toBe(records.at(-1)?.cumulativeWh);
  });
});
