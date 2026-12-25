-- Expected production that survives a PVGIS outage (ADR-0020).
-- CreateTable
CREATE TABLE "SiteExpectedProduction" (
    "siteId" TEXT NOT NULL,
    "inputsKey" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "expectedDailyKwh" DOUBLE PRECISION NOT NULL,
    "expectedMonthlyKwh" DOUBLE PRECISION NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteExpectedProduction_pkey" PRIMARY KEY ("siteId")
);

-- CreateTable
CREATE TABLE "SolarClimate" (
    "cell" TEXT NOT NULL,
    "firstYear" INTEGER NOT NULL,
    "lastYear" INTEGER NOT NULL,
    "slots" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolarClimate_pkey" PRIMARY KEY ("cell")
);

-- AddForeignKey
ALTER TABLE "SiteExpectedProduction" ADD CONSTRAINT "SiteExpectedProduction_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

