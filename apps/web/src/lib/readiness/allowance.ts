import type { Database } from "@crawlpact/database";
import { countFeatureUsage } from "../feature-usage";
import { nextUtcPeriodStart } from "../policy/quota";

/** What is left this month, for the text beside a button that spends it. */
export async function allowance(
  db: Database,
  userId: string,
  kind: "prospect_audit" | "peer_comparison",
  limit: number,
) {
  const now = new Date();
  return {
    limit,
    remaining: Math.max(0, limit - (await countFeatureUsage(db, userId, kind, now))),
    resetsAt: nextUtcPeriodStart(now).slice(0, 10),
  };
}
