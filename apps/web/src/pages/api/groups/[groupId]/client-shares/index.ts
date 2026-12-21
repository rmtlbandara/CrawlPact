import type { APIRoute } from "astro";
import { createDb } from "@crawlpact/database";
import { ApiError, groupClientShareCreateSchema, ok } from "@crawlpact/core";
import type { AgencyBranding } from "@crawlpact/core";
import { getEnv } from "../../../../../lib/env";
import { requireSession } from "../../../../../lib/auth/require-session";
import { getPlan } from "../../../../../lib/plan";
import { getOwnedGroup } from "../../../../../lib/groups";
import { getAgencyBrandProfile } from "../../../../../lib/agency-brand-profile";
import { logoPathBelongsToUser } from "../../../../../lib/agency-logo";
import {
  createGroupReviewShare,
  listGroupReviewShares,
} from "../../../../../lib/policy/group-review";
import { jsonErrorResponse, jsonResponse } from "../../../../../lib/json-response";

export const prerender = false;

async function ownedGroupOr404(db: ReturnType<typeof createDb>, userId: string, groupId?: string) {
  if (!groupId) throw new ApiError("VALIDATION_FAILED", "Missing group id.");
  const group = await getOwnedGroup(db, userId, groupId);
  if (!group) throw new ApiError("NOT_FOUND", "This group does not exist.");
  return group;
}

/**
 * GET /api/groups/:groupId/client-shares lists the caller's client links for one of their
 * groups. Listing works on every plan, so a downgraded owner can still see and revoke old links.
 */
export const GET: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const group = await ownedGroupOr404(db, user.id, params.groupId);
    const shares = await listGroupReviewShares(db, user.id, group.id);
    return jsonResponse(ok({ shares }, requestId), 200);
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};

/**
 * POST /api/groups/:groupId/client-shares creates a scoped, expiring (at most 90 days),
 * revocable client link to the baseline review of selected domains in this group. Agency only
 * (`agency_branding_enabled`). Branding uses the owner's saved brand profile, whose logo is a
 * CrawlPact-hosted upload. The request can never supply an arbitrary image URL.
 */
export const POST: APIRoute = async ({ request, params }) => {
  const requestId = crypto.randomUUID();
  try {
    const db = createDb(getEnv().DB);
    const { user } = await requireSession(request, db);
    const plan = await getPlan(db, user.planId, user.id);
    if (!plan.agencyBrandingEnabled) {
      throw new ApiError("FORBIDDEN", "Client group views are included in Agency.");
    }
    const group = await ownedGroupOr404(db, user.id, params.groupId);

    const body = await request.json().catch(() => null);
    const parsed = groupClientShareCreateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("VALIDATION_FAILED", "Invalid client link request.", {
        issues: parsed.error.issues,
      });
    }

    let branding: AgencyBranding | null = null;
    if (parsed.data.branded) {
      const profile = await getAgencyBrandProfile(db, user.id);
      const logoUrl =
        profile?.logoUrl && logoPathBelongsToUser(profile.logoUrl, user.id)
          ? profile.logoUrl
          : undefined;
      branding = {
        ...(profile?.agencyName ? { agencyName: profile.agencyName } : {}),
        ...(logoUrl ? { logoUrl } : {}),
        ...(parsed.data.clientName ? { clientName: parsed.data.clientName } : {}),
        ...(parsed.data.introText ? { introText: parsed.data.introText } : {}),
      };
    }

    const created = await createGroupReviewShare(db, {
      ownerUserId: user.id,
      groupId: group.id,
      title: parsed.data.title,
      domainIds: parsed.data.domainIds,
      days: parsed.data.days,
      branding,
    });
    if (!created.ok) {
      throw new ApiError("NOT_FOUND", "Every selected domain must be one of yours in this group.");
    }
    const url = new URL(`/shared/group/${created.token}`, getEnv().PUBLIC_SITE_URL).toString();
    return jsonResponse(
      ok(
        { shareId: created.id, url, expiresAt: created.expiresAt, branded: branding !== null },
        requestId,
      ),
      201,
    );
  } catch (error) {
    return jsonErrorResponse(error, requestId);
  }
};
