-- The last cleaning date is optional in onboarding (many owners don't know it).
-- Existing rows keep their dates; nothing is backfilled.
-- AlterTable
ALTER TABLE "SolarSystem" ALTER COLUMN "lastCleaningDate" DROP NOT NULL;
