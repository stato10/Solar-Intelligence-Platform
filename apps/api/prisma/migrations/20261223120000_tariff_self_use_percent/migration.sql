-- Percent of the production used on site, entered by the owner (ADR-0016).
-- Null keeps the default share.
ALTER TABLE "Tariff" ADD COLUMN "selfUsePercent" INTEGER;
ALTER TABLE "Tariff" ADD CONSTRAINT "Tariff_selfUsePercent_check" CHECK ("selfUsePercent" BETWEEN 0 AND 100);
