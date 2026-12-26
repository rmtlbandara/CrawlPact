import { handle } from "@astrojs/cloudflare/handler";
import { createDb } from "@crawlpact/database";
import { runMonitoringCatchUp, runMonitoringSweep } from "./lib/monitoring";
import { emailDelivery } from "./lib/readiness/email";
import type { EmailBinding } from "./lib/readiness/email";
import { sendWeeklyDigests } from "./lib/readiness/digest";
import { runDueSchedules } from "./lib/readiness/reports";
import { deliverWebhook, dispatchOutbox, liveSend } from "./lib/readiness/webhooks";
import { runDataRetentionPurge } from "./lib/data-retention";
import { applyDueScheduledDowngrades } from "./lib/billing/scheduled-downgrades";
import {
  checkPaddleApiKey,
  recordPaddleKeyCheck,
  summarizePaddleKeyCheck,
} from "./lib/billing/paddle-key-health";
import { reconcileMissingPolicyChangeNotifications } from "./lib/notification-reconciliation";
import { evaluateOperationalAlerts } from "./lib/admin/operational-alerts";
import { runHistoryArchive } from "./lib/history-archive";
import { collectGrowthSnapshots } from "./lib/growth/collect";
import { resolveCanonicalRedirectTarget } from "./lib/route-registry";
import { classifyRequestOrigin, hasDistinctAppOrigin, toPublicUrl } from "./lib/origin";
import {
  classifyApiOwnership,
  isAppOnlyPagePath,
  isPublicOnlyPath,
  isSensitivePath,
} from "./lib/route-ownership";
import { LEGACY_REDIRECT_STATUS, resolveLegacyAppRedirectTarget } from "./lib/legacy-redirect";
import { readSessionToken } from "./lib/auth/session";
import { defaultEdgeCache, serveWithEdgeCache } from "./lib/edge-cache";
import { withVideoRange } from "./lib/video-range";

/**
 * Custom Worker entry point (ADR-0001). Delegates ordinary requests to
 * Astro's SSR handler and additionally exports `scheduled`, so the same
 * deployable Worker serves the public site, the same-origin API, and the
 * monitoring/retention/scheduled-plan-change cron trigger declared in
 * wrangler.jsonc, plus the hourly trigger described at runHourlyJobs.
 *
 * Monitoring (SRS §25, Step 15), data retention (SRS §34, Step 19), and
 * scheduled plan changes (Phase 6) are separate jobs recorded as separate
 * `scheduled_job_runs` rows, so a failure in one is never hidden by
 * another's success. Retention runs unconditionally — it's a
 * privacy/compliance job, not a scanning one, so it isn't gated behind
 * `AUDIT_ENGINE_ENABLED` the way monitoring is. Scheduled plan changes are
 * gated behind `BILLING_ENABLED` for the same reason monitoring is gated
 * behind `AUDIT_ENGINE_ENABLED` — no real Paddle call in an environment
 * that isn't wired for real billing.
 */
export default {
  fetch: fetchWithPreviewSearchIsolation,

  async scheduled(controller, env, ctx) {
    const db = createDb(env.DB);

    if (controller.cron !== DAILY_CRON) {
      ctx.waitUntil(runHourlyJobs(env, controller.cron, db));
      return;
    }

    ctx.waitUntil(runRetentionJob(env, controller.cron, db));

    // RISK-060 follow-up: verify the Worker's own Paddle API key daily (accepted, permissions,
    // expiry, exposure). Awaited by the alert evaluation below, so a bad key alerts the same day.
    const paddleKeyCheck =
      env.BILLING_ENABLED === "true"
        ? runPaddleApiKeyCheckJob(env, controller.cron, db)
        : Promise.resolve();

    if (env.BILLING_ENABLED === "true") {
      ctx.waitUntil(runScheduledDowngradesJob(env, controller.cron, db));
    }

    if (env.AUDIT_ENGINE_ENABLED === "true") {
      const schedulerPaused = await isSchedulerPaused(env.DB);
      // SRS §28.17: maintenance mode independently pauses scheduled scans,
      // on top of (not instead of) Step 7's incident-specific scheduler
      // pause — either flag alone is enough to skip this sweep.
      const maintenanceMode = await isMaintenanceMode(env.DB);
      if (schedulerPaused || maintenanceMode) {
        await env.DB.prepare(
          "INSERT INTO scheduled_job_runs (job_name, cron_expression, status, error_summary, started_at, completed_at) VALUES (?, ?, 'completed', ?, ?, ?)",
        )
          .bind(
            "monitoring_sweep",
            controller.cron,
            maintenanceMode
              ? "Skipped: maintenance mode is active (SRS §28.17)."
              : "Skipped: scheduled monitoring is globally paused (SRS §28.10).",
            new Date().toISOString(),
            new Date().toISOString(),
          )
          .run();
      } else {
        ctx.waitUntil(runMonitoringJob(env, controller.cron, db));
      }

      // Phase 10: a bounded, independent recovery pass for any policy-change
      // notification that failed to be created after its underlying
      // domain_change_event already committed (§16, §28). Deliberately its
      // own job/try/catch/scheduled_job_runs row, and deliberately NOT
      // gated behind schedulerPaused/maintenanceMode — it only reads
      // already-committed history and repairs missing notifications, it
      // never triggers a scan, so a notification-reconciliation failure can
      // never stop monitoring and a monitoring pause can never stop
      // reconciliation.
      ctx.waitUntil(runNotificationReconciliationJob(env, controller.cron, db));
    }

    // Phase 14: internal-only, deduplicated operational alerting (never a
    // public incident, never a third-party paging call). Runs on the same
    // daily cadence as the jobs above rather than its own trigger — it only
    // reads already-committed state (job runs, security events, webhook
    // events, monitoring backlog), so there is no separation-principle
    // reason (docs/operations/PHASE_14_SCHEDULED_JOB_ISOLATION_DECISION.md)
    // to give it a dedicated schedule. A failure here is logged, never
    // fatal to the Worker or to any other job.
    ctx.waitUntil(
      paddleKeyCheck
        .catch(() => undefined)
        .then(() => evaluateOperationalAlerts(db, env.DB, env.AGENCY_LOGOS))
        .catch((error) => {
          console.error("evaluateOperationalAlerts failed:", error);
        }),
    );

    // Phase 1 (Growth Control Plane): daily persistence of Search
    // Console/GA4/CrUX aggregates (lib/growth/collect.ts), replacing the
    // request-time-only diagnostic. Unconditional like the retention job
    // above — every Google config value is simply "not_configured" on
    // Preview (Production-only vars, see wrangler.jsonc) or before secrets
    // are set, which `collectGrowthSnapshots` already reports as a normal,
    // non-error per-provider status rather than a job failure.
    ctx.waitUntil(runGrowthCollectionJob(env, controller.cron));
  },
} satisfies ExportedHandler<Env>;

/** Everything written before the hourly trigger existed belongs to this one. wrangler.jsonc. */
const DAILY_CRON = "0 3 * * *";

/**
 * Hourly work (ADR-0014): due client reports, sites the daily sweep left over, then outbound
 * deliveries, so an event leaves in the run that created it, then the history archive step when it
 * is switched on. One row per hour records them all,
 * and one failing part never stops the next.
 */
async function runHourlyJobs(
  env: Env,
  cron: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const name = "hourly_jobs";
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, name, cron, startedAt);
  const notes: string[] = [];
  let failed = false;
  const part = async <T>(label: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (error) {
      failed = true;
      console.error(`${name}: ${label} failed`, { error });
      notes.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };
  const maintenance = await isMaintenanceMode(env.DB);
  if (maintenance) notes.push("Skipped: maintenance mode is active.");
  const reports = maintenance ? null : await part("reports", () => runDueSchedules(db));
  const digests = maintenance ? null : await part("digests", () => sendWeeklyDigests(db));
  const scans =
    maintenance || env.AUDIT_ENGINE_ENABLED !== "true" || (await isSchedulerPaused(env.DB))
      ? null
      : await part("scans", () => runMonitoringCatchUp(db));
  const send = liveSend(db);
  const outbox = maintenance
    ? null
    : await part("outbox", () =>
        dispatchOutbox(db, {
          webhook: (d, row, interrupted) => deliverWebhook(d, row, send, interrupted),
          email: emailDelivery(env.EMAIL, env.REPORT_EMAIL_FROM),
        }),
      );
  const history = maintenance
    ? null
    : await part("history", () => runHistoryArchive(db, env.HISTORY_ARCHIVE));
  if (history) {
    notes.push(
      `history_${history.mode}=${history.batches} rows=${history.rows} failed=${history.failed}`,
    );
    if (history.failed) failed = true;
  }
  if (reports) notes.push(`reports_due=${reports.due} reports_prepared=${reports.prepared}`);
  if (digests?.sent) notes.push(`weekly_digests=${digests.sent}`);
  if (outbox) notes.push(`sent=${outbox.sent} retried=${outbox.retried} stopped=${outbox.stopped}`);
  await finishJobRun(env, runId, name, cron, startedAt, {
    status: failed ? "completed_with_errors" : "completed",
    domainsSelected: scans?.domainsSelected,
    scansCreated: scans?.domainsSelected,
    scansCompleted: scans?.scansCompleted,
    scansFailed: scans?.scansFailed,
    errorSummary: notes.join(" "),
  });
}

// Phase 14: each job now writes a "running" row before doing any work, and
// updates that same row on completion/failure, instead of a single post-hoc
// INSERT. This is what actually makes `detectSchedulerAnomalies`'s
// stuck/overlapping detection (lib/admin/scheduler.ts) able to observe
// anything real — previously no code path ever wrote a "running" row, so a
// Worker that died mid-job (CPU limit, uncaught exception outside the
// try/catch, eviction) left no trace at all, and "stuck"/"overlapping" were
// unreachable against real data. See docs/operations/PHASE_14_STATUS_OPERATIONS_BASELINE.md.
async function startJobRun(
  env: Env,
  jobName: string,
  cronExpression: string,
  startedAt: string,
): Promise<number | null> {
  const result = await env.DB.prepare(
    "INSERT INTO scheduled_job_runs (job_name, cron_expression, status, started_at) VALUES (?, ?, 'running', ?)",
  )
    .bind(jobName, cronExpression, startedAt)
    .run();
  return typeof result.meta.last_row_id === "number" ? result.meta.last_row_id : null;
}

async function finishJobRun(
  env: Env,
  runId: number | null,
  jobName: string,
  cronExpression: string,
  startedAt: string,
  fields: {
    status: "completed" | "completed_with_errors" | "failed";
    domainsSelected?: number;
    scansCreated?: number;
    scansCompleted?: number;
    scansFailed?: number;
    errorSummary?: string;
  },
): Promise<void> {
  const completedAt = new Date().toISOString();
  if (runId !== null) {
    await env.DB.prepare(
      "UPDATE scheduled_job_runs SET status = ?, domains_selected = ?, scans_created = ?, scans_completed = ?, scans_failed = ?, error_summary = ?, completed_at = ? WHERE id = ?",
    )
      .bind(
        fields.status,
        fields.domainsSelected ?? 0,
        fields.scansCreated ?? 0,
        fields.scansCompleted ?? 0,
        fields.scansFailed ?? 0,
        fields.errorSummary ?? null,
        completedAt,
        runId,
      )
      .run();
    return;
  }
  // The pre-flight INSERT itself failed to return a usable row id (should
  // not happen in practice, but never silently drop the completion record)
  // — fall back to a fresh row rather than losing this job run entirely.
  await env.DB.prepare(
    "INSERT INTO scheduled_job_runs (job_name, cron_expression, status, domains_selected, scans_created, scans_completed, scans_failed, error_summary, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      jobName,
      cronExpression,
      fields.status,
      fields.domainsSelected ?? 0,
      fields.scansCreated ?? 0,
      fields.scansCompleted ?? 0,
      fields.scansFailed ?? 0,
      fields.errorSummary ?? null,
      startedAt,
      completedAt,
    )
    .run();
}

async function runMonitoringJob(
  env: Env,
  cronExpression: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "monitoring_sweep", cronExpression, startedAt);
  try {
    const result = await runMonitoringSweep(db);
    await finishJobRun(env, runId, "monitoring_sweep", cronExpression, startedAt, {
      status: "completed",
      domainsSelected: result.domainsSelected,
      scansCreated: result.domainsSelected,
      scansCompleted: result.scansCompleted,
      scansFailed: result.scansFailed,
    });
  } catch (error) {
    await finishJobRun(env, runId, "monitoring_sweep", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runNotificationReconciliationJob(
  env: Env,
  cronExpression: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "notification_reconciliation", cronExpression, startedAt);
  try {
    const result = await reconcileMissingPolicyChangeNotifications(db, new Date());
    await finishJobRun(env, runId, "notification_reconciliation", cronExpression, startedAt, {
      status: "completed",
      errorSummary: `scanned=${result.scanned} created=${result.created}`,
    });
  } catch (error) {
    await finishJobRun(env, runId, "notification_reconciliation", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runPaddleApiKeyCheckJob(
  env: Env,
  cronExpression: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "paddle_api_key_check", cronExpression, startedAt);
  try {
    const result = await checkPaddleApiKey({
      PADDLE_API_KEY: env.PADDLE_API_KEY,
      PADDLE_ENVIRONMENT: env.PADDLE_ENVIRONMENT,
    });
    await recordPaddleKeyCheck(db, env.PADDLE_ENVIRONMENT, result);
    // "completed" means the check ran and its outcome is recorded; a bad key is reported through
    // operational alerts (billing.paddle_api_key_*), not as a failed job.
    await finishJobRun(env, runId, "paddle_api_key_check", cronExpression, startedAt, {
      status: "completed",
      errorSummary: summarizePaddleKeyCheck(result),
    });
  } catch (error) {
    await finishJobRun(env, runId, "paddle_api_key_check", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runScheduledDowngradesJob(
  env: Env,
  cronExpression: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "scheduled_plan_changes", cronExpression, startedAt);
  try {
    const result = await applyDueScheduledDowngrades(db, {
      PADDLE_API_KEY: env.PADDLE_API_KEY,
      PADDLE_ENVIRONMENT: env.PADDLE_ENVIRONMENT,
    });
    await finishJobRun(env, runId, "scheduled_plan_changes", cronExpression, startedAt, {
      status: "completed",
      errorSummary: `applied=${result.applied} failed=${result.failed}`,
    });
  } catch (error) {
    await finishJobRun(env, runId, "scheduled_plan_changes", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runRetentionJob(
  env: Env,
  cronExpression: string,
  db: ReturnType<typeof createDb>,
): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "data_retention_purge", cronExpression, startedAt);
  try {
    const result = await runDataRetentionPurge(db, new Date(), {
      agencyLogosBucket: env.AGENCY_LOGOS,
      historyBucket: env.HISTORY_ARCHIVE,
    });
    // Phase 11 (Stage 11D): a per-category failure no longer aborts the
    // whole job (see data-retention.ts's failure-isolation doc comment) —
    // reflect that honestly rather than always recording "completed". A
    // backlog that hit its per-run chunk cap is expected, bounded, normal
    // operation (it resolves itself over the next few runs), not an error,
    // so it's noted in the summary text but doesn't change the status.
    const errorDetail = Object.entries(result.categories)
      .filter(([, c]) => c.error !== null)
      .map(([name, c]) => `${name}:${c.error}`)
      .join("; ");
    await finishJobRun(env, runId, "data_retention_purge", cronExpression, startedAt, {
      status: result.hasErrors ? "completed_with_errors" : "completed",
      errorSummary:
        `anonymous_scans=${result.anonymousScansDeleted} domain_scans=${result.domainScansDeleted} accounts=${result.accountsPurged} entitlements_expired=${result.entitlementsExpired} expired_continuations=${result.expiredContinuationsDeleted} orphaned_snapshot_blobs=${result.categories.orphaned_snapshot_blobs.affected} orphaned_evaluation_blobs=${result.categories.orphaned_evaluation_blobs.affected} orphaned_agency_logos=${result.orphanedAgencyLogosDeleted} security_events=${result.securityEventsDeleted} read_notifications=${result.readNotificationsDeleted}` +
        (result.hasBacklog ? " backlog_remaining=true" : "") +
        (errorDetail ? ` errors=[${errorDetail}]` : ""),
    });
  } catch (error) {
    await finishJobRun(env, runId, "data_retention_purge", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function runGrowthCollectionJob(env: Env, cronExpression: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const runId = await startJobRun(env, "growth_collection", cronExpression, startedAt);
  try {
    const summary = await collectGrowthSnapshots(env.DB, {
      serviceAccountJson: env.GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON,
      ga4PropertyId: env.GOOGLE_GA4_PROPERTY_ID,
      searchConsoleSiteUrl: env.GOOGLE_SEARCH_CONSOLE_SITE_URL,
      cruxApiKey: env.CRUX_API_KEY,
      cruxOrigin: env.CRUX_ORIGIN,
    });
    const describe = (result: { status: string; rowsWritten?: number }) =>
      result.status === "ok" ? `ok(${result.rowsWritten})` : result.status;
    await finishJobRun(env, runId, "growth_collection", cronExpression, startedAt, {
      status: "completed",
      errorSummary: `data_date=${summary.dataDate} gsc=${describe(summary.searchConsole)} ga4=${describe(summary.ga4)} crux=${describe(summary.crux)}`,
    });
  } catch (error) {
    await finishJobRun(env, runId, "growth_collection", cronExpression, startedAt, {
      status: "failed",
      errorSummary: error instanceof Error ? error.message : String(error),
    });
  }
}

async function isSchedulerPaused(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT value FROM runtime_configuration WHERE key = 'scheduler_paused'")
    .first();
  return (row as { value: string } | null)?.value === "true";
}

async function isMaintenanceMode(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT value FROM runtime_configuration WHERE key = 'maintenance_mode'")
    .first();
  return (row as { value: string } | null)?.value === "true";
}

const SAFE_METHODS = new Set(["GET", "HEAD"]);

/**
 * The real canonical destination for `pathname`, given the broader
 * (prerendered + SSR + literal-alias) coverage `run_worker_first` requires
 * once it intercepts document requests before static-asset dispatch. Falls
 * back to `pathname` unchanged when it's already canonical (or isn't a
 * route this registry recognizes at all) — see
 * `resolveCanonicalRedirectTarget`'s doc comment.
 */
function canonicalPublicPath(pathname: string): string {
  return resolveCanonicalRedirectTarget(pathname) ?? pathname;
}

/**
 * Rewrites `request` to a new pathname, preserving method, headers, query
 * string, and body untouched. Used only for the one deliberate internal
 * rewrite this Worker performs (see `handleHostBoundary`'s doc comment) —
 * never driven by anything client-controllable beyond the Host header that
 * already decided *whether* to rewrite in the first place.
 */
function rewritePathname(request: Request, pathname: string): Request {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url.toString(), request);
}

function notFound(): Response {
  return new Response("Not Found", { status: 404 });
}

/**
 * Phase 2 of the app-subdomain migration (ADR-0010,
 * `docs/baseline/2026-09-09-app-subdomain-phase1/CLOUDFLARE_HOST_BOUNDARY_DESIGN.md`):
 * the Worker-level enforcement that makes "reaching the Worker" insufficient
 * to become a trusted CrawlPact origin. Runs before `handle()` — i.e. before
 * any Astro routing or Workers Assets lookup — for every request this
 * function's `run_worker_first` configuration intercepts (see
 * `wrangler.jsonc`'s production `assets.run_worker_first` array and the
 * pre-existing preview `run_worker_first: true`).
 *
 * Five decisions, always in this order:
 *
 * 1. **Unknown host + sensitive path → fail closed.** A request whose Host
 *    doesn't match any currently configured trusted origin (`lib/origin.ts`)
 *    — an unattached hostname, a stray `*.workers.dev` request, a typo —
 *    must never be allowed to reach `/sign-in`, `/app*`, `/admin*`, or
 *    `/api/*`. This does not affect public marketing content: an unknown
 *    host requesting a public page still gets it, unchanged from today,
 *    since there is no security boundary to enforce there.
 * 1a. **Public surface + APP_ONLY page → redirect or reject (Phase 4).**
 *    The other half of the symmetric boundary Phase 2 deliberately left
 *    open for the migration-compatibility window: `crawlpact.com/sign-in`,
 *    `/app`, `/app/**`, `/admin`, `/admin/**` no longer render application
 *    HTML on the apex. GET/HEAD permanently redirect (308 since Stage B, see
 *    `legacy-redirect.ts`) to the exact app-host
 *    equivalent, preserving path (no `/app` de-prefixing — see
 *    `route-ownership.ts`'s `isAppOnlyPagePath` doc comment) and an
 *    allowlisted query for `/sign-in` specifically. Every other method
 *    fails closed (404) rather than being replayed cross-origin — the
 *    Wrong-Host Policy never turns a mutation into a cross-origin request,
 *    symmetric with the app-surface case below. Gated on
 *    `hasDistinctAppOrigin()`: local single-origin dev legitimately sets
 *    `PUBLIC_APP_URL` equal to `PUBLIC_SITE_URL`, under which every request
 *    classifies as `"public"` (`classifyOrigin` checks the public origin
 *    first) — an ungated redirect there would target the *same* URL,
 *    looping forever. Found by CI (`ERR_TOO_MANY_REDIRECTS`) the first time
 *    this ran against the real local/CI config, not by local testing.
 * 1b. **Either surface + wrong-host `/api/*` → reject (Phase 4).** An
 *    `APP_ONLY` API reached on the public apex, or a `PUBLIC_ONLY`/
 *    `SERVER_TO_SERVER_PUBLIC` API reached on the app host, is rejected
 *    (404) outright — never proxied, never CORS-forwarded, never replayed.
 *    `SHARED_SAME_ORIGIN_SURFACE` (`/api/analytics/track`) is deliberately
 *    exempt: it is same-origin-callable from *either* host by design (see
 *    `route-ownership.ts`'s `classifyApiOwnership`). An API path this
 *    registry doesn't recognize (`"UNKNOWN"`) is left untouched by this
 *    check — `route-ownership.test.ts` asserts no real route is ever
 *    actually `"UNKNOWN"`, so this is a defined-empty case, not a
 *    fail-open gap in practice.
 * 2. **App surface `/` → the existing app entry point, or a public shell.**
 *    `app.crawlpact.com/` must render the authenticated dashboard for an
 *    already-signed-in visitor, never the public homepage — but the public
 *    homepage *is* `/` in this build. Phase 2 rewrote `/` straight to
 *    `/app` unconditionally; Phase 3 (2026-09-10, owner decision,
 *    docs/baseline/2026-09-09-app-subdomain-phase3/) found that
 *    unconditional rewrite is itself the reason Paddle's own automated
 *    checkout-domain review reported it "could not reach"
 *    `app.crawlpact.com`: an anonymous visitor (no session cookie — every
 *    real crawler/reviewer) got silently routed to `/app`, which then
 *    redirects to `/sign-in`, a bare auth form with no product
 *    description or policy links Paddle's own review checklist requires.
 *    This branch now checks for the mere *presence* of a session cookie
 *    (`readSessionToken` — a `Request`-header read, no DB round-trip) to
 *    decide the rewrite target: present → `/app` as before (unchanged for
 *    every real signed-in visitor; an expired/invalid cookie still reaches
 *    `/app`'s own real session check and redirects to `/sign-in` exactly as
 *    before); absent → `/app-shell`, a new, genuinely public, unauthenticated
 *    landing page (200, no redirect) carrying the product description and
 *    Terms/Privacy/Refund links Paddle needs, reachable in a single hop.
 *    Every other app-host path (`/sign-in`, `/app/**`, `/admin/**`,
 *    `/api/**`) already resolves correctly without a rewrite, because those
 *    pages already live at those exact paths. Phase 1's ADR-0010
 *    deliberately left full URL de-prefixing (`/domains` instead of
 *    `/app/domains`) undecided rather than mandating it — Phase 2 does not
 *    implement it; see `PHASE_2_COMPLETION_REPORT.md` for that scope
 *    decision.
 * 3. **App surface + public-only path → redirect or reject.** The hard gate:
 *    `app.crawlpact.com/about/` must never render the public About page.
 *    GET/HEAD permanently redirect (308) to the canonical public URL,
 *    preserving path and query; every other method is rejected outright
 *    (404) rather than replayed against the public origin — the Wrong-Host
 *    Policy never turns a mutation into a cross-origin request.
 *
 * The Phase 2/3 migration-compatibility window (`crawlpact.com` continuing
 * to serve `/sign-in`/`/app/**`/`/admin/**` directly, alongside the app
 * host) ended with Phase 4's controlled production cutover (1a/1b above) —
 * see `docs/baseline/2026-09-14-app-subdomain-phase4/` for the health-gated
 * rollout evidence. The Paddle webhook (`/api/billing/webhook`) and `/pay`
 * remain apex-only exactly as ADR-0010 always specified; 1b enforces the
 * webhook side of that (rejecting it on the app host) rather than relying
 * on convention alone.
 *
 * This function also retains its original Phase 20 responsibility: on
 * preview, it stamps `X-Robots-Tag: noindex` on every response and
 * reimplements the canonical trailing-slash redirect that `run_worker_first`
 * bypasses at the edge (`_redirects`/`html_handling` never run for an
 * asset-matched path once the Worker's own internal asset lookup handles it
 * — verified locally, 2026-09-07). Phase 2 generalizes that trailing-slash
 * reimplementation to production too, since production's own
 * `run_worker_first` array now intercepts the same prerendered paths. Found
 * live, 2026-09-09 (real Custom Domain attachment validation): this
 * reimplementation was itself incomplete — it only recognized a prerendered
 * page's bare path, not a real Static Assets alias of it
 * (`/about/index.html`, `/about.html`, ...), which is exactly as capable of
 * bypassing this whole boundary as the bare form is. `canonicalPublicPath`
 * and the trailing-slash check below both now go through
 * `resolveCanonicalRedirectTarget` (`route-registry.ts`), the single place
 * that recognizes every alias shape for a route this registry actually
 * owns — see that function's doc comment.
 */
export async function fetchWithPreviewSearchIsolation(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  const surface = classifyRequestOrigin(request);

  if (surface === "unknown" && isSensitivePath(url.pathname)) {
    return notFound();
  }

  // Phase 4, 1b: wrong-host /api/* rejection, checked before any
  // surface-specific page logic below and regardless of which surface the
  // request arrived on — an APP_ONLY API must never respond on the public
  // apex, and a PUBLIC_ONLY/SERVER_TO_SERVER_PUBLIC API must never respond
  // on the app host. SHARED_SAME_ORIGIN_SURFACE and "UNKNOWN" are
  // deliberately not touched here (see this function's doc comment).
  if (surface === "public" || surface === "app") {
    const apiOwnership = classifyApiOwnership(url.pathname);
    const wrongHostApi =
      (surface === "public" && hasDistinctAppOrigin() && apiOwnership === "APP_ONLY") ||
      (surface === "app" &&
        (apiOwnership === "PUBLIC_ONLY" || apiOwnership === "SERVER_TO_SERVER_PUBLIC"));
    if (wrongHostApi) {
      return notFound();
    }
  }

  let effectiveRequest = request;

  if (surface === "public" && hasDistinctAppOrigin() && isAppOnlyPagePath(url.pathname)) {
    // Phase 4, 1a: the apex no longer serves APP_ONLY pages directly — see
    // this function's doc comment and `legacy-redirect.ts`.
    if (!SAFE_METHODS.has(request.method)) {
      return notFound();
    }
    const target = resolveLegacyAppRedirectTarget(url.pathname, url.search);
    return Response.redirect(target, LEGACY_REDIRECT_STATUS);
  }

  if (surface === "app") {
    if (url.pathname === "/") {
      effectiveRequest = rewritePathname(
        request,
        readSessionToken(request) ? "/app" : "/app-shell",
      );
    } else if (isPublicOnlyPath(url.pathname)) {
      if (!SAFE_METHODS.has(request.method)) {
        return notFound();
      }
      const target = new URL(toPublicUrl(canonicalPublicPath(url.pathname), url.search));
      return Response.redirect(target.toString(), 308);
    }
  }

  const effectiveUrl = new URL(effectiveRequest.url);
  if (SAFE_METHODS.has(request.method)) {
    const canonicalTarget = resolveCanonicalRedirectTarget(effectiveUrl.pathname);
    if (canonicalTarget) {
      const target = new URL(canonicalTarget, url.origin);
      target.search = url.search;
      return Response.redirect(target.toString(), 301);
    }
  }

  // RISK-008: a repeat anonymous read of a public page that declared itself
  // shareable (`Cache-Control: public, max-age=N`) is served from the edge
  // cache instead of being rendered again. See lib/edge-cache.ts.
  const response = await withVideoRange(
    effectiveRequest,
    await serveWithEdgeCache(effectiveRequest, surface, ctx, defaultEdgeCache(), () =>
      handle(effectiveRequest, env, ctx),
    ),
  );
  if (env.PUBLIC_APP_ENV !== "preview") {
    return response;
  }
  const isolated = new Response(response.body, response);
  isolated.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  return isolated;
}

type Env = {
  DB: D1Database;
  AUDIT_ENGINE_ENABLED: string;
  BILLING_ENABLED: string;
  PADDLE_API_KEY: string;
  PADDLE_ENVIRONMENT: "sandbox" | "production";
  AGENCY_LOGOS: R2Bucket;
  HISTORY_ARCHIVE?: R2Bucket;
  EMAIL?: EmailBinding;
  REPORT_EMAIL_FROM?: string;
  PUBLIC_APP_ENV: string;
  GOOGLE_ANALYTICS_SERVICE_ACCOUNT_JSON?: string;
  GOOGLE_GA4_PROPERTY_ID?: string;
  GOOGLE_SEARCH_CONSOLE_SITE_URL?: string;
  CRUX_API_KEY?: string;
  CRUX_ORIGIN?: string;
};
