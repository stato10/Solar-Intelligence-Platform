import { sign } from "jsonwebtoken";
import { extractBearerToken, signAccessToken, verifyAccessToken } from "./jwt-token";

const SECRET = "test-secret-that-is-long-enough-for-hs256-0123456789";
const claims = { sub: "user-1", email: "a@example.com", role: "owner" as const, ver: 3 };

describe("access tokens", () => {
  it("round-trips the claims", () => {
    const token = signAccessToken(claims, SECRET);
    expect(verifyAccessToken(token, SECRET)).toEqual(claims);
  });

  it("rejects a token signed with another secret", () => {
    const token = signAccessToken(claims, "another-secret-another-secret-another");
    expect(verifyAccessToken(token, SECRET)).toBeNull();
  });

  it("rejects algorithms other than HS256", () => {
    const token = sign(claims, SECRET, { algorithm: "HS512" });
    expect(verifyAccessToken(token, SECRET)).toBeNull();
  });

  it("rejects tokens with an unknown role", () => {
    const token = sign({ ...claims, role: "superuser" }, SECRET, { algorithm: "HS256" });
    expect(verifyAccessToken(token, SECRET)).toBeNull();
  });

  it("treats tokens without a version as version 0", () => {
    const token = sign({ sub: "u", email: "e@x.com", role: "admin" }, SECRET, { algorithm: "HS256" });
    expect(verifyAccessToken(token, SECRET)?.ver).toBe(0);
  });
});

describe("extractBearerToken", () => {
  it.each([
    [undefined, null],
    ["Basic abc", null],
    ["Bearer ", null],
    [["Bearer a", "Bearer b"], null],
    ["Bearer abc.def", "abc.def"]
  ])("%p -> %p", (header, expected) => {
    expect(extractBearerToken(header as string | string[] | undefined)).toBe(expected);
  });
});
