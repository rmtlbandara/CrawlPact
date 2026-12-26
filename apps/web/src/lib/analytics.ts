import { sql } from "drizzle-orm";
import { schema } from "@crawlpact/database";
import type { Database } from "@crawlpact/database";

/**
 * First-party product analytics (SRS §33, Part 2 Step 18). No third-party
 * analytics vendor, no external script, no pixel — every event is a
 * single row in `product_events` (packages/database), written directly
 * from server-side request handling wherever possible. `properties` is
 * deliberately shallow, structured data only: never full page HTML, never
 * a session/recovery/API token, never anything that would let this table
 * double as an auth log.
 */
export const PRODUCT_EVENT_NAMES = [
  "landing_viewed",
  // Growth release (ADR-0014). Counts only: no site, address, contact or token is ever a property.
  "goal_selected",
  "readiness_viewed",
  "fix_copied",
  "prospect_audit_created",
  "prospect_shared",
  "lead_saved",
  "comparison_created",
  "performance_imported",
  "client_report_created",
  "report_schedule_created",
  "client_portal_created",
  "integration_connected",
  "log_analysis_completed",
  "audit_started",
  "audit_completed",
  "audit_failed",
  "result_viewed",
  "account_started",
  "account_created",
  "domain_saved",
  "pricing_viewed",
  "checkout_started",
  "subscription_activated",
  "report_shared",
  "notification_opened",
  "crawler_reference_page_opened",
  // Homepage conversion-path clicks (Phase 4, Homepage Information
  // Architecture and Conversion Redesign) — page-view-style beacons for
  // link/CTA clicks that have no natural server-side mutation to hang
  // tracking off of, matching this file's own existing pattern above.
  "sample_report_clicked",
  "homepage_pricing_clicked",
  "homepage_agency_cta_clicked",
  "homepage_methodology_clicked",
  "homepage_crawler_directory_clicked",
  // Anonymous audit → account-conversion funnel (Phase 5, Anonymous Audit
  // Result and Account-Conversion Flow). No domain, email, continuation
  // token, or scan ID is ever sent as a property — see
  // docs/analytics/PHASE_05_AUDIT_CONVERSION_EVENT_MODEL.md.
  "anonymous_conversion_cta_viewed",
  "anonymous_conversion_cta_clicked",
  "audit_continuation_expired",
  // Phase 3: written by the server when a continuation is actually issued (the client already
  // records the click itself, as `anonymous_conversion_cta_clicked`). Carries the opaque journey
  // key (see lib/journey-key.ts) in `anonymous_id` so the funnel can be joined across sign-up.
  "audit_continuation_created",
  "audit_domain_save_started",
  "audit_baseline_adopted",
  "audit_baseline_rerun_started",
  "audit_baseline_rerun_completed",
  "monitoring_setup_viewed",
  "monitoring_enabled",
  "monitoring_skipped",
  "audit_conversion_plan_limit_reached",
  "audit_conversion_completed",
  "audit_conversion_failed",
  // Pricing, Plan Architecture and Checkout Continuity (Phase 6). No Paddle customer/subscription/
  // transaction ID, email, full domain, price ID, checkout token, or payment detail is ever sent
  // as a property — see docs/billing/PHASE_06_BILLING_EVENT_MODEL.md.
  "billing_interval_selected",
  "plan_selected",
  "checkout_opened",
  // Phase 3 (Checkout & Paid Conversion Integrity, 2026-09-22): Paddle's own checkout lifecycle
  // (`initializePaddle`'s `eventCallback`), previously never observed. Diagnostics only — none of
  // these ever grants an entitlement; see checkout-events.ts and CheckoutButton.tsx's docstrings.
  "checkout_canceled",
  "checkout_payment_completed",
  "checkout_failed",
  "plan_change_previewed",
  "plan_change_confirmed",
  "plan_change_failed",
  "customer_portal_opened",
  // Vertical Landing Pages and Platform SEO Architecture (Phase 7). No audited domain, email,
  // full URL with private identifiers, or report evidence is ever sent as a property — see
  // docs/analytics/PHASE_07_CONTENT_CONVERSION_EVENT_MODEL.md.
  "vertical_page_viewed",
  // Monitoring landing page and free-tool pages (2026-10-15). No audited domain or URL is sent;
  // `tool_page_viewed` carries only the tool's own slug.
  "monitoring_page_viewed",
  "monitoring_audit_cta_clicked",
  "monitoring_pricing_clicked",
  "tool_page_viewed",
  "vertical_audit_cta_clicked",
  "vertical_sample_report_clicked",
  "vertical_pricing_clicked",
  "platform_guide_viewed",
  "platform_audit_cta_clicked",
  "platform_official_source_clicked",
  "platform_related_guide_clicked",
  "content_correction_clicked",
  // Saved-Domain Experience and Change Timeline (Phase 8). No domain name,
  // full URL, evidence, scan ID, or timeline-event ID is ever sent as a
  // property — see docs/analytics/PHASE_08_SAVED_DOMAIN_EVENT_MODEL.md.
  "saved_domains_viewed",
  "saved_domain_opened",
  "domain_current_state_viewed",
  "domain_change_summary_viewed",
  "domain_timeline_viewed",
  "domain_timeline_filtered",
  "domain_change_event_opened",
  "domain_comparison_opened",
  "domain_evidence_opened",
  "domain_scan_history_viewed",
  "domain_rescan_started",
  "domain_rescan_completed",
  "domain_rescan_failed",
  "domain_monitoring_enabled",
  "domain_monitoring_disabled",
  // Emitted only from the billing webhook handler (never client-triggered) when a plan change
  // silently changes what an already-active domain's monitoring does — see
  // `reconcileMonitoringForPlanChange` in apps/web/src/lib/domains.ts (Phase 3, 2026-09-22). No
  // domain name or ID is ever sent as a property, only aggregate counts for the account.
  "domain_monitoring_reconciled",
  "domain_share_started",
  "domain_report_printed",
  "domain_retention_info_viewed",
  // Agency Workspace and Portfolio Workflows (Phase 9). No domain name,
  // client/group name, notes, uploaded row content, file name, import-job
  // ID, share token, user email, Paddle identifier, evidence, or report
  // finding is ever sent as a property — see
  // docs/analytics/PHASE_09_AGENCY_WORKSPACE_EVENT_MODEL.md.
  "agency_workspace_viewed",
  "portfolio_summary_viewed",
  "portfolio_attention_filter_applied",
  "portfolio_change_feed_viewed",
  "portfolio_domain_opened",
  "domain_group_created",
  "domain_group_updated",
  "domain_group_deleted",
  "domain_group_assignment_changed",
  "saved_view_created",
  "portfolio_import_previewed",
  "portfolio_import_confirmed",
  "portfolio_import_completed",
  "portfolio_import_failed",
  "portfolio_export_started",
  "portfolio_export_completed",
  "bulk_action_started",
  "bulk_action_completed",
  "agency_branding_updated",
  "agency_logo_uploaded",
  "agency_logo_removed",
  "agency_report_share_created",
  "agency_report_share_revoked",
  "plan_limit_reached_from_portfolio",
  // Notification Channels and Monitoring Reliability (Phase 10). No
  // notification body, title, domain name, feed token, feed URL,
  // notification ID, scan ID, timeline-event ID, user email, or Paddle
  // identifier is ever sent as a property — see
  // docs/analytics/PHASE_10_NOTIFICATION_EVENT_MODEL.md.
  "notifications_viewed",
  "notification_marked_read",
  "notifications_marked_all_read",
  "notification_filter_applied",
  "notification_deep_link_opened",
  "atom_feed_created",
  "atom_feed_regenerated",
  "atom_feed_revoked",
  "atom_feed_entitlement_blocked",
  "monitoring_paused_viewed",
  "monitoring_resume_started",
  "monitoring_resume_completed",
  // Analytics, Consent, Product Measurement and Private-Repository Exposure
  // Governance (Phase 13). Aggregate consent-choice counters only — no
  // cookie value, IP, user-agent, or any visitor identifier is ever sent as
  // a property. See docs/analytics/PRODUCT_EVENT_REGISTRY.md.
  "analytics_consent_granted",
  "analytics_consent_declined",
  "analytics_consent_changed",
  // Policy Observatory and Research Authority (Phase 16). Only page-view-
  // style beacons for public research surfaces — no corpus domain, research
  // study internal ID, or private filter value is ever sent as a property.
  // See docs/analytics/PHASE_16_OBSERVATORY_EVENT_MODEL.md.
  "observatory_viewed",
  "observatory_registry_viewed",
  "observatory_methodology_viewed",
  "research_index_viewed",
  "research_publication_viewed",
  // Customer Pilot and Commercial Validation (Phase 17). Never includes the
  // feedback comment text itself — only the controlled category — see
  // docs/pilot/PHASE_17_PILOT_DATA_MODEL_DECISION.md.
  "pilot_joined",
  "pilot_feedback_submitted",
  // CrawlPact Insights (Phase 1, 2026-09-30). Controlled dimensions only — `insight_id` (the
  // public slug), `category`, `destination_family`, `source_type`, `cta_variant`. Never a full
  // external URL, visitor identifier, audited domain, or report ID — see
  // docs/analytics/PRODUCT_EVENT_REGISTRY.md ("Insights").
  "insights_hub_viewed",
  "insight_viewed",
  "insight_audit_cta_clicked",
  "insight_related_content_clicked",
  "insight_source_clicked",
  // CrawlPact /compare/ (2026-10-03). Controlled dimensions only — `page_type`, `comparison_key`
  // (the public slug), `competitor_category`, `destination_type`, `source_type`, `cta_location`.
  // Never a URL, visitor identifier, audited domain or report ID — see
  // docs/analytics/PRODUCT_EVENT_REGISTRY.md ("Compare"). The audit start itself stays the
  // existing server-side `audit_started`; no duplicate compare-specific copy is recorded.
  "compare_hub_viewed",
  "compare_methodology_viewed",
  "comparison_viewed",
  "comparison_source_clicked",
  "comparison_related_content_clicked",
  "comparison_methodology_clicked",
  "comparison_sample_report_clicked",
  "comparison_audit_cta_clicked",
  // December 2026 policy workflows (Scenario Lab, Fix Packs, Baselines). Controlled dimensions
  // only — `surface` (public/app), `preset`, `state`, `outcome`, `plan`, `trigger`, counts. Never
  // raw policy text, paths, origins, scenario text or share tokens — see
  // docs/analytics/PRODUCT_EVENT_REGISTRY.md ("Policy workflows").
  "scenario_opened",
  "scenario_executed",
  "scenario_saved",
  "fix_pack_viewed",
  "fix_pack_copied",
  "fix_pack_validated",
  "baseline_approved",
  "baseline_live_verify_requested",
  "baseline_verify_matched",
  "baseline_verify_regressed",
  "baseline_verify_inconclusive",
  "monitoring_enabled_after_verify",
] as const;

export type ProductEventName = (typeof PRODUCT_EVENT_NAMES)[number];

/**
 * Self-identifying crawler user agents (Googlebot, bingbot, Applebot, ClaudeBot, AhrefsBot,
 * Baiduspider, Slurp...). Used to keep page-view-driven product events (`result_viewed` on
 * `/audit/<auditId>`) a count of people, not search-engine fetches: those result pages became
 * crawlable on 2026-09-29 (they stay `noindex`; robots.txt no longer blocks them — see
 * `pages/robots.txt.ts`). Best-effort on purpose: a crawler that spoofs a browser UA is counted,
 * exactly as it already was before.
 */
const CRAWLER_USER_AGENT = /bot\b|bot\/|crawler|spider|slurp|bingpreview|mediapartners-google/i;

export function isCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  return CRAWLER_USER_AGENT.test(userAgent ?? "");
}

export function isProductEventName(value: string): value is ProductEventName {
  return (PRODUCT_EVENT_NAMES as readonly string[]).includes(value);
}

/**
 * Phase 13 (docs/analytics/PRODUCT_EVENT_REGISTRY.md "Prohibited
 * properties"): a property KEY matching one of these patterns is rejected
 * regardless of event or value — a cheap, event-independent safety net that
 * doesn't require a bespoke schema per event (84 events exist; retrofitting
 * a full typed-contract system for all of them was judged a much larger,
 * separately-scoped effort — see the registry doc's "Typed properties"
 * section for what's covered today and what a full migration would need).
 * This catches the shape of a mistake (someone naming a property `email`,
 * `domain`, `url`, `token`, `ip`, etc.) even though it can't catch every
 * value that merely happens to look like PII in an otherwise-innocuous key.
 */
const PROHIBITED_PROPERTY_KEY_PATTERN =
  /email|domain|url|token|ip$|ipaddress|useragent|user_agent|password|secret|ssn|credit ?card/i;

export class ProhibitedAnalyticsPropertyError extends Error {
  constructor(readonly propertyKey: string) {
    super(`Analytics property "${propertyKey}" looks like it may contain PII and was rejected.`);
    this.name = "ProhibitedAnalyticsPropertyError";
  }
}

export async function trackEvent(
  db: Database,
  eventName: ProductEventName,
  fields: {
    userId?: string | null;
    anonymousId?: string | null;
    properties?: Record<string, string | number | boolean>;
    /**
     * Phase 3 (migration 0043): `'real'` unless the caller has request
     * headers to classify against — see `classifyRumSampleSource` in
     * `lib/rum.ts`, the same signal `rum_vitals` uses, shared so
     * "synthetic traffic" means one thing across both tables. Most of this
     * function's 30+ call sites fire from a server-side mutation with no
     * natural connection to a page load and are left at the default; the
     * one call site that fires directly off a page view
     * (`POST /api/analytics/track`, the only thing `AnalyticsBeacon` ever
     * calls) always passes this, since that is exactly the path a
     * Lighthouse/headless-browser run exercises — found live 2026-09-21.
     */
    sampleSource?: "real" | "synthetic";
  } = {},
): Promise<void> {
  if (fields.properties) {
    for (const key of Object.keys(fields.properties)) {
      if (PROHIBITED_PROPERTY_KEY_PATTERN.test(key)) {
        throw new ProhibitedAnalyticsPropertyError(key);
      }
    }
  }
  await db.insert(schema.productEvents).values({
    eventName,
    userId: fields.userId ?? null,
    anonymousId: fields.anonymousId ?? null,
    properties: fields.properties ? JSON.stringify(fields.properties) : null,
    sampleSource:
      fields.userId && fields.sampleSource !== "synthetic"
        ? // Internal test accounts and AppSumo reviewer accounts (any claimed review window) are
          // partner or QA activity, not customer engagement.
          sql`CASE WHEN EXISTS(SELECT 1 FROM users WHERE id=${fields.userId} AND is_internal_test=1)
            OR EXISTS(SELECT 1 FROM appsumo_licenses WHERE owner_id=${fields.userId} AND reviewer_until IS NOT NULL)
            THEN 'synthetic' ELSE 'real' END`
        : (fields.sampleSource ?? "real"),
    createdAt: new Date().toISOString(),
  });
}
