import { daysSinceCleaning } from "./days-since-cleaning";

describe("daysSinceCleaning", () => {
  it("counts whole days to generatedAt", () => {
    expect(daysSinceCleaning("2026-08-17T00:00:00.000Z", "2026-12-15T10:00:00Z")).toBe(120);
    expect(daysSinceCleaning(new Date("2026-12-15T00:00:00Z"), "2026-12-15T23:00:00Z")).toBe(0);
  });

  it("is undefined when the date is unknown or unreadable, and never negative", () => {
    expect(daysSinceCleaning(null, "2026-12-15T10:00:00Z")).toBeUndefined();
    expect(daysSinceCleaning("not a date", "2026-12-15T10:00:00Z")).toBeUndefined();
    expect(daysSinceCleaning("2026-12-20", "2026-12-15T10:00:00Z")).toBe(0);
  });
});
