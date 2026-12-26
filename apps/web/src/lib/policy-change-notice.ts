import type { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { buildPolicyChangeNotificationIntent } from "./notification-intents";
import { createNotificationOnce } from "./notifications";
import { enqueueEvent } from "./readiness/webhooks";

type Event = Parameters<typeof buildPolicyChangeNotificationIntent>[1];

/** The in-app notice and webhook event for one policy change. The event is queued first: if that
 * fails, the notice stays missing and the daily reconciliation repeats both. Repeats are no-ops. */
export async function sendPolicyChangeNotice(
  db: Database,
  domain: Pick<typeof schema.domains.$inferSelect, "id" | "ownerUserId" | "displayName">,
  event: Event,
): Promise<{ created: boolean }> {
  const intent = buildPolicyChangeNotificationIntent(domain, event);
  if (!intent) return { created: false };
  await enqueueEvent(db, domain.ownerUserId, "policy_change", intent.dedupeKey, {
    site: domain.displayName,
    summary: intent.title,
    path: intent.actionPath ?? `/app/domains/${domain.id}/`,
  });
  return createNotificationOnce(db, {
    userId: domain.ownerUserId,
    domainId: domain.id,
    ...intent,
  });
}
