// Regression check for migration 20261213000300_solaredge_readings_to_utc.
//
// Creates a throwaway database next to DATABASE_URL, applies every migration,
// seeds SolarEdge rows stored the old way (local wall-clock labelled UTC),
// re-runs the conversion SQL and asserts the result, then drops the database.
// Needs a reachable Postgres and a role allowed to CREATE DATABASE.
//
//   node apps/api/tests/run_solaredge_utc_migration_smoke.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { config as loadDotEnv } from "dotenv";
import pg from "pg";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const API_DIR = resolve(THIS_DIR, "..");
loadDotEnv({ path: resolve(API_DIR, ".env") });
loadDotEnv({ path: resolve(API_DIR, "../../.env") });
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL must be set.");

const MIGRATION_SQL = readFileSync(
  resolve(API_DIR, "prisma/migrations/20261213000300_solaredge_readings_to_utc/migration.sql"),
  "utf8"
);

const dbName = `sip_utc_migration_smoke_${Date.now()}`;
const baseUrl = new URL(process.env.DATABASE_URL);
const schema = baseUrl.searchParams.get("schema");
if (schema && schema !== "public") {
  throw new Error(`This smoke test expects the public schema, got "${schema}".`);
}
// Keep connection options such as sslmode; drop only Prisma's schema param,
// which the pg client does not understand.
baseUrl.searchParams.delete("schema");
const adminUrl = new URL(baseUrl);
adminUrl.pathname = "/postgres";
const testUrl = new URL(baseUrl);
testUrl.pathname = `/${dbName}`;

const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
await admin.query(`CREATE DATABASE "${dbName}"`);
try {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: API_DIR, stdio: "ignore", shell: process.platform === "win32",
    env: { ...process.env, DATABASE_URL: `${testUrl.toString()}${testUrl.search ? "&" : "?"}schema=public` }
  });

  const db = new pg.Client({ connectionString: testUrl.toString() });
  await db.connect();
  try {
    // The migration ran while readings were unique per moment, before the key included the source.
    await db.query(`DROP INDEX "TelemetryReading_siteId_source_timestamp_key"`);
    await db.query(`CREATE UNIQUE INDEX "TelemetryReading_siteId_timestamp_key" ON "TelemetryReading"("siteId", "timestamp")`);
    await db.query(`INSERT INTO "User" ("id","email","fullName","updatedAt") VALUES ('u1','m@example.test','m',now())`);
    await db.query(`INSERT INTO "Site" ("id","userId","siteName","address","latitude","longitude","timezone","updatedAt") VALUES
      ('ny','u1','ny','a',0,0,'America/New_York',now()),
      ('tlv','u1','tlv','a',0,0,'Asia/Jerusalem',now()),
      ('bad','u1','bad','a',0,0,'Not/AZone',now()),
      ('lc','u1','lc','a',0,0,'asia/jerusalem',now())`);
    await db.query(`INSERT INTO "TelemetryReading" ("id","siteId","timestamp","productionWh","intervalMinutes","source") VALUES
      ('n1','ny','2026-03-08 01:45:00',1,15,'solaredge'),
      ('n2','ny','2026-03-08 02:30:00',2,15,'solaredge'),
      ('n3','ny','2026-03-08 03:30:00',3,15,'solaredge'),
      ('n4','ny','2026-11-01 01:30:00',4,15,'solaredge'),
      ('t1','tlv','2026-07-15 12:00:00',5,15,'solaredge'),
      ('t2','tlv','2026-07-15 09:00:00',6,15,'solaredge'),
      ('m1','tlv','2026-07-15 12:15:00',7,15,'mock'),
      ('b1','bad','2026-07-15 12:00:00',8,15,'solaredge'),
      ('l1','lc','2026-01-15 12:00:00',9,15,'solaredge')`);
    // Seeded after the migration already ran, so apply the conversion once more.
    await db.query(MIGRATION_SQL);
    const { rows } = await db.query(
      `SELECT "id", to_char("timestamp", 'YYYY-MM-DD HH24:MI') AS ts FROM "TelemetryReading" ORDER BY "id"`
    );
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, r.ts])), {
      b1: "2026-07-15 12:00", // unknown timezone: left untouched
      m1: "2026-07-15 12:15", // not SolarEdge: left untouched
      n1: "2026-03-08 06:45", // EST
      // n2 named the skipped spring hour and is removed
      n3: "2026-03-08 07:30", // EDT
      l1: "2026-01-15 10:00", // timezone matched case-insensitively
      n4: "2026-11-01 05:30", // repeated autumn hour: the stored first (EDT) occurrence
      t1: "2026-07-15 09:00", // lands where t2 used to be without a unique clash
      t2: "2026-07-15 06:00"
    });
  } finally {
    await db.end();
  }
  console.log("SolarEdge UTC migration smoke passed.");
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.end();
}
