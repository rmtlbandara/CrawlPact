/// <reference types="astro/client" />

/**
 * Cloudflare bindings and vars for this Worker (apps/web/wrangler.jsonc).
 * Astro v6+ / @astrojs/cloudflare no longer expose these via
 * `Astro.locals.runtime.env` (that getter now throws, on purpose, to force
 * migration) — read them via `import { env } from "cloudflare:workers"`
 * instead, typed through this `Cloudflare.Env` augmentation. See
 * apps/web/src/pages/api/audit/index.ts for the pattern.
 */
type CloudflareRuntimeEnv = {
  DB: D1Database;
  AGENCY_LOGOS: R2Bucket;
  /** Private bucket for archived scan evidence (migration 0058). */
  HISTORY_ARCHIVE?: R2Bucket;
  PUBLIC_APP_ENV: "local" | "preview" | "production";
  PUBLIC_SITE_URL: string;
  // Reserved for Phase 2 of the app-subdomain migration (ADR-0010) — not
  // read anywhere yet.
  PUBLIC_APP_URL?: string;
  SESSION_SIGNING_SECRET: string;
  ABUSE_MONITORING_SECRET: string;
  WEBAUTHN_RP_ID: string;
  GOOGLE_CLIENT_ID: string;
  APPSUMO_STAGE?: "setup" | "test" | "live";
  /** Whole days (1-30) an ordinary account may hold a claimed AppSumo test license. Unset: off. */
  APPSUMO_REVIEWER_ACCESS_DAYS?: string;
  APPSUMO_PRIVATE_KEY?: string;
  APPSUMO_CLIENT_ID?: string;
  APPSUMO_CLIENT_SECRET?: string;
  APPSUMO_PLAN_NAMES?: string;
  PADDLE_API_KEY: string;
  PADDLE_ENVIRONMENT: "sandbox" | "production";
  PADDLE_WEBHOOK_SECRET: string;
  PADDLE_PRICE_ID_SOLO: string;
  PADDLE_PRICE_ID_PRO: string;
  PADDLE_PRICE_ID_AGENCY: string;
  PUBLIC_PADDLE_CLIENT_TOKEN: string;
  BILLING_ENABLED: string;
  AUDIT_ENGINE_ENABLED: string;
  // Read-only Google Search Console / GA4 / CrUX integration
  // (docs/deployment/CLOUDFLARE_CONFIGURATION.md). Production-only for now —
  // Preview has no credentials for this integration yet, and it must never
  // be treated as required: `../lib/admin/google-insights.ts` reports
  // "not_configured" per service when any of these are absent rather than
  // failing the request.
  GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON?: string;
  CRUX_API_KEY?: string;
  GOOGLE_GA4_PROPERTY_ID?: string;
  GOOGLE_SEARCH_CONSOLE_SITE_URL?: string;
  CRUX_ORIGIN?: string;
  REPORT_EMAIL_FROM?: string;
};

declare namespace Cloudflare {
  // An interface (not a type alias) is required here so this augments the
  // ambient `Cloudflare` namespace via declaration merging.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Env extends CloudflareRuntimeEnv {}
}

declare namespace App {
  interface Locals {
    requestId: string;
    /** Set only by /embed/: the exact origins that may frame this response. */
    frameAncestors?: string[];
  }
}
