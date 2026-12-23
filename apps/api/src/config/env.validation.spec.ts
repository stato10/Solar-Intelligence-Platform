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

describe("validateEnv CAMS irradiance (ADR-0013)", () => {
  const dev = { NODE_ENV: "development", JWT_SECRET: "j".repeat(40) };

  it("checks the budget and the source", () => {
    expect(() => validateEnv({ ...dev, CAMS_DAILY_REQUEST_BUDGET: "600" })).toThrow("CAMS_DAILY_REQUEST_BUDGET");
    expect(() => validateEnv({ ...dev, CAMS_DAILY_REQUEST_BUDGET: "400" })).not.toThrow();
    expect(() => validateEnv({ ...dev, PERIOD_IRRADIANCE_SOURCE: "nasa" })).toThrow("PERIOD_IRRADIANCE_SOURCE");
  });

  it("cams as the source needs a key", () => {
    expect(() => validateEnv({ ...dev, PERIOD_IRRADIANCE_SOURCE: "cams" })).toThrow("CAMS_ADS_API_KEY");
    expect(() => validateEnv({ ...dev, PERIOD_IRRADIANCE_SOURCE: "cams", CAMS_ADS_API_KEY: "token" })).not.toThrow();
  });

  it("the ADS URL receives the token, so it must be https in production", () => {
    expect(() => validateEnv({ ...production, CAMS_ADS_BASE_URL: "http://ads.example" })).toThrow("CAMS_ADS_BASE_URL");
  });
});

describe("validateEnv email alerts (ADR-0015)", () => {
  const dev = { NODE_ENV: "development", JWT_SECRET: "j".repeat(40) };
  const smtp = { ...dev, SMTP_HOST: "smtp.example.com", SMTP_USER: "me@example.com", SMTP_PASSWORD: "secret" };

  it("is optional, and accepts a full configuration", () => {
    expect(() => validateEnv({ ...dev, SMTP_HOST: "", SMTP_PORT: "587" })).not.toThrow();
    expect(() => validateEnv({ ...smtp, WEB_APP_URL: "https://app.example.com/" })).not.toThrow();
  });

  it("rejects half a configuration", () => {
    expect(() => validateEnv({ ...smtp, SMTP_PASSWORD: "" })).toThrow("set together");
    expect(() => validateEnv({ ...smtp, SMTP_HOST: "" })).toThrow("SMTP_HOST");
    expect(() => validateEnv({ ...smtp, SMTP_USER: "apikey" })).toThrow("EMAIL_FROM");
    expect(() => validateEnv({ ...smtp, SMTP_PORT: "70000" })).toThrow("SMTP_PORT");
    expect(() => validateEnv({ ...dev, WEB_APP_URL: "https://app.example.com/path" })).toThrow("WEB_APP_URL");
  });
});
