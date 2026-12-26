---
title: "AI crawler policy on Astro"
description: "Where robots.txt, noindex and the sitemap come from in an Astro site, why pages rendered on demand are missing from the sitemap, and how to test a change."
platformName: "Astro"
platformCategory: "framework"
summary: "Astro copies public/robots.txt to the build without changing it, and its sitemap integration cannot list dynamic pages that are rendered on demand."
officialSources:
  [
    { title: "Project structure", url: "https://docs.astro.build/en/basics/project-structure/" },
    {
      title: "@astrojs/sitemap",
      url: "https://docs.astro.build/en/guides/integrations-guide/sitemap/",
    },
    { title: "Endpoints", url: "https://docs.astro.build/en/guides/endpoints/" },
    {
      title: "On-demand rendering",
      url: "https://docs.astro.build/en/guides/on-demand-rendering/",
    },
  ]
platformDocsVerifiedDate: "2026-12-26"
publishedDate: "2026-12-26"
relatedGuideSlugs:
  [
    "website-change-guard",
    "website-missing-from-chatgpt-search",
    "robots-txt-vs-meta-robots-vs-x-robots-tag",
  ]
relatedCrawlerSlugs: ["oai-searchbot", "gptbot"]
relatedPlatformSlugs: ["cloudflare", "netlify", "nextjs"]
---

## What CrawlPact can verify

CrawlPact reads the live `robots.txt`, response headers, the robots meta tag, the canonical address
and the sitemap. It reads the HTML that your site sends, before any script runs. A normal Astro page
has its text in that HTML.

## What CrawlPact cannot verify

It cannot see your project, your adapter settings or content that an island with `client:only` adds
in the browser.

## Where crawler policy may originate on Astro

- **`public/robots.txt`.** Astro copies files from `public/` to the build without changing them.
- **`src/pages/robots.txt.ts`.** An endpoint can write the file. In a static site Astro calls it during
  the build. With on-demand rendering it can run on each request.
- **Your layout.** Most Astro sites write the robots meta tag and the canonical link in one shared
  layout.
- **Your host.** A `_headers` file on [Netlify](/platforms/netlify/) or
  [Cloudflare](/platforms/cloudflare/) can add `X-Robots-Tag`.

Keep `robots.txt` in one place. If a file and an endpoint both use the same address, it is hard to see
which one people get.

## Example: one file that uses your site address

```ts
// src/pages/robots.txt.ts
import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) =>
  new Response(
    [
      "User-agent: GPTBot",
      "User-agent: ClaudeBot",
      "Disallow: /",
      "",
      "User-agent: *",
      "Allow: /",
      "",
      `Sitemap: ${new URL("sitemap-index.xml", site)}`,
    ].join("\n"),
  );
```

This needs the `site` option in `astro.config.mjs`. AI search crawlers follow the `*` group here,
because no other group names them. To go back, delete the file and restore `public/robots.txt`.

## Public signals relevant to Astro

`robots.txt`, `X-Robots-Tag`, the robots meta tag, the canonical link and the sitemap. The sitemap
integration writes `sitemap-index.xml` and numbered files, not `sitemap.xml`.

## Common conflicts or failure modes

- **Pages are missing from the sitemap.** Astro says its sitemap integration cannot create entries for
  dynamic routes that are rendered on demand. Add those addresses with `customPages`.
- **The wrong `site` value.** The sitemap uses it. If it still holds a test address, your sitemap sends
  crawlers to the wrong place.
- **A `noindex` default in the layout.** A property such as `noindex={true}` in a shared layout hides
  every page that forgets to change it.
- **`robots.txt` names `sitemap.xml`,** but the build made `sitemap-index.xml`.

## How to inspect the current public response

```sh
npx astro build
cat dist/robots.txt
grep -ril 'content="noindex' dist
```

With some adapters the static files are in `dist/client`. The last command lists built pages that ask
not to be indexed. Then check the live site too, because the host can add headers.

## How to implement or update policy safely

1. Save the live file: `curl -s https://example.com/robots.txt > old-robots.txt`.
2. Change the file and build.
3. Compare `old-robots.txt` with the built file with the [change guard](/guides/website-change-guard/).
4. Deploy, then open the live file.

## How to verify after deployment

Open `/robots.txt` and `/sitemap-index.xml` on the live site. Then check your most important pages with
the [readiness checker](/tools/ai-search-readiness-checker/).

## Monitoring and change detection

A saved site is checked again on your plan's schedule. You see a change in the file, a header or a page
even when it came from the host and not from your repository.

## Platform-specific limitations

- Files in `public/` are the same in every environment. Use an endpoint or your host's headers if a
  test site needs other rules.
- CrawlPact cannot tell which layout or adapter setting added a signal.
- `robots.txt` is a request. It does not protect private pages.
