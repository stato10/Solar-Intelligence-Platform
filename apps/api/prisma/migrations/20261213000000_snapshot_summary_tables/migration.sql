-- SiteCurrentSnapshot, SiteDailySummary and SiteMonthlySummary were defined in
-- schema.prisma but never had a migration (they were created with `db push`
-- in existing environments). This migration is idempotent so it applies
-- cleanly both to fresh databases and to databases that already have them.

-- CreateTable
CREATE TABLE IF NOT EXISTS "SiteCurrentSnapshot" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "weatherJson" JSONB,
    "solarJson" JSONB,
    "aggregateJson" JSONB,
    "aiContextJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteCurrentSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SiteDailySummary" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "expectedKwh" DOUBLE PRECISION NOT NULL,
    "actualKwh" DOUBLE PRECISION NOT NULL,
    "deviationPercent" DOUBLE PRECISION NOT NULL,
    "soilingScore" DOUBLE PRECISION,
    "heatScore" DOUBLE PRECISION,
    "dailySavings" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteDailySummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SiteMonthlySummary" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "totalExpected" DOUBLE PRECISION NOT NULL,
    "totalActual" DOUBLE PRECISION NOT NULL,
    "totalSavings" DOUBLE PRECISION,
    "avgDeviation" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteMonthlySummary_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SiteCurrentSnapshot_siteId_key" ON "SiteCurrentSnapshot"("siteId");
CREATE INDEX IF NOT EXISTS "SiteCurrentSnapshot_siteId_idx" ON "SiteCurrentSnapshot"("siteId");
CREATE INDEX IF NOT EXISTS "SiteDailySummary_siteId_idx" ON "SiteDailySummary"("siteId");
CREATE UNIQUE INDEX IF NOT EXISTS "SiteDailySummary_siteId_date_key" ON "SiteDailySummary"("siteId", "date");
CREATE INDEX IF NOT EXISTS "SiteMonthlySummary_siteId_idx" ON "SiteMonthlySummary"("siteId");
CREATE UNIQUE INDEX IF NOT EXISTS "SiteMonthlySummary_siteId_month_key" ON "SiteMonthlySummary"("siteId", "month");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteCurrentSnapshot_siteId_fkey') THEN
        ALTER TABLE "SiteCurrentSnapshot" ADD CONSTRAINT "SiteCurrentSnapshot_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteDailySummary_siteId_fkey') THEN
        ALTER TABLE "SiteDailySummary" ADD CONSTRAINT "SiteDailySummary_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteMonthlySummary_siteId_fkey') THEN
        ALTER TABLE "SiteMonthlySummary" ADD CONSTRAINT "SiteMonthlySummary_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
