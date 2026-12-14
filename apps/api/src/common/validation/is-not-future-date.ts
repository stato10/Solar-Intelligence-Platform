import { registerDecorator, type ValidationOptions } from "class-validator";

/**
 * The furthest any time zone is ahead of UTC (UTC+14, Line Islands). A date is
 * "in the future" only once it is later than today everywhere on Earth.
 * Date-only values ("2026-12-14") parse as UTC midnight, so this accepts a
 * calendar day exactly when some zone has already reached it.
 */
const MAX_ZONE_LEAD_MS = 14 * 60 * 60 * 1000;

export function isNotFutureDate(value: unknown, now: number = Date.now()): boolean {
  if (typeof value !== "string") return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now + MAX_ZONE_LEAD_MS;
}

/** The ISO date string must not be in the future (not later than today in the furthest-ahead time zone). */
export function IsNotFutureDate(options?: ValidationOptions): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: "isNotFutureDate",
      target: target.constructor,
      propertyName: propertyName as string,
      options: { message: `${String(propertyName)} cannot be in the future`, ...options },
      validator: { validate: (value: unknown) => isNotFutureDate(value) }
    });
  };
}
