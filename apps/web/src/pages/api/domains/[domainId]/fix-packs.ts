import type { APIRoute } from "astro";
import { ApiError, fixPackGenerateRequestSchema, ok } from "@crawlpact/core";
import { createDb } from "@crawlpact/database";
import { canonicalJson, sha256Hex } from "@crawlpact/policy";
import { getEnv } from "../../../../lib/env";
import { requireSession } from "../../../../lib/auth/require-session";
import { getOwnedDomain } from "../../../../lib/domains";
import { getPlan } from "../../../../lib/plan";
import { trackEvent } from "../../../../lib/analytics";
import { jsonErrorResponse, jsonResponse } from "../../../../lib/json-response";
import {
  assertFeatureEnabled,
  countUsage,
  finalizeEvaluation,
  nextUtcPeriodStart,
  parseIdempotencyKey,
  releaseEvaluation,
  reserveEvaluation,
} from "../../../../lib/policy/quota";
import { generateFixPack, listFixPacks } from "../../../../lib/policy/fix-packs";

export const prerender = false;

/** GET /api/domains/:domainId/fix-packs — saved Fix Packs with staleness. Never charged. */
export const GET: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const domain = params.domainId ? await getOwnedDomain(db, user.id, params.domainId) : null;
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");
    const packs = await listFixPacks(db, user.id, domain);
    if (packs.length > 0) {
      await trackEvent(db, "fix_pack_viewed", {
        userId: user.id,
        properties: { state: packs[0]!.state, stale: packs[0]!.stale },
      });
    }
    return jsonResponse(ok({ packs }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/**
 * POST /api/domains/:domainId/fix-packs — plans (or validates a user-edited)
 * Fix Pack against the latest scan's retained robots.txt, offline. Uses one
 * Scenario Lab evaluation from the monthly allowance (Idempotency-Key
 * required). CrawlPact never applies the change: the result is copy/download
 * guidance for the owner, never "verified live".
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    await assertFeatureEnabled(db, "feature_fix_packs_enabled");
    const idempotencyKey = parseIdempotencyKey(request);
    const domain = params.domainId ? await getOwnedDomain(db, user.id, params.domainId) : null;
    if (!domain) throw new ApiError("NOT_FOUND", "This domain does not exist.");

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_FAILED", "Request body must be valid JSON.");
    }
    const parsed = fixPackGenerateRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("SCENARIO_INPUT_INVALID", "Check the preset, paths and candidate text.", {
        issues: parsed.error.issues.slice(0, 5),
      });
    }
    const plan = await getPlan(db, user.planId, user.id);
    const payloadHash = await sha256Hex(
      canonicalJson({
        kind: "fix_pack",
        domainId: domain.id,
        scanId: domain.lastScanId,
        ...parsed.data,
      }),
    );
    const reservation = await reserveEvaluation(db, {
      userId: user.id,
      idempotencyKey,
      payloadHash,
      limit: plan.scenarioEvaluationsPerMonth,
      kind: "fix_pack",
    });

    let generated;
    try {
      generated = await generateFixPack(db, {
        userId: user.id,
        domain,
        preset: parsed.data.preset ?? null,
        paths: parsed.data.paths,
        maxPaths: plan.scenarioPathsPerRun,
        userCandidateText: parsed.data.userCandidateText ?? null,
      });
    } catch (error) {
      if (reservation.kind === "reserved") await releaseEvaluation(db, reservation.usageId);
      throw error;
    }
    if (reservation.kind === "reserved") await finalizeEvaluation(db, reservation.usageId);
    await trackEvent(db, "fix_pack_validated", {
      userId: user.id,
      properties: {
        plan: plan.id,
        state: generated.pack.state,
        user_candidate: Boolean(parsed.data.userCandidateText),
      },
    });
    return jsonResponse(
      ok(
        {
          ...generated,
          usage: {
            evaluationsUsed: await countUsage(db, user.id),
            evaluationsLimit: plan.scenarioEvaluationsPerMonth,
            resetsAt: nextUtcPeriodStart(),
          },
        },
        requestId,
      ),
      201,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
