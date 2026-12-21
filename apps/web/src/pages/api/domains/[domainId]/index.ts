import type { APIRoute } from "astro";
import { ApiError, ok, updateDomainRequestSchema } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import {
  getOwnedDomainAsSavedDomain,
  setDomainMonitoring,
  softDeleteDomain,
  updateDomain,
} from "../../../../lib/domains";
import { getPlan } from "../../../../lib/plan";
import { trackEvent } from "../../../../lib/analytics";
import { getOwnedGroup } from "../../../../lib/groups";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import { getActiveBaseline } from "../../../../lib/policy/baselines";

export const prerender = false;

function requireDomainId(domainId: string | undefined): string {
  if (!domainId) throw new ApiError("VALIDATION_FAILED", "Missing domain id.");
  return domainId;
}

/** GET /api/domains/:domainId — a single saved domain owned by the caller. */
export const GET: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domainId = requireDomainId(params.domainId);

    const domain = await getOwnedDomainAsSavedDomain(db, user.id, domainId);
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");

    return jsonResponse(ok(domain, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/** PATCH /api/domains/:domainId — update display name, group, preset, monitoring state, or notes. */
export const PATCH: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domainId = requireDomainId(params.domainId);

    const body = await request.json().catch(() => {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    });
    const parsed = updateDomainRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("VALIDATION_FAILED", "Invalid update.", { issues: parsed.error.issues });
    }

    if (parsed.data.groupId) {
      const group = await getOwnedGroup(db, user.id, parsed.data.groupId);
      if (!group) throw new ApiError("VALIDATION_FAILED", "This group does not exist.");
    }

    // Monitoring first, and on its own path: switching it on must consult the owner's *current*
    // plan (see setDomainMonitoring) and can be refused, and a refusal must not leave the other
    // fields in the same request half-applied.
    const { monitoringState, ...otherFields } = parsed.data;
    let monitoring: { state: "active" | "paused"; frequency: string } | null = null;
    if (monitoringState !== undefined) {
      const plan = await getPlan(db, user.planId, user.id);
      const switched = await setDomainMonitoring(
        db,
        user.id,
        domainId,
        monitoringState,
        plan.monitoringFrequency,
      );
      if (!switched.ok) {
        if (switched.reason === "not_found") {
          throw new ApiError("NOT_FOUND", "This domain does not exist.");
        }
        throw new ApiError(
          "MONITORING_NOT_INCLUDED",
          `Scheduled monitoring isn't included on your ${plan.name} plan. Upgrade to turn it on for this domain.`,
        );
      }
      monitoring = { state: switched.monitoringState, frequency: switched.monitoringFrequency };
      // Server-side, on a real change only: these two events were in the catalog but fired
      // nowhere, and the client-side `monitoring_enabled` fired before the request had even
      // succeeded. This is the one truthful "monitoring was switched" fact.
      if (switched.changed) {
        await trackEvent(
          db,
          switched.monitoringState === "active"
            ? "domain_monitoring_enabled"
            : "domain_monitoring_disabled",
          { userId: user.id, properties: { plan: plan.id } },
        );
        // Policy workflows funnel: monitoring switched on for a domain whose intended
        // policy was already approved (scheduled scans then re-verify the baseline).
        if (switched.monitoringState === "active" && (await getActiveBaseline(db, domainId))) {
          await trackEvent(db, "monitoring_enabled_after_verify", {
            userId: user.id,
            properties: { plan: plan.id },
          });
        }
      }
    }

    if (Object.keys(otherFields).length > 0) {
      const result = await updateDomain(db, user.id, domainId, otherFields);
      if (!result.ok) {
        throw new ApiError(
          result.reason === "not_found" ? "NOT_FOUND" : "VALIDATION_FAILED",
          result.reason === "not_found" ? "This domain does not exist." : "Unknown policy preset.",
        );
      }
    }

    return jsonResponse(
      ok(
        {
          updated: true,
          ...(monitoring
            ? { monitoringState: monitoring.state, monitoringFrequency: monitoring.frequency }
            : {}),
        },
        requestId,
      ),
      200,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/** DELETE /api/domains/:domainId — stop tracking a domain (soft delete; historical scans are kept). */
export const DELETE: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domainId = requireDomainId(params.domainId);

    const deleted = await softDeleteDomain(db, user.id, domainId);
    if (!deleted) throw new ApiError("NOT_FOUND", "This domain does not exist.");

    return jsonResponse(ok({ deleted: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
