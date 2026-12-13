-- SolarEdge readings used to be stored as the vendor's local wall-clock time
-- labelled as UTC. The connector now converts to true UTC, so convert the
-- rows that already exist. Without this, new readings that land on a slot an
-- old row still holds are silently dropped by createMany(skipDuplicates).
--
-- Conversion uses each site's IANA timezone (Site.timezone). Sites whose
-- timezone PostgreSQL does not recognise are left untouched. Wall-clock
-- labels that do not exist in the zone (the skipped hour when clocks go
-- forward) cannot be mapped to an instant and are removed; the next sync
-- re-fetches anything still inside its window.

CREATE TEMP TABLE "_solaredge_utc" AS
SELECT
  r."id",
  r."siteId",
  (r."timestamp" AT TIME ZONE s."timezone") AT TIME ZONE 'UTC' AS "utcTimestamp",
  ((((r."timestamp" AT TIME ZONE s."timezone") AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AT TIME ZONE s."timezone") = r."timestamp" AS "roundTrips",
  r."productionWh",
  r."intervalMinutes",
  r."source",
  r."createdAt"
FROM "TelemetryReading" r
JOIN "Site" s ON s."id" = r."siteId"
WHERE r."source" = 'solaredge'
  AND s."timezone" IN (SELECT "name" FROM pg_timezone_names);

-- Remove the old rows first so re-inserting never trips the
-- (siteId, timestamp) unique index on a not-yet-converted neighbour.
DELETE FROM "TelemetryReading" r
USING "_solaredge_utc" c
WHERE r."id" = c."id";

INSERT INTO "TelemetryReading" ("id", "siteId", "timestamp", "productionWh", "intervalMinutes", "source", "createdAt")
SELECT "id", "siteId", "utcTimestamp", "productionWh", "intervalMinutes", "source", "createdAt"
FROM "_solaredge_utc"
WHERE "roundTrips"
ON CONFLICT ("siteId", "timestamp") DO NOTHING;

DROP TABLE "_solaredge_utc";
