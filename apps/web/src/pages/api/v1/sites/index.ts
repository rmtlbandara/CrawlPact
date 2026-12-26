import { listDomains } from "../../../../lib/domains";
import { tokenRoute } from "../../../../lib/readiness/api-tokens";

export const prerender = false;

/** GET /api/v1/sites: the token owner's saved sites. */
export const GET = tokenRoute("read", async ({ db, userId }) =>
  (await listDomains(db, userId)).map((d) => ({
    id: d.domainId,
    name: d.displayName,
    origin: d.canonicalOrigin,
    policyScore: d.currentScore,
    lastScanAt: d.lastScanAt,
  })),
);
