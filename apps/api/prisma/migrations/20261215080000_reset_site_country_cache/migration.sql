-- Data only (TECH_DEBT X21): countries stored before this release may come
-- from the mock geocoder, which answers "IL" for any coordinates. countryCode
-- is a cache: clearing it makes SiteCountryService resolve it again from a
-- real provider, or leave it unknown.
UPDATE "Site" SET "countryCode" = NULL WHERE "countryCode" IS NOT NULL;
