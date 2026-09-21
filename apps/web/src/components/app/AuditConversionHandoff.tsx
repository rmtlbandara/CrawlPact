import { useEffect, useState } from "react";
import { Alert, Button } from "@crawlpact/ui";
import { track } from "../../lib/analytics-client";

type CompleteResponse = {
  domainId: string;
  canonicalOrigin: string;
  baselineEstablished: boolean;
  baselineStrategy: "adopted" | "rerun" | null;
  scoreValue: number | null;
  monitoringEligible: boolean;
  warning: string | null;
};

type FailedConfirm = { message: string; code: string | null };

type MonitoringStep = "pending" | "saving" | "enabled" | "skipped" | "failed";

type Screen =
  | { step: "confirm" }
  | { step: "confirming" }
  | { step: "error"; failure: FailedConfirm }
  | {
      step: "result";
      result: CompleteResponse;
      monitoring: MonitoringStep;
      monitoringError: string | null;
    };

/**
 * The authenticated handoff step (Phase 5, prompt §14 onward): shown at /app/continue after a
 * viewer has signed in via a "Save and monitor" / "Save without monitoring" CTA click on an
 * anonymous report. Requires one explicit confirm click before doing anything mutating — see
 * docs/security/PHASE_05_AUDIT_CONVERSION_THREAT_REVIEW.md for why this never auto-fires on
 * mount. Monitoring is always a separate, explicit step after the save succeeds, regardless of
 * which CTA the visitor originally clicked.
 *
 * Phase 3 (activation continuity) — what this now does differently, and why:
 * - What it promises is decided by the viewer's real plan (`monitoringEligible`, computed
 *   server-side), never by which button they clicked: a free account is told up front that
 *   scheduled monitoring isn't included, instead of "prepares it for ongoing monitoring".
 * - "Enable monitoring" waits for the server. It used to flip the screen to "Monitoring enabled"
 *   and fire the analytics event before the request had run, and ignored the response — so a
 *   refused or failed request still showed success. Now the screen and the events follow the
 *   server's actual answer (the server records `domain_monitoring_enabled` itself, on a real
 *   change), and a failure is shown with a retry.
 * - A failed save is recoverable: at the saved-domain limit the server gives the link back, so the
 *   message says so and offers "Try again" once a slot is free.
 */
export function AuditConversionHandoff({
  continuationId,
  canonicalOrigin,
  intendedAction,
  monitoringEligible,
  planName,
}: {
  continuationId: string;
  canonicalOrigin: string;
  intendedAction: "save_and_monitor" | "save_only";
  /** Whether the signed-in account's plan includes scheduled monitoring (server-computed). */
  monitoringEligible: boolean;
  planName: string;
}) {
  const [screen, setScreen] = useState<Screen>({ step: "confirm" });

  useEffect(() => {
    // Fires once when the result screen with an eligible, successful save first appears.
    if (screen.step === "result" && screen.result.monitoringEligible && !screen.result.warning) {
      track("monitoring_setup_viewed");
    }
  }, [screen.step]);

  async function confirm() {
    setScreen({ step: "confirming" });
    try {
      const response = await fetch(`/api/audit/continuation/${continuationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const parsed = (await response.json()) as {
        ok: boolean;
        data?: CompleteResponse;
        error?: { message: string; code?: string };
      };
      if (!parsed.ok || !parsed.data) {
        setScreen({
          step: "error",
          failure: {
            message: parsed.error?.message ?? "This could not be completed. Please try again.",
            code: parsed.error?.code ?? null,
          },
        });
        return;
      }
      setScreen({
        step: "result",
        result: parsed.data,
        monitoring: "pending",
        monitoringError: null,
      });
    } catch {
      setScreen({
        step: "error",
        failure: { message: "This could not be completed. Please try again.", code: null },
      });
    }
  }

  function patchResult(update: { monitoring: MonitoringStep; monitoringError: string | null }) {
    setScreen((current) => (current.step === "result" ? { ...current, ...update } : current));
  }

  async function enableMonitoring(domainId: string) {
    patchResult({ monitoring: "saving", monitoringError: null });
    try {
      const response = await fetch(`/api/domains/${domainId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monitoringState: "active" }),
      });
      const parsed = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: { message: string };
      } | null;
      if (!response.ok || !parsed?.ok) {
        patchResult({
          monitoring: "failed",
          monitoringError:
            parsed?.error?.message ?? "Monitoring could not be turned on. Please try again.",
        });
        return;
      }
      // The server has already recorded `domain_monitoring_enabled` for this real change.
      patchResult({ monitoring: "enabled", monitoringError: null });
    } catch {
      patchResult({
        monitoring: "failed",
        monitoringError: "Monitoring could not be turned on. Please try again.",
      });
    }
  }

  function skipMonitoring() {
    // A genuine, explicit user decision with no server-side state change to hang an event on.
    track("monitoring_skipped");
    patchResult({ monitoring: "skipped", monitoringError: null });
  }

  if (screen.step === "confirm" || screen.step === "confirming") {
    return (
      <section className="rounded-panel border border-neutral-200 bg-white p-6">
        <h1 className="text-h2 text-neutral-950">Save {canonicalOrigin}?</h1>
        <p className="mt-3 text-body text-neutral-700">
          {monitoringEligible
            ? intendedAction === "save_and_monitor"
              ? "This saves the domain to your account. Right after saving, you'll choose whether to turn on scheduled monitoring."
              : "This saves the domain to your account without turning on monitoring."
            : `This saves the domain and its starting result to your account. Scheduled monitoring isn't included on your ${planName} plan — you can add it later by upgrading.`}{" "}
          Your public report stays available either way.
        </p>
        <div className="mt-5">
          <Button isLoading={screen.step === "confirming"} onClick={() => void confirm()}>
            Confirm and save
          </Button>
        </div>
      </section>
    );
  }

  if (screen.step === "error") {
    const { message, code } = screen.failure;
    const atLimit = code === "DOMAIN_LIMIT_REACHED";
    const linkGone = code === "AUDIT_CONTINUATION_INVALID";
    return (
      <section className="rounded-panel border border-neutral-200 bg-white p-6">
        <Alert
          tone="error"
          title={atLimit ? "Your plan's domain limit is reached" : "That didn't work"}
        >
          {message}
        </Alert>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {!linkGone && (
            <Button variant={atLimit ? "secondary" : "primary"} onClick={() => void confirm()}>
              Try again
            </Button>
          )}
          {linkGone && (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Check this link's status
            </Button>
          )}
          <a
            href="/app/domains"
            className="text-body font-medium text-brand-700 underline underline-offset-2"
          >
            Manage your domains
          </a>
          {atLimit && (
            <a
              href="/app/billing"
              className="text-body font-medium text-brand-700 underline underline-offset-2"
            >
              See plans
            </a>
          )}
        </div>
      </section>
    );
  }

  const { result, monitoring, monitoringError } = screen;
  const monitoringDecided = monitoring === "enabled" || monitoring === "skipped";

  return (
    <section className="flex flex-col gap-6">
      <section className="rounded-panel border border-neutral-200 bg-white p-6">
        <h1 className="text-h2 text-neutral-950">{result.canonicalOrigin} is saved</h1>
        {result.warning ? (
          <p className="mt-3 text-body text-neutral-700">{result.warning}</p>
        ) : (
          <p className="mt-3 text-body text-neutral-700">
            {result.baselineStrategy === "adopted"
              ? "Your original scan is now this domain's starting result."
              : "A fresh scan was run to establish this domain's starting result."}
            {result.scoreValue !== null && ` Current score: ${result.scoreValue}.`}
          </p>
        )}
      </section>

      {result.monitoringEligible && !result.warning && (
        <section className="rounded-panel border border-neutral-200 bg-white p-6">
          <h2 className="text-h3 text-neutral-950">Enable monitoring?</h2>
          <p className="mt-2 text-body text-neutral-700">
            CrawlPact will periodically re-check this domain and alert you if its AI crawler policy
            changes. Monitoring is off until you turn it on here, and you can turn it on or off at
            any time from the domain's page.
          </p>
          {monitoringError && (
            <div className="mt-3">
              <Alert tone="error" title="Monitoring wasn't turned on">
                {monitoringError}
              </Alert>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              isLoading={monitoring === "saving"}
              disabled={monitoring === "enabled" || monitoring === "skipped"}
              onClick={() => void enableMonitoring(result.domainId)}
            >
              {monitoring === "enabled"
                ? "Monitoring enabled"
                : monitoring === "failed"
                  ? "Try again"
                  : "Enable monitoring"}
            </Button>
            <Button
              variant="secondary"
              disabled={monitoring === "saving" || monitoringDecided}
              onClick={skipMonitoring}
            >
              {monitoring === "skipped" ? "Skipped" : "Not now"}
            </Button>
          </div>
        </section>
      )}

      {!result.monitoringEligible && !result.warning && (
        <section className="rounded-panel border border-neutral-200 bg-neutral-50 p-6">
          <h2 className="text-h3 text-neutral-950">Monitoring isn't included on your plan</h2>
          <p className="mt-2 text-body text-neutral-700">
            Your domain has been saved. Upgrading your plan adds scheduled re-checks and change
            alerts for it.
          </p>
          <a
            href="/app/billing"
            className="mt-3 inline-block text-body font-medium text-brand-700 underline underline-offset-2"
          >
            View plans
          </a>
        </section>
      )}

      {(monitoringDecided ||
        monitoring === "failed" ||
        result.warning ||
        !result.monitoringEligible) && (
        <a
          href={`/app/domains/${result.domainId}`}
          className="inline-flex h-11 w-fit items-center justify-center rounded-control bg-brand-600 px-4 text-body font-medium text-white hover:bg-brand-700"
        >
          Go to {result.canonicalOrigin}
        </a>
      )}
    </section>
  );
}
