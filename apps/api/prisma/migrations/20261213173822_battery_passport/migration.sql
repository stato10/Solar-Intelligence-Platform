-- CreateEnum
CREATE TYPE "BatteryChemistry" AS ENUM ('lfp', 'nmc', 'nca', 'lto', 'lead_acid', 'sodium_ion', 'other');

-- CreateEnum
CREATE TYPE "DataAccessLevel" AS ENUM ('public', 'restricted', 'private');

-- CreateTable
CREATE TABLE "Battery" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "label" TEXT,
    "manufacturer" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "chemistry" "BatteryChemistry",
    "manufacturedAt" TIMESTAMP(3),
    "installedAt" TIMESTAMP(3),
    "nominalCapacityKwh" DOUBLE PRECISION NOT NULL,
    "usableCapacityKwh" DOUBLE PRECISION,
    "nominalVoltageV" DOUBLE PRECISION,
    "maxChargeKw" DOUBLE PRECISION,
    "maxDischargeKw" DOUBLE PRECISION,
    "roundTripEfficiencyPercent" DOUBLE PRECISION,
    "stateOfHealthPercent" DOUBLE PRECISION,
    "stateOfHealthMeasuredAt" TIMESTAMP(3),
    "cycleCount" INTEGER,
    "firmwareVersion" TEXT,
    "carbonFootprintKgCo2ePerKwh" DOUBLE PRECISION,
    "recycledContentPercent" DOUBLE PRECISION,
    "warrantyYears" INTEGER,
    "warrantyThroughputMwh" DOUBLE PRECISION,
    "passportUrl" TEXT,
    "dataAccessLevel" "DataAccessLevel" NOT NULL DEFAULT 'private',
    "provenance" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Battery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Battery_siteId_idx" ON "Battery"("siteId");

-- AddForeignKey
ALTER TABLE "Battery" ADD CONSTRAINT "Battery_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bounds the API also validates; the database keeps them true for any writer.
-- (Prisma does not model CHECK constraints, so `migrate diff` ignores them.)
ALTER TABLE "Battery"
  ADD CONSTRAINT "Battery_nominalCapacityKwh_check" CHECK ("nominalCapacityKwh" > 0),
  ADD CONSTRAINT "Battery_usableCapacityKwh_check" CHECK ("usableCapacityKwh" IS NULL OR ("usableCapacityKwh" > 0 AND "usableCapacityKwh" <= "nominalCapacityKwh")),
  ADD CONSTRAINT "Battery_roundTripEfficiencyPercent_check" CHECK ("roundTripEfficiencyPercent" IS NULL OR ("roundTripEfficiencyPercent" > 0 AND "roundTripEfficiencyPercent" <= 100)),
  ADD CONSTRAINT "Battery_stateOfHealthPercent_check" CHECK ("stateOfHealthPercent" IS NULL OR ("stateOfHealthPercent" >= 0 AND "stateOfHealthPercent" <= 100)),
  ADD CONSTRAINT "Battery_recycledContentPercent_check" CHECK ("recycledContentPercent" IS NULL OR ("recycledContentPercent" >= 0 AND "recycledContentPercent" <= 100)),
  ADD CONSTRAINT "Battery_cycleCount_check" CHECK ("cycleCount" IS NULL OR "cycleCount" >= 0),
  ADD CONSTRAINT "Battery_warrantyThroughputMwh_check" CHECK ("warrantyThroughputMwh" IS NULL OR "warrantyThroughputMwh" > 0),
  ADD CONSTRAINT "Battery_provenance_object_check" CHECK (jsonb_typeof("provenance") = 'object');
