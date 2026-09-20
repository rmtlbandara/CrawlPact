import type { APIRoute } from "astro";
import { and, eq } from "drizzle-orm";
import { ok } from "@crawlpact/core";
import { createDb, schema } from "@crawlpact/database";
import { getEnv } from "../../../lib/env";
import { assertTestOnlyAccess } from "../../../lib/test-only";
import { requireSession } from "../../../lib/auth/require-session";
import { jsonErrorResponse, jsonResponse } from "../../../lib/json-response";
import {
  generateRegistryLandscapeDraft,
  publishResearchPublication,
  submitResearchPublicationForReview,
} from "../../../lib/admin/research";

export const prerender = false;

/**
 * e2e-only: makes sure exactly one *published* Registry Landscape research
 * publication exists in the local D1, so browser tests can render the real
 * public `/research/<slug>` page. It goes through the same three library
 * functions the Super Admin research workflow uses (generate -> submit for
 * review -> publish), against whatever registry release the local database
 * has active — so the content, numerators, denominators, and checksum are the
 * genuine generator's output, never hand-built fixture numbers.
 *
 * Idempotent: if a published Registry Landscape publication already exists it
 * is returned untouched, so repeated calls (and repeated local runs against a
 * persistent local D1) never accumulate publications.
 */
export const POST: APIRoute = async ({ request }) => {
  const requestId = crypto.randomUUID();
  try {
    assertTestOnlyAccess(request);
    const db = createDb(getEnv().DB);
    const ctx = await requireSession(request, db);

    const [existing] = await db
      .select({ slug: schema.researchPublications.slug })
      .from(schema.researchPublications)
      .where(
        and(
          eq(schema.researchPublications.kind, "registry_landscape"),
          eq(schema.researchPublications.status, "published"),
        ),
      )
      .limit(1);
    if (existing) {
      return jsonResponse(ok({ slug: existing.slug, created: false }, requestId), 200);
    }

    const { id, slug } = await generateRegistryLandscapeDraft(db, {
      createdByUserId: ctx.user.id,
    });
    const validation = await submitResearchPublicationForReview(db, id);
    if (validation.errors.length > 0) {
      throw new Error(
        `Generated publication failed validation: ${validation.errors.map((e) => e.message).join("; ")}`,
      );
    }
    await publishResearchPublication(db, id, ctx.user.id);

    return jsonResponse(ok({ slug, created: true }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
