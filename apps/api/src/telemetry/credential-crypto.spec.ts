import { decryptCredential, encryptCredential } from "./credential-crypto";

describe("credential encryption", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("round-trips with a fresh IV each time", () => {
    process.env.TELEMETRY_ENCRYPTION_KEY = "k".repeat(40);
    const a = encryptCredential("vendor-api-key");
    const b = encryptCredential("vendor-api-key");
    expect(a).not.toEqual(b);
    expect(decryptCredential(a)).toBe("vendor-api-key");
  });

  it("decrypts with the previous key after rotation", () => {
    process.env.TELEMETRY_ENCRYPTION_KEY = "old-key-".repeat(5);
    const ciphertext = encryptCredential("secret");
    process.env.TELEMETRY_ENCRYPTION_KEY = "new-key-".repeat(5);
    process.env.TELEMETRY_ENCRYPTION_KEY_PREVIOUS = "old-key-".repeat(5);
    expect(decryptCredential(ciphertext)).toBe("secret");
  });

  it("fails on tampered ciphertext", () => {
    process.env.TELEMETRY_ENCRYPTION_KEY = "k".repeat(40);
    const [iv, tag, payload] = encryptCredential("secret").split(":");
    const tampered = Buffer.from(payload, "base64");
    tampered[0] ^= 0xff;
    expect(() => decryptCredential(`${iv}:${tag}:${tampered.toString("base64")}`)).toThrow();
  });

  it("has no key fallback in production", () => {
    delete process.env.TELEMETRY_ENCRYPTION_KEY;
    process.env.NODE_ENV = "production";
    process.env.JWT_SECRET = "j".repeat(40);
    expect(() => encryptCredential("secret")).toThrow("TELEMETRY_ENCRYPTION_KEY is not configured");
  });
});
