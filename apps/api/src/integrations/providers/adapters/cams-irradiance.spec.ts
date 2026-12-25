import type { ConfigService } from "@nestjs/config";
import {
  camsRequestInputs,
  hasDaylightGap,
  insideCamsCoverage,
  parseCamsCsv,
  toCamsLocalHours,
  utcDatesForLocalDay,
  wholeHourOffset
} from "./cams-irradiance";
import { CamsIrradianceService } from "./cams-irradiance.service";
import { planeOfArrayIrradiance, sunPosition } from "../common/solar-geometry";

// Petah Tikva
const SITE = { latitude: 32.0889, longitude: 34.8864, timezone: "Asia/Jerusalem" };

describe("sunPosition", () => {
  it("puts the winter-solstice noon sun at about 55.5° from the zenith, due south", () => {
    // Solar noon in Petah Tikva is about 09:42 UTC on 21 Dec.
    const sun = sunPosition(new Date("2026-12-21T09:42:00Z"), SITE.latitude, SITE.longitude);
    expect(sun.zenithDeg).toBeGreaterThan(54.8);
    expect(sun.zenithDeg).toBeLessThan(56.2);
    expect(sun.azimuthDeg).toBeGreaterThan(177);
    expect(sun.azimuthDeg).toBeLessThan(183);
  });

  it("is below the horizon at night and east in the morning", () => {
    expect(sunPosition(new Date("2026-12-21T22:00:00Z"), SITE.latitude, SITE.longitude).zenithDeg).toBeGreaterThan(90);
    const morning = sunPosition(new Date("2026-12-21T06:30:00Z"), SITE.latitude, SITE.longitude);
    expect(morning.zenithDeg).toBeLessThan(90);
    expect(morning.azimuthDeg).toBeGreaterThan(100);
    expect(morning.azimuthDeg).toBeLessThan(160);
  });
});

describe("planeOfArrayIrradiance", () => {
  const sun = { zenithDeg: 55, azimuthDeg: 180 };
  const cosZ = Math.cos((55 * Math.PI) / 180);

  it("equals GHI on a horizontal plane (beam on the horizontal + diffuse)", () => {
    const bni = 600;
    const dhi = 100;
    const ghi = bni * cosZ + dhi;
    expect(planeOfArrayIrradiance({ ghi, dhi, bni }, sun, { tilt: 0, azimuth: 180 })).toBeCloseTo(ghi, 9);
  });

  it("gains on a south tilt under a low winter sun and loses facing north", () => {
    const irr = { ghi: 600 * cosZ + 100, dhi: 100, bni: 600 };
    const south = planeOfArrayIrradiance(irr, sun, { tilt: 20, azimuth: 180 });
    const north = planeOfArrayIrradiance(irr, sun, { tilt: 20, azimuth: 0 });
    expect(south).toBeGreaterThan(irr.ghi);
    expect(north).toBeLessThan(irr.ghi);
  });

  it("gives no beam with the sun behind the horizon", () => {
    expect(planeOfArrayIrradiance({ ghi: 0, dhi: 0, bni: 500 }, { zenithDeg: 95, azimuthDeg: 250 }, { tilt: 20, azimuth: 180 })).toBe(0);
  });
});

// The documented CSV layout (ADS CAMS solar radiation time-series, v4.6).
const CSV = [
  "# Coding: utf-8",
  "# Title: CAMS Radiation Service v4.6 all-sky irradiation (derived from satellite data)",
  "# Time reference: Universal time (UT)",
  "# Summarization (integration) period: 0 year 0 month 0 day 1 h 0 min 0 s",
  "# noValue: nan",
  "# Observation period;TOA;Clear sky GHI;Clear sky BHI;Clear sky DHI;Clear sky BNI;GHI;BHI;DHI;BNI;Reliability",
  "2026-12-12T22:00:00.0/2026-12-12T23:00:00.0;0.0000;0.0000;0.0000;0.0000;0.0000;0.0000;0.0000;0.0000;0.0000;1.0000",
  "2026-12-13T09:00:00.0/2026-12-13T10:00:00.0;700.0;560.0;430.0;130.0;760.0;480.0;350.0;130.0;615.0;1.0000",
  "2026-12-13T10:00:00.0/2026-12-13T11:00:00.0;690.0;550.0;420.0;130.0;750.0;nan;nan;nan;nan;0.0000",
  ""
].join("\n");

const COMPLETE_CSV = CSV.split("\n").filter((line) => !line.includes("nan;")).join("\n");

describe("parseCamsCsv", () => {
  it("reads GHI, DHI and BNI by column name and keeps NaN as null", () => {
    const hours = parseCamsCsv(CSV);
    expect(hours).toHaveLength(3);
    expect(hours[1]).toEqual({
      start: new Date("2026-12-13T09:00:00Z"),
      end: new Date("2026-12-13T10:00:00Z"),
      toa: 700,
      ghi: 480,
      dhi: 130,
      bni: 615
    });
    expect(hours[2]).toMatchObject({ ghi: null, dhi: null, bni: null });
  });

  it("flags a sunlit hour without values as a gap (CAMS not processed yet)", () => {
    expect(hasDaylightGap(parseCamsCsv(CSV))).toBe(true);
    expect(hasDaylightGap(parseCamsCsv(COMPLETE_CSV))).toBe(false);
    expect(hasDaylightGap([])).toBe(true);
  });

  it("rejects an answer without the column header (an error page, not data)", () => {
    expect(() => parseCamsCsv("<html>error</html>")).toThrow(/column header/);
  });
});

describe("CAMS request and local hours", () => {
  it("covers a local Israeli day with two UTC dates", () => {
    expect(utcDatesForLocalDay("2026-12-13", SITE.timezone)).toEqual({ first: "2026-12-12", last: "2026-12-13" });
  });

  it("builds the all-sky hourly UTC CSV request with rounded coordinates", () => {
    expect(camsRequestInputs({ latitude: 32.088912, longitude: 34.886437, first: "2026-12-12", last: "2026-12-13" })).toEqual({
      sky_type: "observed_cloud",
      location: { latitude: 32.0889, longitude: 34.8864 },
      altitude: ["-999."],
      date: ["2026-12-12/2026-12-13"],
      time_step: "1hour",
      time_reference: "universal_time",
      format: "csv"
    });
    expect(() => camsRequestInputs({ latitude: 95, longitude: 0, first: "2026-12-12", last: "2026-12-13" })).toThrow();
  });

  it("knows where CAMS can answer: Meteosat coverage and whole-hour zones", () => {
    expect(insideCamsCoverage(SITE.latitude, SITE.longitude)).toBe(true);
    expect(insideCamsCoverage(40.7, -74)).toBe(false); // New York
    expect(wholeHourOffset("2026-12-13", SITE.timezone)).toBe(true);
    expect(wholeHourOffset("2026-12-13", "Asia/Kolkata")).toBe(false);
  });

  it("labels hours like Open-Meteo (local end of hour) and drops gaps", () => {
    const local = toCamsLocalHours(parseCamsCsv(CSV), { ...SITE, date: "2026-12-13" }, { tilt: 20, azimuth: 180 });
    // 22-23 UTC on 12 Dec ends at 01:00 local on 13 Dec; 09-10 UTC ends at 12:00 local.
    expect(local.map((h) => h.time)).toEqual(["2026-12-13T01:00", "2026-12-13T12:00"]);
    expect(local[0]).toEqual({ time: "2026-12-13T01:00", ghi: 0, gti: 0 });
    // South tilt in December: the plane gets more than the horizontal.
    expect(local[1].gti).toBeGreaterThan(480);
    expect(local[1].gti).toBeLessThan(700);
  });
});

/** A scripted ADS: submit -> one "running" poll -> successful -> results -> CSV. */
function fakeAds(options: { submitStatus?: number; resultHref?: string; csv?: string; contentLength?: number } = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let polls = 0;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchFn = (async (url: string | URL, init: RequestInit = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u.endsWith("/execution")) {
      return options.submitStatus ? json({ title: "invalid request" }, options.submitStatus) : json({ jobID: "job-1", status: "accepted" }, 201);
    }
    if (u.endsWith("/jobs/job-1")) return json({ status: polls++ === 0 ? "running" : "successful" });
    if (u.endsWith("/jobs/job-1/results")) {
      return json({ asset: { value: { href: options.resultHref ?? "https://object-store.os-api.cci2.ecmwf.int/cache/x.csv", type: "text/csv" } } });
    }
    if (u.endsWith("x.csv")) {
      const headers = options.contentLength ? { "Content-Length": String(options.contentLength) } : undefined;
      return new Response(options.csv ?? COMPLETE_CSV, { status: 200, headers });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { calls, fetchFn };
}

function service(config: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { "app.cams.apiKey": "test-token", ...config };
  const s = new CamsIrradianceService({ get: (key: string) => values[key] } as unknown as ConfigService);
  s.sleep = async () => undefined;
  return s;
}

const DAY = { ...SITE, date: "2026-12-13" };

describe("CamsIrradianceService", () => {
  it("is off without a key and never calls ADS", async () => {
    const s = service({ "app.cams.apiKey": "" });
    const ads = fakeAds();
    s.fetchFn = ads.fetchFn;
    s.request(DAY);
    await s.drain();
    expect(s.enabled).toBe(false);
    expect(ads.calls).toHaveLength(0);
  });

  it("submits, polls, downloads and caches the day; the token goes to ADS only", async () => {
    const s = service();
    const ads = fakeAds();
    s.fetchFn = ads.fetchFn;
    expect(s.cached(DAY)).toBeNull();
    s.request(DAY);
    await s.drain();
    expect(s.cached(DAY)).toHaveLength(2);

    const submit = ads.calls[0];
    expect(submit.url).toBe("https://ads.atmosphere.copernicus.eu/api/retrieve/v1/processes/cams-solar-radiation-timeseries/execution");
    expect(submit.init.method).toBe("POST");
    expect((submit.init.headers as Record<string, string>)["PRIVATE-TOKEN"]).toBe("test-token");
    expect(JSON.parse(String(submit.init.body)).inputs.date).toEqual(["2026-12-12/2026-12-13"]);

    const download = ads.calls.find((c) => c.url.endsWith("x.csv"))!;
    expect(download.init.headers).toEqual({});

    // A second request for the same day is served from the cache.
    s.request(DAY);
    await s.drain();
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(1);
  });

  it("does not cache a day CAMS has not finished; it asks again later", async () => {
    let now = Date.parse("2026-12-14T06:00:00Z");
    const s = service();
    s.now = () => now;
    const ads = fakeAds({ csv: CSV });
    s.fetchFn = ads.fetchFn;
    expect(s.request(DAY)).toBe(true);
    await s.drain();
    expect(s.cached(DAY)).toBeNull();
    expect(s.request(DAY)).toBe(false); // not again right away
    now += 3 * 60 * 60_000;
    expect(s.request(DAY)).toBe(true);
    await s.drain();
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(2);
  });

  it("never sends a request outside coverage or in a half-hour zone", async () => {
    const s = service();
    const ads = fakeAds();
    s.fetchFn = ads.fetchFn;
    expect(s.request({ ...DAY, latitude: 40.7, longitude: -74, timezone: "America/New_York" })).toBe(false);
    expect(s.request({ ...DAY, latitude: 22.5, longitude: 60, timezone: "Asia/Kolkata" })).toBe(false);
    await s.drain();
    expect(ads.calls).toHaveLength(0);
  });

  it("an invalid request fails that day only; three in a row stop the service", async () => {
    const s = service();
    const ads = fakeAds({ submitStatus: 400 });
    s.fetchFn = ads.fetchFn;
    s.request(DAY);
    await s.drain();
    expect(s.enabled).toBe(true);
    expect(s.request(DAY)).toBe(false); // that day is not resent
    s.request({ ...DAY, date: "2026-12-12" });
    s.request({ ...DAY, date: "2026-12-11" });
    await s.drain();
    expect(s.enabled).toBe(false);
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(3);
  });

  it("refuses an oversized result file", async () => {
    const s = service();
    s.fetchFn = fakeAds({ contentLength: 5_000_000 }).fetchFn;
    s.request(DAY);
    await s.drain();
    expect(s.cached(DAY)).toBeNull();
  });

  it("stops after the token is refused instead of repeating the request", async () => {
    const s = service();
    const ads = fakeAds({ submitStatus: 403 });
    s.fetchFn = ads.fetchFn;
    s.request(DAY);
    await s.drain();
    expect(s.enabled).toBe(false);
    s.request({ ...DAY, date: "2026-12-14" });
    await s.drain();
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(1);
  });

  it("refuses a result link to an unknown host and sends it nothing", async () => {
    const s = service();
    const ads = fakeAds({ resultHref: "https://attacker.example/x.csv" });
    s.fetchFn = ads.fetchFn;
    s.request(DAY);
    await s.drain();
    expect(s.cached(DAY)).toBeNull();
    expect(ads.calls.some((c) => c.url.includes("attacker.example"))).toBe(false);
  });

  it("does not ask again for a failed day within the hour", async () => {
    const s = service();
    const ads = fakeAds({ resultHref: "https://attacker.example/x.csv" });
    s.fetchFn = ads.fetchFn;
    s.request(DAY);
    await s.drain();
    s.request(DAY);
    await s.drain();
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(1);
  });

  it("fetches years once for several askers, hands the hours over and keeps none (ADR-0020)", async () => {
    const s = service();
    const ads = fakeAds({ contentLength: 3_200_000 });
    s.fetchFn = ads.fetchFn;
    const years = { latitude: 32.1, longitude: 34.9, first: "2023-01-01", last: "2025-12-31" };
    const use = jest.fn().mockResolvedValue(undefined);
    expect(s.requestRange(years, use)).toBe(true);
    expect(s.requestRange(years, use)).toBe(true);
    await s.drain();
    expect(use).toHaveBeenCalledTimes(1);
    expect(use.mock.calls[0][0]).toHaveLength(2);
    expect(JSON.parse(String(ads.calls[0].init.body)).inputs.date).toEqual(["2023-01-01/2025-12-31"]);
    expect(s.requestRange({ ...years, latitude: 40.7, longitude: -74 }, use)).toBe(false);
  });

  it("does not ask for the same years again within the hour when they could not be used", async () => {
    const s = service();
    const ads = fakeAds();
    s.fetchFn = ads.fetchFn;
    const years = { latitude: 32.1, longitude: 34.9, first: "2023-01-01", last: "2025-12-31" };
    s.requestRange(years, () => Promise.reject(new Error("no temperature")));
    await s.drain();
    expect(s.requestRange(years, async () => undefined)).toBe(false);
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(1);
  });

  it("keeps to the daily budget", async () => {
    const s = service({ "app.cams.dailyRequestBudget": 1 });
    const ads = fakeAds();
    s.fetchFn = ads.fetchFn;
    expect(s.request(DAY)).toBe(true);
    // Spent by the first day: the second is not queued, so nobody waits for it.
    expect(s.request({ ...DAY, date: "2026-12-14" })).toBe(false);
    await s.drain();
    expect(ads.calls.filter((c) => c.url.endsWith("/execution"))).toHaveLength(1);
  });
});
