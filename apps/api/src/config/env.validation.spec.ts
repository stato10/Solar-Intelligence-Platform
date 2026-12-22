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

describe("validateEnv email (ADR-0015)", () => {
  const smtp = { SMTP_HOST: "smtp.example.com", EMAIL_FROM: "Solar <alerts@example.com>", SMTP_USER: "u", SMTP_PASSWORD: "p" };
  const dev = { NODE_ENV: "development", JWT_SECRET: "j".repeat(40) };

  it("is optional, but not half configured", () => {
    expect(() => validateEnv(production)).not.toThrow();
    expect(() => validateEnv({ ...dev, ...smtp })).not.toThrow();
    expect(() => validateEnv({ ...dev, ...smtp, EMAIL_FROM: "" })).toThrow("EMAIL_FROM");
    expect(() => validateEnv({ ...dev, ...smtp, EMAIL_FROM: "a@b.com\r\nBcc: x@y.com" })).toThrow("EMAIL_FROM");
    expect(() => validateEnv({ ...dev, ...smtp, SMTP_PASSWORD: "" })).toThrow("SMTP_USER and SMTP_PASSWORD");
    expect(() => validateEnv({ ...dev, ...smtp, SMTP_PORT: "abc" })).toThrow("SMTP_PORT");
  });

  it("needs an https link target in production", () => {
    expect(() => validateEnv({ ...production, ...smtp })).toThrow("WEB_APP_URL");
    expect(() => validateEnv({ ...production, ...smtp, WEB_APP_URL: "https://app.example.com" })).not.toThrow();
  });
});
