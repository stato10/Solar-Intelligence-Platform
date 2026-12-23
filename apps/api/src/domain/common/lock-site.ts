import type { Prisma } from "../../prisma/prisma.service";

/**
 * Hold the site's row until the transaction ends, so "create the first one"
 * checks for the same site run one after the other. There is no unique
 * constraint to do it: a site may hold several systems (TECH_DEBT X14, X49).
 * NO KEY UPDATE leaves inserts that only reference the site unblocked.
 */
export async function lockSite(tx: Prisma.TransactionClient, siteId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Site" WHERE "id" = ${siteId} FOR NO KEY UPDATE`;
}
