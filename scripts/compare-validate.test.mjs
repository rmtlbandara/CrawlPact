// Proves each failure mode of the /compare/ editorial gate (scripts/lib/compare-validate.mjs), and
// that the real launch content passes it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { validateComparisons } from "./lib/compare-validate.mjs";

const TODAY = "2026-10-03";
const SOURCE = (n, extra = {}) => ({
  title: `Vendor doc ${n}`,
  publisher: "Example Vendor",
  url: `https://docs.example.com/page-${n}`,
  sourceType: "official",
  verifiedDate: TODAY,
  supportsClaims: [`claim ${n}`],
  ...extra,
});

function body(
  competitor,
  opening = `${competitor} and CrawlPact answer different questions entirely for a site owner.`,
) {
  return `
## Short answer

${opening}

## What CrawlPact solves

CrawlPact reads public declarations, see the [limitations](/limitations/).

## What ${competitor} solves

${competitor} does its own distinct job on its own layer.

## Where they overlap

They share an interest in crawler identity.

## Key differences

One reads, one acts.

## What ${competitor} does that CrawlPact does not

- Something specific to ${competitor}.

## Choose CrawlPact when…

- You need declared policy evidence.

## Choose ${competitor} when…

- You need ${competitor}'s layer.

## Use both when…

You want both layers.

## Important limitations

- Neither product proves crawler behaviour.
`;
}

function entry(id, overrides = {}, bodyText) {
  const competitor = overrides.competitor ?? `Product ${id.toUpperCase()}`;
  return {
    id,
    file: `comparisons/${id}.md`,
    body: bodyText ?? body(competitor),
    data: {
      title: `CrawlPact vs ${competitor}: Audit vs Something`,
      description: `Compare CrawlPact with ${competitor}: a genuinely distinct description for testing.`,
      summary: `CrawlPact audits declared policy; ${competitor} does something else entirely here.`,
      competitor,
      competitorCategory: "edge-control",
      primaryIntent: `CrawlPact vs ${competitor}`,
      secondaryIntents: [],
      excludedIntents: [
        { intent: "robots.txt validator", ownedBy: "/tools/robots-txt-ai-validator/" },
      ],
      publishedDate: TODAY,
      factsVerifiedDate: TODAY,
      image: { alt: "Diagram of two lanes comparing declared policy with another product layer" },
      atAGlance: [{ dimension: "Primary job", crawlpact: "a", competitor: "b" }],
      sources: [
        SOURCE(`${id}-1`),
        SOURCE(`${id}-2`),
        SOURCE(`${id}-3`),
        {
          title: "Limitations",
          publisher: "CrawlPact",
          url: "https://crawlpact.com/limitations/",
          sourceType: "first-party",
          verifiedDate: TODAY,
          supportsClaims: ["scope"],
        },
      ],
      ...overrides,
    },
  };
}

const ctx = {
  today: TODAY,
  knownPaths: new Set([
    "/limitations/",
    "/tools/robots-txt-ai-validator/",
    "/guides/robots-txt-syntax-basics/",
  ]),
  collectionIds: {
    guides: new Set(),
    insights: new Set(),
    platforms: new Set(),
    crawlers: new Set(),
  },
  protectedIntents: [{ intent: "robots.txt validator", owner: "/tools/robots-txt-ai-validator/" }],
  imageExists: () => true,
};

const run = (entries, overrideCtx = {}) =>
  validateComparisons({ entries, ctx: { ...ctx, ...overrideCtx } });
const errorsFor = (entries, overrideCtx) => run(entries, overrideCtx).errors.join("\n");

describe("compare-validate", () => {
  it("passes two well-formed, distinct comparisons", () => {
    const distinct = `
## Short answer

Telescopes gather starlight while barometers record atmospheric pressure changes.

## What CrawlPact solves

Lighthouses guide shipping vessels past dangerous rocky coastlines.

## What Product BETA solves

Orchards produce apples, pears, plums and cherries every autumn.

## Where the products overlap

Bicycles and tramways both move commuters through crowded cities.

## Key differences

Glaciers carve valleys; rivers deposit fertile sediment downstream.

## What Product BETA does that CrawlPact does not

- Bakeries knead dough before sunrise.

## Choose CrawlPact when…

- Violins require careful tuning.

## Choose Product BETA when…

- Gardeners prune roses during winter.

## Use both when…

Mountaineers carry ropes, crampons and spare gloves.

## Important limitations

- Volcanoes rarely announce eruptions precisely.
`;
    expect(run([entry("alpha"), entry("beta", {}, distinct)]).errors).toEqual([]);
  });

  it("fails when required fields are missing", () => {
    const broken = entry("alpha", {
      summary: "",
      factsVerifiedDate: undefined,
      excludedIntents: [],
    });
    const errors = errorsFor([broken]);
    expect(errors).toContain("summary is required");
    expect(errors).toContain("factsVerifiedDate is required");
    expect(errors).toContain("excludedIntents must declare");
  });

  it("fails on bad source metadata: http, duplicates, missing publisher, no claims", () => {
    const sources = [
      SOURCE(1, { url: "http://docs.example.com/insecure" }),
      SOURCE(2),
      SOURCE(2),
      SOURCE(3, { publisher: "", supportsClaims: [] }),
    ];
    const errors = errorsFor([entry("alpha", { sources })]);
    expect(errors).toContain("is not a valid https URL");
    expect(errors).toContain("is listed twice");
    expect(errors).toContain("needs a title and a publisher");
    expect(errors).toContain("lists no supportsClaims");
    expect(errors).toContain("no first-party CrawlPact source");
  });

  it("requires enough official sources and a facts date no fresher than the oldest source", () => {
    const sources = [SOURCE(1, { verifiedDate: "2026-09-01" }), entry("x").data.sources[3]];
    const errors = errorsFor([entry("alpha", { sources, publishedDate: "2026-09-01" })]);
    expect(errors).toContain("at least 3 are required");
    expect(errors).toContain("must equal the oldest official source verifiedDate (2026-09-01)");
  });

  it("fails on duplicate slugs (case-insensitive), titles, descriptions and summaries", () => {
    const a = entry("alpha");
    const b = entry("Alpha", {
      title: a.data.title,
      description: a.data.description,
      summary: a.data.summary,
    });
    const errors = errorsFor([a, b]);
    expect(errors).toContain("slug (case-insensitive) duplicates");
    expect(errors).toContain("title (H1) duplicates");
    expect(errors).toContain("description duplicates");
    expect(errors).toContain("summary duplicates");
  });

  it("fails on a duplicate primary intent and on claiming a protected intent", () => {
    const a = entry("alpha");
    const b = entry(
      "beta",
      { primaryIntent: a.data.primaryIntent, competitor: "Product ALPHA" },
      body("Product ALPHA", "A different opening paragraph written for beta only, honestly."),
    );
    b.data.title = "CrawlPact vs Product ALPHA: Another angle entirely";
    const c = entry("gamma", { secondaryIntents: ["Robots.TXT validator"] });
    const errors = errorsFor([a, b, c]);
    expect(errors).toContain('is already claimed by comparison "alpha"');
    expect(errors).toContain("is owned by /tools/robots-txt-ai-validator/");
  });

  it("fails when an excluded intent points at a page that does not exist", () => {
    const errors = errorsFor([
      entry("alpha", { excludedIntents: [{ intent: "something", ownedBy: "/guides/nope/" }] }),
    ]);
    expect(errors).toContain("points at unknown page /guides/nope/");
  });

  it("fails when a mandatory section is missing or the answer is not first", () => {
    const text = body("Product ALPHA").replace(
      /## What Product ALPHA does that CrawlPact does not[\s\S]*?(?=## Choose)/,
      "",
    );
    const reordered = text.replace("## Short answer", "## Background\n\nText.\n\n## Short answer");
    const errors = errorsFor([entry("alpha", {}, reordered)]);
    expect(errors).toContain(
      'missing required section "## What <competitor> does that CrawlPact does not"',
    );
    expect(errors).toContain('the first section must be "## Short answer"');
  });

  it("rejects hand-written template sections, hype, ratings, fake testing and prices", () => {
    const text = `${body("Product ALPHA")}\n## Sources\n\nThe clear winner, rated 9.7/10. We tested it. From $19 a month.`;
    const errors = errorsFor([
      entry("alpha", { title: "CrawlPact vs Product ALPHA: The Best Choice in 2026" }, text),
    ]);
    expect(errors).toContain('"## Sources" is rendered by compare/[slug].astro');
    expect(errors).toContain("title uses hype or a year");
    expect(errors).toContain("body declares a winner");
    expect(errors).toContain("body a numeric rating");
    expect(errors).toContain("implies first-hand testing");
    expect(errors).toContain("body quotes a price");
  });

  it("detects templated content: identical openings and repeated long sentences", () => {
    const shared =
      "This exact long sentence about declared crawler policy and edge enforcement appears in two different comparison pages.";
    const a = entry("alpha", {}, body("Product ALPHA", shared));
    const b = entry("beta", {}, body("Product BETA", shared));
    const errors = errorsFor([a, b]);
    expect(errors).toContain("opening paragraph duplicates");
    expect(errors).toContain('repeats a sentence from "alpha"');
  });

  it("checks internal links and generated images", () => {
    const text = `${body("Product ALPHA")}\nSee [x](/guides/missing/) and [y](/limitations) and [z](https://crawlpact.com/about/).`;
    const errors = errorsFor([entry("alpha", {}, text)], { imageExists: () => false });
    expect(errors).toContain('links to "/guides/missing/", which does not exist');
    expect(errors).toContain("is missing its trailing slash");
    expect(errors).toContain("should be root-relative");
    expect(errors).toContain("missing image og/compare/crawlpact-vs-alpha.png");
  });

  it("passes the real launch comparisons", () => {
    const root = path.resolve(import.meta.dirname, "..");
    const dir = path.join(root, "apps/web/src/content/comparisons");
    const entries = readdirSync(dir)
      .filter((file) => file.endsWith(".md"))
      .map((file) => {
        const [, frontmatter, rest] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
          readFileSync(path.join(dir, file), "utf8"),
        );
        return { id: file.slice(0, -3), file, data: parseYaml(frontmatter), body: rest };
      });
    expect(entries.map((e) => e.id).sort()).toEqual([
      "cloudflare-ai-crawl-control",
      "known-agents",
      "maxaeo",
      "tollbit",
      "vercel-ai-bot-management",
    ]);
    const registry = JSON.parse(
      readFileSync(path.join(root, "apps/web/src/config/search-intent-registry.json"), "utf8"),
    );
    const content = path.join(root, "apps/web/src/content");
    const ids = (name) =>
      new Set(readdirSync(path.join(content, name)).map((f) => f.replace(/\.md$/, "")));
    const knownPaths = new Set([
      ...registry.protectedIntents.map((item) => item.owner),
      ...[...ids("guides")].map((id) => `/guides/${id}/`),
      ...[...ids("insights")].map((id) => `/insights/${id}/`),
      ...[...ids("platforms")].map((id) => `/platforms/${id}/`),
      ...[...ids("crawlers")].map((id) => `/crawlers/${id}/`),
      "/methodology/",
      "/limitations/",
      "/compare/",
      "/compare/methodology/",
      "/sample-report/",
    ]);
    const result = validateComparisons({
      entries,
      ctx: {
        // Real content is checked against the real date (as content-validate.mjs does); the
        // fixed TODAY above is only for the synthetic fixtures.
        today: new Date().toISOString().slice(0, 10),
        knownPaths,
        collectionIds: {
          guides: ids("guides"),
          insights: ids("insights"),
          platforms: ids("platforms"),
          crawlers: ids("crawlers"),
        },
        protectedIntents: registry.protectedIntents,
        imageExists: (id, suffix) =>
          existsSync(path.join(root, `apps/web/public/og/compare/crawlpact-vs-${id}${suffix}`)),
      },
    });
    expect(result.errors).toEqual([]);
  });
});
