import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { createDb } from "@crawlpact/database";
import { ALL_STATIC_INDEXABLE_ROUTES, canonicalStaticPath } from "../lib/route-registry";
import { getEnv } from "../lib/env";
import { listPublishedResearchPublications } from "../lib/admin/research";
import { COMPARE_METHODOLOGY_UPDATED, newestComparisonDate } from "../lib/compare";

// Server-rendered (not prerendered): the published research list lives in D1,
// which has no binding at build time. The Worker runs first for every path
// (wrangler `run_worker_first`), and no static file exists at this path to
// shadow it — same arrangement as `robots.txt.ts`.
export const prerender = false;

/**
 * Hand-written sitemap covering only reviewed public pages (SRS §30.3:
 * "XML sitemaps shall contain only reviewed public pages... Thin
 * programmatic pages shall not be generated."). Deliberately excludes
 * /audit/<auditId> results, /shared/*, /app, /sign-in, /admin, /api/ and
 * /dev/* — the path families `route-registry.ts`'s `isNonIndexablePath`
 * classifies, which `middleware.ts` stamps with `X-Robots-Tag: noindex`.
 * The public `/audit/` landing page IS listed (it is in PRERENDERED_ROUTES).
 * `route-registry.test.ts` asserts no listed route is robots-disallowed or
 * noindex-classified, so the three can never contradict each other again
 * (the 2026-09-29 Bing Site Scan found exactly that for `/audit/`).
 *
 * Route list (and the canonical trailing slash appended below) comes from
 * `lib/route-registry.ts` — the same source `middleware.ts` and
 * `public/_redirects` read (Phase 20 canonical URL contract) — so this file
 * cannot silently list a URL that doesn't match what the site actually
 * serves as canonical.
 *
 * Research: each *published or corrected* publication (never a withdrawn,
 * draft or in-review one — the same set the article page serves as
 * indexable) is listed at its own canonical `/research/<slug>/`. The
 * `/research/` hub is listed exactly when it is indexable — it renders
 * noindex until a publication exists (CP-14, 2026-10-15: it had been left
 * out while indexable and linked from every page). Until a publication is
 * published nothing under /research is listed. This was prerendered (and
 * therefore blind to D1) through Phase 16; the first publication went live
 * on 2026-09-20 and the omission was caught by post-deploy verification.
 * See docs/product/PHASE_16_OBSERVATORY_ROUTE_ARCHITECTURE.md.
 */
const STATIC_ROUTES = ALL_STATIC_INDEXABLE_ROUTES;

type UrlEntry = { path: string; lastmod?: string };

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL("https://crawlpact.com");
  const crawlers = await getCollection("crawlers");
  const guides = await getCollection("guides");
  const verticals = await getCollection("verticals");
  const platforms = await getCollection("platforms");
  const insights = await getCollection("insights");
  // Drafts and deliberately non-indexable comparisons are never listed (they render noindex).
  const comparisons = await getCollection(
    "comparisons",
    ({ data }) => !data.draft && data.indexable,
  );

  // A D1 failure must not take the whole sitemap down: fall back to the
  // static entries, log it, and mark the degraded response uncacheable so a
  // transient error is never pinned at the edge as "there is no research".
  let research: Awaited<ReturnType<typeof listPublishedResearchPublications>> = [];
  let researchLookupFailed = false;
  try {
    research = await listPublishedResearchPublications(createDb(getEnv().DB));
  } catch (error) {
    researchLookupFailed = true;
    console.error("sitemap.xml: research publication lookup failed", error);
  }

  // The Insights hub's listing changes only when an Insight is published, so its lastmod is the
  // newest publishedDate — a real content change, never a deploy timestamp. Every other static
  // route still carries no lastmod (no truthful per-page date exists for them).
  const insightsHubLastmod = insights
    .map((insight) => insight.data.publishedDate)
    .sort()
    .at(-1);

  // /compare/ (2026-10-03): the hub lists every comparison, so its lastmod is the newest
  // comparison content date; the comparison methodology page carries its own substantive-update
  // date. Both are editorial dates, never deploy timestamps.
  const staticLastmod: Record<string, string | undefined> = {
    "/insights": insightsHubLastmod,
    "/compare": newestComparisonDate(comparisons),
    "/compare/methodology": COMPARE_METHODOLOGY_UPDATED,
  };

  const entries: UrlEntry[] = [
    ...STATIC_ROUTES.map((path) => ({
      path: canonicalStaticPath(path),
      ...(staticLastmod[path] ? { lastmod: staticLastmod[path] } : {}),
    })),
    ...crawlers.map((crawler) => ({
      path: `/crawlers/${crawler.id}/`,
      lastmod: crawler.data.lastVerified,
    })),
    ...guides.map((guide) => ({
      path: `/guides/${guide.id}/`,
      lastmod: guide.data.updatedDate ?? guide.data.publishedDate,
    })),
    // Phase 7 — see docs/seo/SITEMAP_AND_INDEXABILITY_POLICY.md.
    ...verticals.map((vertical) => ({
      path: `/for/${vertical.id}/`,
      lastmod: vertical.data.updatedDate ?? vertical.data.publishedDate,
    })),
    ...platforms.map((platform) => ({
      path: `/platforms/${platform.id}/`,
      lastmod: platform.data.updatedDate ?? platform.data.publishedDate,
    })),
    // CrawlPact Insights (Phase 1) — docs/seo/SITEMAP_AND_INDEXABILITY_POLICY.md.
    ...insights.map((insight) => ({
      path: `/insights/${insight.id}/`,
      lastmod: insight.data.updatedDate ?? insight.data.publishedDate,
    })),
    // CrawlPact /compare/ — docs/seo/SITEMAP_AND_INDEXABILITY_POLICY.md.
    ...comparisons.map((comparison) => ({
      path: `/compare/${comparison.id}/`,
      lastmod: comparison.data.updatedDate ?? comparison.data.publishedDate,
    })),
    ...(research.length > 0
      ? [
          {
            path: "/research/",
            lastmod: research
              .map((publication) =>
                (publication.correctedAt ?? publication.publishedAt)?.slice(0, 10),
              )
              .filter((date): date is string => Boolean(date))
              .sort()
              .at(-1),
          },
        ]
      : []),
    ...research.map((publication) => ({
      path: `/research/${publication.slug}/`,
      lastmod: (publication.correctedAt ?? publication.publishedAt)?.slice(0, 10),
    })),
  ];

  const urlEntries = entries
    .map((entry) => {
      const loc = `<loc>${new URL(entry.path, base).toString()}</loc>`;
      const lastmod = entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : "";
      return `  <url>${loc}${lastmod}</url>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": researchLookupFailed ? "no-store" : "public, max-age=300",
    },
  });
};
