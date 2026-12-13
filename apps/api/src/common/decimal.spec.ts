import { decimalToNumber, decimalToNumberOrNull } from "./decimal";

const decimal = (value: number) => ({ toNumber: () => value });

describe("decimal conversion", () => {
  it("converts Decimal-like values and passes numbers through", () => {
    expect(decimalToNumber(decimal(0.6123))).toBe(0.6123);
    expect(decimalToNumber(12.5)).toBe(12.5);
  });

  it("keeps null and undefined as null", () => {
    expect(decimalToNumberOrNull(null)).toBeNull();
    expect(decimalToNumberOrNull(undefined)).toBeNull();
    expect(decimalToNumberOrNull(decimal(19.59))).toBe(19.59);
  });
});
