// Runs before any module is imported: AppModule validates env at import time.
process.env.NODE_ENV ??= "test";
process.env.JWT_SECRET ??= "e2e-secret-e2e-secret-e2e-secret-e2e-secret";
if (!process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL to a migrated Postgres database to run the e2e tests.");
}
