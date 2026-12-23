import { syncSince } from "./telemetry.service";

describe("syncSince", () => {
  const until = new Date("2026-12-14T08:00:00Z"); // 10:00 in Israel
  const since = (lastSyncAt: string | null) =>
    syncSince({ lastSyncAt: lastSyncAt ? new Date(lastSyncAt) : null, until, timeZone: "Asia/Jerusalem" }).toISOString();

  it("reads yesterday again on every sync, for corrections and late uploads", () => {
    expect(since("2026-12-14T07:45:00Z")).toBe("2026-12-12T22:00:00.000Z");
  });

  it("goes back to the day of the last sync after a longer break", () => {
    expect(since("2026-12-10T12:00:00Z")).toBe("2026-12-09T22:00:00.000Z");
  });

  it("covers the whole backfill on the first sync", () => {
    expect(since(null)).toBe("2026-12-06T22:00:00.000Z");
  });
});
