-- Users can exist without a password (admin-provisioned or demo-seeded
-- accounts). Such accounts cannot log in with a password, which replaces the
-- shared placeholder password hashes previously written for them.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
