import { isQuietTime } from "./quiet-hours";

const TZ = "Asia/Jerusalem"; // UTC+2 in December
const at = (utc: string) => new Date(`2026-12-22T${utc}:00Z`);
const night = { quietHoursEnabled: true, quietStart: "21:00", quietEnd: "07:00" };

describe("isQuietTime", () => {
  it.each([
    ["18:59", false], // 20:59 local
    ["19:00", true],
    ["22:30", true], // after midnight
    ["04:59", true],
    ["05:00", false]
  ])("overnight hours in the site's time zone: %s UTC → %s", (utc, quiet) => {
    expect(isQuietTime(at(utc), TZ, night)).toBe(quiet);
  });

  it("handles hours within one day, equal times and off", () => {
    const noon = { quietHoursEnabled: true, quietStart: "12:00", quietEnd: "14:00" };
    expect(isQuietTime(at("10:30"), TZ, noon)).toBe(true);
    expect(isQuietTime(at("12:00"), TZ, noon)).toBe(false);
    expect(isQuietTime(at("10:00"), TZ, { ...noon, quietEnd: "12:00" })).toBe(false);
    expect(isQuietTime(at("22:30"), TZ, { ...night, quietHoursEnabled: false })).toBe(false);
  });
});
