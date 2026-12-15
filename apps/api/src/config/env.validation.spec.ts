import { validateEnv } from "./env.validation";

const production = {
  NODE_ENV: "production",
  JWT_SECRET: "j".repeat(40),
  TELEMETRY_ENCRYPTION_KEY: "t".repeat(40),
  CORS_ORIGINS: "https://app.example.com"
};

describe("validateEnv vendor base URLs", () => {
  it("rejects a plain-http vendor URL in production (the local simulator's)", () => {
    expect(() => validateEnv({ ...production, PVOUTPUT_API_BASE_URL: "http://127.0.0.1:8095" })).toThrow(
      "PVOUTPUT_API_BASE_URL must be an https URL in production"
    );
    expect(() => validateEnv({ ...production, SOLAREDGE_API_BASE_URL: "not a url" })).toThrow(
      "SOLAREDGE_API_BASE_URL"
    );
  });

  it("accepts https or the default in production, and http outside production", () => {
    expect(() => validateEnv({ ...production, PVOUTPUT_API_BASE_URL: "https://pvoutput.org" })).not.toThrow();
    expect(() => validateEnv(production)).not.toThrow();
    expect(() =>
      validateEnv({ NODE_ENV: "development", JWT_SECRET: "j".repeat(40), PVOUTPUT_API_BASE_URL: "http://127.0.0.1:8095" })
    ).not.toThrow();
  });
});
