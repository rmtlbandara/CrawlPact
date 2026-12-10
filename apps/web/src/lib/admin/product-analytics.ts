import { and, eq, gte, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { BACKED_BY_REAL_SUBSCRIPTION, estimateRecurringRevenue } from "./revenue";

/**
 * Phase 13 Super Admin product-measurement dashboard
 * (docs/analytics/CRAWLPACT_PRODUCT_MEASUREMENT_STRATEGY.md). Every number
 * here is a real, bounded D1 query against `product_events` and
 * authoritative billing/domain state — never a fabricated or extrapolated
 * value (see CLAUDE.md's "never present mocked data as a real outcome"
 * rule, and this codebase's Phase 11 precedent in `admin/capacity.ts`).
 *
 * "Meaningful product action" for WAU/MAU/engagement purposes is any row in
 * `product_events` with a non-null `userId` — every existing call site
 * (see `docs/analytics/PRODUCT_EVENT_REGISTRY.md`) is a real, human-
 * triggered request handler, never cron/webhook/automated-scan code.
 *
 * Phase 3 (migration 0043): every funnel/activation/conversion/retention/
 * agency count below additionally excludes `sample_source = 'synthetic'`
 * (a Lighthouse/automated-browser run of the client page-view beacon,
 * `POST /api/analytics/track` — see `lib/rum.ts`'s
 * `classifyRumSampleSource`, shared with `rum_vitals`) — found live
 * 2026-09-21 when a Production Lighthouse run leaked 17 such rows.
 * `measurementHealth` is the one deliberate exception: `lastEventAt` and
 * `eventsLast24h` intentionally count everything, since that section's job
 * is "is analytics still flowing at all," not funnel accuracy —
 * `syntheticEventsLast24h` reports the excluded count separately so
 * contamination stays visible instead of silently disappearing.
 *
 * 2026-12-10: paid accounts additionally require a real entitling Paddle subscription
 * (`BACKED_BY_REAL_SUBSCRIPTION`), because a Super Admin temporary entitlement grant also
 * sets `users.plan_id`; estimated MRR is priced from `plan_prices` via `revenue.ts`.
 *
 * Phase 3 (migration 0044): "active paid accounts" and estimated MRR are
 * computed from `users.plan_id` (the field the billing webhook processor
 * itself writes as the authoritative entitlement) grouped by distinct
 * user, never from `count(*)` on `subscriptions` — found live that one
 * account can hold multiple simultaneously `active` subscription rows
 * (repeated real checkouts without cancelling the prior one), which would
 * otherwise count one paying customer several times over. `externalPaid*`
 * fields additionally exclude `is_admin` and `is_internal_test` accounts —
 * see `docs/pilot/PHASE_17_COMMERCIAL_VALIDATION_DECISION.md` for why that
 * distinction, not just plan/subscription state, is what "customer
 * validation" actually requires.
 */
const REAL_TRAFFIC = eq(schema.productEvents.sampleSource, "real");
const NOT_FREE_PLAN = sql<number>`${schema.users.planId} != 'free'`;
const NOT_INTERNAL = and(eq(schema.users.isAdmin, false), eq(schema.users.isInternalTest, false));
// Phase 3: "monitored" means the scheduled sweep will actually scan the domain — state `active`
// *and* a frequency other than `none` (the sweep selects on both). Counting `active` alone
// reported domains as monitored that no scan could ever reach.
const ACTUALLY_MONITORED = and(
  eq(schema.domains.monitoringState, "active"),
  ne(schema.domains.monitoringFrequency, "none"),
  isNull(schema.domains.deletedAt),
);

export type DateRangeDays = 7 | 30 | 90 | 365;

function rangeStartIso(rangeDays: DateRangeDays, now: Date): string {
  return new Date(now.getTime() - rangeDays * 24 * 60 * 60 * 1000).toISOString();
}

async function eventCountInRange(
  db: Database,
  eventName: string,
  sinceIso: string,
): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.productEvents)
    .where(
      and(
        eq(schema.productEvents.eventName, eventName),
        gte(schema.productEvents.createdAt, sinceIso),
        REAL_TRAFFIC,
      ),
    );
  return Number(row?.n ?? 0);
}

async function distinctUsersInRange(db: Database, sinceIso: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(distinct ${schema.productEvents.userId})` })
    .from(schema.productEvents)
    .where(
      and(
        isNotNull(schema.productEvents.userId),
        gte(schema.productEvents.createdAt, sinceIso),
        REAL_TRAFFIC,
      ),
    );
  return Number(row?.n ?? 0);
}

/** Present as "N / D — P%", never a bare percentage — see the dashboard's
 * own low-volume-data handling rule (docs/analytics/PRODUCT_METRIC_DICTIONARY.md).
 * Reused by admin/pilot-analytics.ts for the same reason (Phase 17). */
export type RatioMetric = { numerator: number; denominator: number; percent: number | null };

export function ratio(numerator: number, denominator: number): RatioMetric {
  return {
    numerator,
    denominator,
    percent: denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 10,
  };
}

export type ProductAnalyticsSnapshot = {
  rangeDays: DateRangeDays;
  executiveSummary: {
    totalAccounts: number;
    activatedAccounts: number;
    /** Distinct accounts with `plan_id != 'free'` — a customer, not a
     * subscription row (one account can hold several simultaneously
     * `active` subscription rows; see the module doc comment). */
    activePaidAccounts: number;
    /** Same, excluding `is_admin`/`is_internal_test` accounts — the actual
     * "customer validation" number (§49/§73 of the Phase 3 directive). */
    externalPaidAccounts: number;
    monitoredDomains: number;
    wau: number;
    mau: number;
    auditToSavedDomainConversion: RatioMetric;
  };
  acquisition: {
    landingViewedInRange: number;
    auditStartedInRange: number;
    pricingViewedInRange: number;
  };
  auditFunnel: {
    auditStarted: number;
    auditCompleted: number;
    resultViewed: number;
    accountCreated: number;
    domainSaved: number;
    completionRate: RatioMetric;
    resultViewRate: RatioMetric;
    resultToSignupRate: RatioMetric;
    signupToSavedDomainRate: RatioMetric;
  };
  activation: {
    accountsWithBaseline: RatioMetric;
    accountsWithMonitoringEnabled: RatioMetric;
  };
  engagement: {
    domainOpened: number;
    timelineViewed: number;
    rescanUsed: number;
    reportShared: number;
  };
  /** Simplified proxy, not full cohort day-N retention — see
   * docs/analytics/PRODUCT_METRIC_DICTIONARY.md "Retention (simplified)". */
  retention: {
    activatedInRange: number;
    stillActiveInRange: RatioMetric;
  };
  conversion: {
    pricingViewed: number;
    planSelected: number;
    checkoutOpened: number;
    subscriptionActivated: number;
  };
  revenue: {
    /** Authoritative from `users.plan_id` (distinct accounts per plan,
     * never a raw subscription-row count), never inferred from GA. */
    activeSubscriptionsByPlan: Record<string, number>;
    estimatedMrrUsdCents: number;
    /** Same two figures, external accounts only. */
    externalActiveSubscriptionsByPlan: Record<string, number>;
    externalEstimatedMrrUsdCents: number;
  };
  agency: {
    agencyPlanAccounts: number;
    accountsUsingGroups: number;
    accountsUsingCsvImport: number;
    accountsUsingCsvExport: number;
    accountsWithAgencyBranding: number;
  };
  measurementHealth: {
    lastEventAt: string | null;
    eventsLast24h: number;
    /** Rows in the same 24h window classified `sample_source = 'synthetic'`
     * (already excluded from every other count in this snapshot) — shown
     * for transparency, mirroring `rum_vitals`'s `syntheticExcludedCount`. */
    syntheticEventsLast24h: number;
    consentGrantedLast30d: number;
    consentDeclinedLast30d: number;
  };
};

export async function getProductAnalyticsSnapshot(
  db: Database,
  rangeDays: DateRangeDays = 30,
  now: Date = new Date(),
): Promise<ProductAnalyticsSnapshot> {
  const sinceIso = rangeStartIso(rangeDays, now);
  const day1Iso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const day7Iso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const day30Iso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    totalAccountsRow,
    activatedAccountsRow,
    activePaidAccountsRow,
    externalPaidAccountsRow,
    monitoredDomainsRow,
    wau,
    mau,
    landingViewedInRange,
    auditStartedInRange,
    pricingViewedInRange,
    auditStarted,
    auditCompleted,
    resultViewed,
    accountCreated,
    domainSaved,
    accountsWithBaselineRow,
    accountsWithMonitoringRow,
    domainOpened,
    timelineViewed,
    rescanUsed,
    reportShared,
    activatedInRangeRow,
    stillActiveInRangeRow,
    pricingViewed,
    planSelected,
    checkoutOpened,
    subscriptionActivated,
    activeSubsByPlanRows,
    externalActiveSubsByPlanRows,
    agencyPlanAccountsRow,
    accountsUsingGroupsRow,
    accountsUsingCsvImportRow,
    accountsUsingCsvExportRow,
    accountsWithAgencyBrandingRow,
    lastEventRow,
    eventsLast24hRow,
    syntheticEventsLast24hRow,
    consentGrantedRow,
    consentDeclinedRow,
  ] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.users)
      .where(isNull(schema.users.deletedAt)),
    db
      .select({ n: sql<number>`count(distinct ${schema.domains.ownerUserId})` })
      .from(schema.domains)
      .where(and(isNotNull(schema.domains.lastScanId), isNull(schema.domains.deletedAt))),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.users)
      .where(and(isNull(schema.users.deletedAt), NOT_FREE_PLAN, BACKED_BY_REAL_SUBSCRIPTION)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.users)
      .where(
        and(
          isNull(schema.users.deletedAt),
          NOT_FREE_PLAN,
          NOT_INTERNAL,
          BACKED_BY_REAL_SUBSCRIPTION,
        ),
      ),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.domains)
      .where(ACTUALLY_MONITORED),
    distinctUsersInRange(db, day7Iso),
    distinctUsersInRange(db, day30Iso),
    eventCountInRange(db, "landing_viewed", sinceIso),
    eventCountInRange(db, "audit_started", sinceIso),
    eventCountInRange(db, "pricing_viewed", sinceIso),
    eventCountInRange(db, "audit_started", sinceIso),
    eventCountInRange(db, "audit_completed", sinceIso),
    eventCountInRange(db, "result_viewed", sinceIso),
    eventCountInRange(db, "account_created", sinceIso),
    eventCountInRange(db, "domain_saved", sinceIso),
    db
      .select({ n: sql<number>`count(distinct ${schema.domains.ownerUserId})` })
      .from(schema.domains)
      .where(and(isNotNull(schema.domains.lastScanId), isNull(schema.domains.deletedAt))),
    db
      .select({ n: sql<number>`count(distinct ${schema.domains.ownerUserId})` })
      .from(schema.domains)
      .where(ACTUALLY_MONITORED),
    eventCountInRange(db, "saved_domain_opened", sinceIso),
    eventCountInRange(db, "domain_timeline_viewed", sinceIso),
    eventCountInRange(db, "domain_rescan_started", sinceIso),
    eventCountInRange(db, "report_shared", sinceIso),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.users)
      .where(and(gte(schema.users.createdAt, sinceIso), isNull(schema.users.deletedAt))),
    db
      .select({ n: sql<number>`count(distinct ${schema.productEvents.userId})` })
      .from(schema.productEvents)
      .innerJoin(schema.users, eq(schema.productEvents.userId, schema.users.id))
      .where(
        and(
          gte(schema.users.createdAt, sinceIso),
          gte(schema.productEvents.createdAt, day30Iso),
          REAL_TRAFFIC,
        ),
      ),
    eventCountInRange(db, "pricing_viewed", sinceIso),
    eventCountInRange(db, "plan_selected", sinceIso),
    eventCountInRange(db, "checkout_opened", sinceIso),
    eventCountInRange(db, "subscription_activated", sinceIso),
    db
      .select({ planId: schema.users.planId, n: sql<number>`count(*)` })
      .from(schema.users)
      .where(and(isNull(schema.users.deletedAt), NOT_FREE_PLAN, BACKED_BY_REAL_SUBSCRIPTION))
      .groupBy(schema.users.planId),
    db
      .select({ planId: schema.users.planId, n: sql<number>`count(*)` })
      .from(schema.users)
      .where(
        and(
          isNull(schema.users.deletedAt),
          NOT_FREE_PLAN,
          NOT_INTERNAL,
          BACKED_BY_REAL_SUBSCRIPTION,
        ),
      )
      .groupBy(schema.users.planId),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.users)
      .where(and(eq(schema.users.planId, "agency"), isNull(schema.users.deletedAt))),
    db
      .select({ n: sql<number>`count(distinct ${schema.domains.ownerUserId})` })
      .from(schema.domains)
      .where(and(isNotNull(schema.domains.groupId), isNull(schema.domains.deletedAt))),
    db
      .select({ n: sql<number>`count(distinct ${schema.portfolioImportJobs.ownerUserId})` })
      .from(schema.portfolioImportJobs),
    db
      .select({ n: sql<number>`count(distinct ${schema.productEvents.userId})` })
      .from(schema.productEvents)
      .where(and(eq(schema.productEvents.eventName, "portfolio_export_completed"), REAL_TRAFFIC)),
    db.select({ n: sql<number>`count(*)` }).from(schema.agencyBrandProfiles),
    // Deliberately unfiltered by sample_source — see the module doc comment.
    db
      .select({ createdAt: schema.productEvents.createdAt })
      .from(schema.productEvents)
      .orderBy(sql`${schema.productEvents.createdAt} desc`)
      .limit(1),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.productEvents)
      .where(gte(schema.productEvents.createdAt, day1Iso)),
    db
      .select({ n: sql<number>`count(*)` })
      .from(schema.productEvents)
      .where(
        and(
          gte(schema.productEvents.createdAt, day1Iso),
          eq(schema.productEvents.sampleSource, "synthetic"),
        ),
      ),
    eventCountInRange(db, "analytics_consent_granted", day30Iso),
    eventCountInRange(db, "analytics_consent_declined", day30Iso),
  ]);

  const totalAccounts = Number(totalAccountsRow[0]?.n ?? 0);
  const activatedAccounts = Number(activatedAccountsRow[0]?.n ?? 0);
  const accountsWithMonitoring = Number(accountsWithMonitoringRow[0]?.n ?? 0);

  // Revenue comes from real Paddle subscriptions priced from the plan_prices catalog — never
  // from temporary entitlement grants or the retired plans.annual_price_usd_cents column.
  const [allRevenue, externalRevenue] = await Promise.all([
    estimateRecurringRevenue(db, { excludeInternal: false }),
    estimateRecurringRevenue(db, { excludeInternal: true }),
  ]);
  const byPlan = (rows: Array<{ planId: string; n: number }>) =>
    Object.fromEntries(rows.map((r) => [r.planId, Number(r.n)]));
  const activeSubscriptionsByPlan = byPlan(activeSubsByPlanRows);
  const estimatedMrrUsdCents = allRevenue.mrrUsdCents;
  const externalActiveSubscriptionsByPlan = byPlan(externalActiveSubsByPlanRows);
  const externalEstimatedMrrUsdCents = externalRevenue.mrrUsdCents;

  return {
    rangeDays,
    executiveSummary: {
      totalAccounts,
      activatedAccounts,
      activePaidAccounts: Number(activePaidAccountsRow[0]?.n ?? 0),
      externalPaidAccounts: Number(externalPaidAccountsRow[0]?.n ?? 0),
      monitoredDomains: Number(monitoredDomainsRow[0]?.n ?? 0),
      wau,
      mau,
      auditToSavedDomainConversion: ratio(domainSaved, auditStarted),
    },
    acquisition: {
      landingViewedInRange,
      auditStartedInRange,
      pricingViewedInRange,
    },
    auditFunnel: {
      auditStarted,
      auditCompleted,
      resultViewed,
      accountCreated,
      domainSaved,
      completionRate: ratio(auditCompleted, auditStarted),
      resultViewRate: ratio(resultViewed, auditCompleted),
      resultToSignupRate: ratio(accountCreated, resultViewed),
      signupToSavedDomainRate: ratio(domainSaved, accountCreated),
    },
    activation: {
      accountsWithBaseline: ratio(Number(accountsWithBaselineRow[0]?.n ?? 0), totalAccounts),
      accountsWithMonitoringEnabled: ratio(accountsWithMonitoring, activatedAccounts),
    },
    engagement: {
      domainOpened,
      timelineViewed,
      rescanUsed,
      reportShared,
    },
    retention: {
      activatedInRange: Number(activatedInRangeRow[0]?.n ?? 0),
      stillActiveInRange: ratio(
        Number(stillActiveInRangeRow[0]?.n ?? 0),
        Number(activatedInRangeRow[0]?.n ?? 0),
      ),
    },
    conversion: {
      pricingViewed,
      planSelected,
      checkoutOpened,
      subscriptionActivated,
    },
    revenue: {
      activeSubscriptionsByPlan,
      estimatedMrrUsdCents,
      externalActiveSubscriptionsByPlan,
      externalEstimatedMrrUsdCents,
    },
    agency: {
      agencyPlanAccounts: Number(agencyPlanAccountsRow[0]?.n ?? 0),
      accountsUsingGroups: Number(accountsUsingGroupsRow[0]?.n ?? 0),
      accountsUsingCsvImport: Number(accountsUsingCsvImportRow[0]?.n ?? 0),
      accountsUsingCsvExport: Number(accountsUsingCsvExportRow[0]?.n ?? 0),
      accountsWithAgencyBranding: Number(accountsWithAgencyBrandingRow[0]?.n ?? 0),
    },
    measurementHealth: {
      lastEventAt: lastEventRow[0]?.createdAt ?? null,
      eventsLast24h: Number(eventsLast24hRow[0]?.n ?? 0),
      syntheticEventsLast24h: Number(syntheticEventsLast24hRow[0]?.n ?? 0),
      consentGrantedLast30d: consentGrantedRow,
      consentDeclinedLast30d: consentDeclinedRow,
    },
  };
}
