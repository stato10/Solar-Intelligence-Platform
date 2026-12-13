-- Access tokens embed User.tokenVersion; incrementing it revokes every
-- token already issued to that user (used on role changes).
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
