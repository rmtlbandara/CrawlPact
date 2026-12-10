import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";
import { createD1TestHarness } from "./d1-harness";
import { getProductAnalyticsSnapshot } from "../../src/lib/admin/product-analytics";

/**
 * Phase 13: proves the Super Admin product-measurement dashboard's
 * aggregation queries return real, correct numbers from real D1 state —
 * never fabricated or placeholder data (CLAUDE.md).
 */
describe("product analytics snapshot (real D1)", () => {
  let db: Database;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    const harness = await createD1TestHarness();
    dispose = harness.dispose;
    db = createDb(harness.db);
  });

  afterAll(async () => {
    await dispose();
  });

  it("returns all zeros / null-safe values against an empty database", async () => {
    const snapshot = await getProductAnalyticsSnapshot(db, 30);
    expect(snapshot.executiveSummary.totalAccounts).toBe(0);
    expect(snapshot.executiveSummary.wau).toBe(0);
    expect(snapshot.executiveSummary.auditToSavedDomainConversion.percent).toBeNull();
    expect(snapshot.measurementHealth.lastEventAt).toBeNull();
  });

  it("computes real counts from seeded users, domains, subscriptions, and product events", async () => {
    const now = new Date().toISOString();

    await db.insert(schema.users).values([
      {
        id: "usr_activated",
        displayName: "Activated User",
        status: "active",
        planId: "solo",
        isAdmin: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "usr_free",
        displayName: "Free User",
        status: "active",
        planId: "free",
        isAdmin: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await db.insert(schema.domains).values({
      id: "dom_1",
      ownerUserId: "usr_activated",
      displayName: "example.com",
      canonicalOrigin: "https://example.com",
      originalInput: "example.com",
      preset: "maximum_ai_visibility",
      monitoringState: "active",
      monitoringFrequency: "weekly",
      lastScanId: "scan_1",
      consecutiveFailureCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.billingCustomers).values({
      id: "bc_1",
      userId: "usr_activated",
      paddleCustomerId: "ctm_fake_123",
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.subscriptions).values({
      id: "sub_1",
      billingCustomerId: "bc_1",
      paddleSubscriptionId: "sub_fake_123",
      planId: "solo",
      status: "active",
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });

    await db.insert(schema.productEvents).values([
      {
        eventName: "audit_started",
        userId: null,
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "audit_started",
        userId: null,
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "audit_completed",
        userId: null,
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "result_viewed",
        userId: null,
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "domain_saved",
        userId: "usr_activated",
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "saved_domain_opened",
        userId: "usr_activated",
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
      {
        eventName: "analytics_consent_granted",
        userId: null,
        anonymousId: null,
        properties: null,
        createdAt: now,
      },
    ]);

    const snapshot = await getProductAnalyticsSnapshot(db, 30);

    expect(snapshot.executiveSummary.totalAccounts).toBe(2);
    expect(snapshot.executiveSummary.activatedAccounts).toBe(1);
    expect(snapshot.executiveSummary.activePaidAccounts).toBe(1);
    expect(snapshot.executiveSummary.monitoredDomains).toBe(1);
    expect(snapshot.executiveSummary.wau).toBe(1);
    expect(snapshot.executiveSummary.mau).toBe(1);

    expect(snapshot.auditFunnel.auditStarted).toBe(2);
    expect(snapshot.auditFunnel.auditCompleted).toBe(1);
    expect(snapshot.auditFunnel.resultViewed).toBe(1);
    expect(snapshot.auditFunnel.completionRate.percent).toBe(50);

    expect(snapshot.revenue.activeSubscriptionsByPlan.solo).toBe(1);
    expect(snapshot.revenue.estimatedMrrUsdCents).toBeGreaterThan(0);

    expect(snapshot.engagement.domainOpened).toBe(1);
    expect(snapshot.measurementHealth.eventsLast24h).toBe(7);
    expect(snapshot.measurementHealth.consentGrantedLast30d).toBe(1);
    expect(snapshot.measurementHealth.lastEventAt).not.toBeNull();
  });

  it("excludes sample_source='synthetic' events from every funnel/activation/engagement count, reporting them only as a separate measurement-health total", async () => {
    // Phase 3, migration 0043: a Production Lighthouse run once fired this
    // exact beacon shape (landing_viewed, pricing_viewed, ... with no
    // userId) 17 times. This proves the dashboard now excludes it.
    const now = new Date().toISOString();

    await db.insert(schema.productEvents).values([
      { eventName: "landing_viewed", createdAt: now, sampleSource: "real" },
      { eventName: "landing_viewed", createdAt: now, sampleSource: "synthetic" },
      { eventName: "landing_viewed", createdAt: now, sampleSource: "synthetic" },
      { eventName: "pricing_viewed", createdAt: now, sampleSource: "synthetic" },
      {
        eventName: "saved_domain_opened",
        userId: "usr_activated",
        createdAt: now,
        sampleSource: "synthetic",
      },
    ]);

    const snapshot = await getProductAnalyticsSnapshot(db, 30);

    // Only the one 'real' landing_viewed from this batch counts — the two
    // synthetic ones (and pricing_viewed) must not.
    expect(snapshot.acquisition.landingViewedInRange).toBe(1);
    // The synthetic saved_domain_opened must not inflate engagement...
    expect(snapshot.engagement.domainOpened).toBe(1);
    // ...but every event in this batch is still visible as excluded traffic.
    expect(snapshot.measurementHealth.syntheticEventsLast24h).toBe(4);
  });

  it("counts one account with several simultaneously 'active' subscription rows once, from users.plan_id, and excludes it from 'external' when it is internal/admin (Phase 3, migration 0044)", async () => {
    const now = new Date().toISOString();

    // A real Production shape: repeated real checkouts left 3 subscription
    // rows all `active` for the same billing customer, without the
    // earlier ones ever transitioning out of `active`. Counting
    // subscription rows would report 3 paid accounts here; there is 1.
    await db.insert(schema.users).values([
      {
        id: "usr_owner_admin",
        displayName: "Owner (admin)",
        status: "active",
        planId: "agency",
        isAdmin: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "usr_owner_test",
        displayName: "Owner (non-admin test account)",
        status: "active",
        planId: "agency",
        isAdmin: false,
        isInternalTest: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "usr_external",
        displayName: "External Customer",
        status: "active",
        planId: "pro",
        isAdmin: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.billingCustomers).values([
      {
        id: "bc_owner",
        userId: "usr_owner_admin",
        paddleCustomerId: "ctm_owner",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "bc_owner_test",
        userId: "usr_owner_test",
        paddleCustomerId: "ctm_owner_test",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "bc_external",
        userId: "usr_external",
        paddleCustomerId: "ctm_external",
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await db.insert(schema.subscriptions).values([
      {
        id: "sub_owner_1",
        billingCustomerId: "bc_owner",
        paddleSubscriptionId: "sub_owner_1",
        planId: "solo",
        status: "active",
        cancelAtPeriodEnd: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sub_owner_2",
        billingCustomerId: "bc_owner",
        paddleSubscriptionId: "sub_owner_2",
        planId: "agency",
        status: "active",
        cancelAtPeriodEnd: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sub_owner_3",
        billingCustomerId: "bc_owner",
        paddleSubscriptionId: "sub_owner_3",
        planId: "agency",
        status: "active",
        cancelAtPeriodEnd: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sub_owner_test",
        billingCustomerId: "bc_owner_test",
        paddleSubscriptionId: "sub_owner_test",
        planId: "agency",
        status: "active",
        cancelAtPeriodEnd: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sub_external",
        billingCustomerId: "bc_external",
        paddleSubscriptionId: "sub_external",
        planId: "pro",
        status: "active",
        cancelAtPeriodEnd: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const snapshot = await getProductAnalyticsSnapshot(db, 30);

    // Total paid accounts: usr_activated (solo, earlier test) + the 3 new
    // users here = 4 distinct accounts, never inflated by the 3 stale
    // subscription rows on one of them.
    expect(snapshot.executiveSummary.activePaidAccounts).toBe(4);
    expect(snapshot.revenue.activeSubscriptionsByPlan.agency).toBe(2);
    // Only usr_external is neither admin nor internal-test.
    expect(snapshot.executiveSummary.externalPaidAccounts).toBe(2); // usr_activated + usr_external
    expect(snapshot.revenue.externalActiveSubscriptionsByPlan.agency).toBeUndefined();
    expect(snapshot.revenue.externalActiveSubscriptionsByPlan.pro).toBe(1);
    expect(snapshot.revenue.externalEstimatedMrrUsdCents).toBeGreaterThan(0);
  });

  it("never counts a temporary entitlement grant as a paid account or as revenue, and prices MRR from plan_prices by billing interval", async () => {
    const now = new Date().toISOString();
    const before = await getProductAnalyticsSnapshot(db, 30);

    // A QA account given Agency by a Super Admin temporary grant: users.plan_id changes, but there
    // is no Paddle subscription behind it.
    await db.insert(schema.users).values({
      id: "usr_granted_qa",
      displayName: "CrawlPact Internal QA — Agency",
      status: "active",
      planId: "agency",
      isAdmin: false,
      createdAt: now,
      updatedAt: now,
    });
    const afterGrant = await getProductAnalyticsSnapshot(db, 30);
    expect(afterGrant.executiveSummary.activePaidAccounts).toBe(
      before.executiveSummary.activePaidAccounts,
    );
    expect(afterGrant.executiveSummary.externalPaidAccounts).toBe(
      before.executiveSummary.externalPaidAccounts,
    );
    expect(afterGrant.revenue.estimatedMrrUsdCents).toBe(before.revenue.estimatedMrrUsdCents);
    expect(afterGrant.revenue.externalEstimatedMrrUsdCents).toBe(
      before.revenue.externalEstimatedMrrUsdCents,
    );

    // A real yearly Pro subscriber on a catalog price: MRR grows by exactly that price ÷ 12.
    // (`pri_test_pro_year` is the harness's seeded sandbox Pro yearly price, 18900 cents.)
    await db.insert(schema.users).values({
      id: "usr_yearly",
      displayName: "Yearly Customer",
      status: "active",
      planId: "pro",
      isAdmin: false,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.billingCustomers).values({
      id: "bc_yearly",
      userId: "usr_yearly",
      paddleCustomerId: "ctm_yearly",
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.subscriptions).values({
      id: "sub_yearly",
      billingCustomerId: "bc_yearly",
      paddleSubscriptionId: "sub_yearly",
      planId: "pro",
      status: "active",
      cancelAtPeriodEnd: false,
      paddlePriceId: "pri_test_pro_year",
      billingInterval: "year",
      createdAt: now,
      updatedAt: now,
    });
    const afterYearly = await getProductAnalyticsSnapshot(db, 30);
    expect(afterYearly.executiveSummary.externalPaidAccounts).toBe(
      before.executiveSummary.externalPaidAccounts + 1,
    );
    expect(afterYearly.revenue.externalEstimatedMrrUsdCents).toBe(
      before.revenue.externalEstimatedMrrUsdCents + Math.round(18900 / 12),
    );
  });

  it("counts a domain as monitored only if the scheduled sweep can actually scan it (active state and a real frequency)", async () => {
    const now = new Date().toISOString();
    await db.insert(schema.users).values({
      id: "usr_mon_truth",
      displayName: "Monitoring Truth",
      status: "active",
      planId: "free",
      isAdmin: false,
      createdAt: now,
      updatedAt: now,
    });
    const base = {
      ownerUserId: "usr_mon_truth",
      preset: "maximum_ai_visibility" as const,
      consecutiveFailureCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    const before = await getProductAnalyticsSnapshot(db, 30);
    await db.insert(schema.domains).values([
      // The legacy shape the free plan used to produce: "active" but never scannable.
      {
        ...base,
        id: "dom_mon_none",
        displayName: "none.example",
        canonicalOrigin: "https://none.example",
        originalInput: "none.example",
        monitoringState: "active",
        monitoringFrequency: "none",
      },
      {
        ...base,
        id: "dom_mon_paused",
        displayName: "paused.example",
        canonicalOrigin: "https://paused.example",
        originalInput: "paused.example",
        monitoringState: "paused",
        monitoringFrequency: "weekly",
      },
      {
        ...base,
        id: "dom_mon_real",
        displayName: "real.example",
        canonicalOrigin: "https://real.example",
        originalInput: "real.example",
        monitoringState: "active",
        monitoringFrequency: "weekly",
      },
    ]);
    const after = await getProductAnalyticsSnapshot(db, 30);
    expect(after.executiveSummary.monitoredDomains - before.executiveSummary.monitoredDomains).toBe(
      1,
    );
  });
});
