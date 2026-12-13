/**
 * Money columns are stored as Postgres NUMERIC (Prisma `Decimal`) so values
 * are exact in the database. The API contract and the engine work with
 * JSON numbers, so convert at the persistence boundary. Rates and amounts
 * here stay far below 2^53, so the conversion is exact to the column scale.
 */
interface DecimalLike {
  toNumber(): number;
}

export function decimalToNumber(value: DecimalLike | number): number {
  return typeof value === "number" ? value : value.toNumber();
}

export function decimalToNumberOrNull(
  value: DecimalLike | number | null | undefined
): number | null {
  return value === null || value === undefined ? null : decimalToNumber(value);
}
