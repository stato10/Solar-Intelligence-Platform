import type { ConfigService } from "@nestjs/config";
import { localDays, parseDailyOutputs, parseStatusHistory, PvOutputConnector, statusToReadings } from "./pvoutput.connector";

// getstatus.jsp?h=1 history format: date,time,energy(Wh, cumulative today),efficiency,
// instantaneous power,average power,normalised output,consumption,power used,temperature,voltage
const DAY = [
  "20261210,06:30,0,0.000,0,0,0.000,NaN,NaN,NaN,NaN",
  "20261210,06:35,12,0.002,150,144,0.030,NaN,NaN,NaN,NaN",
  "20261210,06:40,40,0.008,330,336,0.067,NaN,NaN,NaN,NaN",
  "20261210,06:45,NaN,NaN,NaN,NaN,NaN,NaN,NaN,NaN,NaN",
  "20261210,06:50,95,0.019,700,660,0.130,NaN,NaN,NaN,NaN"
].join(";");

describe("parseStatusHistory", () => {
  it("reads date, time and cumulative energy and skips records without energy", () => {
    expect(parseStatusHistory(DAY)).toEqual([
      { label: "2026-12-10 06:30:00", cumulativeWh: 0 },
      { label: "2026-12-10 06:35:00", cumulativeWh: 12 },
      { label: "2026-12-10 06:40:00", cumulativeWh: 40 },
      { label: "2026-12-10 06:50:00", cumulativeWh: 95 }
    ]);
  });

  it("ignores malformed records", () => {
    expect(parseStatusHistory("garbage;20261210,6:30,5;2026-12-10,06:30,5;20261210,06:30,-3")).toEqual([]);
  });
});

describe("statusToReadings", () => {
  it("turns cumulative energy into intervals in UTC that add up to the day total", () => {
    const readings = statusToReadings(parseStatusHistory(DAY), "Asia/Jerusalem");
    // Israel is UTC+2 in December.
    expect(readings[1]).toEqual({ timestamp: new Date("2026-12-10T04:30:00Z"), productionWh: 12, intervalMinutes: 5 });
    expect(readings[3]).toEqual({ timestamp: new Date("2026-12-10T04:40:00Z"), productionWh: 55, intervalMinutes: 10 });
    expect(readings.reduce((sum, r) => sum + r.productionWh, 0)).toBe(95);
  });

  it("starts the first record at local midnight, since it holds everything made so far", () => {
    const late = statusToReadings([
      { label: "2026-12-10 09:00:00", cumulativeWh: 2500 },
      { label: "2026-12-10 09:05:00", cumulativeWh: 2600 }
    ], "Asia/Jerusalem");
    expect(late[0]).toEqual({ timestamp: new Date("2026-12-09T22:00:00Z"), productionWh: 2500, intervalMinutes: 540 });
    expect(late[1]).toEqual({ timestamp: new Date("2026-12-10T07:00:00Z"), productionWh: 100, intervalMinutes: 5 });
  });

  it("uses a 00:00 record as the starting point, never as a reading of the day before", () => {
    const readings = statusToReadings([
      { label: "2026-12-10 00:00:00", cumulativeWh: 0 },
      { label: "2026-12-10 09:00:00", cumulativeWh: 700 }
    ], "Asia/Jerusalem");
    expect(readings).toEqual([{ timestamp: new Date("2026-12-09T22:00:00Z"), productionWh: 700, intervalMinutes: 540 }]);
  });

  it("skips a drop in the cumulative counter instead of producing negative energy", () => {
    const records = [
      { label: "2026-12-10 10:00:00", cumulativeWh: 1000 },
      { label: "2026-12-10 10:05:00", cumulativeWh: 400 },
      { label: "2026-12-10 10:10:00", cumulativeWh: 500 }
    ];
    const readings = statusToReadings(records, "UTC");
    expect(readings.every((r) => r.productionWh >= 0)).toBe(true);
    expect(readings.map((r) => r.productionWh)).toEqual([1000, 100]);
  });
});

describe("localDays", () => {
  it("lists every local day in the range, in the site's zone", () => {
    expect(localDays(new Date("2026-12-09T21:30:00Z"), new Date("2026-12-11T23:00:00Z"), "Asia/Jerusalem")).toEqual([
      "20261209",
      "20261210",
      "20261211",
      "20261212"
    ]);
  });
});

const connector = () => new PvOutputConnector({ get: () => undefined } as unknown as ConfigService);

describe("PvOutputConnector", () => {
  const credentials = { apiKey: "test-key", externalSystemId: "12345" };
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("sends the key and system id as headers, one request per local day, and treats 'no status' as empty", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("Bad request 400: No status found", { status: 400 }))
      .mockResolvedValueOnce(new Response(DAY, { status: 200 }));
    const readings = await connector().fetchReadings(
      credentials,
      new Date("2026-12-09T12:00:00Z"),
      new Date("2026-12-10T12:00:00Z"),
      { siteTimeZone: "Asia/Jerusalem" }
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain("/service/r2/getstatus.jsp?d=20261210&h=1&asc=1&limit=288");
    expect(url).not.toContain("test-key");
    expect(init.headers).toEqual({ "X-Pvoutput-Apikey": "test-key", "X-Pvoutput-SystemId": "12345" });
    expect(readings.reduce((sum, r) => sum + r.productionWh, 0)).toBe(95);
  });

  it("fails the sync on other HTTP errors", async () => {
    fetchMock.mockResolvedValue(new Response("Forbidden 403: Exceeded 60 requests per hour", { status: 403 }));
    await expect(
      connector().fetchReadings(credentials, new Date("2026-12-10T08:00:00Z"), new Date("2026-12-10T09:00:00Z"), {
        siteTimeZone: "UTC"
      })
    ).rejects.toThrow("HTTP 403");
  });

  it("refuses to import without the site time zone", async () => {
    await expect(
      connector().fetchReadings(credentials, new Date("2026-12-10T08:00:00Z"), new Date("2026-12-10T09:00:00Z"))
    ).rejects.toThrow("time zone");
  });

  it("verify needs a numeric system id and maps 401 to a key error", async () => {
    expect(await connector().verify({ apiKey: "k", externalSystemId: "abc" })).toMatchObject({ ok: false });
    fetchMock.mockResolvedValue(new Response("Unauthorized 401: Invalid API Key", { status: 401 }));
    expect(await connector().verify(credentials)).toEqual({ ok: false, error: "PVOutput rejected the API key or system id." });
    fetchMock.mockResolvedValue(new Response("My Roof,5000,4000,20,250,LG,1,5000,Fronius", { status: 200 }));
    expect(await connector().verify(credentials)).toEqual({ ok: true, systemName: "My Roof" });
  });
});

describe("parseDailyOutputs (X50)", () => {
  const day = (generated: string, exported: string, used: string) => `20261220,${generated},0.5,${exported},${used},2070,11:00,Showers,-3,6,1,2,3,4`;

  it("reads what was made and sold", () => {
    expect(parseDailyOutputs(`${day("30000", "21000", "18000")};${day("1000", "0", "15000")}`)).toEqual([
      { date: "2026-12-20", producedWh: 30000, exportedWh: 21000 },
      { date: "2026-12-20", producedWh: 1000, exportedWh: 0 }
    ]);
  });

  it("skips days whose export is not known", () => {
    // No consumption uploaded; no figure; more made than used, yet nothing sold.
    for (const unknown of [day("30000", "0", "0"), day("30000", "NaN", "NaN"), day("30000", "", ""), day("30000", "0", "18000"), "", "x"]) {
      expect(parseDailyOutputs(unknown)).toEqual([]);
    }
  });
});
