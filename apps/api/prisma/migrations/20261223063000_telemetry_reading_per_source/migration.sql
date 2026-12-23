-- Readings of an earlier or simulated inverter must not block the current
-- one's rows for the same moment (TECH_DEBT X45). The new key is wider than
-- the old one, so existing rows always satisfy it.
CREATE UNIQUE INDEX "TelemetryReading_siteId_source_timestamp_key" ON "TelemetryReading"("siteId", "source", "timestamp");

DROP INDEX "TelemetryReading_siteId_timestamp_key";
