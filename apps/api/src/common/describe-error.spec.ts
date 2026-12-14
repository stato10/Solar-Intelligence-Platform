import { describeError } from "./describe-error";

describe("describeError", () => {
  it("reads Errors and provider adapter payloads", () => {
    expect(describeError(new Error("boom"))).toBe("boom");
    expect(describeError({ provider: "OPEN_METEO", statusCode: 400, message: "Provider OPEN_METEO request failed" })).toBe(
      "HTTP 400 Provider OPEN_METEO request failed"
    );
    expect(describeError("x")).toBe("unknown error");
  });
});
