import { assertValidCorsOrigins, parseCorsOrigins } from "./cors";

describe("parseCorsOrigins", () => {
  it("splits, trims and drops trailing slashes", () => {
    expect(parseCorsOrigins(" https://a.example.com/ ,https://b.example.com", "production")).toEqual([
      "https://a.example.com",
      "https://b.example.com"
    ]);
  });

  it("falls back to the local web server outside production only", () => {
    expect(parseCorsOrigins(undefined, "development")).toContain("http://localhost:3001");
    expect(parseCorsOrigins("", "production")).toEqual([]);
  });
});

describe("assertValidCorsOrigins", () => {
  it("accepts bare origins", () => {
    expect(() => assertValidCorsOrigins(["https://app.example.com", "http://localhost:3001"])).not.toThrow();
  });

  it.each(["*", "https://app.example.com/path", "ftp://files.example.com", "not a url"])(
    "rejects %p",
    (origin) => {
      expect(() => assertValidCorsOrigins([origin])).toThrow();
    }
  );
});
