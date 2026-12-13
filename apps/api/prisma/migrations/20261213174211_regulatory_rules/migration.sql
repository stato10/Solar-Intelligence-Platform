-- CreateEnum
CREATE TYPE "RegulatoryRuleStatus" AS ENUM ('draft', 'consultation', 'pending_decision', 'enacted', 'superseded', 'withdrawn');

-- CreateEnum
CREATE TYPE "RegulatoryRuleCategory" AS ENUM ('premium', 'feed_in_tariff', 'storage_obligation', 'grid_connection', 'network_charge', 'revenue_stacking', 'export_limit', 'product_compliance');

-- CreateTable
CREATE TABLE "RegulatoryRule" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "category" "RegulatoryRuleCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "status" "RegulatoryRuleStatus" NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "effectiveDate" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "applicabilityThreshold" JSONB,
    "parameters" JSONB,
    "sourceUrl" TEXT NOT NULL,
    "lastReviewedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatoryRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RegulatoryRule_code_key" ON "RegulatoryRule"("code");

-- CreateIndex
CREATE INDEX "RegulatoryRule_jurisdiction_status_idx" ON "RegulatoryRule"("jurisdiction", "status");

ALTER TABLE "RegulatoryRule"
  ADD CONSTRAINT "RegulatoryRule_jurisdiction_check" CHECK ("jurisdiction" ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  ADD CONSTRAINT "RegulatoryRule_code_check" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9-]{2,63}$');

-- Seed: rules from the Solar Intelligence brief of 1-7.12.2026, reviewed on
-- 2026-12-07. Status changes ship as new data migrations (backlog X3).
-- Unknown effective dates stay NULL, which keeps a rule non-binding.
INSERT INTO "RegulatoryRule" ("id", "code", "jurisdiction", "category", "title", "summary", "status", "publishedAt", "effectiveDate", "expiresAt", "applicabilityThreshold", "parameters", "sourceUrl", "lastReviewedAt", "updatedAt") VALUES
(
  'b6f1c1a0-0d1e-4a51-9f0e-7d1a2c3b4e01', 'IL-URBAN-PREMIUM-2026', 'IL', 'premium',
  'Urban premium for rooftop generation (proposal)',
  'Electricity Authority proposal for a premium on urban generation or generation combined with storage. Consultation closed 2026-11-30; no final text as of 2026-12-07. Standalone new storage is not eligible in the proposal. Must not change binding ROI.',
  'pending_decision', NULL, NULL, NULL,
  '{"assetTypes": ["pv", "pv_plus_storage"]}',
  '{"consultationClosedAt": "2026-11-30", "standaloneStorageEligible": false}',
  'https://www.gov.il/he/pages/shim_premia_11_2026', '2026-12-07', CURRENT_TIMESTAMP
),
(
  'b6f1c1a0-0d1e-4a51-9f0e-7d1a2c3b4e02', 'IL-161KV-UNDERGROUNDING-2026', 'IL', 'grid_connection',
  'Uniform policy for examining undergrounding of 161 kV lines',
  'Ministry of Energy and Planning Administration policy (2026-12-02) to examine undergrounding of 161 kV lines early in planning, including connection branches of generators, storage facilities, data centers and private consumers. Affects C&I/utility connection cost and lead time, not residential rooftops.',
  'enacted', '2026-12-02', NULL, NULL,
  '{"minVoltageKv": 161, "segments": ["ci", "utility"]}',
  '{"appliesTo": ["generator_connection", "storage", "data_center", "private_consumer"]}',
  'https://www.gov.il/he/pages/news-021226-2', '2026-12-07', CURRENT_TIMESTAMP
),
(
  'b6f1c1a0-0d1e-4a51-9f0e-7d1a2c3b4e03', 'PH-ERC-ESS-RULES-2026', 'PH', 'revenue_stacking',
  'ERC rules for energy storage systems: revenue stacking',
  'Storage may earn from energy trading, ancillary services and utility contracts at the same time, with separate metering and cost allocation to prevent double payment. Single transmission charge and relief for charging energy; Fast Frequency Reserve and grid-forming services; publication of connection queue, hosting capacity and curtailment data.',
  'enacted', '2026-12-01', NULL, NULL,
  '{"assetTypes": ["storage", "pv_plus_storage"]}',
  '{"revenueStacking": true, "separateMeteringRequired": true, "singleTransmissionCharge": true, "chargingEnergyRelief": true}',
  'https://www.erc.gov.ph/Press-Singular/85420', '2026-12-07', CURRENT_TIMESTAMP
),
(
  'b6f1c1a0-0d1e-4a51-9f0e-7d1a2c3b4e04', 'PH-ERC-ESS-STORAGE-OBLIGATION-2026', 'PH', 'storage_obligation',
  'Storage obligation for new solar and wind plants of 10 MW and above',
  'New solar and wind plants of 10 MW or more must add storage of at least 20% of plant capacity for at least two hours.',
  'enacted', '2026-12-01', NULL, NULL,
  '{"minCapacityKw": 10000, "assetTypes": ["pv", "wind", "pv_plus_storage"]}',
  '{"minStoragePowerPercent": 20, "minStorageDurationHours": 2}',
  'https://www.erc.gov.ph/Press-Singular/85420', '2026-12-07', CURRENT_TIMESTAMP
),
(
  'b6f1c1a0-0d1e-4a51-9f0e-7d1a2c3b4e05', 'EU-BATTERY-PASSPORT-2027', 'EU', 'product_compliance',
  'EU Battery Regulation (EU) 2023/1542: digital battery passport',
  'Digital passport expected from 2027-02-18 for EV batteries, light means of transport batteries and industrial batteries above 2 kWh, with public and restricted data (identity, chemistry, capacity, carbon footprint, recycled content, performance, durability, state of health).',
  'enacted', NULL, '2027-02-18', NULL,
  '{"storageKwhAbove": 2, "assetTypes": ["storage", "pv_plus_storage"]}',
  '{"passportRequired": true}',
  'https://eur-lex.europa.eu/eli/reg/2023/1542/oj', '2026-12-07', CURRENT_TIMESTAMP
);
