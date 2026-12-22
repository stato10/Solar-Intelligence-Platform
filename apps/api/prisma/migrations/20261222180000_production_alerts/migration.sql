-- CreateEnum
CREATE TYPE "ProductionAlertKind" AS ENUM ('single_day_drop', 'persistent_underperformance', 'gradual_decline', 'repeated_outages');

-- CreateTable
CREATE TABLE "SiteDayPerformance" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "actualKwh" DOUBLE PRECISION NOT NULL,
    "weatherAdjustedKwh" DOUBLE PRECISION NOT NULL,
    "cloudCoverPercent" DOUBLE PRECISION NOT NULL,
    "irradianceSource" TEXT NOT NULL,
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "modelKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteDayPerformance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductionAlert" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "openKey" TEXT,
    "kind" "ProductionAlertKind" NOT NULL,
    "since" DATE NOT NULL,
    "lastDate" DATE NOT NULL,
    "expectedKwh" DOUBLE PRECISION NOT NULL,
    "actualKwh" DOUBLE PRECISION NOT NULL,
    "evidenceDays" INTEGER NOT NULL,
    "affectedDaysPerMonth" INTEGER NOT NULL,
    "referenceLevel" DOUBLE PRECISION NOT NULL,
    "modelKey" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductionAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SiteDayPerformance_siteId_date_key" ON "SiteDayPerformance"("siteId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ProductionAlert_openKey_key" ON "ProductionAlert"("openKey");

-- CreateIndex
CREATE INDEX "ProductionAlert_siteId_createdAt_idx" ON "ProductionAlert"("siteId", "createdAt");

-- AddForeignKey
ALTER TABLE "SiteDayPerformance" ADD CONSTRAINT "SiteDayPerformance_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductionAlert" ADD CONSTRAINT "ProductionAlert_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

