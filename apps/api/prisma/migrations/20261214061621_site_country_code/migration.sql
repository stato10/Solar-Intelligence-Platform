-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "countryCode" TEXT;

ALTER TABLE "Site" ADD CONSTRAINT "Site_countryCode_check" CHECK ("countryCode" IS NULL OR "countryCode" ~ '^[A-Z]{2}$');
