-- Money columns move from DOUBLE PRECISION to NUMERIC. Existing values are
-- rounded to the new scale (cents for amounts, 4 places for per-kWh rates).
--
-- LeadIntent gets real foreign keys. Rows that point at a site that does not
-- exist (e.g. the shared demo site id) keep the lead with a null site; rows
-- whose user no longer exists are removed, matching ON DELETE CASCADE.
-- AlterTable
ALTER TABLE "LeadIntent" ALTER COLUMN "siteId" DROP NOT NULL,
ALTER COLUMN "estimatedValue" SET DATA TYPE DECIMAL(12,2);

-- AlterTable
ALTER TABLE "Product" ALTER COLUMN "estimatedPriceMin" SET DATA TYPE DECIMAL(12,2),
ALTER COLUMN "estimatedPriceMax" SET DATA TYPE DECIMAL(12,2);

-- AlterTable
ALTER TABLE "SiteDailySummary" ALTER COLUMN "dailySavings" SET DATA TYPE DECIMAL(12,2);

-- AlterTable
ALTER TABLE "SiteMonthlySummary" ALTER COLUMN "totalSavings" SET DATA TYPE DECIMAL(12,2);

-- AlterTable
ALTER TABLE "Tariff" ALTER COLUMN "selfConsumptionRate" SET DATA TYPE DECIMAL(12,4),
ALTER COLUMN "exportRate" SET DATA TYPE DECIMAL(12,4);

-- Clean up orphans so the constraints can be created.
UPDATE "LeadIntent" SET "siteId" = NULL
WHERE "siteId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Site" s WHERE s."id" = "LeadIntent"."siteId");
DELETE FROM "LeadIntent"
WHERE NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = "LeadIntent"."userId");

-- AddForeignKey
ALTER TABLE "LeadIntent" ADD CONSTRAINT "LeadIntent_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadIntent" ADD CONSTRAINT "LeadIntent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
