-- Produced and sold energy per local day, from the site's meter (ADR-0016).
CREATE TABLE "SiteDayExport" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "source" "InverterVendor" NOT NULL,
    "date" DATE NOT NULL,
    "producedWh" DOUBLE PRECISION NOT NULL,
    "exportedWh" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteDayExport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SiteDayExport_siteId_source_date_key" ON "SiteDayExport"("siteId", "source", "date");

ALTER TABLE "SiteDayExport" ADD CONSTRAINT "SiteDayExport_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InverterConnection" ADD COLUMN "exportCheckedAt" TIMESTAMP(3);
