---
title: "AI crawler policy on Next.js"
description: "Set robots.txt, noindex and sitemaps in Next.js so AI search crawlers get the rules you want, and check that the build does not serve an old file."
platformName: "Next.js"
platformCategory: "framework"
summary: "Next.js builds robots.txt from app/robots.txt or app/robots.ts and caches the result by default, so a rule that depends on the environment can stay at its build value."
officialSources:
  [
    {
      title: "robots.txt — File-system conventions",
      url: "https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots",
    },
    {
      title: "generateMetadata",
      url: "https://nextjs.org/docs/app/api-reference/functions/generate-metadata",
    },
    {
      title: "headers in next.config.js",
      url: "https://nextjs.org/docs/app/api-reference/config/next-config-js/headers",
    },
    {
      title: "public folder",
      url: "https://nextjs.org/docs/app/api-reference/file-conventions/public-folder",
    },
  ]
platformDocsVerifiedDate: "2026-12-26"
publishedDate: "2026-12-26"
relatedGuideSlugs:
  ["website-change-guard", "website-missing-from-chatgpt-search", "robots-txt-syntax-basics"]
relatedCrawlerSlugs: ["oai-searchbot", "gptbot"]
relatedPlatformSlugs: ["vercel", "netlify", "astro"]
---

## What CrawlPact can verify

CrawlPact reads what your deployed site returns: `robots.txt`, the `X-Robots-Tag` header, the robots
meta tag in the first HTML, the canonical address and the sitemap.

## What CrawlPact cannot verify

It cannot read your code, your build settings or a page that needs a login. It does not run your
JavaScript, so a tag that only appears in the browser is not in the result.

## Where crawler policy may originate on Next.js

- **`app/robots.txt`**, a fixed file.
- **`app/robots.ts` or `robots.js`**, a function that returns the rules. Use one of the two, not both.
- **`metadata` or `generateMetadata`**, which writes the robots meta tag for a page or a layout.
- **`headers()` in `next.config.js`**, which can add `X-Robots-Tag` to many pages at once.
- **Your host.** For example, [Vercel](/platforms/vercel/) adds `noindex` to preview deployments.

Next.js says to use the special files in the `app` folder for `robots.txt`, not the `public` folder.

## Example: allow AI search, refuse training

```ts
// app/robots.ts
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: ["GPTBot", "ClaudeBot"], disallow: "/" },
      { userAgent: ["OAI-SearchBot", "PerplexityBot"], allow: "/", disallow: "/account/" },
      { userAgent: "*", allow: "/", disallow: "/account/" },
    ],
    sitemap: "https://example.com/sitemap.xml",
  };
}
```

A crawler that finds its own name ignores the `*` group. That is why `/account/` is in both groups. To
go back, restore the earlier version of the file and deploy again.

## Public signals relevant to Next.js

`robots.txt`, the `X-Robots-Tag` header, the robots meta tag, the canonical link and `sitemap.xml`.

## Common conflicts or failure modes

- **The file keeps an old value.** `robots.ts` is cached by default. If it reads an environment
  variable, the value from the build can stay. Next.js lists the options that make it run on each
  request.
- **A layout hides more than you wanted.** Metadata from a layout applies to the pages inside it. One
  `robots: { index: false }` in a shared layout can hide a whole section.
- **A header hides pages that look fine.** `headers()` is checked before pages and public files. If two
  entries set the same header for a path, the last one wins.
- **Some tags arrive late.** With streaming metadata, Next.js can add tags at the end of the page body
  for browsers. It detects crawlers that cannot run JavaScript by their user agent and gives them the
  tags in the head. `htmlLimitedBots` changes that list.

## How to inspect the current public response

```sh
curl -s https://example.com/robots.txt
curl -sI https://example.com/ | grep -i x-robots-tag
curl -s https://example.com/ | grep -i 'name="robots"'
```

Check the live address, not `localhost`. Development and production can answer differently.

## How to implement or update policy safely

1. Save the live file: `curl -s https://example.com/robots.txt > old-robots.txt`.
2. Change `app/robots.ts`, then run `next build` and `next start`.
3. Save the new file from the local server and compare both with the
   [change guard](/guides/website-change-guard/).
4. Deploy, then check the live file again.

## How to verify after deployment

Open the live `robots.txt` and compare it with the file you tested. Then check your most important
pages with the [readiness checker](/tools/ai-search-readiness-checker/).

## Monitoring and change detection

A saved site is checked again on your plan's schedule. You see a change that came from an update, a
shared layout or a setting at your host, even when nobody edited `robots.ts`.

## Platform-specific limitations

- We checked the App Router pages of the documentation. The Pages Router works differently.
- CrawlPact reads the result, not the cause. It cannot say which layout or header added a `noindex`.
- `robots.txt` is a request. It does not protect private pages. Use a login for that.
