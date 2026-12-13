import { registerDecorator, type ValidationOptions } from "class-validator";

/** Allows for clients a timezone ahead of the server ("today" there). */
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

export function isNotFutureDate(value: unknown, now: number = Date.now()): boolean {
  if (typeof value !== "string") return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= now + CLOCK_SKEW_MS;
}

/** The ISO date string must not be in the future (a day of slack for time zones). */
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
