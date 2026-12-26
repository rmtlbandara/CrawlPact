import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { detectSchedulerAnomalies } from "./scheduler";
import { D1_ACTION_BYTES, D1_WARNING_BYTES, databaseBytes, deliverySignals } from "./deliveries";
import {
  getComponentHealth,
  getRecentAuthFailureCount,
  getRecentHeldCheckoutMismatchCount,
  getRecentWebhookFailureCount,
} from "./health";
import { getOperationalCapacitySnapshot } from "./capacity";
import { findProblematicBillingAccounts } from "../billing/subscription-state";
import { latestPaddleKeyCheck, paddleKeyAlertCandidates } from "../billing/paddle-key-health";

/**
 * First-party, deduplicated internal operational alerting (Phase 14 §26/
 * §32-34). Derives every candidate from signals that already exist —
 * `detectSchedulerAnomalies` (Phase 10/11), `getComponentHealth` (webhook/
 * auth), `getOperationalCapacitySnapshot` (Phase 11 monitoring backlog),
 * `findProblematicBillingAccounts` (Phase 3, the same canonical billing-state
 * classifier the checkout guard and billing page use) —
 * this module computes nothing new about the system, it only decides
 * whether a condition is worth a persistent, deduplicated alert row. See
 * docs/operations/OPERATIONAL_ALERT_MODEL.md.
 */

export type AlertSeverity = "info" | "warning" | "critical";

export type AlertCandidate = {
  alertKey: string;
  severity: AlertSeverity;
  source: string;
  detail: string;
};

const WEBHOOK_FAILURE_WARNING_THRESHOLD = 3;
const AUTH_FAILURE_CRITICAL_THRESHOLD = 50;
const PLATFORM_FAILURE_WARNING_THRESHOLD = 5;
const STOPPED_DELIVERY_WARNING_THRESHOLD = 5;
/** The outbox runs every hour, so three hours means two runs did not clear it. */
const DELIVERY_WAIT_CRITICAL_MINUTES = 180;

/**
 * Computes the current set of alert conditions from real, already-computed
 * signals — never simulated. Pure read, no writes.
 */
export async function computeAlertCandidates(
  db: Database,
  rawDb: D1Database,
  agencyLogos: R2Bucket,
): Promise<AlertCandidate[]> {
  const candidates: AlertCandidate[] = [];

  const [
    anomalies,
    componentHealth,
    capacity,
    webhookFailureCount,
    authFailureCount,
    problematicBillingAccounts,
    paddleKeyCheck,
    heldCheckoutMismatchCount,
    openLicenseHold,
    deliveries,
    storedBytes,
  ] = await Promise.all([
    detectSchedulerAnomalies(db),
    getComponentHealth(db),
    getOperationalCapacitySnapshot(db, rawDb, agencyLogos).catch(() => null),
    getRecentWebhookFailureCount(db),
    getRecentAuthFailureCount(db),
    findProblematicBillingAccounts(db),
    latestPaddleKeyCheck(db).catch(() => null),
    getRecentHeldCheckoutMismatchCount(db),
    db
      .select({ id: schema.appsumoReceipts.id })
      .from(schema.appsumoReceipts)
      .where(
        and(
          isNotNull(schema.appsumoReceipts.holdReason),
          isNull(schema.appsumoReceipts.resolvedAt),
        ),
      )
      .limit(1),
    deliverySignals(db).catch(() => null),
    databaseBytes(rawDb).catch(() => null),
  ]);

  // RISK-060 follow-up: the Worker's own Paddle API key (expiry, revocation, missing
  // permissions, secret-scanning exposure), from the daily paddle_api_key_check job.
  candidates.push(...paddleKeyAlertCandidates(paddleKeyCheck));

  if (deliveries && deliveries.oldestDueMinutes >= DELIVERY_WAIT_CRITICAL_MINUTES)
    candidates.push({
      alertKey: "deliveries.queue_age",
      severity: "critical",
      source: "outbox",
      detail: `The oldest due delivery has waited ${deliveries.oldestDueMinutes} minutes. See /admin/deliveries.`,
    });
  if (deliveries && deliveries.stoppedLast24h >= STOPPED_DELIVERY_WARNING_THRESHOLD)
    candidates.push({
      alertKey: "deliveries.stopped",
      severity: "warning",
      source: "outbox (last 24 hours)",
      detail: `${deliveries.stoppedLast24h} webhook or email deliveries stopped. See /admin/deliveries.`,
    });
  if (storedBytes !== null && storedBytes >= D1_WARNING_BYTES)
    candidates.push({
      alertKey: "storage.database_size",
      severity: storedBytes >= D1_ACTION_BYTES ? "critical" : "warning",
      source: "D1 size_after",
      detail: `The database holds ${(storedBytes / 1024 ** 3).toFixed(2)} GB of 10 GB. Follow docs/operations/STORAGE_EXPANSION_RUNBOOK.md.`,
    });

  for (const anomaly of anomalies) {
    const severity: AlertSeverity =
      anomaly.type === "missed" || anomaly.type === "stuck" ? "critical" : "warning";
    candidates.push({
      alertKey: `scheduler.${anomaly.type}.${anomaly.jobName}`,
      severity,
      source: `scheduled_job_runs (${anomaly.jobName})`,
      detail: anomaly.detail,
    });
  }

  if (webhookFailureCount >= WEBHOOK_FAILURE_WARNING_THRESHOLD) {
    candidates.push({
      alertKey: "billing.webhook_processing_failures",
      severity: "warning",
      source: "webhook_events (last 1 hour)",
      detail: `${webhookFailureCount} webhook event(s) failed processing in the last hour.`,
    });
  }

  if (authFailureCount > AUTH_FAILURE_CRITICAL_THRESHOLD) {
    candidates.push({
      alertKey: "auth.failure_spike",
      severity: "critical",
      source: "security_events (auth_failure, last 1 hour)",
      detail: `${authFailureCount} authentication failure(s) in the last hour.`,
    });
  }

  // Phase 3 (Checkout & Paid Conversion Integrity): a billing customer with more than one
  // simultaneously active/trialing/past_due subscription row, or with its one such row missing
  // data needed to trust it, is never resolved automatically — every caller that would otherwise
  // guess (checkout, plan-change, entitlement reconciliation) refuses instead and this is how that
  // refusal becomes visible to an admin rather than silently persisting. One alert per condition
  // regardless of how many accounts are affected, same as every other alert here — the `detail`
  // carries the count.
  if (problematicBillingAccounts.length > 0) {
    const ambiguousCount = problematicBillingAccounts.filter((a) => a.kind === "ambiguous").length;
    const incompleteCount = problematicBillingAccounts.filter(
      (a) => a.kind === "incomplete",
    ).length;
    candidates.push({
      alertKey: "billing.ambiguous_subscription_state",
      severity: "critical",
      source: "subscriptions (canonical billing state)",
      detail:
        `${problematicBillingAccounts.length} billing customer(s) have an ambiguous or ` +
        `incomplete subscription state (${ambiguousCount} ambiguous, ${incompleteCount} ` +
        `incomplete) — new checkout, plan-change and entitlement reconciliation are all refused ` +
        `for these accounts until resolved. See /admin/subscriptions.`,
    });
  }

  if (openLicenseHold.length)
    candidates.push({
      alertKey: "billing.appsumo_quarantine",
      severity: "critical",
      source: "appsumo_receipts",
      detail:
        "An AppSumo event needs partner reconciliation. Inspect the open receipts on /admin/appsumo.",
    });

  if (heldCheckoutMismatchCount > 0) {
    candidates.push({
      alertKey: "billing.checkout_account_mismatch",
      severity: "critical",
      source: "webhook_events (checkout_account_mismatch, last 14 days)",
      detail:
        `${heldCheckoutMismatchCount} subscription webhook event(s) were held because the ` +
        `checkout's account differs from the account that owns the Paddle customer. Nobody ` +
        `received the plan; reconcile in Paddle (refund or re-link) and with the customer.`,
    });
  }

  const retentionComponent = componentHealth.find((c) => c.name === "Data retention job");
  if (retentionComponent?.status === "degraded") {
    candidates.push({
      alertKey: "retention.job_degraded",
      severity: "warning",
      source: "scheduled_job_runs (data_retention_purge)",
      detail: retentionComponent.detail,
    });
  }

  if (capacity) {
    if (capacity.monitoring.longOverdueActiveDomainCount > 0) {
      candidates.push({
        alertKey: "monitoring.backlog_critical",
        severity: "critical",
        source: "domains (monitoring backlog)",
        detail: `${capacity.monitoring.longOverdueActiveDomainCount} active domain(s) significantly overdue for scheduled monitoring.`,
      });
    }
    if (capacity.monitoring.platformFailureCountLast24h >= PLATFORM_FAILURE_WARNING_THRESHOLD) {
      candidates.push({
        alertKey: "monitoring.platform_failure_spike",
        severity: "warning",
        source: "scans (internal_failure, last 24h)",
        detail: `${capacity.monitoring.platformFailureCountLast24h} platform-side scan failures in the last 24 hours.`,
      });
    }
  }

  return candidates;
}

export type OperationalAlertRow = typeof schema.operationalAlerts.$inferSelect;

/**
 * Reconciles the candidate set against currently-open alert rows: opens a
 * new row for a never-seen key, bumps `last_seen_at`/`occurrence_count` for
 * a still-present key, and resolves any open row whose condition is no
 * longer present. One persistent condition produces exactly one row over
 * its lifetime, never one row per evaluation.
 */
export async function evaluateOperationalAlerts(
  db: Database,
  rawDb: D1Database,
  agencyLogos: R2Bucket,
  now: Date = new Date(),
): Promise<{ opened: number; updated: number; resolved: number }> {
  const nowIso = now.toISOString();
  const candidates = await computeAlertCandidates(db, rawDb, agencyLogos);
  const candidateKeys = new Set(candidates.map((c) => c.alertKey));

  const openRows = await db
    .select()
    .from(schema.operationalAlerts)
    .where(isNull(schema.operationalAlerts.resolvedAt));
  const openByKey = new Map(openRows.map((row) => [row.alertKey, row]));

  let opened = 0;
  let updated = 0;
  for (const candidate of candidates) {
    const existing = openByKey.get(candidate.alertKey);
    if (existing) {
      await db
        .update(schema.operationalAlerts)
        .set({
          lastSeenAt: nowIso,
          occurrenceCount: existing.occurrenceCount + 1,
          detail: candidate.detail,
          severity: candidate.severity,
        })
        .where(eq(schema.operationalAlerts.id, existing.id));
      updated += 1;
    } else {
      await db.insert(schema.operationalAlerts).values({
        alertKey: candidate.alertKey,
        severity: candidate.severity,
        source: candidate.source,
        detail: candidate.detail,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        occurrenceCount: 1,
      });
      opened += 1;
    }
  }

  let resolved = 0;
  for (const row of openRows) {
    if (!candidateKeys.has(row.alertKey)) {
      await db
        .update(schema.operationalAlerts)
        .set({ resolvedAt: nowIso })
        .where(eq(schema.operationalAlerts.id, row.id));
      resolved += 1;
    }
  }

  return { opened, updated, resolved };
}

export async function listActiveOperationalAlerts(db: Database): Promise<OperationalAlertRow[]> {
  return db
    .select()
    .from(schema.operationalAlerts)
    .where(isNull(schema.operationalAlerts.resolvedAt))
    .orderBy(desc(schema.operationalAlerts.lastSeenAt));
}

export async function listRecentOperationalAlerts(
  db: Database,
  limit = 50,
): Promise<OperationalAlertRow[]> {
  return db
    .select()
    .from(schema.operationalAlerts)
    .orderBy(desc(schema.operationalAlerts.lastSeenAt))
    .limit(limit);
}

export async function acknowledgeOperationalAlert(
  db: Database,
  alertId: number,
  userId: string,
): Promise<boolean> {
  const result = await db
    .update(schema.operationalAlerts)
    .set({ acknowledgedAt: new Date().toISOString(), acknowledgedByUserId: userId })
    .where(
      and(eq(schema.operationalAlerts.id, alertId), isNull(schema.operationalAlerts.resolvedAt)),
    );
  return (result.meta?.changes ?? 0) > 0;
}
