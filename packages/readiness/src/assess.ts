import { evaluateRobots, parseRobotsTxt } from "@crawlpact/robots";
import type { ParsedRobots, RobotsMatchTrace } from "@crawlpact/robots";
import { MIN_COVERAGE_PERCENT, READINESS_MODEL_VERSION } from "./types";
import type {
  CheckEvidence,
  CheckId,
  CheckOutcome,
  CheckResult,
  DimensionId,
  DimensionSummary,
  PageObservation,
  PageSignals,
  PageSummary,
  PurposeView,
  ReadinessAssessment,
  ReadinessCrawler,
  ReadinessInput,
  ReadinessScore,
} from "./types";

export const DIMENSIONS: { id: DimensionId; label: string; weight: number }[] = [
  { id: "search_access", label: "Search crawler access", weight: 25 },
  { id: "indexability", label: "Indexability and snippets", weight: 20 },
  { id: "important_pages", label: "Important pages", weight: 20 },
  { id: "consistency", label: "Consistency", weight: 15 },
  { id: "discoverability", label: "Discoverability and structure", weight: 10 },
  { id: "intent", label: "Match with your stated intent", weight: 10 },
];

type CheckDefinition = {
  dimension: DimensionId;
  label: string;
  weight: number;
  critical?: true;
  blocker?: true;
};

/** The finite, published check list. Weights are fixed per check, so sampling more URLs never
 * adds weight, and each dimension's checks add up to its published weight. */
export const CHECKS: Record<CheckId, CheckDefinition> = {
  robots_reachable: {
    dimension: "search_access",
    label: "robots.txt can be read",
    weight: 5,
    critical: true,
  },
  search_crawler_access: {
    dimension: "search_access",
    label: "Search crawlers may fetch the site",
    weight: 15,
    blocker: true,
  },
  homepage_reachable: {
    dimension: "search_access",
    label: "The homepage responds",
    weight: 5,
    critical: true,
    blocker: true,
  },
  homepage_indexable: {
    dimension: "indexability",
    label: "The homepage allows indexing",
    weight: 8,
    blocker: true,
  },
  pages_indexable: {
    dimension: "indexability",
    label: "Sampled pages allow indexing",
    weight: 6,
    blocker: true,
  },
  snippets_available: {
    dimension: "indexability",
    label: "Text snippets are allowed",
    weight: 6,
  },
  pages_respond: {
    dimension: "important_pages",
    label: "Sampled pages respond",
    weight: 8,
    blocker: true,
  },
  pages_crawlable: {
    dimension: "important_pages",
    label: "Search crawlers may fetch sampled pages",
    weight: 8,
    blocker: true,
  },
  pages_stable: {
    dimension: "important_pages",
    label: "Sampled pages load without redirect chains",
    weight: 4,
  },
  noindex_is_readable: {
    dimension: "consistency",
    label: "noindex can be seen by crawlers",
    weight: 5,
  },
  canonicals_agree: {
    dimension: "consistency",
    label: "Canonical tags agree with the page",
    weight: 6,
  },
  directives_agree: {
    dimension: "consistency",
    label: "Header and page directives agree",
    weight: 4,
  },
  sitemap_usable: { dimension: "discoverability", label: "The sitemap works", weight: 4 },
  pages_linked: {
    dimension: "discoverability",
    label: "Sampled pages are linked internally",
    weight: 3,
  },
  content_readable: {
    dimension: "discoverability",
    label: "Pages have readable text without JavaScript",
    weight: 3,
  },
  training_matches_intent: {
    dimension: "intent",
    label: "Training access matches your choice",
    weight: 5,
  },
  search_matches_intent: {
    dimension: "intent",
    label: "Search restriction matches your choice",
    weight: 5,
  },
};

const SEMANTICS = { semantics: "rfc9309_2026_12b" } as const;
const EMPTY_ROBOTS = parseRobotsTxt("");
const MAX_EVIDENCE = 5;
const MIN_READABLE_TEXT = 200;

type Partial_ = {
  outcome: CheckOutcome;
  share?: number;
  summary: string;
  urls?: string[];
  evidence?: CheckEvidence[];
  confidence?: CheckResult["confidence"];
};

const na = (summary: string): Partial_ => ({ outcome: "not_applicable", summary });
const unknown = (summary: string, evidence?: CheckEvidence[]): Partial_ => ({
  outcome: "unknown",
  summary,
  ...(evidence ? { evidence } : {}),
});

/** Turns "good of total" into an outcome. */
function shareOutcome(good: number, total: number): { outcome: CheckOutcome; share: number } {
  const share = good / total;
  return { outcome: share === 1 ? "pass" : share === 0 ? "fail" : "partial", share };
}

function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

function indexing(signals: PageSignals): {
  noindex: boolean;
  noindexAgents: string[];
  evidence: CheckEvidence[];
} {
  const blocks = (list: string[]) => list.includes("noindex") || list.includes("none");
  const evidence: CheckEvidence[] = [];
  if (blocks(signals.xRobots))
    evidence.push({ source: "X-Robots-Tag", excerpt: signals.xRobots.join(", ").slice(0, 160) });
  if (blocks(signals.metaRobots))
    evidence.push({
      source: 'meta name="robots"',
      excerpt: signals.metaRobots.join(", ").slice(0, 160),
    });
  const noindexAgents: string[] = [];
  for (const [source, map] of [
    ["X-Robots-Tag", signals.xRobotsByAgent],
    ["meta", signals.metaByAgent],
  ] as const) {
    for (const [agent, list] of Object.entries(map)) {
      if (!blocks(list)) continue;
      noindexAgents.push(agent);
      evidence.push({ source: `${source} for ${agent}`, excerpt: list.join(", ").slice(0, 160) });
    }
  }
  return {
    noindex: blocks(signals.xRobots) || blocks(signals.metaRobots),
    noindexAgents,
    evidence,
  };
}

function noSnippet(signals: PageSignals): string | null {
  const all = [...signals.metaRobots, ...signals.xRobots];
  return all.find((d) => d === "nosnippet" || /^max-snippet:\s*0$/.test(d)) ?? null;
}

type PageState = "ok" | "broken" | "unknown";

/** A refusal or outage seen by our scanner is unknown: it does not show what crawlers receive. */
function pageState(page: PageObservation): PageState {
  const f = page.fetch;
  if (f.kind === "not_attempted") return "unknown";
  if (f.kind === "error")
    return f.category === "redirect_loop" || f.category === "too_many_redirects"
      ? "broken"
      : "unknown";
  if (f.status >= 200 && f.status < 300) return "ok";
  if (f.status === 401 || f.status === 403 || f.status === 429 || f.status >= 500) return "unknown";
  return "broken";
}

function describeFetch(page: PageObservation): string {
  const f = page.fetch;
  if (f.kind === "response") return `HTTP ${f.status}`;
  if (f.kind === "error") return f.category.replaceAll("_", " ");
  return `not checked (${f.reason})`;
}

function sameSite(a: string, b: string): boolean {
  const strip = (host: string) => host.replace(/^www\./, "");
  return strip(new URL(a).host) === strip(new URL(b).host);
}

function canonicalKey(url: URL): string {
  const path = url.pathname.replace(/\/index\.html?$/, "/").replace(/\/+$/, "");
  return `${url.host.replace(/^www\./, "")}${path}`;
}

function trace(parsed: ParsedRobots, token: string, path: string): RobotsMatchTrace {
  return evaluateRobots(parsed, token, path, SEMANTICS);
}

function ruleEvidence(crawler: string, t: RobotsMatchTrace, url?: string): CheckEvidence {
  return {
    source: t.lineNumber ? `robots.txt line ${t.lineNumber}` : "robots.txt",
    excerpt: `${crawler}: ${t.matchedRule ? `${t.matchedRule.type === "allow" ? "Allow" : "Disallow"}: ${t.matchedRule.pattern}` : "no matching rule"}`,
    ...(url ? { url } : {}),
  };
}

export function assessReadiness(input: ReadinessInput): ReadinessAssessment {
  const robotsKnown = input.robots.availability !== "unreachable";
  const parsed =
    input.robots.availability === "found" && input.robots.text !== null
      ? parseRobotsTxt(input.robots.text)
      : EMPTY_ROBOTS;

  const home = input.pages.find((p) => p.source === "homepage") ?? null;
  const pages = input.pages.filter((p) => p.source !== "homepage");
  const searchCrawlers = input.crawlers.filter((c) => c.purpose === "search");
  const trainingCrawlers = input.crawlers.filter((c) => c.purpose === "training");
  const searchRestricted = input.intent.search === "restrict";
  const restrictedNote =
    "You chose to restrict search access, so this is not counted for or against you.";

  const rootTraces = new Map<string, RobotsMatchTrace>(
    input.crawlers.map((c) => [c.token, trace(parsed, c.token, "/")]),
  );
  const rootBlocked = (c: ReadinessCrawler) => rootTraces.get(c.token)?.result === "blocked";

  const pageBlocks = new Map<string, { crawler: ReadinessCrawler; trace: RobotsMatchTrace }[]>();
  for (const page of input.pages) {
    pageBlocks.set(
      page.url,
      robotsKnown
        ? searchCrawlers
            .map((crawler) => ({ crawler, trace: trace(parsed, crawler.token, pathOf(page.url)) }))
            .filter(({ trace: t }) => t.result === "blocked")
        : [],
    );
  }

  const results = {} as Record<CheckId, Partial_>;

  // --- Search access -------------------------------------------------------------------------
  results.robots_reachable = robotsKnown
    ? {
        outcome: "pass",
        summary:
          input.robots.availability === "found"
            ? "robots.txt was read."
            : `robots.txt returned ${input.robots.status ?? "no file"}. Crawlers treat that as no restrictions.`,
        evidence: [{ source: "robots.txt", excerpt: `HTTP ${input.robots.status ?? "unknown"}` }],
      }
    : unknown("robots.txt could not be read, so crawler access is unknown.", [
        {
          source: "robots.txt",
          excerpt: input.robots.status ? `HTTP ${input.robots.status}` : "No usable response",
        },
      ]);

  if (searchRestricted) results.search_crawler_access = na(restrictedNote);
  else if (!robotsKnown)
    results.search_crawler_access = unknown("Unknown until robots.txt can be read.");
  else if (searchCrawlers.length === 0)
    results.search_crawler_access = unknown("No search crawlers are in the active registry.");
  else {
    const blocked = searchCrawlers.filter(rootBlocked);
    const { outcome, share } = shareOutcome(
      searchCrawlers.length - blocked.length,
      searchCrawlers.length,
    );
    results.search_crawler_access = {
      outcome,
      share,
      summary: blocked.length
        ? `robots.txt blocks ${blocked.length} of ${searchCrawlers.length} documented search crawlers: ${blocked.map((c) => c.name).join(", ")}.`
        : `robots.txt lets all ${searchCrawlers.length} documented search crawlers fetch the site.`,
      evidence: (blocked.length ? blocked : searchCrawlers.slice(0, 1)).map((c) =>
        ruleEvidence(c.name, rootTraces.get(c.token)!),
      ),
    };
  }

  if (!home) results.homepage_reachable = unknown("The homepage was not checked.");
  else {
    const state = pageState(home);
    const evidence = [{ source: "Homepage", excerpt: describeFetch(home), url: home.url }];
    if (state === "unknown")
      results.homepage_reachable = unknown(
        `Our scanner got ${describeFetch(home)}. That does not show what search crawlers receive.`,
        evidence,
      );
    else if (state === "broken")
      results.homepage_reachable = {
        outcome: "fail",
        summary: `The homepage does not load (${describeFetch(home)}).`,
        urls: [home.url],
        evidence,
      };
    else if (home.fetch.kind === "response" && !sameSite(home.fetch.finalUrl, input.origin))
      results.homepage_reachable = {
        outcome: "partial",
        share: 0.5,
        summary: `The homepage redirects to another site (${new URL(home.fetch.finalUrl).host}). Audit that address for a full result.`,
        urls: [home.url],
        evidence,
      };
    else results.homepage_reachable = { outcome: "pass", summary: "The homepage loads.", evidence };
  }

  // --- Indexability ---------------------------------------------------------------------------
  const homeSignals = home && pageState(home) === "ok" ? home.signals : null;
  if (searchRestricted) results.homepage_indexable = na(restrictedNote);
  else if (home && pageState(home) === "broken")
    results.homepage_indexable = na("The homepage does not load, which is already counted.");
  else if (!homeSignals)
    results.homepage_indexable = unknown("The homepage content could not be read.");
  else {
    const i = indexing(homeSignals);
    results.homepage_indexable = i.noindex
      ? {
          outcome: "fail",
          summary: "The homepage asks search engines not to index it.",
          urls: [home!.url],
          evidence: i.evidence,
        }
      : i.noindexAgents.length
        ? {
            outcome: "partial",
            share: 0.5,
            summary: `The homepage asks ${i.noindexAgents.join(", ")} not to index it.`,
            urls: [home!.url],
            evidence: i.evidence,
          }
        : { outcome: "pass", summary: "No noindex directive was found on the homepage." };
  }

  const noPages = (): Partial_ =>
    homeSignals
      ? na("No other pages were found to sample.")
      : unknown("No other pages could be checked.");
  const readable = pages.filter((p) => pageState(p) === "ok" && p.signals);

  if (searchRestricted) results.pages_indexable = na(restrictedNote);
  else if (pages.length === 0) results.pages_indexable = noPages();
  else if (readable.length === 0)
    results.pages_indexable = unknown("None of the sampled pages could be read.");
  else {
    const bad = readable.filter((p) => indexing(p.signals!).noindex);
    results.pages_indexable = {
      ...shareOutcome(readable.length - bad.length, readable.length),
      summary: bad.length
        ? `${bad.length} of ${readable.length} sampled pages ask search engines not to index them.`
        : `None of the ${readable.length} sampled pages has a noindex directive.`,
      urls: bad.map((p) => p.url),
      evidence: bad.flatMap((p) =>
        indexing(p.signals!)
          .evidence.slice(0, 1)
          .map((e) => ({ ...e, url: p.url })),
      ),
    };
  }

  const withSignals = [
    ...(homeSignals ? [{ page: home!, signals: homeSignals }] : []),
    ...readable.map((page) => ({ page, signals: page.signals! })),
  ];
  const indexable = withSignals.filter(({ signals }) => !indexing(signals).noindex);
  if (searchRestricted) results.snippets_available = na(restrictedNote);
  else if (withSignals.length === 0)
    results.snippets_available = unknown("No page content could be read.");
  else if (indexable.length === 0)
    results.snippets_available = na("Every page read is noindex, which is already counted.");
  else {
    const bad = indexable.filter(({ signals }) => noSnippet(signals));
    results.snippets_available = {
      ...shareOutcome(indexable.length - bad.length, indexable.length),
      summary: bad.length
        ? `${bad.length} of ${indexable.length} pages forbid text snippets. Google documents that this also keeps the text out of its AI answers.`
        : "No page read forbids text snippets.",
      urls: bad.map(({ page }) => page.url),
      evidence: bad.map(({ page, signals }) => ({
        source: "Robots directive",
        excerpt: noSnippet(signals)!,
        url: page.url,
      })),
    };
  }

  // --- Important pages ------------------------------------------------------------------------
  const known = pages.filter((p) => pageState(p) !== "unknown");
  const enoughKnown = known.length * 2 >= pages.length && known.length > 0;
  if (pages.length === 0) results.pages_respond = noPages();
  else if (!enoughKnown)
    results.pages_respond = unknown(
      `${pages.length - known.length} of ${pages.length} sampled pages refused our scanner or timed out.`,
      pages.map((p) => ({ source: "Page", excerpt: describeFetch(p), url: p.url })),
    );
  else {
    const bad = known.filter((p) => pageState(p) === "broken");
    results.pages_respond = {
      ...shareOutcome(known.length - bad.length, known.length),
      summary: bad.length
        ? `${bad.length} of ${known.length} sampled pages do not load.`
        : `All ${known.length} pages we could check load.`,
      urls: bad.map((p) => p.url),
      evidence: bad.map((p) => ({ source: "Page", excerpt: describeFetch(p), url: p.url })),
      confidence: known.length === pages.length ? "high" : "medium",
    };
  }

  // Only blocks the site-wide check has not already counted: one root cause, one penalty.
  const extraBlocks = (page: PageObservation) =>
    (pageBlocks.get(page.url) ?? []).filter(({ crawler }) => !rootBlocked(crawler));
  if (searchRestricted) results.pages_crawlable = na(restrictedNote);
  else if (!robotsKnown) results.pages_crawlable = unknown("Unknown until robots.txt can be read.");
  else if (pages.length === 0) results.pages_crawlable = noPages();
  else if (searchCrawlers.length > 0 && searchCrawlers.every(rootBlocked))
    results.pages_crawlable = na("The whole site is blocked, which is already counted.");
  else {
    const bad = pages.filter((p) => extraBlocks(p).length > 0);
    results.pages_crawlable = {
      ...shareOutcome(pages.length - bad.length, pages.length),
      summary: bad.length
        ? `robots.txt blocks ${bad.length} of ${pages.length} sampled pages for at least one search crawler.`
        : `No sampled page has an extra robots.txt block for search crawlers.`,
      urls: bad.map((p) => p.url),
      evidence: bad.map((p) => {
        const first = extraBlocks(p)[0]!;
        return ruleEvidence(first.crawler.name, first.trace, p.url);
      }),
    };
  }

  const loaded = pages.filter((p) => pageState(p) === "ok");
  if (pages.length === 0) results.pages_stable = noPages();
  else if (loaded.length === 0)
    results.pages_stable = unknown("No sampled page loaded, so redirects could not be judged.");
  else {
    const bad = loaded.filter(
      (p) =>
        p.fetch.kind === "response" &&
        (p.fetch.redirects > 1 || !sameSite(p.fetch.finalUrl, input.origin)),
    );
    results.pages_stable = {
      ...shareOutcome(loaded.length - bad.length, loaded.length),
      summary: bad.length
        ? `${bad.length} of ${loaded.length} sampled pages go through a redirect chain or leave the site.`
        : "Sampled pages load directly or after one redirect.",
      urls: bad.map((p) => p.url),
      evidence: bad.map((p) => ({
        source: "Redirects",
        excerpt: p.fetch.kind === "response" ? `${p.fetch.redirects} redirects` : "",
        url: p.url,
      })),
    };
  }

  // --- Consistency ----------------------------------------------------------------------------
  const noindexed = withSignals.filter(({ signals }) => indexing(signals).noindex);
  if (withSignals.length === 0)
    results.noindex_is_readable = unknown("No page content could be read.");
  else if (noindexed.length === 0)
    results.noindex_is_readable = na("No sampled page uses noindex.");
  else if (!robotsKnown)
    results.noindex_is_readable = unknown("Unknown until robots.txt can be read.");
  else {
    const bad = noindexed.filter(({ page }) => (pageBlocks.get(page.url) ?? []).length > 0);
    results.noindex_is_readable = {
      ...shareOutcome(noindexed.length - bad.length, noindexed.length),
      summary: bad.length
        ? `${bad.length} noindex page${bad.length === 1 ? " is" : "s are"} also blocked in robots.txt, so crawlers cannot see the noindex.`
        : "Crawlers can fetch the pages that carry noindex, so they can see it.",
      urls: bad.map(({ page }) => page.url),
      evidence: bad.map(({ page }) => {
        const first = pageBlocks.get(page.url)![0]!;
        return ruleEvidence(first.crawler.name, first.trace, page.url);
      }),
    };
  }

  const withCanonical = withSignals.filter(({ signals }) => signals.canonical !== null);
  if (withSignals.length === 0)
    results.canonicals_agree = unknown("No page content could be read.");
  else if (withCanonical.length === 0)
    results.canonicals_agree = na("No sampled page declares a canonical URL, which is optional.");
  else {
    const bad = withCanonical.filter(({ page, signals }) => {
      if (signals.canonicalCount > 1) return true;
      const actual = page.fetch.kind === "response" ? page.fetch.finalUrl : page.url;
      try {
        return canonicalKey(new URL(signals.canonical!, actual)) !== canonicalKey(new URL(actual));
      } catch {
        return true;
      }
    });
    results.canonicals_agree = {
      ...shareOutcome(withCanonical.length - bad.length, withCanonical.length),
      summary: bad.length
        ? `${bad.length} of ${withCanonical.length} pages name a different or conflicting canonical URL. Check that this is intended.`
        : "Every canonical URL matches its own page.",
      urls: bad.map(({ page }) => page.url),
      evidence: bad.map(({ page, signals }) => ({
        source: 'link rel="canonical"',
        excerpt: signals.canonical!.slice(0, 200),
        url: page.url,
      })),
      confidence: "medium",
    };
  }

  const withDirectives = withSignals.filter(
    ({ signals }) => signals.metaRobots.length + signals.xRobots.length > 0,
  );
  if (withSignals.length === 0)
    results.directives_agree = unknown("No page content could be read.");
  else if (withDirectives.length === 0)
    results.directives_agree = na("No robots directives are set, which means indexing is allowed.");
  else {
    const says = (list: string[], ...names: string[]) => names.some((n) => list.includes(n));
    const bad = withDirectives.filter(({ signals }) => {
      const all = [...signals.metaRobots, ...signals.xRobots];
      return says(all, "noindex", "none") && says(all, "index", "all");
    });
    results.directives_agree = {
      ...shareOutcome(withDirectives.length - bad.length, withDirectives.length),
      summary: bad.length
        ? `${bad.length} page${bad.length === 1 ? " sends" : "s send"} both index and noindex. The stricter one applies.`
        : "Robots directives do not contradict each other.",
      urls: bad.map(({ page }) => page.url),
      evidence: bad.map(({ page, signals }) => ({
        source: "meta robots / X-Robots-Tag",
        excerpt: `${signals.metaRobots.join(", ") || "none"} / ${signals.xRobots.join(", ") || "none"}`,
        url: page.url,
      })),
    };
  }

  // --- Discoverability ------------------------------------------------------------------------
  const { declared, outcome: sitemapOutcome, valid } = input.sitemap;
  if (sitemapOutcome === "found" && valid)
    results.sitemap_usable = { outcome: "pass", summary: "A valid sitemap was read." };
  else if (declared && (sitemapOutcome === "non_2xx" || sitemapOutcome === "found"))
    results.sitemap_usable = {
      outcome: "fail",
      summary: "robots.txt names a sitemap that is missing or not valid.",
    };
  else if (declared) results.sitemap_usable = unknown("The declared sitemap could not be read.");
  else results.sitemap_usable = na("No sitemap is declared. A sitemap is optional.");

  if (pages.length === 0) results.pages_linked = noPages();
  else if (!homeSignals) results.pages_linked = unknown("The homepage links could not be read.");
  else {
    const linked = new Set(
      withSignals.flatMap(({ page, signals }) =>
        signals.links.flatMap((href) => {
          try {
            return [canonicalKey(new URL(href, page.url))];
          } catch {
            return [];
          }
        }),
      ),
    );
    const bad = pages.filter((p) => !linked.has(canonicalKey(new URL(p.url))));
    results.pages_linked = {
      ...shareOutcome(pages.length - bad.length, pages.length),
      summary: bad.length
        ? `${bad.length} of ${pages.length} sampled pages are not linked from the other pages we read.`
        : "Every sampled page is linked from another page we read.",
      urls: bad.map((p) => p.url),
      confidence: "medium",
    };
  }

  if (withSignals.length === 0)
    results.content_readable = unknown("No page content could be read.");
  else {
    const thin = ({ signals: s }: (typeof withSignals)[number]) =>
      !s.title || !s.h1 || s.textLength < MIN_READABLE_TEXT || s.jsonLdInvalid > 0;
    const bad = withSignals.filter(thin);
    results.content_readable = {
      ...shareOutcome(withSignals.length - bad.length, withSignals.length),
      summary: bad.length
        ? `${bad.length} of ${withSignals.length} pages lack a title, a main heading, readable text or valid structured data in the served HTML.`
        : "Every page read has a title, a main heading and readable text in the served HTML.",
      urls: bad.map(({ page }) => page.url),
      evidence: bad.map(({ page, signals: s }) => ({
        source: "Served HTML",
        excerpt: [
          s.title ? null : "no title",
          s.h1 ? null : "no h1",
          s.textLength < MIN_READABLE_TEXT ? `${s.textLength} characters of text` : null,
          s.jsonLdInvalid ? `${s.jsonLdInvalid} invalid JSON-LD block(s)` : null,
        ]
          .filter(Boolean)
          .join(", "),
        url: page.url,
      })),
      confidence: "medium",
    };
  }

  // --- Intent ---------------------------------------------------------------------------------
  const matchIntent = (crawlers: ReadinessCrawler[], wantBlocked: boolean, label: string) => {
    if (!robotsKnown) return unknown("Unknown until robots.txt can be read.");
    if (crawlers.length === 0) return unknown(`No ${label} crawlers are in the active registry.`);
    const wrong = crawlers.filter((c) => rootBlocked(c) !== wantBlocked);
    return {
      ...shareOutcome(crawlers.length - wrong.length, crawlers.length),
      summary: wrong.length
        ? `You chose to ${wantBlocked ? "restrict" : "allow"} ${label}. robots.txt does the opposite for ${wrong.map((c) => c.name).join(", ")}.`
        : `robots.txt ${wantBlocked ? "blocks" : "allows"} every documented ${label} crawler, as you chose.`,
      evidence: wrong.map((c) => ruleEvidence(c.name, rootTraces.get(c.token)!)),
    } satisfies Partial_;
  };
  results.training_matches_intent =
    input.intent.training === "undeclared"
      ? na("Tell us your training preference to check it. It never affects the search checks.")
      : matchIntent(trainingCrawlers, input.intent.training === "restrict", "training");
  results.search_matches_intent = searchRestricted
    ? matchIntent(searchCrawlers, true, "search")
    : na("Search access is measured above.");

  // --- Assemble -------------------------------------------------------------------------------
  const checks: CheckResult[] = (Object.keys(CHECKS) as CheckId[]).map((id) => {
    const definition = CHECKS[id];
    const r = results[id];
    const share = r.outcome === "pass" ? 1 : r.outcome === "partial" ? (r.share ?? 0.5) : 0;
    return {
      id,
      dimension: definition.dimension,
      label: definition.label,
      weight: definition.weight,
      outcome: r.outcome,
      earnedShare: share,
      critical: definition.critical === true,
      blocker: definition.blocker === true && (r.outcome === "fail" || r.outcome === "partial"),
      summary: r.summary,
      affectedUrls: r.urls ?? [],
      evidence: (r.evidence ?? []).slice(0, MAX_EVIDENCE),
      confidence: r.confidence ?? "high",
    };
  });

  const purposes: PurposeView[] = [];
  for (const crawler of input.crawlers) {
    let view = purposes.find((p) => p.purpose === crawler.purpose);
    if (!view) purposes.push((view = { purpose: crawler.purpose, crawlers: [] }));
    const t = rootTraces.get(crawler.token)!;
    view.crawlers.push({
      token: crawler.token,
      name: crawler.name,
      operator: crawler.operator,
      access: !robotsKnown ? "unknown" : t.result === "blocked" ? "blocked" : "allowed",
      rule: robotsKnown && t.matchedRule ? `${t.matchedRule.type} ${t.matchedRule.pattern}` : null,
      line: robotsKnown ? t.lineNumber : null,
    });
  }

  const pageSummaries: PageSummary[] = input.pages.map((page) => {
    const state = pageState(page);
    const signals = state === "ok" ? page.signals : null;
    return {
      url: page.url,
      kind: page.kind,
      source: page.source,
      status: page.fetch.kind === "response" ? page.fetch.status : null,
      finalUrl: page.fetch.kind === "response" ? page.fetch.finalUrl : null,
      problem: state === "ok" ? null : describeFetch(page),
      blockedFor: (pageBlocks.get(page.url) ?? []).map(({ crawler }) => crawler.name),
      indexable: signals ? !indexing(signals).noindex : null,
    };
  });

  const failed = input.pages.filter((p) => pageState(p) !== "ok").length;
  return {
    modelVersion: READINESS_MODEL_VERSION,
    origin: input.origin,
    versions: input.versions,
    intent: input.intent,
    score: scoreChecks(checks),
    dimensions: DIMENSIONS.map((d) => summarizeDimension(d, checks)),
    checks,
    blockers: checks.filter((c) => c.blocker).map((c) => c.id),
    purposes,
    sample: { pages: pageSummaries, skipped: input.skipped.slice(0, 50), failed },
    limitations: [
      "This checks published rules and responses to our own scanner. It does not show whether a crawler visited, obeyed the rules, indexed a page or cited it.",
      `Page checks cover the ${input.pages.length} page${input.pages.length === 1 ? "" : "s"} listed, not the whole site.`,
      "A site may answer other visitors differently, for example through a firewall or by country.",
    ],
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function totals(checks: CheckResult[]) {
  let earned = 0;
  let evaluated = 0;
  let applicable = 0;
  for (const c of checks) {
    if (c.outcome === "not_applicable") continue;
    applicable += c.weight;
    if (c.outcome === "unknown") continue;
    evaluated += c.weight;
    earned += c.weight * c.earnedShare;
  }
  return { earned, evaluated, applicable };
}

function summarizeDimension(
  d: { id: DimensionId; label: string; weight: number },
  checks: CheckResult[],
): DimensionSummary {
  const t = totals(checks.filter((c) => c.dimension === d.id));
  return { ...d, applicable: t.applicable, evaluated: t.evaluated, earned: round2(t.earned) };
}

/**
 * score = 100 × earned ÷ evaluated, rounded once. Withheld when nothing was evaluated, when
 * evaluated weight is under 80% of applicable weight, or when critical access evidence is missing.
 */
export function scoreChecks(
  checks: Pick<CheckResult, "id" | "label" | "weight" | "outcome" | "earnedShare" | "critical">[],
): ReadinessScore {
  const { earned, evaluated, applicable } = totals(checks as CheckResult[]);
  const coveragePercent = applicable === 0 ? 0 : Math.floor((evaluated * 100) / applicable);
  const base = { earned: round2(earned), evaluated, applicable, coveragePercent };
  const reasons: string[] = [];
  for (const c of checks) {
    if (c.critical && c.outcome === "unknown") reasons.push(`Missing evidence: ${c.label}.`);
  }
  if (evaluated === 0) reasons.push("No check could be evaluated.");
  else if (evaluated * 100 < MIN_COVERAGE_PERCENT * applicable)
    reasons.push(
      `Only ${coveragePercent}% of the applicable checks have evidence. At least ${MIN_COVERAGE_PERCENT}% is needed.`,
    );
  if (reasons.length) return { state: "withheld", reasons, ...base };
  return { state: "scored", value: Math.round((100 * earned) / evaluated), ...base };
}
