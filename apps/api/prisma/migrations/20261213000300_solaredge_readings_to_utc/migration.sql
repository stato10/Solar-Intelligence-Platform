-- SolarEdge readings used to be stored as the vendor's local wall-clock time
-- labelled as UTC. The connector now converts to true UTC, so convert the
-- rows that already exist. Without this, new readings that land on a slot an
-- old row still holds are silently dropped by createMany(skipDuplicates).
--
-- DEPLOY ORDER: run this migration before the new API version syncs. Rows
-- the new connector has already written are true UTC and must not be shifted
-- a second time (`prisma migrate deploy` before starting the app does this).
--
-- Assumptions and edge cases:
-- * Each site's IANA timezone (Site.timezone, matched case-insensitively) is
--   taken as the SolarEdge account's zone. Sites whose timezone PostgreSQL
--   does not know are left untouched and reported with a NOTICE.
-- * The repeated autumn hour was stored once, from its first (earlier)
--   occurrence, so ambiguous labels resolve to the earlier instant. This
--   matches resolveSiteTimeSeries in the connector.
-- * Labels in the skipped spring hour name no instant and are removed.
-- * A converted reading whose UTC slot is already held by another row of the
--   same site is not inserted; the count is reported with a NOTICE.

CREATE TEMP TABLE "_solaredge_zone" AS
SELECT s."id" AS "siteId", z."name" AS "zone"
FROM "Site" s
JOIN LATERAL (
  SELECT "name" FROM pg_timezone_names
  WHERE lower("name") = lower(btrim(s."timezone"))
  ORDER BY ("name" = btrim(s."timezone")) DESC, "name"
  LIMIT 1
) z ON true;

CREATE TEMP TABLE "_solaredge_utc" AS
SELECT
  c."id", c."siteId", c."productionWh", c."intervalMinutes", c."source", c."createdAt",
  CASE
    WHEN c."earlier" IS NOT NULL
         AND ((c."earlier" AT TIME ZONE 'UTC') AT TIME ZONE c."zone") = c."wall"
         AND c."earlier" < c."standard"
      THEN c."earlier"
    ELSE c."standard"
  END AS "utcTimestamp",
  ((c."standard" AT TIME ZONE 'UTC') AT TIME ZONE c."zone") = c."wall" AS "exists"
FROM (
  SELECT
    r."id", r."siteId", r."productionWh", r."intervalMinutes", r."source", r."createdAt",
    r."timestamp" AS "wall",
    z."zone",
    -- PostgreSQL resolves an ambiguous wall time to the later instant.
    (r."timestamp" AT TIME ZONE z."zone") AT TIME ZONE 'UTC' AS "standard",
    -- Resolving one hour earlier and adding the hour back yields the earlier
    -- instant for the repeated hour; it is only used when it round-trips.
    ((r."timestamp" - interval '1 hour') AT TIME ZONE z."zone") AT TIME ZONE 'UTC' + interval '1 hour' AS "earlier"
  FROM "TelemetryReading" r
  JOIN "_solaredge_zone" z ON z."siteId" = r."siteId"
  WHERE r."source" = 'solaredge'
) c;

DO $$
DECLARE
  skipped_sites integer;
  nonexistent integer;
BEGIN
  SELECT count(DISTINCT r."siteId") INTO skipped_sites
  FROM "TelemetryReading" r
  WHERE r."source" = 'solaredge'
    AND NOT EXISTS (SELECT 1 FROM "_solaredge_zone" z WHERE z."siteId" = r."siteId");
  IF skipped_sites > 0 THEN
    RAISE NOTICE 'solaredge_readings_to_utc: % site(s) left unconverted because Site.timezone is not a known timezone', skipped_sites;
  END IF;
  SELECT count(*) INTO nonexistent FROM "_solaredge_utc" WHERE NOT "exists";
  IF nonexistent > 0 THEN
    RAISE NOTICE 'solaredge_readings_to_utc: removing % reading(s) labelled inside a skipped DST hour', nonexistent;
  END IF;
END $$;

-- Remove the old rows first so re-inserting never trips the
-- (siteId, timestamp) unique index on a not-yet-converted neighbour.
DELETE FROM "TelemetryReading" r
USING "_solaredge_utc" c
WHERE r."id" = c."id";

DO $$
DECLARE
  expected integer;
  inserted integer;
BEGIN
  SELECT count(*) INTO expected FROM "_solaredge_utc" WHERE "exists";
  INSERT INTO "TelemetryReading" ("id", "siteId", "timestamp", "productionWh", "intervalMinutes", "source", "createdAt")
  SELECT "id", "siteId", "utcTimestamp", "productionWh", "intervalMinutes", "source", "createdAt"
  FROM "_solaredge_utc"
  WHERE "exists"
  ON CONFLICT ("siteId", "timestamp") DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted < expected THEN
    RAISE NOTICE 'solaredge_readings_to_utc: % converted reading(s) not inserted because their UTC slot was already taken', expected - inserted;
  END IF;
END $$;

DROP TABLE "_solaredge_utc";
DROP TABLE "_solaredge_zone";
