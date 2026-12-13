import { Transform } from "class-transformer";

/** Trims and lower-cases an email so lookups and uniqueness are case-insensitive. */
export function NormalizeEmail(): PropertyDecorator {
  return Transform(({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value));
}
