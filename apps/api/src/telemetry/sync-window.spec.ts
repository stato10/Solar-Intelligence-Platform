import { syncWindow } from "./telemetry.service";

describe("syncWindow", () => {
  const until = new Date("2026-12-14T08:00:00Z"); // 10:00 in Israel
  const lastSyncAt = new Date("2026-12-14T07:45:00Z");

  it("is incremental with a one-hour overlap for incremental vendors", () => {
    expect(syncWindow({ lastSyncAt, until, replacesWholeDays: false, timeZone: "Asia/Jerusalem" })).toEqual({
      since: new Date("2026-12-14T06:45:00Z"),
      replaceUntil: null
    });
  });

  it("re-imports yesterday and today as whole local days for whole-day vendors", () => {
    expect(syncWindow({ lastSyncAt, until, replacesWholeDays: true, timeZone: "Asia/Jerusalem" })).toEqual({
      since: new Date("2026-12-12T22:00:00Z"),
      replaceUntil: new Date("2026-12-14T22:00:00Z")
    });
  });

  it("covers the whole backfill on the first sync", () => {
    expect(syncWindow({ lastSyncAt: null, until, replacesWholeDays: true, timeZone: "Asia/Jerusalem" }).since).toEqual(
      new Date("2026-12-06T22:00:00Z")
    );
  });
});
